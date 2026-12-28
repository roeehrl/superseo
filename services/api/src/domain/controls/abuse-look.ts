/**
 * What asks the platform to look at an organization's sending: a level that a mailbox passed, and two mailboxes that
 * are stopped at level 3 at once. Counts, and never a message. Chapter 23 section 18, chapter 27 section 18.
 *
 * `machines/after.ts` calls `lookAtMailbox` with each change, so it holds whichever handler or job stopped the mailbox.
 */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { asksForAbuseLook } from '@superseo/guardrails/sending';
import { sql } from 'kysely';
import { firstDay, type HealthRow, type Line, linesOf, longestLine } from './health.ts';
import { readSendingLevels, type SendingLevels } from './levels.ts';

type Numbers = Readonly<Record<string, number>>;
type FlagKind = 'bounces' | 'complaints' | 'outbound_volume' | 'mailboxes_paused';

/** The states in which a mailbox stands at level 3: nothing leaves until a person or a check ends it. */
const stoppedStates = ['paused_itself', 'checks_failing', 'reconnect_needed'];
const isStopped = (state: string): boolean => stoppedStates.includes(state);

const linesFor: Readonly<Record<'bounces' | 'complaints', readonly Line['key'][]>> = {
  bounces: ['hard_bounces_day', 'hard_bounces_days', 'hard_bounce_rate', 'policy_blocks_day'],
  complaints: ['complaints_days', 'google_spam_rate'],
};

const raise = (trx: Trx, kind: FlagKind, mailboxId: string | null, counts: Numbers, passed: Numbers) =>
  sql`select app.raise_abuse_flag(${kind}, ${mailboxId}::uuid, ${JSON.stringify(counts)}::jsonb,
    ${JSON.stringify(passed)}::jsonb)`.execute(trx);

/** The numbers of one mailbox in the days that the levels look at, and which day it is there. */
async function healthOf({ trx, orgId, clock }: PortCall<Trx>, mailboxId: string, levels: SendingLevels) {
  const { rows: days } = await sql<{ today: string }>`
    select to_char(${clock.now()}::timestamptz at time zone time_zone, 'YYYY-MM-DD') as today
    from organizations where id = ${orgId}`.execute(trx);
  const today = days[0]?.today ?? clock.now().toISOString().slice(0, 10);
  const { rows } = await sql<HealthRow>`
    select org_id, mailbox_id, to_char(day, 'YYYY-MM-DD') as day, sent, hard_bounces, soft_bounces, policy_blocks,
      complaints, unsubscribes, self_pauses, google_spam_rate::text as google_spam_rate
    from mail_health where org_id = ${orgId} and mailbox_id = ${mailboxId}
      and day between ${firstDay(today, longestLine(levels))}::date and ${today}::date`.execute(trx);
  return { rows, today };
}

/** `signal` is what stopped it, as `mailbox.paused_itself` tells it. A check that fails has none. */
async function askForLook(
  call: PortCall<Trx>,
  mailbox: { readonly id: string; readonly cap_today: number },
  signal: string | null,
): Promise<void> {
  const { trx, orgId } = call;
  if (signal !== null) {
    const levels = await readSendingLevels({ trx });
    const { rows, today } = await healthOf(call, mailbox.id, levels);
    if (signal === 'provider_limit') {
      const sent_today = rows.find(({ day }) => day === today)?.sent ?? 0;
      await raise(trx, 'outbound_volume', mailbox.id, { sent_today }, { cap_today: mailbox.cap_today });
    }
    const lines = linesOf(rows, today, levels).filter(({ state }) => state === 'passed');
    for (const kind of ['bounces', 'complaints'] as const) {
      const passed = lines.filter(({ key }) => linesFor[kind].includes(key));
      if (passed.length === 0) continue;
      await raise(
        trx,
        kind,
        mailbox.id,
        Object.fromEntries(passed.map(({ key, value }) => [key, value ?? 0])),
        Object.fromEntries(passed.map(({ key, pauses_at }) => [key, pauses_at])),
      );
    }
  }
  // One that never sent has nothing that could harm a reader: its checks fail while it is being set up.
  const { rows } = await sql<{ state: string }>`
    select state from mailboxes where org_id = ${orgId} and state <> 'removed'
      and (state = 'paused_itself' or ramp_started_at is not null)`.execute(trx);
  const mailboxes = rows.map(({ state }) => ({ level: isStopped(state) ? (3 as const) : (0 as const) }));
  if (!asksForAbuseLook(mailboxes)) return;
  const stopped = mailboxes.filter(({ level }) => level === 3).length;
  await raise(
    trx,
    'mailboxes_paused',
    null,
    { mailboxes_stopped: stopped, mailboxes: mailboxes.length },
    {
      mailboxes_stopped: 2,
    },
  );
}

/** Asks for the look when this change stopped a mailbox. `row` is the mailbox after it. */
export async function lookAtMailbox(
  call: PortCall<Trx>,
  change: {
    readonly table: string;
    readonly from: string;
    readonly to: string;
    readonly row: Readonly<Record<string, unknown>>;
    readonly params?: Readonly<Record<string, unknown>> | undefined;
  },
): Promise<void> {
  const { table, from, to, row, params } = change;
  if (table !== 'mailboxes' || from === to || !isStopped(to)) return;
  const signal = typeof params?.signal === 'string' ? params.signal : null;
  await askForLook(call, { id: String(row.id), cap_today: Number(row.cap_today) }, signal);
}
