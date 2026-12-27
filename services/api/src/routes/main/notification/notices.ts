/** The caller's notices, marking them as read, and "Leave it until". Chapter 18b section 6.8, chapter 21 section 27. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/notification';
import type { WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  countNotices,
  endStates,
  isOpenNotice,
  leaveUntil,
  markRead,
  mayNotAct,
  type NoticeReader,
  ownMembership,
  reachedNotices,
  readReader,
  showNotices,
} from '../../../domain/connected_events/index.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

/** A notice as the caller sees it, also one that reached others and not them. */
async function showOne(ctx: WriteContext, reader: NoticeReader, id: string) {
  const reached = await ctx.trx
    .selectFrom(reachedNotices(ctx, reader.membership_id).as('n'))
    .selectAll('n')
    .where('n.id', '=', id)
    .executeTakeFirst();
  const row =
    reached ??
    (await ctx.trx
      .selectFrom('notifications')
      .selectAll()
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', id)
      .executeTakeFirstOrThrow());
  const [shown] = await showNotices(ctx, reader, [{ opened_at: null, is_new: false, ...row }]);
  if (shown === undefined) throw new Error(`Notice ${id} was found and is not shown`);
  return shown;
}

export default mainPart(contracts, {
  'notification.list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const reader = await readReader(ctx);
      let query = ctx.trx.selectFrom(reachedNotices(ctx, reader.membership_id).as('n')).selectAll('n');
      if (input.notification_id !== undefined) query = query.where('n.id', '=', input.notification_id);
      if (input.product_id !== undefined) query = query.where('n.product_id', '=', input.product_id);
      if (input.record_id !== undefined) query = query.where('n.record_id', '=', input.record_id);
      if (input.urgencies !== undefined) query = query.where('n.urgency', 'in', input.urgencies);
      if (input.is_new !== undefined) query = query.where('n.is_new', '=', input.is_new);
      if (input.is_open !== undefined) {
        query = query.where('n.state', input.is_open ? 'not in' : 'in', [...endStates]);
      }
      const rows = await query
        .where(isAfter('n.place_at', 'n.id', readCursor(input.cursor)))
        .orderBy('n.place_at', 'desc')
        .orderBy('n.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.place_at, row.id],
        (row) => row,
      );
      return {
        ...page,
        items: await showNotices(ctx, reader, page.items),
        counts: await countNotices(ctx, reader.membership_id),
      };
    },
  },

  'notification.read_mark': {
    async run(ctx, { notification_ids, all }) {
      if ((notification_ids === undefined) === (all === undefined)) {
        throw refuse.invalid('notification_ids', 'Give the notices, or `all: true`, and not both.');
      }
      const membershipId = ownMembership(ctx);
      let query = ctx.trx.selectFrom(reachedNotices(ctx, membershipId).as('n')).select(['n.id', 'n.is_new']);
      if (notification_ids !== undefined) query = query.where('n.id', 'in', notification_ids);
      const reached = await query.execute();
      if (notification_ids !== undefined && reached.length < new Set(notification_ids).size) {
        throw refuse.notFound('notice');
      }
      const fresh = reached.filter(({ is_new }) => is_new).map(({ id }) => id);
      const [first] = fresh;
      if (first === undefined) {
        ctx.unchanged();
      } else {
        await markRead(ctx, membershipId, fresh);
        // One change, however many notices it covers. The count is in the log.
        ctx.record({ kind: 'notification', id: first });
        ctx.audit({ details: { marked: fresh.length } });
      }
      return { marked: fresh.length, new: (await countNotices(ctx, membershipId)).new };
    },
  },

  'notification.snooze': {
    async run(ctx, { notification_id, until }) {
      const { trx, orgId, now, who } = ctx;
      const reader = await readReader(ctx);
      const notice = await trx
        .selectFrom('notifications')
        .selectAll()
        .where('org_id', '=', orgId)
        .where('id', '=', notification_id)
        .forUpdate()
        .executeTakeFirst();
      if (notice === undefined) throw refuse.notFound('notice');
      ctx.inScope(notice.product_id);
      if (!isOpenNotice(notice)) throw refuse.state(notice.state, 'Nothing nudges for it any more.');
      if (notice.urgency === 'fyi') {
        throw refuse.state('for information', 'It asks for nothing, so there is nothing to leave.');
      }
      const not = await mayNotAct(ctx, reader, notice);
      if (not !== null) throw refuse.role(not.needs, not.text);
      const about = { kind: 'notification', id: notice.id };
      const isLeft = notice.state === 'snoozed';

      if (until === null) {
        if (!isLeft || notice.snoozed_until === null) {
          throw refuse.state('not left until a date', 'There is nothing to end. Give a date to leave it.');
        }
        if (notice.snoozed_until <= now) {
          ctx.unchanged();
          return showOne(ctx, reader, notice.id);
        }
        // The job that nudges on the date does the same work now, with the times of the event's rule.
        await trx
          .updateTable('notifications')
          .set({ snoozed_until: now })
          .where('org_id', '=', orgId)
          .where('id', '=', notice.id)
          .execute();
        await ctx.enqueue({
          kind: 'notify.nudge',
          payload: { notification_id: notice.id },
          key: `notify.nudge:${notice.id}`,
        });
        ctx.record({ ...about, product_id: notice.product_id });
        ctx.audit({ details: { ended: true } });
        return showOne(ctx, reader, notice.id);
      }

      const at = leaveUntil(now, until, reader);
      if (isLeft && notice.snoozed_until?.getTime() === at.getTime()) {
        ctx.unchanged();
        return showOne(ctx, reader, notice.id);
      }
      const params = { snoozed_by: who.membership_id, snoozed_until: at.toISOString() };
      if (isLeft) {
        // Another date is no change of the state, so the machine has no row for it.
        await trx
          .updateTable('notifications')
          .set({
            snoozed_until: at,
            snoozed_by: who.membership_id,
            snoozed_via_login_id: who.login_id,
          })
          .where('org_id', '=', orgId)
          .where('id', '=', notice.id)
          .execute();
        await ctx.emit({
          name: 'notice.snoozed',
          record: about,
          product_id: notice.product_id,
          state_before: 'snoozed',
          state_after: 'snoozed',
          params,
        });
      } else {
        await ctx.transition({
          table: 'notifications',
          id: notice.id,
          to: 'snoozed',
          set: { snoozed_until: at },
          params,
        });
      }
      ctx.audit({ details: { until: at.toISOString() } });
      return showOne(ctx, reader, notice.id);
    },
  },
});
