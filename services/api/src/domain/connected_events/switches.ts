/**
 * One person's switches: each event against each channel. Chapter 05 section 6.5, chapter 27 section 2.
 * A missing row of `notification_prefs` means the channels of the event's rule.
 */

import {
  type NoticeEventName,
  noticeRules,
  switchableChannels,
  urgencyTiming,
} from '@superseo/api-contract/manifest/notices';
import type { Urgency } from '@superseo/api-contract/primitives';
import type { NotificationRules } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { reachedRow } from './reach.ts';
import type { NoticeReader } from './reader.ts';

export type NoticeRuleRow = Selectable<NotificationRules>;
export type SwitchableChannel = (typeof switchableChannels)[number];

const order = new Map<string, number>(noticeRules.map((rule, index) => [rule.event, index]));

/** The rules in the order of the manifest: `stop`, `needs_you`, `fyi`. */
export async function readRules(ctx: ReadContext): Promise<NoticeRuleRow[]> {
  const rows = await ctx.trx.selectFrom('notification_rules').selectAll().execute();
  return rows
    .filter((row) => order.has(row.event))
    .sort((a, b) => (order.get(a.event) ?? 0) - (order.get(b.event) ?? 0));
}

/** The digest is an email, so the switch of the email holds for both. */
export const carries = (rule: Pick<NoticeRuleRow, 'channels'>, channel: SwitchableChannel): boolean =>
  rule.channels.includes(channel) || (channel === 'email' && rule.channels.includes('digest'));

const locks = {
  never: 'A notice of this kind is never sent on this channel.',
  last: 'This is the last way by which a stop reaches you. It cannot be switched off.',
} as const;

function switchesOf(
  rule: NoticeRuleRow,
  own: ReadonlyMap<string, boolean>,
  pushDevices: number,
): Record<SwitchableChannel, ReturnType<typeof one>> {
  const isOn = (channel: SwitchableChannel) =>
    carries(rule, channel) && (own.get(`${rule.event} ${channel}`) ?? true);
  // A push that reaches no device is no way to the person.
  const reaches = (channel: SwitchableChannel) => isOn(channel) && (channel !== 'push' || pushDevices > 0);
  const timing = urgencyTiming(rule.urgency as Urgency);
  function one(channel: SwitchableChannel) {
    const can = carries(rule, channel);
    const isLast =
      rule.urgency === 'stop' &&
      isOn(channel) &&
      !switchableChannels.some((other) => other !== channel && reaches(other));
    return {
      is_on: isOn(channel),
      by_default: can,
      sends: can ? timing[channel] : ('never' as const),
      is_locked: !can || isLast,
      why_locked: can ? (isLast ? locks.last : null) : locks.never,
    };
  }
  return { push: one('push'), email: one('email'), in_app: one('in_app') };
}

/** The devices of the person that take a push. */
async function countPushDevices(ctx: ReadContext, identityId: string): Promise<number> {
  const { count } = await ctx.trx
    .selectFrom('devices')
    .select(sql<number>`count(*)::integer`.as('count'))
    .where('identity_id', '=', identityId)
    .where('push_on', '=', true)
    .executeTakeFirstOrThrow();
  return count;
}

export async function showSwitches(ctx: ReadContext, reader: NoticeReader) {
  const { trx, orgId } = ctx;
  const rules = await readRules(ctx);
  const own = new Map(
    (
      await trx
        .selectFrom('notification_prefs')
        .select(['event', 'channel', 'is_on'])
        .where('org_id', '=', orgId)
        .where('membership_id', '=', reader.membership_id)
        .execute()
    ).map((row) => [`${row.event} ${row.channel}`, row.is_on] as const),
  );
  const weekAgo = new Date(ctx.now.getTime() - 7 * 86_400_000);
  const sent = await trx
    .selectFrom('notification_deliveries as d')
    .innerJoin('notifications as n', (join) =>
      join.onRef('n.org_id', '=', 'd.org_id').onRef('n.id', '=', 'd.notification_id'),
    )
    .select('n.event')
    .select(sql<Date>`max(d.sent_at)`.as('last_sent_at'))
    .select(
      sql<number>`(count(distinct n.id) filter (where d.sent_at > ${weekAgo}::timestamptz))::integer`.as(
        'last_7_days',
      ),
    )
    .where('d.org_id', '=', orgId)
    .where(reachedRow('d', reader.membership_id))
    .groupBy('n.event')
    .execute();
  const pushDevices = await countPushDevices(ctx, reader.identity_id);
  return {
    switches: rules.map((rule) => {
      const last = sent.find(({ event }) => event === rule.event);
      return {
        event: rule.event as NoticeEventName,
        urgency: rule.urgency as Urgency,
        channels: switchesOf(rule, own, pushDevices),
        last_sent_at: last?.last_sent_at ?? null,
        last_7_days: last?.last_7_days ?? 0,
      };
    }),
    push_devices: pushDevices,
  };
}
