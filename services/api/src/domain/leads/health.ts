/** What a reply does to the health of the mailbox and of the sequence: chapter 14 section 4.4, 23 section 18. */
import { json } from '@superseo/db';
import { type MailSignal, mailboxLevel, sequenceLevel, wallClock } from '@superseo/guardrails/sending';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { firstDay } from '../controls/health.ts';
import { readSendingLevels } from '../controls/levels.ts';
import { holdPeople, pausesOf, storedPauseShape } from '../outreach/index.ts';
import { deskOf, follow } from '../release/desk.ts';
import type { MessageRow } from './threads.ts';

/** The counts of `mail_health` that a message from outside belongs to. */
const counts = [
  'hard_bounces',
  'soft_bounces',
  'policy_blocks',
  'complaints',
  'unsubscribes',
  'replies_from_people',
  'automatic_replies',
] as const;
type Count = (typeof counts)[number];

export interface Sorted {
  readonly reply_kind: string | null;
  readonly reply_detail: string | null;
  readonly is_complaint: boolean;
}

/** Where a message is counted. A reply that nobody could sort was still written by a person. */
export function countsOf({ reply_kind, reply_detail, is_complaint }: Sorted): ReadonlySet<Count> {
  if (reply_kind === 'out_of_office') return new Set<Count>(['automatic_replies']);
  if (reply_kind === 'bounce') {
    if (reply_detail === 'hard') return new Set<Count>(['hard_bounces']);
    return new Set<Count>([reply_detail === 'policy_block' ? 'policy_blocks' : 'soft_bounces']);
  }
  return new Set<Count>([
    'replies_from_people',
    ...(reply_kind === 'unsubscribe' ? (['unsubscribes'] as const) : []),
    ...(is_complaint ? (['complaints'] as const) : []),
  ]);
}

const dayIn = async (ctx: WriteContext, at: Date): Promise<string> => {
  const { time_zone } = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return wallClock(at, time_zone).day;
};

/**
 * Counts a message once, on the day it came. When its kind is corrected, what it was counted as before is taken
 * back. Answers the day.
 */
export async function countMessage(
  ctx: WriteContext,
  mailboxId: string,
  message: Pick<MessageRow, 'happened_at'>,
  before: Sorted | null,
  after: Sorted,
): Promise<string> {
  const day = await dayIn(ctx, message.happened_at);
  const was = before === null ? new Set<Count>() : countsOf(before);
  const is = countsOf(after);
  const changed = counts
    .map((key) => ({ key, by: Number(is.has(key)) - Number(was.has(key)) }))
    .filter(({ by }) => by !== 0);
  if (changed.length === 0) return day;
  const names = sql.join(changed.map(({ key }) => sql.ref(key)));
  const first = sql.join(changed.map(({ by }) => sql`${Math.max(by, 0)}`));
  const sets = sql.join(
    changed.map(
      ({ key, by }) => sql`${sql.ref(key)} = greatest(0, mail_health.${sql.ref(key)} + ${by}::int)`,
    ),
  );
  await sql`
    insert into mail_health (org_id, mailbox_id, day, ${names}) values (${ctx.orgId}, ${mailboxId}, ${day}, ${first})
    on conflict (org_id, mailbox_id, day) do update set ${sets}`.execute(ctx.trx);
  return day;
}

/** Everybody in one sequence who has a step left keeps their place and gets nothing. */
async function holdSequence(ctx: WriteContext, sequenceId: string): Promise<void> {
  const desk = deskOf(ctx);
  const { rows } = await sql<{ id: string }>`
    select e.id from sequence_enrollments e where e.org_id = ${ctx.orgId} and e.sequence_id = ${sequenceId}
      and e.state in ('scheduled', 'waiting') and e.step_sent < (select count(*) from sequence_steps t
        where t.org_id = e.org_id and t.sequence_id = e.sequence_id)
    order by e.id`.execute(ctx.trx);
  for (const { id } of rows) {
    await follow(desk, 'sequence_enrollments', id, {
      from: ['scheduled', 'waiting'],
      to: 'held',
      set: { held_reason: 'sequence_stopped_itself', held_until: null },
    });
  }
}

/** Pauses the sequence when this unsubscribe or this complaint is one too many. */
export async function judgeSequence(ctx: WriteContext, sequenceId: string): Promise<boolean> {
  const { rows } = await sql<{ complaints: number; unsubscribes: number }>`
    select
      (select count(distinct t.id)::int from mail_messages m
          join mail_threads t on t.org_id = m.org_id and t.id = m.thread_id
        where m.org_id = ${ctx.orgId} and t.sequence_id = ${sequenceId} and m.is_complaint) as complaints,
      (select count(distinct e.lead_person_id)::int from sequence_enrollments e
        where e.org_id = ${ctx.orgId} and e.sequence_id = ${sequenceId}
          and (e.stopped_reason = 'unsubscribe' or exists (select from mail_threads t
            join mail_messages m on m.org_id = t.org_id and m.thread_id = t.id
            where t.org_id = e.org_id and t.sequence_id = e.sequence_id
              and t.lead_person_id = e.lead_person_id and m.reply_kind = 'unsubscribe'))) as unsubscribes`.execute(
    ctx.trx,
  );
  const signals = rows[0] ?? { complaints: 0, unsubscribes: 0 };
  const { level, words } = sequenceLevel(signals, {
    ...(await readSendingLevels(ctx)),
    source: '23 §18',
  });
  if (level === 1) {
    const seq = await ctx.trx
      .selectFrom('sequences')
      .select(['mailbox_id', 'product_id'])
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', sequenceId)
      .executeTakeFirst();
    if (seq?.mailbox_id != null) {
      const dayStart = new Date(`${ctx.now.toISOString().slice(0, 10)}T00:00:00.000Z`);
      const already = await ctx.trx
        .selectFrom('events')
        .select('number')
        .where('org_id', '=', ctx.orgId)
        .where('name', '=', 'mailbox.health_warned')
        .where('record_kind', '=', 'mailbox')
        .where('record_id', '=', seq.mailbox_id)
        .where('at', '>=', dayStart)
        .executeTakeFirst();
      if (already === undefined) {
        await ctx.emit({
          name: 'mailbox.health_warned',
          record: { kind: 'mailbox', id: seq.mailbox_id },
          product_id: seq.product_id,
          params: { level: 1, reason: words },
        });
      }
    }
    return false;
  }
  if (level < 2) return false;
  const paused = await follow(deskOf(ctx), 'sequences', sequenceId, {
    from: ['running'],
    to: 'paused_itself',
    set: { state_reason: words },
    event: 'sequence.paused_itself',
    params: signals,
  });
  if (paused === null) return false;
  await holdSequence(ctx, sequenceId);
  return true;
}

/** The sends behind a pause, so that the person who looks at it sees which addresses they were. */
async function behind(ctx: WriteContext, mailboxId: string, signal: MailSignal, days: number, day: string) {
  const { time_zone } = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const isIt =
    signal === 'complaint'
      ? sql`m.is_complaint`
      : sql`m.reply_kind = 'bounce' and m.reply_detail = ${signal === 'hard_bounce' ? 'hard' : 'policy_block'}`;
  const { rows } = await sql<{ id: string }>`
    select distinct x.id from mail_messages m
      join mail_threads t on t.org_id = m.org_id and t.id = m.thread_id
      cross join lateral (select n.sequence_message_id as id from mail_messages n
        where n.org_id = m.org_id and n.thread_id = m.thread_id and n.sequence_message_id is not null
          and n.happened_at <= m.happened_at order by n.happened_at desc limit 1) x
    where m.org_id = ${ctx.orgId} and t.mailbox_id = ${mailboxId} and ${isIt}
      and (m.happened_at at time zone ${time_zone})::date between ${firstDay(day, days)}::date and ${day}::date`.execute(
    ctx.trx,
  );
  return rows.map(({ id }) => id);
}

/**
 * Pauses the mailbox when what just arrived passes a level, with everybody in it held, its sequences paused and
 * the standing approvals that send from it. Any other cause is judged where it is measured.
 */
export async function judgeMailbox(
  ctx: WriteContext,
  mailboxId: string,
  arrived: MailSignal,
  day: string,
): Promise<{ readonly paused: boolean; readonly standing: readonly string[] }> {
  const none = { paused: false, standing: [] };
  const row = await ctx.trx
    .selectFrom('mailboxes')
    .select(['id', 'state', 'cap_today', 'pause_history'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', mailboxId)
    .where('state', 'in', ['ramping', 'sending'])
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return none;
  const levels = await readSendingLevels(ctx);
  const window = Math.max(
    levels.hard_bounce.pause_in_days.days,
    levels.hard_bounce.rate_days,
    levels.complaint.mailbox_in_days.days,
  );
  const health = await ctx.trx
    .selectFrom('mail_health')
    .select([
      sql<string>`day::text`.as('day'),
      'sent',
      'hard_bounces',
      'policy_blocks',
      'complaints',
      sql<null>`null`.as('google_spam_rate'),
    ])
    .where('org_id', '=', ctx.orgId)
    .where('mailbox_id', '=', mailboxId)
    .where(sql<boolean>`day between ${firstDay(day, window)}::date and ${day}::date`)
    .execute();
  const limitPause = pausesOf(row.pause_history).findLast(({ signal }) => signal === 'provider_limit');
  const { causes } = mailboxLevel({
    now: ctx.now,
    today: day,
    arrived,
    health,
    failing_checks: [],
    has_access: true,
    provider_limit_at: limitPause === undefined ? null : new Date(limitPause.at),
    last_synced_at: ctx.now,
    counts: { ...levels, source: '23 §18' },
  });
  const cause = causes.find(({ signal, level }) => signal === arrived && level === 3);
  if (cause === undefined) {
    const warned = causes.find(({ signal, level }) => signal === arrived && level === 1);
    if (warned !== undefined) {
      const dayStart = new Date(`${day}T00:00:00.000Z`);
      const already = await ctx.trx
        .selectFrom('events')
        .select('number')
        .where('org_id', '=', ctx.orgId)
        .where('name', '=', 'mailbox.health_warned')
        .where('record_kind', '=', 'mailbox')
        .where('record_id', '=', row.id)
        .where('at', '>=', dayStart)
        .executeTakeFirst();
      if (already === undefined) {
        await ctx.emit({
          name: 'mailbox.health_warned',
          record: { kind: 'mailbox', id: row.id },
          params: { level: 1, reason: warned.words },
        });
      }
    }
    return none;
  }
  const desk = deskOf(ctx);
  const people_held = await holdPeople(desk, row.id, 'mailbox_stopped');
  const pause = storedPauseShape.parse({
    at: ctx.now.toISOString(),
    signal: arrived,
    why: cause.words,
    message_ids: await behind(ctx, row.id, arrived, window, day),
    people_held,
    cap_before: row.cap_today,
  });
  await follow(desk, 'mailboxes', row.id, {
    from: ['ramping', 'sending'],
    to: 'paused_itself',
    set: { state_reason: cause.words, pause_history: json([...pausesOf(row.pause_history), pause]) },
    event: 'mailbox.paused_itself',
    params: { signal: arrived },
  });
  return { paused: true, standing: await ctx.trip('mail_health', { kind: 'mailbox', id: row.id }) };
}
