/**
 * One mail that was approved, from the mailbox of a member, to one person of a lead. Chapter 14 sections 4.1, 6.5,
 * 7 and 17, chapter 21 section 11.
 *
 * Gmail writes a `Message-ID` of its own over any that is sent with a mail, so a second try finds the mail by its
 * person, its subject and its words, and the id that Gmail gave is kept for the next answer.
 */

import { writeLine } from '@superseo/api/leads';
import { type ApprovalRow, deskOf } from '@superseo/api/release';
import { orgFileKey, type PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { z } from 'zod';
import type { WriteContext } from '../api.ts';
import type { JobContext } from '../context.ts';
import { GiveUpError, later } from '../define.ts';
import type { Carrier } from './leave.ts';

export interface Mail {
  readonly mailbox_id: string;
  readonly to: { readonly name: string; readonly address: string };
  readonly subject: string;
  /** Whole, as it was approved: the opt-out line at its end is part of it. */
  readonly body: string;
  /** Our own thread that it goes on in, `mail_threads.id`. Null: it opens one. */
  readonly thread_id: string | null;
  readonly lead_id: string;
  readonly lead_person_id: string | null;
  readonly sequence_id?: string;
  readonly sequence_message_id?: string;
}

export interface SentMail {
  /** `mail_threads.id` and `mail_messages.id`. */
  readonly thread_id: string;
  readonly message_id: string;
  readonly gmail_message_id: string;
  /** Its `Message-ID`, for `sequence_messages.rfc_message_id`. Null when Gmail did not say it in time. */
  readonly rfc_message_id: string | null;
  readonly sent_at: Date;
}

export interface MailItem {
  /** The mail, in the transaction that marks the item as leaving. */
  readonly read: (ctx: WriteContext, row: ApprovalRow) => Promise<Mail>;
  /** The rest that changes with it: the thread that was answered, the step of the sequence. */
  readonly record?: (ctx: WriteContext, row: ApprovalRow, sent: SentMail) => Promise<void>;
  readonly refused?: Carrier<never, never>['refused'];
}

const sentSchema = z.object({
  message_id: z.string(),
  thread_id: z.string(),
  mail_id: z.string().nullable(),
  sent_at: z.coerce.date(),
});
const threadSchema = z.object({
  message_ids: z.array(z.string()),
  messages: z.array(
    z.object({
      id: z.string(),
      direction: z.enum(['inbound', 'outbound']),
      happened_at: z.string(),
      headers: z.record(z.string(), z.string()),
    }),
  ),
});

/** The link of the opt-out line (14 section 7), for the header of a mailbox that has it switched on. */
const optOutLink = /https:\/\/\S+\/u\/[\w-]+/g;
/** Long enough for the sync to read what came and to stop what it stops. */
const syncedAfterMs = 2 * 60_000;
const mostReferences = 30;
const wholeId = /^<[^<>\s]+>$/;

interface Prepared {
  readonly mail: Mail;
  readonly connection_id: string;
  readonly address: string;
  readonly sender_name: string;
  readonly unsubscribe_url: string | null;
  readonly thread: {
    readonly gmail_thread_id: string;
    /** The oldest first, with the `Message-ID` where it is known. */
    readonly known: readonly { readonly id: string; readonly at: Date; readonly mail_id: string | null }[];
  } | null;
  /** The id of the message, or of the approval of a single one: the id of the file of its text. */
  readonly file_id: string;
}

async function prepare(ctx: WriteContext, mail: Mail, file_id: string): Promise<Prepared> {
  const { trx, orgId } = ctx;
  const mailbox = await trx
    .selectFrom('mailboxes')
    .select(['connection_id', 'address', 'sender_name', 'header_unsubscribe'])
    .where('org_id', '=', orgId)
    .where('id', '=', mail.mailbox_id)
    .executeTakeFirstOrThrow();
  if (mailbox.connection_id === null) throw new GiveUpError('The mailbox has no connection');
  const thread =
    mail.thread_id === null
      ? null
      : await trx
          .selectFrom('mail_threads')
          .select('gmail_thread_id')
          .where('org_id', '=', orgId)
          .where('id', '=', mail.thread_id)
          .executeTakeFirstOrThrow();
  const known =
    mail.thread_id === null
      ? []
      : await trx
          .selectFrom('mail_messages')
          .select(['gmail_message_id as id', 'happened_at as at', 'headers'])
          .where('org_id', '=', orgId)
          .where('thread_id', '=', mail.thread_id)
          .orderBy('happened_at')
          .orderBy('id')
          .execute();
  return {
    mail,
    file_id,
    connection_id: mailbox.connection_id,
    address: mailbox.address,
    sender_name: mailbox.sender_name || mailbox.address,
    unsubscribe_url: mailbox.header_unsubscribe ? (mail.body.match(optOutLink)?.at(-1) ?? null) : null,
    thread:
      thread === null
        ? null
        : {
            ...thread,
            known: known.map(({ id, at, headers }) => ({
              id,
              at,
              mail_id: (headers as Record<string, string>)['message-id'] ?? null,
            })),
          },
  };
}

/**
 * The thread as Gmail has it now (14 section 17). Something from the other side that is not stored yet stops the
 * mail: the sync reads it, and by then the sequence has stopped or the answer is out of date.
 */
async function readThread(
  ctx: JobContext,
  orgId: string,
  { connection_id, thread }: Prepared,
  since: Date | null,
) {
  if (thread === null) return { fresh: false, reply: null };
  const { gmail_thread_id, known } = thread;
  const { answer } = await ctx.ports.connectors.host.read(orgId, {
    provider: 'gmail',
    connection_id,
    method: 'thread',
    // One whose Message-ID was not told is read again for it.
    args: {
      thread_id: gmail_thread_id,
      known_ids: known.filter(({ mail_id }) => mail_id !== null).map(({ id }) => id),
    },
    keep_raw: false,
  });
  const { message_ids, messages } = threadSchema.parse(answer);
  const stored = new Set(known.map(({ id }) => id));
  const ids = new Map([
    ...known.map(({ id, mail_id }) => [id, mail_id] as const),
    ...messages.map(({ id, headers }) => [id, headers['message-id'] ?? null] as const),
  ]);
  // What came after a try that was cut is no part of what that try answered, and the same is asked again.
  const isOld = (at: Date) => since === null || at < since;
  const old = new Set([
    ...known.filter(({ at }) => isOld(at)).map(({ id }) => id),
    ...messages.filter(({ happened_at }) => isOld(new Date(happened_at))).map(({ id }) => id),
  ]);
  const references = message_ids
    .filter((id) => old.has(id))
    .map((id) => ids.get(id) ?? null)
    .filter((id): id is string => id !== null && wholeId.test(id));
  const in_reply_to = references.at(-1);
  if (in_reply_to === undefined) throw new Error('Gmail named no message of the thread to answer');
  return {
    fresh: messages.some(({ id, direction }) => direction === 'inbound' && !stored.has(id)),
    reply: { thread_id: gmail_thread_id, in_reply_to, references: references.slice(-mostReferences) },
  };
}

/** The text of a mail, in a file of the organization. The same id again is the same file. */
export async function storeMailText(
  ctx: JobContext,
  orgId: string,
  file: { readonly id: string; readonly text: string },
): Promise<string> {
  const { id, text } = file;
  const key = orgFileKey(orgId, 'mail', id);
  const content_type = 'text/plain; charset=utf-8';
  await ctx.inOrg(orgId, async ({ trx }) => {
    await trx
      .insertInto('files')
      .values({ id, org_id: orgId, kind: 'capture', name: 'A mail', r2_key: key, content_type })
      .onConflict((oc) => oc.column('id').doNothing())
      .execute();
  });
  const { size_bytes } = await ctx.ports.files.put({ key, body: Buffer.from(text), content_type });
  await ctx.inOrg(orgId, async (call) => {
    const { state } = await call.trx
      .selectFrom('files')
      .select('state')
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    if (state !== 'preparing') return;
    await ctx.ports.machines.transition(call, { table: 'files', id, to: 'ready', set: { size_bytes } });
  });
  return id;
}

/** Which thread it stands in. A mail that opens one makes its row. */
async function threadOf(ctx: WriteContext, mail: Mail, row: ApprovalRow, gmail_thread_id: string, at: Date) {
  const { trx, orgId } = ctx;
  if (mail.thread_id !== null) {
    await trx
      .updateTable('mail_threads')
      .set({ last_message_at: at })
      .where('org_id', '=', orgId)
      .where('id', '=', mail.thread_id)
      .execute();
    return mail.thread_id;
  }
  const made = await trx
    .insertInto('mail_threads')
    .values({
      id: ctx.ids.next(),
      org_id: orgId,
      mailbox_id: mail.mailbox_id,
      lead_id: mail.lead_id,
      lead_person_id: mail.lead_person_id,
      sequence_id: mail.sequence_id ?? null,
      gmail_thread_id,
      subject: mail.subject,
      approval_id: mail.sequence_id === undefined ? row.id : null,
      last_message_at: at,
    })
    .onConflict((oc) => oc.constraint('mail_threads_gmail_key').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (made !== undefined) {
    const { product_id } = row;
    await ctx.created({ table: 'mail_threads', id: made.id, state: 'awaiting_reply', product_id });
    return made.id;
  }
  const { id } = await trx
    .selectFrom('mail_threads')
    .select('id')
    .where('org_id', '=', orgId)
    .where('mailbox_id', '=', mail.mailbox_id)
    .where('gmail_thread_id', '=', gmail_thread_id)
    .executeTakeFirstOrThrow();
  return id;
}

type Answer = z.output<typeof sentSchema>;

async function recordMail(
  ctx: WriteContext,
  row: ApprovalRow,
  { mail, address, file_id }: Prepared,
  { message_id: gmail_message_id, thread_id: gmail_thread_id, mail_id, sent_at }: Answer,
): Promise<SentMail> {
  const { trx, orgId } = ctx;
  const thread_id = await threadOf(ctx, mail, row, gmail_thread_id, sent_at);
  const { id: message_id } = await trx
    .insertInto('mail_messages')
    .values({
      id: ctx.ids.next(),
      org_id: orgId,
      thread_id,
      gmail_message_id,
      direction: 'outbound',
      from_address: address,
      headers: json(mail_id === null ? {} : { 'message-id': mail_id }),
      body_file_id: file_id,
      happened_at: sent_at,
      sequence_message_id: mail.sequence_message_id ?? null,
    })
    // The sync may have seen it in the thread before this was written down.
    .onConflict((oc) =>
      oc.constraint('mail_messages_gmail_key').doUpdateSet({
        body_file_id: file_id,
        sequence_message_id: mail.sequence_message_id ?? null,
      }),
    )
    .returning('id')
    .executeTakeFirstOrThrow();
  // Sequence cooldown starts when the sequence finishes (14 §5.3), recorded in sequence_mail_jobs/place.ts.
  if (mail.lead_person_id !== null && mail.sequence_id === undefined) {
    await trx
      .updateTable('lead_people')
      .set({ last_written_at: sent_at })
      .where('org_id', '=', orgId)
      .where('id', '=', mail.lead_person_id)
      .execute();
  }
  await writeLine(deskOf(ctx), mail.lead_id, {
    kind: 'message_sent',
    happened_at: sent_at,
    task_id: row.task_id,
    sequence_id: mail.sequence_id ?? null,
    thread_id,
    details: { message_id },
  });
  return { thread_id, message_id, gmail_message_id, rfc_message_id: mail_id, sent_at };
}

/** The carrier of a mail, for `leave`: a single note, an answer in a thread, or a message of a sequence. */
export const mailCarrier = ({ read, record, refused }: MailItem): Carrier<Prepared, Answer> => ({
  prepare: async (ctx, row) => {
    const mail = await read(ctx, row);
    return prepare(ctx, mail, mail.sequence_message_id ?? row.id);
  },
  async look({ ctx, row, before }, { mail, connection_id, thread, file_id }) {
    const { answer } = await ctx.ports.connectors.host.read(row.org_id, {
      provider: 'gmail',
      connection_id,
      method: 'sent',
      args: {
        to: mail.to.address,
        subject: mail.subject,
        text: mail.body,
        thread_id: thread?.gmail_thread_id ?? null,
        since: (before.since ?? ctx.clock.now()).toISOString(),
      },
      keep_raw: false,
    });
    const { sent } = z.object({ sent: sentSchema.nullable() }).parse(answer);
    if (sent !== null) await storeMailText(ctx, row.org_id, { id: file_id, text: mail.body });
    return sent;
  },
  async send({ ctx, row, write, before }, prepared) {
    const { org_id } = row;
    const { mail, connection_id, address, sender_name, unsubscribe_url, file_id } = prepared;
    if (before.state === 'done') {
      await storeMailText(ctx, org_id, { id: file_id, text: mail.body });
      return sentSchema.parse(before.answer);
    }
    const { fresh, reply } = await readThread(ctx, org_id, prepared, before.since);
    if (fresh) {
      await ctx.inOrg(org_id, (call: PortCall<Trx>) =>
        call.enqueue({
          kind: 'mail.sync',
          payload: { mailbox_id: mail.mailbox_id },
          key: `mail.sync:${mail.mailbox_id}`,
          queue: `mailbox:${mail.mailbox_id}`,
        }),
      );
      const at = new Date(ctx.clock.now().getTime() + syncedAfterMs);
      return later(at, 'They wrote in the thread, and that is read first');
    }
    await storeMailText(ctx, org_id, { id: file_id, text: mail.body });
    const { to, subject, body: text } = mail;
    return sentSchema.parse(
      await write({
        connection_id,
        method: 'send',
        args: { sender_name, from_address: address, to, subject, text, reply, unsubscribe_url },
      }),
    );
  },
  async record(ctx, row, answer, prepared) {
    const sent = await recordMail(ctx, row, prepared, answer);
    await record?.(ctx, row, sent);
  },
  ...(refused === undefined ? {} : { refused }),
});
