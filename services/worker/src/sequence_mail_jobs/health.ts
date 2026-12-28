/** What a send does to the health of its mailbox. Chapter 14 sections 4.3 and 4.4, chapter 23 section 18. */
import { readSendingLevels } from '@superseo/api/domain/controls/levels';
import { deskOf, follow } from '@superseo/api/domain/release/desk';
import { holdPeople, pausesOf, storedPauseShape } from '@superseo/api/outreach';
import { isConnectorError } from '@superseo/connectors';
import { json } from '@superseo/db';
import { mailboxLevel, wallClock } from '@superseo/guardrails/sending';
import { sql } from 'kysely';
import type { WriteContext } from '../api.ts';

const working = ['ramping', 'sending'];

/** Gmail refused a mail as over the limit of its own for this account: the code that the adapter gives it. */
export const isSendingLimit = (error: unknown): boolean =>
  isConnectorError(error, 'invalid') && error.code === 'mail_sending_limit';

/**
 * Counts one mail that left, on the organization's day of the send. `day.planned` is how many the day held when it
 * was counted: what went and what still stands on it. The first mail of a mailbox starts its ramp.
 */
export async function countSent(ctx: WriteContext, mailboxId: string, sentAt: Date): Promise<void> {
  const { trx, orgId } = ctx;
  const mailbox = await trx
    .selectFrom('mailboxes as m')
    .innerJoin('organizations as o', 'o.id', 'm.org_id')
    .select(['m.cap_today', 'm.state', 'm.ramp_started_at', 'o.time_zone'])
    .where('m.org_id', '=', orgId)
    .where('m.id', '=', mailboxId)
    .executeTakeFirstOrThrow();
  const { day } = wallClock(sentAt, mailbox.time_zone);
  const { rows } = await sql<{ left: number }>`
    select count(*)::int as left from sequence_enrollments e
      join sequences s on s.org_id = e.org_id and s.id = e.sequence_id
      join sequence_messages x on x.org_id = e.org_id and x.enrollment_id = e.id and x.position = e.step_sent + 1
    where e.org_id = ${orgId} and s.mailbox_id = ${mailboxId} and s.state = 'running'
      and e.state in ('scheduled', 'waiting') and x.state in ('planned', 'retrying')
      and (e.next_send_at at time zone ${mailbox.time_zone})::date = ${day}::date`.execute(trx);
  const left = rows[0]?.left ?? 0;
  await sql`
    insert into mail_health (org_id, mailbox_id, day, sent, planned, cap)
    values (${orgId}, ${mailboxId}, ${day}, 1, ${1 + left}, ${mailbox.cap_today})
    on conflict (org_id, mailbox_id, day) do update set sent = mail_health.sent + 1,
      planned = greatest(mail_health.planned, mail_health.sent + 1 + ${left}::int),
      cap = coalesce(mail_health.cap, excluded.cap)`.execute(trx);
  if (mailbox.ramp_started_at !== null) return;
  await trx
    .updateTable('mailboxes')
    .set({ ramp_started_at: sentAt, ramp_week_started_at: sentAt })
    .where('org_id', '=', orgId)
    .where('id', '=', mailboxId)
    .execute();
}

/** Pauses the mailbox by itself, with everybody in it. One that is paused already keeps what it says. */
async function pauseItself(
  ctx: WriteContext,
  mailboxId: string,
  why: {
    readonly signal: string;
    readonly words: string;
    readonly not_before: Date | null;
    readonly message_ids: readonly string[];
  },
): Promise<void> {
  const row = await ctx.trx
    .selectFrom('mailboxes')
    .select(['id', 'cap_today', 'pause_history'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', mailboxId)
    .where('state', 'in', working)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return;
  const desk = deskOf(ctx);
  const people_held = await holdPeople(desk, row.id, 'mailbox_stopped');
  const pause = storedPauseShape.parse({
    at: ctx.now.toISOString(),
    signal: why.signal,
    why: why.words,
    message_ids: why.message_ids,
    people_held,
    cap_before: row.cap_today,
  });
  await follow(desk, 'mailboxes', row.id, {
    from: working,
    to: 'paused_itself',
    set: {
      state_reason: why.words,
      resume_not_before: why.not_before,
      pause_history: json([...pausesOf(row.pause_history), pause]),
    },
    event: 'mailbox.paused_itself',
    params: { signal: why.signal },
  });
  await ctx.trip('mail_health', { kind: 'mailbox', id: row.id });
}

/** Gmail took no more mail today. Nobody starts the mailbox again for a day. */
export async function pauseAtLimit(
  ctx: WriteContext,
  mailboxId: string,
  message_ids: readonly string[],
): Promise<void> {
  const { causes } = mailboxLevel({
    now: ctx.now,
    today: ctx.now.toISOString().slice(0, 10),
    arrived: null,
    health: [],
    failing_checks: [],
    has_access: true,
    provider_limit_at: ctx.now,
    last_synced_at: ctx.now,
    counts: { ...(await readSendingLevels(ctx)), source: '23 §18' },
  });
  const cause = causes.find(({ signal }) => signal === 'provider_limit');
  if (cause === undefined) return;
  const { signal, words, not_before = null } = cause;
  await pauseItself(ctx, mailboxId, { signal, words, not_before, message_ids });
}

/** Gmail refused the mail for a rule of the account or of its domain, which holds for the next one too. */
export const pauseAtPolicy = (
  ctx: WriteContext,
  mailboxId: string,
  words: string,
  message_ids: readonly string[],
): Promise<void> =>
  pauseItself(ctx, mailboxId, { signal: 'policy_block', words, not_before: null, message_ids });
