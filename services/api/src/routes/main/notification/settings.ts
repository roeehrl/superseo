/** What reaches the caller, on which channel and when. Chapter 05 sections 6.4 and 6.5. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/notification';
import { sql } from 'kysely';
import type { WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  moveDigest,
  ownMembership,
  readReader,
  showSchedule,
  showSwitches,
} from '../../../domain/connected_events/index.ts';
import { checkTimeZone } from '../../../domain/org_data/organization.ts';

const channelNames = { push: 'push', email: 'email', in_app: 'the app' } as const;

/** Two changes of one person's settings at once wait for each other, so that a stop keeps its last channel. */
async function lockOwn(ctx: WriteContext, membershipId: string): Promise<void> {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`notices of ${membershipId}`}, 0))`.execute(
    ctx.trx,
  );
}

export default mainPart(contracts, {
  'notification.pref_get': {
    async run(ctx) {
      return showSwitches(ctx, await readReader(ctx));
    },
  },

  'notification.pref_set': {
    async run(ctx, { event, channel, is_on }) {
      const reader = await readReader(ctx);
      await lockOwn(ctx, reader.membership_id);
      const read = async () => {
        const { switches } = await showSwitches(ctx, reader);
        const found = switches.find((row) => row.event === event);
        if (found === undefined) throw refuse.invalid('event', `Nothing tells of ${event}.`);
        return found;
      };
      const before = await read();
      const { is_on: isOn, why_locked: why } = before.channels[channel];
      if (isOn === is_on) {
        ctx.unchanged();
        return before;
      }
      if (why !== null) throw refuse.invalid('channel', why);
      await ctx.trx
        .insertInto('notification_prefs')
        .values({ org_id: ctx.orgId, membership_id: reader.membership_id, event, channel, is_on })
        .onConflict((oc) =>
          oc.columns(['org_id', 'membership_id', 'event', 'channel']).doUpdateSet({ is_on }),
        )
        .execute();
      ctx.record({
        kind: 'membership',
        id: reader.membership_id,
        name: `${event} by ${channelNames[channel]}`,
      });
      ctx.audit({ details: { event, channel, is_on } });
      return read();
    },
  },

  'notification.pref_reset': {
    async run(ctx) {
      const reader = await readReader(ctx);
      await lockOwn(ctx, reader.membership_id);
      const gone = await ctx.trx
        .deleteFrom('notification_prefs')
        .where('org_id', '=', ctx.orgId)
        .where('membership_id', '=', reader.membership_id)
        .returning('id')
        .execute();
      if (gone.length === 0) {
        ctx.unchanged();
      } else {
        ctx.record({ kind: 'membership', id: reader.membership_id });
        ctx.audit({ details: { switches: gone.length } });
      }
      return showSwitches(ctx, reader);
    },
  },

  'notification.schedule_get': {
    async run(ctx) {
      return showSchedule(ctx, await readReader(ctx));
    },
  },

  'notification.schedule_set': {
    async run(ctx, input) {
      const { quiet_hours, digest_on, digest_at, review_day } = input;
      if (Object.values(input).every((value) => value === undefined)) {
        throw refuse.invalid('quiet_hours', 'Name at least one thing to change.');
      }
      if (quiet_hours && quiet_hours.from === quiet_hours.until) {
        throw refuse.invalid('quiet_hours', 'Quiet hours begin and end at two different times.');
      }
      const time_zone =
        typeof input.time_zone === 'string'
          ? await checkTimeZone(ctx.trx, input.time_zone)
          : input.time_zone;
      const membershipId = ownMembership(ctx);
      await lockOwn(ctx, membershipId);
      const { schedule: before } = await readReader(ctx);
      const wanted = {
        quiet_from: quiet_hours === undefined ? (before?.quiet_from ?? null) : (quiet_hours?.from ?? null),
        quiet_until: quiet_hours === undefined ? (before?.quiet_until ?? null) : (quiet_hours?.until ?? null),
        time_zone: time_zone === undefined ? (before?.time_zone ?? null) : time_zone,
        digest_on: digest_on ?? before?.digest_on ?? true,
        digest_at: digest_at === undefined ? (before?.digest_at ?? null) : digest_at,
        review_day: review_day === undefined ? (before?.review_day ?? null) : review_day,
      };
      const words = (row: typeof wanted) =>
        [
          row.quiet_from?.slice(0, 5),
          row.quiet_until?.slice(0, 5),
          row.time_zone,
          row.digest_on,
          row.digest_at?.slice(0, 5),
          row.review_day,
        ].join(' ');
      const starting = {
        quiet_from: null,
        quiet_until: null,
        time_zone: null,
        digest_on: true,
        digest_at: null,
        review_day: null,
      };
      if (words(wanted) === words(before ?? starting)) {
        ctx.unchanged();
      } else {
        await ctx.trx
          .insertInto('notification_schedules')
          .values({ org_id: ctx.orgId, membership_id: membershipId, ...wanted })
          .onConflict((oc) => oc.columns(['org_id', 'membership_id']).doUpdateSet(wanted))
          .execute();
        await moveDigest(ctx, await readReader(ctx));
        ctx.record({ kind: 'membership', id: membershipId });
        const changed = Object.entries(input).filter(([, value]) => value !== undefined);
        ctx.audit({ details: { changed: changed.map(([field]) => field) } });
      }
      return showSchedule(ctx, await readReader(ctx));
    },
  },
});
