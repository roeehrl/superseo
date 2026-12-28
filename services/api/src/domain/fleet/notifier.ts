/**
 * How the notifier does: its oldest unsent notice, its sends by channel, and each stop that reached nobody.
 * Counts and kinds, never the text of a notice (18b section 5.1, 25 section 9.1).
 */
import { noticeChannels } from '@superseo/api-contract/manifest/notices';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { unreachedNoticeSchema } from '@superseo/api-contract/ops/admin/job';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { staffNames } from './names.ts';

/** `failed_reason` of a row that the notifier itself did not send, and that is no failure. */
const dropped = ['ended', 'snoozed', 'in_digest', 'moved', 'left'];

const inScope = ({ scopeOrgIds }: ReadContext, column: string): RawBuilder<boolean> =>
  scopeOrgIds === null
    ? sql<boolean>`true`
    : sql<boolean>`${sql.ref(column)} = any (${[...scopeOrgIds]}::uuid[])`;

type Unreached = Wire<z.output<typeof unreachedNoticeSchema>>;

async function readUnreached(ctx: ReadContext, only: string | null = null): Promise<Unreached[]> {
  // In-app does not count: a stop is there to call somebody. One that a person acted on or put off reached
  // them. The sends are kept for 90 days, and without them nothing can be said of an older notice.
  const { rows } = await sql<{
    id: string;
    org_id: string;
    org_name: string;
    event: string;
    created_at: Date;
    channels_failed: string[];
    note: string | null;
    acked_by: string | null;
    acked_at: Date | null;
  }>`
    select n.id, n.org_id, o.name as org_name, n.event, n.created_at, ack.note, ack.acked_by, ack.acked_at,
      array(select distinct d.channel from notification_deliveries d
        where d.org_id = n.org_id and d.notification_id = n.id and d.failed_reason is not null
          and d.failed_reason <> all (${dropped}::text[]) and d.channel in ('push', 'email')) as channels_failed
    from notifications n
    join organizations o on o.id = n.org_id
    left join job_acks ack on ack.notification_id = n.id
    where ${inScope(ctx, 'n.org_id')} and n.urgency = 'stop' and n.state not in ('acted', 'snoozed')
      and n.created_at > ${ctx.now}::timestamptz - interval '90 days'
      and (${only}::uuid is null or n.id = ${only}::uuid)
      and coalesce(n.closed_at, ${ctx.now}::timestamptz) >= n.created_at + interval '5 minutes'
      and (ack.id is null or ${only}::uuid is not null or ack.acked_at > ${ctx.now}::timestamptz - interval '7 days')
      and not exists (select from notification_deliveries d
        where d.org_id = n.org_id and d.notification_id = n.id and d.channel in ('push', 'email')
          and d.sent_at is not null and d.failed_reason is null)
    order by ack.id is not null, n.created_at desc, n.id desc limit 100`.execute(ctx.trx);
  const staff = await staffNames(
    ctx,
    rows.map(({ acked_by }) => acked_by),
  );
  return rows.map((row) => ({
    notification_id: row.id,
    org_id: row.org_id,
    org_name: row.org_name,
    event: row.event,
    at: row.created_at,
    channels_failed: noticeChannels.filter((channel) => row.channels_failed.includes(channel)),
    looked_at:
      row.acked_at === null
        ? null
        : { by: staff.get(row.acked_by ?? '') ?? null, at: row.acked_at, note: row.note ?? '' },
  }));
}

/** One stop that reached nobody, whether or not somebody looked at it before. */
export async function findUnreached(ctx: ReadContext, id: string): Promise<Unreached> {
  const [notice] = await readUnreached(ctx, id);
  if (notice === undefined) throw refuse.notFound('stop that reached nobody');
  return notice;
}

/** Whether the notices land: chapter 25 section 9.1. The same numbers for each organization are its metrics. */
async function readNotices(ctx: ReadContext) {
  const day = sql`${ctx.now}::timestamptz - interval '24 hours'`;
  const { rows } = await sql<{
    urgency: 'stop' | 'needs_you' | 'fyi';
    sent: number;
    to_backup: number;
    to_owners: number;
    open: number;
    oldest_at: Date | null;
    snoozed: number;
  }>`
    select n.urgency,
      count(*) filter (where n.created_at > ${day})::integer as sent,
      count(*) filter (where n.told_backup_at > ${day})::integer as to_backup,
      count(*) filter (where n.told_owners_at > ${day})::integer as to_owners,
      count(*) filter (where n.state in ('sent', 'nudged', 'escalated'))::integer as open,
      min(n.created_at) filter (where n.state in ('sent', 'nudged', 'escalated')) as oldest_at,
      count(*) filter (where n.state = 'snoozed')::integer as snoozed
    from notifications n where ${inScope(ctx, 'n.org_id')} group by n.urgency`.execute(ctx.trx);
  // One nudge is several rows: one for each person and channel. The one in the app has the time of the step
  // itself, and quiet hours may move the others. A person may have turned the app off, so without it it is one.
  const nudges = await sql<{ count: number }>`
    select coalesce(sum(greatest(1, one.times)), 0)::integer as count from (
      select count(distinct d.due_at) filter (where d.channel = 'in_app') as times
      from notification_deliveries d
      where ${inScope(ctx, 'd.org_id')} and d.step = 'nudge' and d.due_at > ${day} and d.due_at <= ${ctx.now}
      group by d.org_id, d.notification_id) one`.execute(ctx.trx);
  const of = (urgency: (typeof rows)[number]['urgency']) => rows.find((row) => row.urgency === urgency);
  const sum = (key: 'to_backup' | 'to_owners' | 'snoozed') =>
    rows.reduce((total, row) => total + row[key], 0);
  return {
    sent: { stop: of('stop')?.sent ?? 0, needs_you: of('needs_you')?.sent ?? 0, fyi: of('fyi')?.sent ?? 0 },
    nudged: nudges.rows[0]?.count ?? 0,
    to_backup: sum('to_backup'),
    to_owners: sum('to_owners'),
    not_acted: (['stop', 'needs_you'] as const).map((urgency) => ({
      urgency,
      open: of(urgency)?.open ?? 0,
      oldest_at: of(urgency)?.oldest_at ?? null,
    })),
    snoozed: sum('snoozed'),
  };
}

export async function readNotifier(ctx: ReadContext) {
  const unsent = await sql<{ since: Date | null }>`
    select min(d.due_at) as since from notification_deliveries d
    where ${inScope(ctx, 'd.org_id')} and d.sent_at is null and d.failed_reason is null
      and d.due_at <= ${ctx.now}`.execute(ctx.trx);
  const sends = await sql<{ channel: string; sent: number; failed: number }>`
    select d.channel,
      count(*) filter (where d.sent_at is not null and d.failed_reason is null)::integer as sent,
      count(*) filter (where d.failed_reason <> all (${dropped}::text[]))::integer as failed
    from notification_deliveries d
    where ${inScope(ctx, 'd.org_id')} and d.due_at <= ${ctx.now}
      and d.due_at > ${ctx.now}::timestamptz - interval '24 hours'
    group by d.channel`.execute(ctx.trx);
  return {
    oldest_unsent_since: unsent.rows[0]?.since ?? null,
    sends: noticeChannels.map((channel) => {
      const own = sends.rows.find((row) => row.channel === channel);
      return { channel, sent: own?.sent ?? 0, failed: own?.failed ?? 0 };
    }),
    notices: await readNotices(ctx),
    reached_nobody: await readUnreached(ctx),
  };
}
