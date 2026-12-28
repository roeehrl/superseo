/**
 * When a mail of a sequence may leave: the hours of the reader, the cap of the mailbox, and the uneven gaps. Chapter 14
 * sections 4.3 and 6.3, chapter 23 section 17.
 */
import { createHash } from 'node:crypto';
import { stoppedAbove } from '@superseo/api/outreach';
import { planLimit } from '@superseo/db';
import { nextSendingTime, wallClock } from '@superseo/guardrails/sending';
import type { SendingHours } from '@superseo/guardrails/shapes';
import { sql } from 'kysely';
import { pauseOn, type WriteContext } from '../api.ts';

const minute = 60_000;
/** Several minutes between two mails of one mailbox, and never the same number. */
const gap = { least: 3 * minute, more: 5 * minute };
/** How far into the hours of a new day the first ones begin. */
const opening = 10 * minute;

/** From 0 up to 1, uneven, and the same for the same words, so that a second look at a mail plans it alike. */
export const unevenOf = (words: string): number =>
  createHash('sha256').update(words).digest().readUInt32BE(0) / 2 ** 32;

export interface Pace {
  readonly mailbox_id: string;
  readonly sequence_id: string | null;
  readonly enrollment_id: string;
  readonly position: number;
  readonly cap_today: number;
  /** New people a day of this sequence. Omitted for a single note outside any sequence. */
  readonly cap_per_day?: number;
  readonly zone: string;
  readonly org_zone: string;
  readonly hours: SendingHours;
}

/** The first moment of the next day in a zone. */
export function nextDay(at: Date, zone: string): Date {
  const { day, minutes } = wallClock(at, zone);
  let next = new Date(Math.floor(at.getTime() / minute) * minute + (24 * 60 - minutes) * minute);
  // The day on which a clock changes is an hour longer or shorter.
  while (wallClock(next, zone).day === day) next = new Date(next.getTime() + 30 * minute);
  while (wallClock(next, zone).minutes >= 30) next = new Date(next.getTime() - 30 * minute);
  return next;
}

/**
 * The running sequences of a mailbox that may send now. What the campaign or the product of another one holds takes
 * nothing of the cap from the rest: they go on meanwhile (chapter 14 section 17).
 */
async function sequencesThatSend(ctx: WriteContext, mailbox_id: string): Promise<string[]> {
  const rows = await ctx.trx
    .selectFrom('sequences')
    .select(['id', 'product_id', 'campaign_id'])
    .where('org_id', '=', ctx.orgId)
    .where('mailbox_id', '=', mailbox_id)
    .where('state', '=', 'running')
    .execute();
  const free: string[] = [];
  for (const { id, ...about } of rows) {
    if ((await stoppedAbove(ctx, about)) !== null) continue;
    const from = { ...about, mailbox_id, venue_id: null, account_id: null, route: 'api' as const };
    if ((await pauseOn(ctx.trx, ctx.orgId, ctx.hard, from)) === null) free.push(id);
  }
  return free;
}

/** Null: it may leave now. Else the time to which it moves, and why. Nothing that was missed is made up for. */
export async function waitsFor(
  ctx: WriteContext,
  pace: Pace,
): Promise<{ readonly at: Date; readonly because: string } | null> {
  const { trx, orgId, now } = ctx;
  const { mailbox_id, org_zone, zone, hours } = pace;
  const { day } = wallClock(now, org_zone);
  const uneven = unevenOf(`${pace.enrollment_id}:${pace.position}:${day}`);
  const opens = nextSendingTime(now, zone, hours);
  if (opens > now) {
    return { at: new Date(opens.getTime() + uneven * opening), because: 'It is outside the sending hours' };
  }
  const tomorrow = (because: string) => ({
    at: new Date(nextSendingTime(nextDay(now, org_zone), zone, hours).getTime() + uneven * opening),
    because,
  });
  // Count sequence steps and single notes sent from this mailbox today, excluding approved reply answers
  // (which have no `sequence_message_id` and follow an inbound message on the same thread) per 14 §4.3 & 23 §17.
  const { rows: sent } = await sql<{ at: Date; is_new_person: boolean; sequence_id: string | null }>`
    select m.happened_at as at, x.sequence_id, coalesce(x.position = 1 and not exists (select from mail_messages o
        where o.org_id = m.org_id and o.sequence_message_id = m.sequence_message_id
          and (o.happened_at, o.id) < (m.happened_at, m.id)), false) as is_new_person
      from mail_messages m
      join mail_threads t on t.org_id = m.org_id and t.id = m.thread_id
      left join sequence_messages x on x.org_id = m.org_id and x.id = m.sequence_message_id
    where m.org_id = ${orgId} and t.mailbox_id = ${mailbox_id} and m.direction = 'outbound'
      and m.happened_at > ${now}::timestamptz - interval '2 days'
      and (m.happened_at at time zone ${org_zone})::date = ${day}::date
      and not (
        m.sequence_message_id is null
        and exists (
          select 1 from mail_messages i
          where i.org_id = m.org_id and i.thread_id = m.thread_id
            and i.direction = 'inbound'
            and (i.happened_at, i.id) < (m.happened_at, m.id)
        )
      )`.execute(trx);
  const cap = Math.min(pace.cap_today, (await planLimit(trx, orgId, 'emails_a_day')) ?? Infinity);
  if (sent.length >= cap) return tomorrow('The mailbox sent what it may today');

  const least = gap.least + uneven * gap.more;
  if (pace.position === 1) {
    if (pace.sequence_id !== null && pace.cap_per_day !== undefined) {
      const news = sent.filter((one) => one.is_new_person && one.sequence_id === pace.sequence_id);
      if (news.length >= pace.cap_per_day) return tomorrow('The sequence wrote to its new people of today');
    }
    const { rows } = await sql<{ today: number; due: number }>`
      select count(*)::int as today,
        (count(*) filter (where e.state = 'scheduled' and e.next_send_at <= ${now}))::int as due
      from sequence_enrollments e
      where e.org_id = ${orgId} and e.sequence_id = any(${await sequencesThatSend(ctx, mailbox_id)}::uuid[])
        and e.state in ('scheduled', 'waiting') and e.step_sent > 0
        and (e.next_send_at at time zone ${org_zone})::date <= ${day}::date
        and exists (select from sequence_messages x where x.org_id = e.org_id and x.enrollment_id = e.id
          and x.state in ('planned', 'retrying'))`.execute(trx);
    const { today, due } = rows[0] ?? { today: 0, due: 0 };
    if (sent.length + today >= cap) return tomorrow('The follow-ups of today take what is left of the cap');
    if (due > 0) return { at: new Date(now.getTime() + least), because: 'A follow-up goes first' };
  }
  const last = Math.max(0, ...sent.map(({ at }) => at.getTime()));
  const free = new Date(last + least);
  return free > now ? { at: free, because: 'The mailbox sent another mail just before' } : null;
}
