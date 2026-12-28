/**
 * The answer in a thread: who writes it, and the request for its release. Chapter 14 sections 8.3 and 8.5. It is a
 * draft like any other. What is approved is this text, to this address, after this message of theirs.
 */
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { answerPayloadSchema } from '@superseo/api-contract/ops/main/thread';
import type { ActsOn, ApprovedItem, ReleaseItem } from '@superseo/api-contract/ports';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { checkMailboxAgain } from '../outreach/index.ts';
import { deskOf, follow } from '../release/desk.ts';
import { dataOf } from '../sources/index.ts';
import { draftOfVersion, findDraft } from '../tasks_drafts/drafts.ts';
import { openRunOn } from './runs.ts';
import { isAddressListed } from './shared.ts';
import { openRequests, withdrawAnswer } from './stop.ts';
import { findThread, type MessageRow, type ThreadRow } from './threads.ts';

export type AnswerPayload = z.output<typeof answerPayloadSchema>;
type DraftInput = MainInput<'thread.reply_draft'>;

/** The newest thing that a person wrote. A bounce and an away note ask for nothing. */
const newestWords = (ctx: ReadContext, threadId: string): Promise<MessageRow | undefined> =>
  ctx.trx
    .selectFrom('mail_messages')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('thread_id', '=', threadId)
    .where('direction', '=', 'inbound')
    .where((eb) =>
      eb.or([eb('reply_kind', 'is', null), eb('reply_kind', 'not in', ['bounce', 'out_of_office'])]),
    )
    .orderBy('happened_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();

/** The message that an answer is for. Refuses a thread in which nothing is to be answered. */
export async function toBeAnswered(ctx: ReadContext, thread: ThreadRow): Promise<MessageRow> {
  if (thread.state === 'closed') {
    throw refuse.state('closed', 'A person closed this conversation. A new message from them opens it.');
  }
  if (thread.state === 'needs_reading') {
    throw refuse.state(
      'waiting for a person to read it',
      'Say first what kind of reply it is.',
      'thread.kind_set',
    );
  }
  const message = await newestWords(ctx, thread.id);
  if (thread.state === 'awaiting_reply' || message === undefined) {
    throw refuse.state('waiting for their reply', 'Nobody wrote back, so there is nothing to answer.');
  }
  const { rows } = await sql<{ listed: boolean }>`
    select ${isAddressListed(sql`${message.from_address}::citext`, ctx.orgId)}
      or exists (select from lead_people p where p.org_id = ${ctx.orgId} and p.id = ${thread.lead_person_id}
        and ${isAddressListed(sql`p.email`, ctx.orgId)}) as listed`.execute(ctx.trx);
  if (message.reply_kind === 'unsubscribe' || rows[0]?.listed === true) {
    throw refuse.guardrail('do_not_contact', 'They asked not to be written to. No answer goes to them.', {
      operation: 'suppression.check',
    });
  }
  // What needed nobody may get a short thanks when it was a Not now (chapter 14 section 8.5).
  if (thread.state === 'handled' && message.reply_kind !== 'not_now') {
    throw refuse.state('handled', 'It was answered. Nothing in it waits for an answer.', 'thread.get');
  }
  return message;
}

/**
 * A price or terms are a person's decision, and no agent of the platform drafts an answer before it (chapter 14
 * section 8.2). A person who asks for a draft, or who wrote one, has decided.
 */
async function checkTerms(ctx: ReadContext, thread: ThreadRow, message: MessageRow): Promise<void> {
  if (ctx.caller.kind !== 'platform_agent' || message.reply_detail !== 'names_terms') return;
  if (thread.draft_id !== null) return;
  const run = await ctx.trx
    .selectFrom('runs')
    .select('trigger')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', ctx.who.run_id)
    .executeTakeFirst();
  if (run?.trigger === 'person') return;
  throw refuse.state(
    'waiting for a decision on the terms',
    'The reply names a price or terms. A person decides before an answer is drafted.',
    'thread.reply_draft',
  );
}

/** The run that would write the answer, and the one that does already. */
export async function answerOuting(
  ctx: ReadContext,
  { row, product_id }: { readonly row: ThreadRow; readonly product_id: string },
  note: string | undefined,
) {
  await checkTerms(ctx, row, await toBeAnswered(ctx, row));
  const { campaign_id } = await ctx.trx
    .selectFrom('leads')
    .select('campaign_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.lead_id)
    .executeTakeFirstOrThrow();
  const about = { writes: 'answer', thread_id: row.id };
  return {
    running: await openRunOn(ctx, about),
    outing: {
      product_id,
      campaign_id,
      mode: 'write' as const,
      brief: { ...about, lead_id: row.lead_id, ...(note === undefined ? {} : { note }) },
    },
  };
}

const subjectOf = (thread: ThreadRow): string => {
  const subject = thread.subject?.trim() || 'Your message';
  return /^re:/i.test(subject) ? subject : `Re: ${subject}`;
};

/** Saves a text as the newest version of the thread's answer. A request for the one before no longer stands. */
export async function saveAnswer(
  ctx: WriteContext,
  thread: ThreadRow,
  { thread_id, body, ...given }: DraftInput & { readonly body: string },
) {
  const message = await toBeAnswered(ctx, thread);
  await checkTerms(ctx, thread, message);
  const desk = deskOf(ctx);
  const isGiven = (await openRequests(desk, thread)).some(({ state }) => state === 'approved');
  if (isGiven && ctx.caller.kind === 'platform_agent') {
    throw refuse.state('approved', 'A person said yes to the answer that is there.', 'thread.get');
  }
  const requests_withdrawn = await withdrawAnswer(desk, thread, 'A new version was saved');
  const held = thread.draft_id === null ? null : await findDraft(ctx, thread.draft_id, true);
  // An answer that went out is a record. What is written after it is a new draft.
  const goesOn = held !== null && held.state !== 'sent' && held.state !== 'discarded';
  const saved = dataOf(
    await ctx.call('draft.save', {
      ...given,
      body,
      mail_thread_id: thread_id,
      ...(goesOn ? { draft_id: held.id } : { title: subjectOf(thread) }),
    }),
  );
  await ctx.trx
    .updateTable('mail_threads')
    .set({ draft_id: saved.id, approval_id: null })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', thread.id)
    .execute();
  const version = await ctx.trx
    .selectFrom('draft_versions')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('draft_id', '=', saved.id)
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow();
  return { draft_id: saved.id, draft_version_id: version.id, requests_withdrawn };
}

/** Whether they wrote again after the text was begun. What a run writes was begun when the run was. */
async function isOvertaken(ctx: ReadContext, versionId: string, message: MessageRow): Promise<boolean> {
  const { rows } = await sql`
    select from draft_versions v left join runs r on r.org_id = v.org_id and r.id = v.run_id
    where v.org_id = ${ctx.orgId} and v.id = ${versionId}
      and coalesce(r.created_at, v.created_at) < ${message.created_at}`.execute(ctx.trx);
  return rows.length > 0;
}

/**
 * An answer to what they wrote before is stale once they write again, and does not go out as it is (chapter 14
 * section 8.3). An answer that is being written is checked for the same when it is to be sent.
 */
export async function spoilAnswer(
  ctx: WriteContext,
  draftId: string | null,
  message: MessageRow,
): Promise<void> {
  if (draftId === null) return;
  const newest = await ctx.trx
    .selectFrom('draft_versions')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('draft_id', '=', draftId)
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (newest === undefined || !(await isOvertaken(ctx, newest.id, message))) return;
  await follow(deskOf(ctx), 'drafts', draftId, {
    from: ['ready', 'waiting_approval', 'approved'],
    to: 'stale',
    set: { stale_reason: 'A new message arrived in the thread' },
    event: 'draft.stale',
  });
}

/** The answer as it would leave, when it is the newest text of its thread and still answers what they wrote last. */
async function readAnswer(
  ctx: ReadContext,
  given: Pick<MainInput<'thread.reply_send'>, 'thread_id' | 'draft_id' | 'draft_version_id'>,
  lock = false,
) {
  const { row: thread, product_id } = await findThread(ctx, given.thread_id, lock);
  const message = await toBeAnswered(ctx, thread);
  const draftId =
    given.draft_id ??
    (given.draft_version_id === undefined
      ? thread.draft_id
      : await draftOfVersion(ctx, given.draft_version_id));
  if (draftId === null) {
    throw refuse.state('without an answer', 'Write the answer first.', 'thread.reply_draft');
  }
  const draft = await findDraft(ctx, draftId, lock);
  if (draft.id !== thread.draft_id) {
    throw refuse.invalid(
      given.draft_id === undefined ? 'draft_version_id' : 'draft_id',
      'This draft is not the answer of this thread.',
    );
  }
  if (draft.version_id === null) {
    throw refuse.state('without an answer', 'Write the answer first.', 'thread.reply_draft');
  }
  if (given.draft_version_id !== undefined && draft.version_id !== given.draft_version_id) {
    throw refuse.state('an older version', 'Send the newest version of the answer.', 'draft.get');
  }
  if (await isOvertaken(ctx, draft.version_id, message)) {
    throw refuse.state(
      'overtaken by a new message',
      'They wrote again after this answer was written. Read it, and save the answer anew.',
      'thread.reply_draft',
    );
  }
  const around = await ctx.trx
    .selectFrom('lead_people as p')
    .innerJoin('leads as l', (join) =>
      join.onRef('l.org_id', '=', 'p.org_id').onRef('l.id', '=', 'p.lead_id'),
    )
    .select(['p.id', 'p.name', 'p.email', 'p.removed_at', 'l.id as lead_id', 'l.name as lead_name'])
    .where('p.org_id', '=', ctx.orgId)
    .where('p.id', '=', thread.lead_person_id)
    .executeTakeFirst();
  if (around === undefined || around.removed_at !== null) {
    throw refuse.state(
      'with somebody who was taken out',
      'Add the person to the lead first.',
      'lead.person_add',
    );
  }
  const mailbox = await ctx.trx
    .selectFrom('mailboxes')
    .select(['id', 'address', 'sender_name', 'checked_at'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', thread.mailbox_id)
    .executeTakeFirstOrThrow();
  const version = await ctx.trx
    .selectFrom('draft_versions')
    .select('body')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', draft.version_id)
    .executeTakeFirstOrThrow();
  const body = version.body ?? '';
  if (body.trim() === '') throw refuse.state('empty', 'Write the answer first.', 'thread.reply_draft');
  // Whoever answered may use another address than the one that was written to.
  const to = (message.from_address ?? String(around.email ?? '')).toLowerCase();
  const payload: AnswerPayload = {
    draft_version_id: draft.version_id,
    thread_id: thread.id,
    answers_message_id: message.id,
    mailbox: { id: mailbox.id, address: mailbox.address, sender_name: mailbox.sender_name },
    person: { id: around.id, name: around.name },
    lead: { id: around.lead_id, name: around.lead_name },
    to,
    subject: draft.title?.trim() || subjectOf(thread),
    body,
  };
  return { thread, product_id, draft, mailbox, payload };
}

/** The product for the switches and the scope, before the thread is held. */
export async function answerActsOn(ctx: ReadContext, threadId: string): Promise<ActsOn> {
  const { row, product_id } = await findThread(ctx, threadId);
  return {
    product_id,
    ...(row.lead_person_id === null ? {} : { person_ids: [row.lead_person_id] }),
    record: { kind: 'mail_thread', id: row.id },
  };
}

/** Pure payload rebuild for `mayLeave` without mutating `mail_threads.state`. */
export async function buildAnswerPayload(
  ctx: ReadContext,
  input: Pick<MainInput<'thread.reply_send'>, 'thread_id' | 'draft_id' | 'draft_version_id'>,
): Promise<AnswerPayload> {
  return (await readAnswer(ctx, input)).payload;
}

export async function askAnswer(
  ctx: WriteContext,
  input: MainInput<'thread.reply_send'>,
): Promise<ReleaseItem<AnswerPayload>> {
  const { thread, product_id, draft, mailbox, payload } = await readAnswer(ctx, input, true);
  await checkMailboxAgain(ctx, mailbox);
  await follow(deskOf(ctx), 'mail_threads', thread.id, {
    from: ['needs_answer', 'handled'],
    to: 'answer_waiting',
  });
  return {
    payload,
    product_id,
    campaign_id: draft.campaign_id,
    task_id: draft.task_id,
    draft_version_id: payload.draft_version_id,
    record: { kind: 'mail_thread', id: thread.id },
    standing_kind: 'email_answer',
    text_kind: 'email_answer',
    venue_id: draft.venue_id,
    mailbox_id: mailbox.id,
    route: 'api',
    sends_total: 1,
    note: input.note ?? null,
    ...(input.waits_because === undefined ? {} : { waits_because: input.waits_because }),
  };
}

/** Approved, or released: the send job takes it up. What changed in the thread since is looked at again first. */
export async function sendAnswer(
  ctx: WriteContext,
  { approval_id, payload, leaves_at, product_id }: ApprovedItem<AnswerPayload>,
): Promise<Wire<MainData<'thread.reply_send'>>> {
  const { thread_id, draft_version_id } = payload;
  const { draft, mailbox, payload: now } = await readAnswer(ctx, { thread_id, draft_version_id }, true);
  if (now.to !== payload.to || now.answers_message_id !== payload.answers_message_id) {
    throw refuse.state('for another message by now', 'Ask for it again.', 'thread.reply_send');
  }
  await ctx.trx
    .updateTable('mail_threads')
    .set({ approval_id })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', thread_id)
    .execute();
  await checkMailboxAgain(ctx, mailbox);
  await ctx.enqueue({
    kind: 'send.approved',
    payload: { approval_id },
    key: `send.approved:${approval_id}`,
    queue: `mailbox:${payload.mailbox.id}`,
    run_at: leaves_at,
  });
  ctx.record({
    kind: 'mail_thread',
    id: thread_id,
    name: `The conversation with ${payload.lead.name}`,
    product_id,
  });
  ctx.audit({ details: { approval_id, draft_id: draft.id, message_id: payload.answers_message_id } });
  return {
    approval_id,
    thread_id,
    draft_id: draft.id,
    draft_version_id,
    to: payload.to,
    mailbox_id: payload.mailbox.id,
    leaves_at,
  };
}
