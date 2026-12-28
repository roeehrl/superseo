/**
 * The kind of a reply, and what follows from it at once and by rule: chapter 14 section 8, chapter 21 section 11.
 * Nothing that stands in the reply chooses what happens. Its kind does, out of a closed list.
 */

import type { LeadState } from '@superseo/api-contract/manifest/machines/lead';
import type { MailThreadState } from '@superseo/api-contract/manifest/machines/mail_thread';
import { type MainInput, refuse } from '@superseo/api-contract/ops';
import { type ReplyDetail, type ReplyKind, replyDetails } from '@superseo/api-contract/ops/main/thread';
import { heldUntil } from '@superseo/guardrails/sending';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { keepNotice } from '../controls/provider-notice.ts';
import {
  type EntrySource,
  keepTextsOfFewer,
  openStates,
  plainValue,
  putOnList,
  stopPeople,
} from '../outreach/index.ts';
import { deskOf, follow } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import { spoilAnswer } from './answer.ts';
import { isAutomatic } from './headers.ts';
import { countMessage, judgeMailbox, judgeSequence, type Sorted } from './health.ts';
import { checkRun } from './runs.ts';
import { writeLine } from './shared.ts';
import { openRequests, refuseLeaving } from './stop.ts';
import type { MessageRow, ThreadRow } from './threads.ts';

/** Under it the Sorter is not sure, and a person reads the reply. Chapter 14 section 8.1. */
const surest = 0.7;
/** A soft bounce is tried again so often within these hours. Chapter 14 section 4.4. */
const softBounces = { most: 3, hours: 72 } as const;

type SortInput = MainInput<'thread.kind_set'>;

export interface Done {
  readonly do_not_contact: string[];
  people_stopped: number;
  messages_cancelled: number;
  held_until: Date | null;
  sequence_paused: boolean;
  mailbox_paused: boolean;
  readonly standing_approvals_paused: Set<string>;
}
const nothingDone = (): Done => ({
  do_not_contact: [],
  people_stopped: 0,
  messages_cancelled: 0,
  held_until: null,
  sequence_paused: false,
  mailbox_paused: false,
  standing_approvals_paused: new Set(),
});

/** Every word of a message, sorted. */
interface NewSort extends Sorted {
  readonly reply_kind: ReplyKind | null;
  readonly reply_detail: ReplyDetail | null;
  readonly is_hostile: boolean;
  readonly return_date: string | null;
  readonly later_date: string | null;
  readonly named_colleague: string | null;
}

const isPerson = (ctx: WriteContext): boolean => ctx.who.membership_id !== null;

/**
 * Whether the run asked one closed question more, "Interested or Not now?", which it does when it was unsure
 * between these two alone. Its trace says so, and the answer to it holds (the task `decide.judge` of chapter 3).
 */
async function wasAsked(ctx: WriteContext, { kind, detail, run_id }: SortInput): Promise<boolean> {
  const runId = run_id ?? ctx.who.run_id;
  if (detail != null || (kind !== 'interested' && kind !== 'not_now') || runId === null) return false;
  const step = await ctx.trx
    .selectFrom('run_steps')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('run_id', '=', runId)
    .where('task', '=', 'decide.judge')
    .where('state', '=', 'done')
    .limit(1)
    .executeTakeFirst();
  return step !== undefined;
}

async function readSort(ctx: WriteContext, message: MessageRow, given: SortInput): Promise<NewSort> {
  const { kind, detail = null } = given;
  const byPerson = isPerson(ctx);
  if (kind === null && byPerson) {
    throw refuse.invalid('kind', `Pick one: ${Object.keys(replyDetails).join(', ')}.`);
  }
  if (detail !== null && (kind === null || !(replyDetails[kind] as readonly string[]).includes(detail))) {
    throw refuse.invalid(
      'detail',
      kind === null
        ? 'A detail belongs to a kind.'
        : `The details of ${kind} are ${replyDetails[kind].join(', ')}.`,
    );
  }
  // An opt-out holds however sure anybody is, because to write once more would be worse than to stop.
  const isUnsure =
    !byPerson &&
    (given.confidence ?? 1) < surest &&
    kind !== null &&
    kind !== 'unsubscribe' &&
    !(await wasAsked(ctx, given));
  const reply_kind = isUnsure ? null : kind;
  const kept = <Value>(value: Value | undefined, held: Value): Value => (value === undefined ? held : value);
  const is_complaint = detail === 'complaint' || kept(given.is_complaint, message.is_complaint);
  return {
    reply_kind,
    reply_detail: isUnsure
      ? null
      : (detail ?? (reply_kind === message.reply_kind ? (message.reply_detail as ReplyDetail | null) : null)),
    is_complaint,
    is_hostile: kept(given.is_hostile, message.is_hostile),
    return_date: kept(given.return_date, message.return_date),
    later_date: kept(given.later_date, message.later_date),
    named_colleague: kept(given.named_colleague, message.named_colleague) || null,
  };
}

const isSameSort = (message: MessageRow, next: NewSort): boolean =>
  message.sorted_at !== null &&
  (Object.keys(next) as (keyof NewSort)[]).every((key) => (message[key] ?? null) === (next[key] ?? null));

async function storeSort(ctx: WriteContext, message: MessageRow, next: NewSort, given: SortInput) {
  const byPerson = isPerson(ctx);
  await ctx.trx
    .updateTable('mail_messages')
    .set({
      ...next,
      sort_confidence: byPerson ? null : (given.confidence ?? null),
      sorted_by: byPerson ? 'person' : isAutomatic(message) ? 'header_rule' : 'model',
      sorted_by_member_id: ctx.who.membership_id,
      sorted_via_login_id: ctx.who.login_id,
      // A correction still says which run it corrects: the quality of the Sorter is counted by it.
      sorted_run_id: byPerson ? message.sorted_run_id : (given.run_id ?? ctx.who.run_id),
      sorted_at: ctx.now,
      ...(given.words === undefined ? {} : { sort_words: given.words }),
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', message.id)
    .execute();
}

/** The person whom the thread is with. */
const readPersonOf = (ctx: WriteContext, thread: ThreadRow) =>
  ctx.trx
    .selectFrom('lead_people')
    .select(['id', 'email'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', thread.lead_person_id)
    .executeTakeFirst();

/** The places in a sequence that are still open, of this lead. */
const openPlaces = (ctx: WriteContext, leadId: string) =>
  ctx.trx
    .selectFrom('sequence_enrollments as e')
    .select((eb) => [
      'e.id',
      'e.lead_person_id',
      'e.thread_id',
      'e.state',
      'e.held_reason',
      'e.step_sent',
      eb
        .selectFrom('sequence_steps as t')
        .select(({ fn }) => fn.countAll<string>().as('steps'))
        .whereRef('t.org_id', '=', 'e.org_id')
        .whereRef('t.sequence_id', '=', 'e.sequence_id')
        .as('steps'),
    ])
    .where('e.org_id', '=', ctx.orgId)
    .where('e.lead_id', '=', leadId)
    .where('e.state', 'in', openStates)
    .orderBy('e.id')
    .execute();
type OpenPlace = Awaited<ReturnType<typeof openPlaces>>[number];
const isTheirs = (place: OpenPlace, thread: ThreadRow): boolean =>
  place.thread_id === thread.id ||
  (thread.lead_person_id !== null && place.lead_person_id === thread.lead_person_id);

async function listAddress(
  ctx: WriteContext,
  done: Done,
  address: string | null | undefined,
  source: EntrySource,
  reason: string,
): Promise<void> {
  if (address == null || address === '') return;
  const value = plainValue('address', address, 'message_id');
  const { stopped } = await putOnList(deskOf(ctx), { kind: 'address', value, reason, source });
  await keepTextsOfFewer(ctx, stopped.sequence_ids);
  if (!done.do_not_contact.includes(value)) done.do_not_contact.push(value);
  done.people_stopped += stopped.people;
  done.messages_cancelled += stopped.messages;
}

/** A person wrote: they get no further step, and nobody else at their lead does. Chapter 14 section 6.3. */
async function stopForReply(ctx: WriteContext, thread: ThreadRow, done: Done): Promise<void> {
  const desk = deskOf(ctx);
  const places = await openPlaces(ctx, thread.lead_id);
  for (const { id } of places.filter((place) => isTheirs(place, thread))) {
    const moved = await follow(desk, 'sequence_enrollments', id, {
      from: openStates,
      to: 'replied',
      set: { held_reason: null },
    });
    if (moved === null) continue;
    done.people_stopped += 1;
    const unsent = await ctx.trx
      .selectFrom('sequence_messages')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('enrollment_id', '=', id)
      .where('state', '=', 'planned')
      .execute();
    for (const message of unsent) {
      await follow(desk, 'sequence_messages', message.id, {
        from: ['planned'],
        to: 'cancelled',
        set: { state_reason: 'They replied' },
      });
    }
    done.messages_cancelled += unsent.length;
  }
  const colleagues = places.filter((place) => !isTheirs(place, thread)).map(({ id }) => id);
  const stopped = await stopPeople(desk, colleagues, 'colleague_replied', 'A colleague replied');
  done.people_stopped += stopped.people;
  done.messages_cancelled += stopped.messages;

  const moved = await follow(desk, 'leads', thread.lead_id, {
    from: ['in_sequence'],
    to: 'replied',
    event: 'lead.replied',
    params: { thread_id: thread.id },
  });
  if (moved !== null) {
    await writeLine(desk, thread.lead_id, {
      kind: 'stage_changed',
      from_stage: 'in_sequence',
      to_stage: 'replied',
      thread_id: thread.id,
      sequence_id: thread.sequence_id,
    });
  }
}

/** Holds their place until they are back. Somebody who had the last step waits for nothing. */
async function holdUntilBack(
  ctx: WriteContext,
  thread: ThreadRow,
  returnDate: string | null,
  done: Done,
): Promise<void> {
  const until = heldUntil(returnDate, ctx.now);
  for (const place of await openPlaces(ctx, thread.lead_id)) {
    if (!isTheirs(place, thread) || place.step_sent >= Number(place.steps)) continue;
    if (place.state === 'held') {
      // Another reason to hold them ends by itself, and this one is only looked at then.
      if (place.held_reason !== 'out_of_office') continue;
      await ctx.trx
        .updateTable('sequence_enrollments')
        .set({ held_until: until })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', place.id)
        .execute();
    } else {
      await follow(deskOf(ctx), 'sequence_enrollments', place.id, {
        from: ['scheduled', 'waiting'],
        to: 'held',
        set: { held_reason: 'out_of_office', held_until: until },
      });
    }
    done.held_until = until;
  }
}

const markAddress = (ctx: WriteContext, personId: string | undefined, email_check: 'bad' | 'risky') =>
  ctx.trx
    .updateTable('lead_people')
    .set({ email_check })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', personId ?? null)
    .execute();

/** The address does not exist: the send that came back is marked, and nobody writes there again. */
async function hardBounce(ctx: WriteContext, thread: ThreadRow, message: MessageRow, done: Done) {
  const sent = await ctx.trx
    .selectFrom('mail_messages as m')
    .innerJoin('sequence_messages as x', (join) =>
      join.onRef('x.org_id', '=', 'm.org_id').onRef('x.id', '=', 'm.sequence_message_id'),
    )
    .select('x.id')
    .where('m.org_id', '=', ctx.orgId)
    .where('m.thread_id', '=', thread.id)
    .where('m.happened_at', '<=', message.happened_at)
    .where('x.state', '=', 'sent')
    .orderBy('m.happened_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (sent !== undefined) {
    await follow(deskOf(ctx), 'sequence_messages', sent.id, {
      from: ['sent'],
      to: 'bounced',
      set: { state_reason: 'The address does not exist' },
    });
  }
  const person = await readPersonOf(ctx, thread);
  await markAddress(ctx, person?.id, 'bad');
  await listAddress(ctx, done, person?.email, 'hard_bounce', 'The address does not exist');
}

/** A full mailbox or a busy server is tried again. After the third time in three days it is left alone. */
async function softBounce(ctx: WriteContext, thread: ThreadRow, message: MessageRow, done: Done) {
  const since = new Date(message.happened_at.getTime() - softBounces.hours * 3_600_000);
  const { times } = await ctx.trx
    .selectFrom('mail_messages')
    .select(({ fn }) => fn.countAll<string>().as('times'))
    .where('org_id', '=', ctx.orgId)
    .where('thread_id', '=', thread.id)
    .where('reply_kind', '=', 'bounce')
    .where((eb) => eb.or([eb('reply_detail', '=', 'soft'), eb('reply_detail', 'is', null)]))
    .where('happened_at', '>', since)
    .where('happened_at', '<=', message.happened_at)
    .executeTakeFirstOrThrow();
  if (Number(times) < softBounces.most) return;
  const places = (await openPlaces(ctx, thread.lead_id)).filter((place) => isTheirs(place, thread));
  const stopped = await stopPeople(
    deskOf(ctx),
    places.map(({ id }) => id),
    'bounce',
    'The mail came back three times',
  );
  done.people_stopped += stopped.people;
  done.messages_cancelled += stopped.messages;
  await markAddress(ctx, thread.lead_person_id ?? undefined, 'risky');
}

async function applyKind(
  ctx: WriteContext,
  thread: ThreadRow,
  message: MessageRow,
  { reply_kind: kind, reply_detail: detail, is_complaint, return_date }: NewSort,
  done: Done,
): Promise<void> {
  if (kind === 'bounce') {
    if (detail === 'hard') await hardBounce(ctx, thread, message, done);
    else if (detail !== 'policy_block') await softBounce(ctx, thread, message, done);
    return;
  }
  if (kind === 'out_of_office' && !is_complaint) {
    if (detail === 'automatic_acknowledgement') return;
    if (detail === 'left_or_new_address') {
      const person = await readPersonOf(ctx, thread);
      await listAddress(ctx, done, person?.email, 'address_changed', 'They left, or have a new address');
      return;
    }
    await holdUntilBack(ctx, thread, return_date, done);
    return;
  }
  if (kind === 'unsubscribe' || is_complaint) {
    const source = is_complaint ? 'complaint' : 'reply';
    const reason = is_complaint ? 'Complained in a reply' : 'Asked in a reply not to be written to';
    // Whoever answered may use another address than the one that was written to. Both hold.
    const person = await readPersonOf(ctx, thread);
    await listAddress(ctx, done, person?.email, source, reason);
    await listAddress(ctx, done, message.from_address, source, reason);
  }
  await stopForReply(ctx, thread, done);
}

/** On the timeline of the lead a message stands once. A correction changes its line. */
async function tellLead(ctx: WriteContext, thread: ThreadRow, message: MessageRow, kind: ReplyKind | null) {
  const { numUpdatedRows } = await ctx.trx
    .updateTable('lead_events')
    .set({ reply_kind: kind })
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', thread.lead_id)
    .where('kind', '=', 'reply_received')
    .where(sql<boolean>`details->>'message_id' = ${message.id}`)
    .executeTakeFirst();
  if (numUpdatedRows > 0n) return;
  await writeLine(
    deskOf(ctx),
    thread.lead_id,
    {
      kind: 'reply_received',
      happened_at: message.happened_at,
      reply_kind: kind,
      thread_id: thread.id,
      sequence_id: thread.sequence_id,
      details: { message_id: message.id },
    },
    true,
  );
}

const stateFor: Readonly<Record<ReplyKind, MailThreadState>> = {
  interested: 'needs_answer',
  not_now: 'handled',
  unsubscribe: 'handled',
  bounce: 'handled',
  out_of_office: 'awaiting_reply',
};

const isFromProgram = (kind: string | null): boolean => kind === 'bounce' || kind === 'out_of_office';

/** What somebody wrote since our last message, besides this one, and what it still wants. */
async function stillOpen(
  ctx: WriteContext,
  thread: ThreadRow,
  message: MessageRow,
): Promise<MailThreadState | null> {
  const { rows } = await sql<{ reply_kind: string | null }>`
    select m.reply_kind from mail_messages m
    where m.org_id = ${ctx.orgId} and m.thread_id = ${thread.id} and m.direction = 'inbound'
      and m.id <> ${message.id} and m.sorted_at is not null
      and m.happened_at > coalesce((select max(o.happened_at) from mail_messages o
        where o.org_id = m.org_id and o.thread_id = m.thread_id and o.direction = 'outbound'), '-infinity')
    order by m.happened_at desc, m.id desc`.execute(ctx.trx);
  // A bounce or an automatic answer in between says nothing about what the person before it asked for.
  const said = rows.find(({ reply_kind }) => !isFromProgram(reply_kind));
  if (said === undefined) return null;
  return said.reply_kind === null ? 'needs_reading' : stateFor[said.reply_kind as ReplyKind];
}

/** Whether the approved answer in the thread is being sent at this moment. */
const isAnswerLeaving = async (ctx: WriteContext, thread: ThreadRow): Promise<boolean> =>
  thread.state === 'answer_waiting' &&
  (await openRequests(deskOf(ctx), thread)).some(({ is_leaving }) => is_leaving);

/** Moves the thread to where the message puts it, and says so in one event. */
async function moveThread(
  ctx: WriteContext,
  thread: ThreadRow,
  message: MessageRow,
  sort: NewSort,
  productId: string,
  { isNewest, isLeaving }: { readonly isNewest: boolean; readonly isLeaving: boolean },
): Promise<void> {
  const desk = deskOf(ctx);
  const { reply_kind: kind, reply_detail: detail } = sort;
  const isByProgram = isFromProgram(kind);
  const wanted = kind === null ? 'needs_reading' : stateFor[kind];
  const open = isByProgram ? await stillOpen(ctx, thread, message) : null;
  // An away note does not take the thread off the list while a question before it waits.
  const to = open === 'needs_answer' || open === 'needs_reading' ? open : wanted;

  let from = thread.state;
  if (from === 'answer_waiting' && !isLeaving) {
    // The draft answers what they wrote before. Chapter 14 section 8.3.
    const why = { reason: isPerson(ctx) ? 'The kind of the reply was changed' : 'A new message arrived' };
    await cancelAbout(desk, { record: { kind: 'mail_thread', id: thread.id } }, why);
    if (thread.draft_id !== null) await cancelAbout(desk, { draft_id: thread.draft_id }, why);
    await follow(desk, 'mail_threads', thread.id, { from: ['answer_waiting'], to: 'needs_answer' });
    from = 'needs_answer';
  }
  if (!isByProgram && !isLeaving) await spoilAnswer(ctx, thread.draft_id, message);
  if (isNewest) {
    await ctx.trx
      .updateTable('mail_threads')
      .set({ reply_kind: kind })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', thread.id)
      .execute();
  }

  const event = to === 'needs_reading' ? 'thread.needs_reading' : 'thread.reply_sorted';
  const params = { message_id: message.id, kind, detail };
  const steps: Readonly<Record<string, readonly string[]>> = {
    needs_answer: ['awaiting_reply', 'needs_reading', 'handled'],
    needs_reading: ['awaiting_reply', 'needs_answer', 'handled'],
    handled: ['awaiting_reply', 'needs_reading', 'needs_answer'],
    awaiting_reply: ['needs_reading', 'needs_answer'],
  };
  // What leaves at this moment cannot be stopped. Whoever records that it left looks at what came in since.
  const moved = isLeaving
    ? null
    : await follow(desk, 'mail_threads', thread.id, { from: steps[to] ?? [], to, event, params });
  if (moved !== null) return;
  // It is there already, or a person closed it: the kind is told all the same.
  await ctx.emit({
    name: event,
    record: { kind: 'mail_thread', id: thread.id },
    product_id: productId,
    state_before: from,
    state_after: from,
    params,
  });
}

/** The message that is sorted: the one that is named, or the newest from them. */
async function findMessage(
  ctx: WriteContext,
  thread: ThreadRow,
  id: string | undefined,
): Promise<MessageRow> {
  let query = ctx.trx
    .selectFrom('mail_messages')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('thread_id', '=', thread.id);
  if (id !== undefined) query = query.where('id', '=', id);
  else query = query.where('direction', '=', 'inbound');
  const message = await query
    .orderBy('happened_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .forUpdate()
    .executeTakeFirst();
  if (message === undefined) {
    if (id !== undefined) throw refuse.notFound('message');
    throw refuse.state('without a reply', 'Nobody answered in this thread, so there is nothing to sort.');
  }
  if (message.direction !== 'inbound') {
    throw refuse.invalid('message_id', 'This is a message of ours. Only one from them has a kind.');
  }
  return message;
}

export interface SortedReply {
  readonly message_id: string;
  readonly kind: ReplyKind | null;
  readonly detail: ReplyDetail | null;
  readonly changed: boolean;
  readonly did: Done;
  readonly lead_stage: LeadState;
}

/**
 * Stores the kind of a reply and does what follows from it. The Sorter's result and a person's correction are one
 * thing. What a person picked stays, whatever the Sorter says later, and stands in the row as a case for its
 * evaluations. What a kind did to the outside is never undone by a correction: a person takes an entry off the
 * do-not-contact list by hand.
 */
export async function sortReply(
  ctx: WriteContext,
  { row: thread, product_id }: { readonly row: ThreadRow; readonly product_id: string },
  given: SortInput,
): Promise<SortedReply> {
  const message = await findMessage(ctx, thread, given.message_id);
  if (given.run_id !== undefined) await checkRun(ctx, given.run_id, product_id, 'sorter');
  const next = await readSort(ctx, message, given);
  const did = nothingDone();
  const stageNow = async () => {
    const { stage } = await ctx.trx
      .selectFrom('leads')
      .select('stage')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', thread.lead_id)
      .executeTakeFirstOrThrow();
    return stage as LeadState;
  };
  if ((!isPerson(ctx) && message.sorted_by === 'person') || isSameSort(message, next)) {
    return {
      message_id: message.id,
      kind: message.reply_kind as ReplyKind | null,
      detail: message.reply_detail as ReplyDetail | null,
      changed: false,
      did,
      lead_stage: await stageNow(),
    };
  }
  const isLeaving = await isAnswerLeaving(ctx, thread);
  if (isLeaving && isPerson(ctx)) throw refuseLeaving();
  const before = message.sorted_at === null ? null : message;
  await storeSort(ctx, message, next, given);
  const isNewKind =
    before === null ||
    before.reply_kind !== next.reply_kind ||
    before.reply_detail !== next.reply_detail ||
    (next.is_complaint && !before.is_complaint) ||
    before.return_date !== next.return_date;

  // Before the people are stopped, so that a sequence which pauses itself holds only who goes on.
  const day = await countMessage(ctx, thread.mailbox_id, message, before, next);
  if (isNewKind) await applyKind(ctx, thread, message, next, did);
  await tellLead(ctx, thread, message, next.reply_kind);

  const isNew = (was: boolean, is: boolean) => is && !was;
  const complains = isNew(before?.is_complaint ?? false, next.is_complaint);
  if (complains || isNew(before?.is_hostile ?? false, next.is_hostile)) {
    for (const id of await ctx.trip('complaint', { kind: 'mail_message', id: message.id })) {
      did.standing_approvals_paused.add(id);
    }
  }
  const optsOut = next.reply_kind === 'unsubscribe' && before?.reply_kind !== 'unsubscribe';
  if (thread.sequence_id !== null && (complains || optsOut)) {
    did.sequence_paused = await judgeSequence(ctx, thread.sequence_id);
  }
  const bounced = next.reply_kind === 'bounce' && next.reply_detail !== before?.reply_detail;
  const arrived = complains
    ? 'complaint'
    : bounced && next.reply_detail === 'hard'
      ? 'hard_bounce'
      : bounced && next.reply_detail === 'policy_block'
        ? 'policy_block'
        : null;
  if (arrived === 'policy_block') {
    // A provider that will not have mail of this mailbox. The platform's team sees who and when, and no word of it.
    await keepNotice(ctx.trx, {
      provider: 'gmail',
      kind: 'policy_block',
      at: message.happened_at,
      ref: `policy_block:${message.id}`,
      org_id: ctx.orgId,
      mailbox_id: thread.mailbox_id,
    });
  }
  if (arrived !== null) {
    const { paused, standing } = await judgeMailbox(ctx, thread.mailbox_id, arrived, day);
    did.mailbox_paused = paused;
    for (const id of standing) did.standing_approvals_paused.add(id);
  }

  const later = await ctx.trx
    .selectFrom('mail_messages')
    .select(['direction', 'reply_kind'])
    .where('org_id', '=', ctx.orgId)
    .where('thread_id', '=', thread.id)
    .where('id', '<>', message.id)
    .where((eb) =>
      eb.or([
        eb('happened_at', '>', message.happened_at),
        eb.and([
          eb('happened_at', '=', message.happened_at),
          eb('direction', '=', 'inbound'),
          eb('id', '>', message.id),
        ]),
      ]),
    )
    .execute();
  // An older message is sorted for the record: what came after it says where the thread stands. But a bounce or an
  // away note that was sorted first says nothing about what this person asked for.
  const isNewest = later.length === 0;
  const counts =
    isNewest ||
    (!isFromProgram(next.reply_kind) &&
      later.every(({ direction, reply_kind }) => direction === 'inbound' && isFromProgram(reply_kind)));
  if (counts) await moveThread(ctx, thread, message, next, product_id, { isNewest, isLeaving });
  return {
    message_id: message.id,
    kind: next.reply_kind,
    detail: next.reply_detail,
    changed: true,
    did,
    lead_stage: await stageNow(),
  };
}
