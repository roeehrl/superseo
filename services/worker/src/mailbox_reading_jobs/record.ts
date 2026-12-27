/**
 * One mail of a thread that the platform started, written down with everything that follows from it by rule. Chapter
 * 14 sections 4.1, 6.3, 8 and 17, chapter 21 section 11.
 *
 * The person is stopped in the transaction that stores their mail, before anybody asks what they want. A mail that
 * is stored already changes nothing.
 */
import { createHash } from 'node:crypto';
import { countMessage, judgeMailbox } from '@superseo/api/domain/leads/health';
import { follow } from '@superseo/api/domain/release/desk';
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
import { raiseTask } from '@superseo/api/machines';
import { type EntrySource, openStates, putOnList, stopPeople } from '@superseo/api/outreach';
import { deskOf } from '@superseo/api/release';
import { RefusedError } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { wallClock } from '@superseo/guardrails/sending';
import { sql } from 'kysely';
import type { WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import { settleOutreachDelivered, settleOutreachReplied } from '../mechanism_checks.ts';
import { contextFor } from '../operation-context.ts';
import { storeMailText } from '../sending/index.ts';
import type { IncomingMail } from './mail.ts';
import { askAboutPause } from './pause-task.ts';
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

const wordsOf = (text: string): string => text.split(/\s+/).join(' ').trim();

/**
 * Whether the platform sent it. The connector host keeps what Gmail answered to each send. Of one whose answer is not
 * there yet the key names the step or the approval, and it is this mail only where that was for this thread and has
 * these words: any other mail in the thread was written by hand, however many sends are on their way.
 */
async function isOurs(ctx: WriteContext, thread: ThreadRow, mail: IncomingMail): Promise<boolean> {
  const { rows } = await sql<{ is_told: boolean; body: string | null }>`
    select coalesce(k.answer -> 'answer' ->> 'message_id' = ${mail.id}, false) as is_told,
      coalesce(
        (select x.body from sequence_messages x
          join sequence_enrollments e on e.org_id = x.org_id and e.id = x.enrollment_id
          where x.org_id = k.org_id and x.id::text = split_part(k.key, ':', 2)
            and (e.thread_id = ${thread.id} or e.lead_person_id = ${thread.lead_person_id})),
        (select a.payload ->> 'body' from approvals a
          where a.org_id = k.org_id and a.id::text = split_part(k.key, ':', 1)
            and a.payload ->> 'thread_id' = ${thread.id})) as body
    from idempotency_keys k join mailboxes m on m.org_id = k.org_id and m.id = ${thread.mailbox_id}
    where k.org_id = ${ctx.orgId} and k.caller = 'connector:' || m.connection_id and k.operation = 'send'
      and (k.answer -> 'answer' ->> 'message_id' = ${mail.id}
        or (k.answer ->> 'state' = 'started'
          and k.created_at > ${new Date(ctx.now.getTime() - mayBeOursMs)}))`.execute(ctx.trx);
  const words = wordsOf(mail.text);
  return rows.some(({ is_told, body }) => is_told || (body !== null && wordsOf(body) === words));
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
    // What leaves at this moment cannot be stopped. The new mail is stored and sorted all the same.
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

const placesOf = (ctx: WriteContext, thread: ThreadRow) =>
  ctx.trx
    .selectFrom('sequence_enrollments')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('lead_person_id', '=', thread.lead_person_id)
    .where('state', 'in', openStates)
    .execute();

async function stopPerson(ctx: WriteContext, thread: ThreadRow, detail: string): Promise<void> {
  const places = await placesOf(ctx, thread);
  await stopPeople(
    deskOf(ctx),
    places.map(({ id }) => id),
    'bounce',
    detail,
  );
}

/** What stands beside the kind of a message that a rule told. */
const ruled = (ctx: WriteContext, message: MessageRow, set: { sorted_by: 'header_rule' | null }) =>
  ctx.trx
    .updateTable('mail_messages')
    .set(set)
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', message.id)
    .where('sorted_run_id', 'is', null)
    .where((eb) => eb.or([eb('sorted_by', 'is', null), eb('sorted_by', '<>', 'person')]))
    .execute();

/** A report that settles nothing stands in the thread with its kind. No count, no line and no event is made of it. */
const keepNote = (ctx: WriteContext, message: MessageRow, { kind, detail, words }: Verdict) =>
  ctx.trx
    .updateTable('mail_messages')
    .set({
      reply_kind: kind,
      reply_detail: detail ?? null,
      sort_words: words ?? null,
      sort_confidence: 1,
      sorted_by: 'header_rule',
      sorted_at: ctx.now,
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', message.id)
    .execute();

/**
 * A refusal that names spam is a complaint as well as a policy block (14 section 4.4). The complaints of its day are
 * never fewer than the messages of that day that are marked as one, so counting it here twice changes nothing.
 */
async function countRefusalAsComplaint(ctx: WriteContext, mailboxId: string, at: Date): Promise<string> {
  const day = await dayOf(ctx, at);
  await sql`
    insert into mail_health (org_id, mailbox_id, day, complaints)
    select ${ctx.orgId}, ${mailboxId}, ${day}::date, count(*)::int from mail_messages m
      join mail_threads t on t.org_id = m.org_id and t.id = m.thread_id
      join organizations o on o.id = m.org_id
      where m.org_id = ${ctx.orgId} and t.mailbox_id = ${mailboxId} and m.is_complaint
        and (m.happened_at at time zone o.time_zone)::date = ${day}::date
    on conflict (org_id, mailbox_id, day) do update
      set complaints = greatest(mail_health.complaints, excluded.complaints)`.execute(ctx.trx);
  return day;
}

type About = { readonly row: ThreadRow; readonly product_id: string };

/** Stores the kind that code told, and does what follows from it at once. */
async function applyRule(
  ctx: WriteContext,
  about: About,
  message: MessageRow,
  verdict: Verdict,
): Promise<void> {
  const { stops_person, from_program: _from, is_note, names_somebody, ...sort } = verdict;
  if (is_note === true) {
    await keepNote(ctx, message, verdict);
    return;
  }
  const { thread_id, mailbox_id } = { thread_id: about.row.id, mailbox_id: about.row.mailbox_id };
  await sortReply(ctx, about, { thread_id, message_id: message.id, confidence: 1, ...sort });
  await ruled(ctx, message, { sorted_by: 'header_rule' });
  if (stops_person === true) {
    await stopPerson(ctx, about.row, 'The receiving server refused the mail for good');
  }
  if (sort.kind === 'bounce' && sort.detail === 'hard' && about.row.sequence_id !== null) {
    await settleOutreachDelivered(ctx, {
      sequence_id: about.row.sequence_id,
      delivered: false,
      message_id: message.id,
    });
  }
  // A refusal that names spam is judged as the complaint that it is counted as. It is a policy block too, and the
  // first of those pauses the mailbox.
  if (sort.detail === 'policy_block' && sort.is_complaint === true) {
    const day = await countRefusalAsComplaint(ctx, mailbox_id, message.happened_at);
    await judgeMailbox(ctx, mailbox_id, 'policy_block', day);
  }
  await askAboutPause(ctx, mailbox_id);
  if (names_somebody === true) {
    await raiseTask(ctx.port, {
      product_id: about.product_id,
      kind: 'outreach.unsorted',
      title: 'Add the person they named',
      reason: 'They left, and their automatic reply sends us to somebody whom no rule could read.',
      record: { kind: 'mail_thread', id: thread_id },
    });
  }
}

const plainAddress = /^[^\s@<>]+@[^\s@<>]+$/;

/**
 * What a mail stops, without anything that could be refused: nobody who asked for it, whose address is dead or who
 * answered gets another mail because the rest of the work could not be done.
 */
async function stopAtLeast(
  ctx: WriteContext,
  thread: ThreadRow,
  mail: IncomingMail,
  verdict: Verdict | null,
): Promise<void> {
  if (verdict?.is_note === true) return;
  const desk = deskOf(ctx);
  const list = async (address: string | null | undefined, source: EntrySource, reason: string) => {
    const value = address?.trim().toLowerCase() ?? '';
    if (plainAddress.test(value)) await putOnList(desk, { kind: 'address', value, source, reason });
  };
  const person = await ctx.trx
    .selectFrom('lead_people')
    .select(['id', 'email'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', thread.lead_person_id)
    .executeTakeFirst();
  if (verdict?.kind === 'bounce') {
    if (verdict.detail === 'hard') {
      await list(person?.email, 'hard_bounce', 'The address does not exist');
      await ctx.trx
        .updateTable('lead_people')
        .set({ email_check: 'bad' })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', person?.id ?? null)
        .execute();
    }
    if (verdict.detail === 'hard' || verdict.stops_person === true) {
      await stopPerson(ctx, thread, 'The receiving server refused the mail for good');
    }
    return;
  }
  if (verdict?.kind === 'out_of_office') {
    if (verdict.detail === 'left_or_new_address') {
      await list(person?.email, 'address_changed', 'They left, or have a new address');
    }
    return;
  }
  if (verdict?.kind === 'unsubscribe') {
    const source = verdict.is_complaint === true ? 'complaint' : 'reply';
    const reason = source === 'complaint' ? 'Complained in a reply' : 'Asked in a reply not to be written to';
    await list(person?.email, source, reason);
    if (!verdict.from_program) await list(mail.from?.address, source, reason);
  }
  await stopForReply(ctx, thread);
}

/** What the platform refuses to do with a mail is done without the part that it refuses, and a person reads it. */
async function applyRefused(ctx: WriteContext, about: About, message: MessageRow, verdict: Verdict) {
  const { kind, words, return_date, named_colleague } = verdict;
  const sorted = { thread_id: about.row.id, message_id: message.id, confidence: 1, words };
  if (kind !== 'bounce') {
    // Left to a person: they see what was asked for, and that it holds.
    const isAway = kind === 'out_of_office';
    await sortReply(
      ctx,
      about,
      isAway ? { ...sorted, kind, return_date, named_colleague } : { ...sorted, kind: null },
    );
    await ruled(ctx, message, { sorted_by: isAway ? 'header_rule' : null });
    return;
  }
  // Without its detail nothing is done to the address, which was done before. It is counted as what it is.
  await sortReply(ctx, about, { ...sorted, kind });
  await ruled(ctx, message, { sorted_by: 'header_rule' });
  if (verdict.detail === 'hard') {
    const was = { reply_kind: kind, reply_detail: null, is_complaint: false };
    const day = await countMessage(ctx, about.row.mailbox_id, message, was, { ...was, reply_detail: 'hard' });
    await judgeMailbox(ctx, about.row.mailbox_id, 'hard_bounce', day);
    await askAboutPause(ctx, about.row.mailbox_id);
  }
}

export interface InThread {
  readonly org_id: string;
  /** `mail_threads.id`. */
  readonly thread_id: string;
}

/** A mail that could not be written down. Whoever it stops is stopped, and the others can be read. */
export class NotRecordedError extends Error {
  override name = 'NotRecordedError';
  readonly mail_id: string;
  readonly happened_at: Date;
  constructor(mail: Pick<IncomingMail, 'id' | 'happened_at'>, cause: unknown) {
    super('A mail could not be written down', { cause });
    this.mail_id = mail.id;
    this.happened_at = mail.happened_at;
  }
}

/** Whoever wrote is stopped, and the thread waits for a person, although their mail is not stored. */
export async function askToRead(
  ctx: JobContext,
  { org_id, thread_id }: InThread,
  about?: { readonly mail: IncomingMail; readonly verdict: Verdict | null },
): Promise<void> {
  await ctx.inOrg(org_id, async (call) => {
    const context = contextFor(call, ctx);
    const { row } = await findThread(context, thread_id, true);
    if (about === undefined) await stopForReply(context, row);
    else await stopAtLeast(context, row, about.mail, about.verdict);
    if (about?.verdict != null && about.verdict.kind !== 'unsubscribe') return;
    await follow(deskOf(context), 'mail_threads', row.id, {
      from: ['awaiting_reply', 'handled'],
      to: 'needs_reading',
      event: 'thread.needs_reading',
      params: { kind: null, detail: null },
    });
  });
}

const verdictOn = (ctx: WriteContext, thread: ThreadRow, mail: IncomingMail) =>
  Promise.all([peopleOf(ctx, thread.lead_id), addressOf(ctx, thread.mailbox_id)]).then(([people, own]) =>
    mail.direction === 'inbound'
      ? verdictOf(mail, new Set(people.map(({ email }) => String(email).toLowerCase())), own)
      : null,
  );

const addressOf = async (ctx: WriteContext, mailboxId: string): Promise<string> =>
  (
    await ctx.trx
      .selectFrom('mailboxes')
      .select('address')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', mailboxId)
      .executeTakeFirstOrThrow()
  ).address;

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
  const written = await writeDown(ctx, { org_id, thread_id }, mail).catch(async (error: unknown) => {
    if (ctx.signal.aborted) throw error;
    // Where this fails as well, it is not about this mail: everything waits for the next try.
    const verdict = await ctx.inOrg(org_id, async (call) => {
      const context = contextFor(call, ctx);
      return verdictOn(context, (await findThread(context, thread_id)).row, mail);
    });
    if (mail.direction === 'inbound') await askToRead(ctx, { org_id, thread_id }, { mail, verdict });
    throw new NotRecordedError(mail, error);
  });
  const { recorded, message_id, product_id, asks } = written;
  if (asks) await askSorter(ctx, { org_id, thread_id, message_id, product_id });
  return recorded;
}

interface Written {
  readonly recorded: Recorded;
  readonly message_id: string;
  readonly product_id: string;
  /** The Sorter reads it. */
  readonly asks: boolean;
}

async function writeDown(
  ctx: JobContext,
  { org_id, thread_id }: InThread,
  mail: IncomingMail,
): Promise<Written> {
  await storeMailText(ctx, org_id, { id: fileIdOf(org_id, thread_id, mail.id), text: mail.text });
  const write = (isRefused: boolean) =>
    ctx.inOrg(org_id, async (call) => {
      const context = contextFor(call, ctx);
      const about = await findThread(context, thread_id, true);
      const none = { message_id: '', product_id: about.product_id, asks: false };
      const verdict = await verdictOn(context, about.row, mail);
      const message = await insertMail(context, about.row, mail);
      if (message === undefined) return { ...none, recorded: 'known' as const };
      if (mail.direction === 'outbound') {
        await answeredByHand(context, about.row, message);
        return { ...none, recorded: 'by_hand' as const };
      }
      const made = { message_id: message.id, product_id: about.product_id };
      if (verdict === null) {
        await takeReply(context, about.row, mail);
        if (about.row.sequence_id !== null) {
          await settleOutreachReplied(context, {
            sequence_id: about.row.sequence_id,
            thread_id: about.row.id,
            message_id: message.id,
          });
        }
        return { ...made, recorded: 'reply' as const, asks: true };
      }
      if (isRefused) {
        await stopAtLeast(context, about.row, mail, verdict);
        await applyRefused(context, about, message, verdict);
        return { ...made, recorded: 'by_rule' as const, asks: false };
      }
      await applyRule(context, about, message, verdict);
      return { ...made, recorded: 'by_rule' as const, asks: isLongOptOut(mail, verdict) };
    });
  return write(false).catch((error: unknown) => {
    if (!(error instanceof RefusedError)) throw error;
    ctx.log.warn(
      { org_id, thread_id, reason: error.refusal.reason },
      'What follows from a mail was refused, so it is done without that part',
    );
    return write(true);
  });
}
