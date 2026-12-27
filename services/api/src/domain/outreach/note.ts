/**
 * A single note to one person: chapter 14 section 6.6. It is a draft like any other, sent from a mailbox to one
 * person of a lead, once a person said yes to exactly this text or a standing approval covers it.
 */
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { notePayloadSchema } from '@superseo/api-contract/ops/main/outreach';
import type { ActsOn, ApprovedItem, ReleaseItem } from '@superseo/api-contract/ports';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { draftOfVersion, findDraft } from '../tasks_drafts/drafts.ts';
import { checkMailboxAgain } from './mailbox.ts';
import { optOutHostOf, optOutOf } from './messages.ts';
import { contactOf, mayWriteTo } from './reach.ts';
import { lineOfLink } from './text.ts';

export type NotePayload = z.output<typeof notePayloadSchema>;

/** Whether the thread that a note goes on in is this person's, and nobody has written back in it. */
async function checkThread(ctx: ReadContext, threadId: string, personId: string, mailboxId: string) {
  const thread = await ctx.trx
    .selectFrom('mail_threads')
    .select(['subject', 'lead_person_id', 'mailbox_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', threadId)
    .executeTakeFirst();
  if (thread === undefined) throw refuse.notFound('thread');
  if (thread.lead_person_id !== personId || thread.mailbox_id !== mailboxId) {
    throw refuse.invalid('draft_version_id', 'Its thread is with another person, or in another mailbox.');
  }
  const answer = await ctx.trx
    .selectFrom('mail_messages')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('thread_id', '=', threadId)
    .where('direction', '=', 'inbound')
    .limit(1)
    .executeTakeFirst();
  if (answer !== undefined) {
    throw refuse.state(
      'an answer',
      'This person wrote back. Answer them in the thread.',
      'thread.reply_send',
    );
  }
  return thread.subject;
}

/** The draft behind a version, when it is a note that can be sent, with whom and from where. */
async function readNote(ctx: ReadContext, versionId: string, lock = false) {
  const draft = await findDraft(ctx, await draftOfVersion(ctx, versionId), lock);
  if (draft.version_id !== versionId) {
    throw refuse.state('an older version', 'Send the newest version of the draft.', 'draft.get');
  }
  const { lead_person_id, mailbox_id, mail_thread_id } = draft;
  if (lead_person_id === null || mailbox_id === null) {
    throw refuse.invalid('draft_version_id', 'This draft is no email to a person of a lead.');
  }
  const person = await contactOf(ctx, { person_id: lead_person_id });
  const subject =
    mail_thread_id === null ? null : await checkThread(ctx, mail_thread_id, person.id, mailbox_id);
  const to = await mayWriteTo(ctx, person, { draft_id: draft.id, goes_on: mail_thread_id !== null });
  const mailbox = await ctx.trx
    .selectFrom('mailboxes')
    .select(['id', 'address', 'sender_name', 'checked_at', 'opt_out_host'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', mailbox_id)
    .executeTakeFirstOrThrow();
  const version = await ctx.trx
    .selectFrom('draft_versions')
    .select('body')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', versionId)
    .executeTakeFirstOrThrow();
  const title = draft.title?.trim() || (subject ?? '');
  if (title === '') throw refuse.invalid('draft_version_id', 'Give the email a subject.');
  if ((version.body ?? '').trim() === '') throw refuse.invalid('draft_version_id', 'The email is empty.');
  const payload: NotePayload = {
    draft_version_id: versionId,
    mailbox: { id: mailbox.id, address: mailbox.address, sender_name: mailbox.sender_name },
    person: { id: person.id, name: person.name },
    lead: { id: person.lead_id, name: person.lead_name },
    to: to.toLowerCase(),
    subject: title,
    body: version.body ?? '',
    thread_id: mail_thread_id,
  };
  return { draft, person, mailbox, payload };
}

export async function noteActsOn(ctx: ReadContext, versionId: string): Promise<ActsOn> {
  const { draft, person } = await readNote(ctx, versionId);
  return {
    product_id: draft.product_id,
    venue_id: draft.venue_id,
    person_ids: [person.id],
    record: { kind: 'lead_person', id: person.id },
  };
}

/**
 * The text as it leaves: the draft, and behind it the link with which this one person opts out. It is part of what
 * is approved. Asked again, the same version has the link of the request before, so it is the same request.
 */
async function withOptOut(
  ctx: WriteContext,
  { payload, mailbox }: Pick<Awaited<ReturnType<typeof readNote>>, 'payload' | 'mailbox'>,
): Promise<string> {
  const host = optOutHostOf(ctx, mailbox.opt_out_host);
  const before = await ctx.trx
    .selectFrom('approvals')
    .select('payload')
    .where('org_id', '=', ctx.orgId)
    .where('operation', '=', 'outreach.note_send')
    .where('draft_version_id', '=', payload.draft_version_id)
    .orderBy('created_at', 'desc')
    .execute();
  const held = before.map((row) => String((row.payload as { body?: unknown }).body ?? ''));
  const { link } = await optOutOf(ctx, {
    mailbox: { id: mailbox.id, host },
    address: payload.to,
    held: [payload.body, ...held],
  });
  return payload.body.includes(link) ? payload.body : `${payload.body.trimEnd()}\n\n${lineOfLink} ${link}`;
}

export async function askNote(
  ctx: WriteContext,
  input: MainInput<'outreach.note_send'>,
): Promise<ReleaseItem<NotePayload>> {
  const note = await readNote(ctx, input.draft_version_id, true);
  if (input.draft_id !== undefined && input.draft_id !== note.draft.id)
    throw refuse.invalid('draft_version_id', 'It is a version of another draft.');
  const { draft, person, mailbox } = note;
  const payload = { ...note.payload, body: await withOptOut(ctx, note) };
  await checkMailboxAgain(ctx, mailbox);
  return {
    payload,
    product_id: draft.product_id,
    campaign_id: draft.campaign_id,
    task_id: draft.task_id,
    draft_version_id: input.draft_version_id,
    record: { kind: 'lead_person', id: person.id },
    // Chapter 14 §6.6: single notes always require per-item approval because recipients are picked individually.
    standing_kind: null,
    text_kind: draft.text_kind,
    venue_id: draft.venue_id,
    mailbox_id: payload.mailbox.id,
    route: 'api',
    sends_total: 1,
    note: input.note ?? null,
    ...(input.waits_because === undefined ? {} : { waits_because: input.waits_because }),
  };
}

/** Approved: the send job takes it up. Whatever became of the person since is asked again first. */
export async function sendNote(
  ctx: WriteContext,
  { approval_id, payload, leaves_at, product_id }: ApprovedItem<NotePayload>,
): Promise<Wire<MainData<'outreach.note_send'>>> {
  const { draft, mailbox, payload: now } = await readNote(ctx, payload.draft_version_id);
  if (now.to !== payload.to || now.mailbox.id !== payload.mailbox.id) {
    throw refuse.state('for another address by now', 'Ask for it again.', 'outreach.note_send');
  }
  await checkMailboxAgain(ctx, mailbox);
  await ctx.enqueue({
    kind: 'send.approved',
    payload: { approval_id },
    key: `send.approved:${approval_id}`,
    queue: `mailbox:${payload.mailbox.id}`,
    run_at: leaves_at,
  });
  ctx.record({ kind: 'draft', id: draft.id, product_id });
  ctx.audit({ details: { approval_id, person_id: payload.person.id } });
  return {
    approval_id,
    draft_id: draft.id,
    person: payload.person,
    mailbox_id: payload.mailbox.id,
    leaves_at,
  };
}
