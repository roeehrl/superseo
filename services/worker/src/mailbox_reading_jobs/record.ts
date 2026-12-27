/**
 * One mail of a thread that the platform started, written down with everything that follows from it by rule. Chapter
 * 14 sections 4.1, 6.3, 8 and 17, chapter 21 section 11.
 *
 * The person is stopped in the transaction that stores their mail, before anybody asks what they want. A mail that
 * is stored already changes nothing.
 */
import { createHash } from 'node:crypto';
import { judgeMailbox } from '@superseo/api/domain/leads/health';
import {
  addPeople,
  dropDraft,
  findThread,
  type MessageRow,
  openRequests,
  sortReply,
  type ThreadRow,
  withdrawAnswer,
  writeLine,
} from '@superseo/api/leads';
import { openStates, stopPeople } from '@superseo/api/outreach';
import { deskOf } from '@superseo/api/release';
import { json } from '@superseo/db';
import { wallClock } from '@superseo/guardrails/sending';
import { sql } from 'kysely';
import type { WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import { contextFor } from '../operation-context.ts';
import { storeMailText } from '../sending/index.ts';
import type { IncomingMail } from './mail.ts';
import { askSorter } from './sorting.ts';
import { stopForReply } from './stop.ts';
import { isLongOptOut, type Verdict, verdictOf } from './verdict.ts';

export type Recorded =
  /** It was stored by an earlier run, or by the job that sent it. */
  | 'known'
  /** It is one of ours, and the job that sends it writes it down. */
  | 'ours'
  /** The member answered straight from Gmail. */
  | 'by_hand'
  /** Its kind is told by rule, and what follows from it is done. */
  | 'by_rule'
  /** Somebody wrote it. They are stopped, and the Sorter reads it. */
  | 'reply';

/** The same mail in the same thread has the same file, so that a second run stores no second one. */
function fileIdOf(orgId: string, threadId: string, mailId: string): string {
  const hash = createHash('sha256').update(`mail ${orgId} ${threadId} ${mailId}`).digest();
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x80;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = hash.toString('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join(
    '-',
  );
}

/** For so long a send whose answer nobody heard may still be written down by the job that sent it. */
const mayBeOursMs = 24 * 3_600_000;

/**
 * Whether the platform sent it. The connector host keeps what Gmail answered to each send. One that is on its way
 * at this moment may be this mail: it is left alone, and the full check of the night looks again.
 */
async function isOurs(ctx: WriteContext, thread: ThreadRow, mail: IncomingMail): Promise<boolean> {
  const { rows } = await sql<{ ours: boolean }>`
    select exists (select from idempotency_keys k
      join mailboxes m on m.org_id = k.org_id and m.id = ${thread.mailbox_id}
      where k.org_id = ${ctx.orgId} and k.caller = 'connector:' || m.connection_id and k.operation = 'send'
        and (k.answer -> 'answer' ->> 'message_id' = ${mail.id}
          or (k.answer ->> 'state' = 'started'
            and k.created_at > ${new Date(ctx.now.getTime() - mayBeOursMs)}))) as ours`.execute(ctx.trx);
  return rows[0]?.ours === true;
}

/** The message as a row. Undefined: it is there already. */
async function insertMail(
  ctx: WriteContext,
  thread: ThreadRow,
  mail: IncomingMail,
): Promise<MessageRow | undefined> {
  const isReport = mail.report?.kind === 'delivery';
  const row = await ctx.trx
    .insertInto('mail_messages')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      thread_id: thread.id,
      gmail_message_id: mail.id,
      direction: mail.direction,
      // A provider that passes on a complaint is not the one who complained, and is never put on the list.
      from_address: mail.report?.kind === 'feedback' ? null : (mail.from?.address ?? null),
      headers: json({
        ...mail.headers,
        // The adapter read the report itself. This is how the rest of the platform tells one.
        ...(isReport ? { 'content-type': 'multipart/report; report-type=delivery-status' } : {}),
      }),
      body_file_id: fileIdOf(ctx.orgId, thread.id, mail.id),
      happened_at: mail.happened_at,
    })
    .onConflict((oc) => oc.constraint('mail_messages_gmail_key').doNothing())
    .returningAll()
    .executeTakeFirst();
  if (row === undefined) return undefined;
  await ctx.trx
    .updateTable('mail_threads')
    .set({ last_message_at: sql`greatest(last_message_at, ${mail.happened_at})` })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', thread.id)
    .execute();
  return row;
}

/** Gmail names the id of a mail of ours in its headers, sometimes only after the send was written down. */
async function completeHeaders(ctx: WriteContext, thread: ThreadRow, mail: IncomingMail): Promise<void> {
  const mailId = mail.headers['message-id'];
  if (mailId === undefined) return;
  await ctx.trx
    .updateTable('mail_messages')
    .set({ headers: sql`headers || ${json({ 'message-id': mailId })}` })
    .where('org_id', '=', ctx.orgId)
    .where('thread_id', '=', thread.id)
    .where('gmail_message_id', '=', mail.id)
    .where(sql<boolean>`not headers ? 'message-id'`)
    .execute();
}

/** The member answered straight from Gmail: 14 section 8.3, 21 section 11. */
async function answeredByHand(ctx: WriteContext, thread: ThreadRow, message: MessageRow): Promise<void> {
  const desk = deskOf(ctx);
  const at = message.happened_at;
  const isLeaving = (await openRequests(desk, thread)).some(({ is_leaving }) => is_leaving);
  if (!isLeaving) {
    // An answer that waits would be a second one.
    await withdrawAnswer(desk, thread, 'It was answered straight from Gmail');
    if (thread.draft_id !== null) await dropDraft(ctx, thread.draft_id);
  }
  const { state } = await ctx.trx
    .selectFrom('mail_threads')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', thread.id)
    .executeTakeFirstOrThrow();
  if (state === 'needs_answer' || state === 'needs_reading') {
    await ctx.transition({
      table: 'mail_threads',
      id: thread.id,
      from: [state],
      to: 'awaiting_reply',
      set: { answered_by_hand_at: at },
    });
  } else {
    await ctx.trx
      .updateTable('mail_threads')
      .set({ answered_by_hand_at: at })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', thread.id)
      .execute();
  }
  const places = await ctx.trx
    .selectFrom('sequence_enrollments')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('state', 'in', openStates)
    .where((eb) =>
      eb.or([eb('thread_id', '=', thread.id), eb('lead_person_id', '=', thread.lead_person_id ?? null)]),
    )
    .execute();
  await stopPeople(
    desk,
    places.map(({ id }) => id),
    'answered_by_hand',
    'The member wrote to them straight from Gmail',
  );
  if (thread.lead_person_id !== null) {
    await ctx.trx
      .updateTable('lead_people')
      .set({ last_written_at: sql`greatest(last_written_at, ${at})` })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', thread.lead_person_id)
      .execute();
  }
  await writeLine(desk, thread.lead_id, {
    kind: 'message_sent',
    happened_at: at,
    thread_id: thread.id,
    sequence_id: thread.sequence_id,
    details: { message_id: message.id, by_hand: true },
  });
}

const peopleOf = (ctx: WriteContext, leadId: string) =>
  ctx.trx
    .selectFrom('lead_people')
    .select('email')
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('removed_at', 'is', null)
    .where('email', 'is not', null)
    .execute();

/** An address that no person reads. */
const isNobody = (address: string): boolean => /^(?:no-?reply|do-?not-?reply|postmaster)@/i.test(address);

/** A colleague answered: they are written to the lead (14 section 17). Our own people are not. */
async function knowSender(ctx: WriteContext, thread: ThreadRow, mail: IncomingMail): Promise<void> {
  const address = mail.from?.address.toLowerCase();
  if (address === undefined || address === '' || isNobody(address)) return;
  const { domain, is_free_address } = await ctx.trx
    .selectFrom('mailboxes')
    .select(['domain', 'is_free_address'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', thread.mailbox_id)
    .executeTakeFirstOrThrow();
  if (!is_free_address && address.endsWith(`@${domain.toLowerCase()}`)) return;
  await addPeople(ctx, thread.lead_id, [
    { name: mail.from?.name?.trim() || '', email: address, wants_first: false },
  ]);
}

/** Someone wrote: 21 section 11. The kind is still open. */
async function takeReply(ctx: WriteContext, thread: ThreadRow, mail: IncomingMail): Promise<void> {
  const desk = deskOf(ctx);
  await stopForReply(ctx, thread);
  await knowSender(ctx, thread, mail);
  if (thread.state === 'answer_waiting') {
    const isLeaving = (await openRequests(desk, thread)).some(({ is_leaving }) => is_leaving);
    // What leaves at this moment cannot be stopped. Whoever writes it down looks at what came in since.
    if (!isLeaving) await withdrawAnswer(desk, thread, 'A new message arrived');
  } else if (thread.state === 'handled' || thread.state === 'closed') {
    await ctx.transition({
      table: 'mail_threads',
      id: thread.id,
      from: [thread.state],
      to: 'needs_reading',
      event: 'thread.reopened',
    });
  }
}

/** The day in the organization's own zone, which `mail_health` counts by. */
async function dayOf(ctx: WriteContext, at: Date): Promise<string> {
  const { time_zone } = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return wallClock(at, time_zone).day;
}

/** Stores the kind that code told, and does what follows from it at once. */
async function applyRule(
  ctx: WriteContext,
  about: { readonly row: ThreadRow; readonly product_id: string },
  message: MessageRow,
  verdict: Verdict,
): Promise<void> {
  const { stops_person, from_program: _from, ...sort } = verdict;
  await sortReply(ctx, about, { thread_id: about.row.id, message_id: message.id, confidence: 1, ...sort });
  await ctx.trx
    .updateTable('mail_messages')
    .set({ sorted_by: 'header_rule' })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', message.id)
    .where('sorted_run_id', 'is', null)
    .where('sorted_by', '=', 'model')
    .execute();
  if (stops_person === true) {
    const places = await ctx.trx
      .selectFrom('sequence_enrollments')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('lead_person_id', '=', about.row.lead_person_id)
      .where('state', 'in', openStates)
      .execute();
    await stopPeople(
      deskOf(ctx),
      places.map(({ id }) => id),
      'bounce',
      'The receiving server refused the mail for good',
    );
  }
  // A refusal that names spam is judged as the complaint that it is counted as. It is a policy block too, and the
  // first of those pauses the mailbox.
  if (sort.detail === 'policy_block' && sort.is_complaint === true) {
    const day = await dayOf(ctx, message.happened_at);
    await judgeMailbox(ctx, about.row.mailbox_id, 'policy_block', day);
  }
}

export interface InThread {
  readonly org_id: string;
  /** `mail_threads.id`. */
  readonly thread_id: string;
}

/** Writes one mail down, and starts the Sorter for what somebody wrote. */
export async function recordMessage(
  ctx: JobContext,
  { org_id, thread_id }: InThread,
  mail: IncomingMail,
): Promise<Recorded> {
  const isKnown = await ctx.inOrg(org_id, async (call) => {
    const context = contextFor(call, ctx);
    const { row } = await findThread(context, thread_id);
    const held = await call.trx
      .selectFrom('mail_messages')
      .select('id')
      .where('org_id', '=', org_id)
      .where('thread_id', '=', thread_id)
      .where('gmail_message_id', '=', mail.id)
      .executeTakeFirst();
    if (held !== undefined) {
      await completeHeaders(context, row, mail);
      return 'known';
    }
    return mail.direction === 'outbound' && (await isOurs(context, row, mail)) ? 'ours' : null;
  });
  if (isKnown !== null) return isKnown;
  await storeMailText(ctx, org_id, { id: fileIdOf(org_id, thread_id, mail.id), text: mail.text });

  const { recorded, message_id, product_id, asks } = await ctx.inOrg(org_id, async (call) => {
    const context = contextFor(call, ctx);
    const about = await findThread(context, thread_id, true);
    const none = { message_id: '', product_id: about.product_id, asks: false };
    const people = await peopleOf(context, about.row.lead_id);
    const theirs = new Set(people.map(({ email }) => String(email).toLowerCase()));
    const verdict = mail.direction === 'inbound' ? verdictOf(mail, theirs) : null;
    const message = await insertMail(context, about.row, mail);
    if (message === undefined) return { ...none, recorded: 'known' as const };
    if (mail.direction === 'outbound') {
      await answeredByHand(context, about.row, message);
      return { ...none, recorded: 'by_hand' as const };
    }
    const made = { message_id: message.id, product_id: about.product_id };
    if (verdict === null) {
      await takeReply(context, about.row, mail);
      return { ...made, recorded: 'reply' as const, asks: true };
    }
    await applyRule(context, about, message, verdict);
    return { ...made, recorded: 'by_rule' as const, asks: isLongOptOut(mail, verdict) };
  });
  if (asks) await askSorter(ctx, { org_id, thread_id, message_id, product_id });
  return recorded;
}
