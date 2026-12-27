/**
 * Google's own reported spam rate, written into `mail_health` and judged by the levels of chapter 14 section 4.4 and
 * chapter 23 section 18. A day without a figure stays empty: that is normal under a volume Google reports on, and it
 * is no zero.
 */

import { readSendingLevels } from '@superseo/api/domain/controls/levels';
import { deskOf, follow } from '@superseo/api/domain/release/desk';
import { holdPeople, pausesOf, storedPauseShape } from '@superseo/api/outreach';
import { json } from '@superseo/db';
import { mailboxLevel, wallClock } from '@superseo/guardrails/sending';
import { sql } from 'kysely';
import type { WriteContext } from '../api.ts';

export interface SpamDay {
  /** Google's own day, never converted. */
  readonly day: string;
  /** A share of 1. */
  readonly spam_rate: number;
}

/** Writes the figures, and answers those that were not there or that Google changed, the oldest first. */
export async function writeSpamRates(
  ctx: WriteContext,
  mailboxId: string,
  days: readonly SpamDay[],
): Promise<SpamDay[]> {
  const mailbox = await ctx.trx
    .selectFrom('mailboxes as m')
    .innerJoin('organizations as o', 'o.id', 'm.org_id')
    .select(['m.cap_today', 'o.time_zone'])
    .where('m.org_id', '=', ctx.orgId)
    .where('m.id', '=', mailboxId)
    .executeTakeFirstOrThrow();
  const today = wallClock(ctx.now, mailbox.time_zone).day;
  const written: SpamDay[] = [];
  for (const one of [...days].sort((a, b) => a.day.localeCompare(b.day))) {
    // What the cap was on a day that is over is known to nobody by now.
    const cap = one.day === today ? mailbox.cap_today : null;
    const { rows } = await sql`
      insert into mail_health (org_id, mailbox_id, day, google_spam_rate, cap)
      values (${ctx.orgId}, ${mailboxId}, ${one.day}, ${one.spam_rate}, ${cap})
      on conflict (org_id, mailbox_id, day) do update set google_spam_rate = excluded.google_spam_rate,
        cap = coalesce(mail_health.cap, excluded.cap)
      where mail_health.google_spam_rate is distinct from excluded.google_spam_rate
      returning id`.execute(ctx.trx);
    if (rows.length > 0) written.push(one);
  }
  return written;
}

/**
 * Pauses the mailbox when the newest figure that just came is at the level of the pause. A figure is judged when it
 * comes and never again, so that a mailbox a person started once more is not paused by what they already looked at.
 * The warning needs no act: whoever reads the health of the mailbox works it out of the same row.
 */
export async function judgeSpamRate(
  ctx: WriteContext,
  mailboxId: string,
  arrived: readonly SpamDay[],
): Promise<boolean> {
  const newest = arrived.at(-1);
  if (newest === undefined) return false;
  const row = await ctx.trx
    .selectFrom('mailboxes')
    .select(['id', 'state', 'cap_today', 'pause_history'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', mailboxId)
    .where('state', 'in', ['ramping', 'sending'])
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return false;
  const { causes } = mailboxLevel({
    now: ctx.now,
    today: newest.day,
    arrived: null,
    health: [
      {
        day: newest.day,
        sent: 0,
        hard_bounces: 0,
        policy_blocks: 0,
        complaints: 0,
        // The levels are in percent, and the row holds a share.
        google_spam_rate: Number((newest.spam_rate * 100).toFixed(4)),
      },
    ],
    failing_checks: [],
    has_access: true,
    provider_limit_at: null,
    last_synced_at: ctx.now,
    counts: { ...(await readSendingLevels(ctx)), source: '23 §18' },
  });
  const cause = causes.find(({ signal, level }) => signal === 'google_spam_rate' && level === 3);
  if (cause === undefined) return false;

  const desk = deskOf(ctx);
  const people_held = await holdPeople(desk, row.id, 'mailbox_stopped');
  const pause = storedPauseShape.parse({
    at: ctx.now.toISOString(),
    signal: 'google_spam_rate',
    why: cause.words,
    people_held,
    cap_before: row.cap_today,
  });
  await follow(desk, 'mailboxes', row.id, {
    from: ['ramping', 'sending'],
    to: 'paused_itself',
    set: { state_reason: cause.words, pause_history: json([...pausesOf(row.pause_history), pause]) },
    event: 'mailbox.paused_itself',
    params: { signal: 'google_spam_rate' },
  });
  await ctx.trip('mail_health', { kind: 'mailbox', id: row.id });
  return true;
}
