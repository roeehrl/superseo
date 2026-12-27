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
import { askAboutPause } from './pause-task.ts';

export interface SpamDay {
  /** Google's own day, never converted. */
  readonly day: string;
  /** A share of 1. */
  readonly spam_rate: number;
}

/** Writes the figures that were not there or that Google changed. */
export async function writeSpamRates(
  ctx: WriteContext,
  mailboxId: string,
  days: readonly SpamDay[],
): Promise<void> {
  const mailbox = await ctx.trx
    .selectFrom('mailboxes as m')
    .innerJoin('organizations as o', 'o.id', 'm.org_id')
    .select(['m.cap_today', 'o.time_zone'])
    .where('m.org_id', '=', ctx.orgId)
    .where('m.id', '=', mailboxId)
    .executeTakeFirstOrThrow();
  const today = wallClock(ctx.now, mailbox.time_zone).day;
  for (const one of days) {
    // What the cap was on a day that is over is known to nobody by now.
    const cap = one.day === today ? mailbox.cap_today : null;
    await sql`
      insert into mail_health (org_id, mailbox_id, day, google_spam_rate, cap)
      values (${ctx.orgId}, ${mailboxId}, ${one.day}, ${one.spam_rate}, ${cap})
      on conflict (org_id, mailbox_id, day) do update set google_spam_rate = excluded.google_spam_rate,
        cap = coalesce(mail_health.cap, excluded.cap)
      where mail_health.google_spam_rate is distinct from excluded.google_spam_rate`.execute(ctx.trx);
  }
}

/** Older figures say little of what leaves now, and Google reports a day within a few. */
const judgedDays = 14;

/** The figures at the level of a pause that nobody has looked at, the highest first. */
async function unseen(ctx: WriteContext, mailboxId: string, pausePercent: number, lookedAt: Date | null) {
  const since = new Date(ctx.now.getTime() - judgedDays * 86_400_000);
  const { rows } = await sql<{ day: string; rate: number }>`
    select to_char(h.day, 'YYYY-MM-DD') as day, h.google_spam_rate::float8 as rate from mail_health h
    where h.org_id = ${ctx.orgId} and h.mailbox_id = ${mailboxId} and h.day >= ${since}::timestamptz::date
      and h.google_spam_rate * 100 >= ${pausePercent}
      and (${lookedAt}::timestamptz is null or h.updated_at > ${lookedAt})
      and not exists (select from events v where v.org_id = h.org_id and v.record_id = h.mailbox_id
        and v.name = 'mailbox.paused_itself' and v.at >= ${since}
        and v.params -> 'spam_days' ? to_char(h.day, 'YYYY-MM-DD'))
    order by h.google_spam_rate desc, h.day desc`.execute(ctx.trx);
  return rows;
}

/**
 * Pauses the mailbox for every figure at that level which was not judged yet: one of an older day than the newest, and
 * one that came while the mailbox did not send. The event of the pause names the days, and a pause that a person ended
 * has shown them what stood there then, so nobody is stopped twice by what they already looked at. The daily reading
 * calls it, and each `mail.sync`, which finds a mailbox that sends again within minutes.
 *
 * The warning needs no act: whoever reads the health of the mailbox works it out of the same row.
 */
export async function judgeSpamRate(ctx: WriteContext, mailboxId: string): Promise<boolean> {
  const row = await ctx.trx
    .selectFrom('mailboxes')
    .select(['id', 'state', 'cap_today', 'pause_history'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', mailboxId)
    .where('state', 'in', ['ramping', 'sending'])
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return false;
  const levels = await readSendingLevels(ctx);
  const pauses = pausesOf(row.pause_history);
  const lookedAt = pauses.findLast(({ signal, resumed_at }) => signal !== null && resumed_at !== null);
  const days = await unseen(
    ctx,
    row.id,
    levels.google_spam_rate_percent.pause,
    lookedAt?.resumed_at == null ? null : new Date(lookedAt.resumed_at),
  );
  const [worst] = days;
  if (worst === undefined) return false;
  const { causes } = mailboxLevel({
    now: ctx.now,
    today: worst.day,
    arrived: null,
    health: [
      {
        day: worst.day,
        sent: 0,
        hard_bounces: 0,
        policy_blocks: 0,
        complaints: 0,
        // The levels are in percent, and the row holds a share.
        google_spam_rate: Number((worst.rate * 100).toFixed(4)),
      },
    ],
    failing_checks: [],
    has_access: true,
    provider_limit_at: (() => {
      const hit = pauses.findLast(({ signal }) => signal === 'provider_limit');
      return hit === undefined ? null : new Date(hit.at);
    })(),
    last_synced_at: ctx.now,
    counts: { ...levels, source: '23 §18' },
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
    set: { state_reason: cause.words, pause_history: json([...pauses, pause]) },
    event: 'mailbox.paused_itself',
    params: { signal: 'google_spam_rate', spam_days: days.map(({ day }) => day) },
  });
  await ctx.trip('mail_health', { kind: 'mailbox', id: row.id });
  await askAboutPause(ctx, row.id);
  return true;
}
