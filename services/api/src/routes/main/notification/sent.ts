/** The platform's rules for notices, and what was sent by them. Chapter 28 section 8.4, chapter 18b section 3.6. */
import { mainRoleReaches } from '@superseo/api-contract/manifest/access';
import {
  type NoticeChannel,
  type NoticeEventName,
  noticeRules,
  urgencyTimings,
} from '@superseo/api-contract/manifest/notices';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/notification';
import type { Urgency } from '@superseo/api-contract/primitives';
import { mainPart } from '../../../declare.ts';
import {
  deliveryState,
  readReader,
  readRules,
  showNoticeDeliveries,
} from '../../../domain/connected_events/index.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

type Reaches = (typeof noticeRules)[number]['reaches'];

export default mainPart(contracts, {
  'notification.rule_list': {
    async run(ctx) {
      const cases = new Map<string, string | null>(noticeRules.map((rule) => [rule.event, rule.when]));
      return {
        urgencies: urgencyTimings.map((timing) => ({
          urgency: timing.key,
          chip: timing.chip,
          when: timing.when,
          sends: { in_app: timing.in_app, push: timing.push, email: timing.email },
          held_by_quiet_hours: timing.held_by_quiet_hours,
          can_be_left: timing.can_be_snoozed,
        })),
        rules: (await readRules(ctx)).map((rule) => ({
          event: rule.event as NoticeEventName,
          urgency: rule.urgency as Urgency,
          channels: rule.channels as NoticeChannel[],
          when: cases.get(rule.event) ?? null,
          nudges: {
            after_minutes: rule.nudge_after_minutes,
            every_minutes: rule.nudge_every_minutes,
            before_end_minutes: rule.nudge_before_end_minutes,
          },
          reaches: rule.reaches as Reaches,
          backup_person_after_minutes: rule.backup_after_minutes,
          owners_after_minutes: rule.owners_after_minutes,
        })),
      };
    },
  },

  'notification.delivery_list': {
    async run(ctx, input) {
      const { trx, orgId } = ctx;
      const { notification_id, product_id } = input;
      await mustBeThere(ctx, { notification_id, product_id });
      const reader = await readReader(ctx);
      const isAdmin = mainRoleReaches(reader.role, 'admin');
      if (input.membership_id !== undefined && input.membership_id !== reader.membership_id) {
        ctx.needRole('admin');
        const member = await trx
          .selectFrom('memberships')
          .select('id')
          .where('org_id', '=', orgId)
          .where('id', '=', input.membership_id)
          .executeTakeFirst();
        if (member === undefined) throw refuse.notFound('member');
      }
      const membershipId = input.membership_id ?? (isAdmin ? undefined : reader.membership_id);

      let query = trx
        .selectFrom('notification_deliveries as d')
        .innerJoin('notifications as n', (join) =>
          join.onRef('n.org_id', '=', 'd.org_id').onRef('n.id', '=', 'd.notification_id'),
        )
        .selectAll('d')
        .select(deliveryState('d').as('state'))
        .where('d.org_id', '=', orgId)
        .where(deliveryState('d'), 'in', input.states);
      if (membershipId !== undefined) query = query.where('d.membership_id', '=', membershipId);
      if (input.notification_id !== undefined)
        query = query.where('d.notification_id', '=', input.notification_id);
      if (input.product_id !== undefined) query = query.where('n.product_id', '=', input.product_id);
      if (input.urgencies !== undefined) query = query.where('n.urgency', 'in', input.urgencies);
      if (input.channels !== undefined) query = query.where('d.channel', 'in', input.channels);
      const rows = await query
        .where(isAfter('d.due_at', 'd.id', readCursor(input.cursor)))
        .orderBy('d.due_at', 'desc')
        .orderBy('d.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.due_at, row.id],
        (row) => row,
      );
      return { ...page, items: await showNoticeDeliveries(ctx, reader, page.items) };
    },
  },
});
