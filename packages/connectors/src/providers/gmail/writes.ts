/**
 * What is written through Gmail: a mail that was released, and labels where the organization turned them on.
 * Chapter 14 sections 4.1 and 6.5.
 *
 * Gmail takes no key of ours with a mail, so a second try looks among the sent mails first. A mail that is
 * there with the same person, subject and words is the one.
 *
 * https://developers.google.com/workspace/gmail/api/guides/sending
 * https://developers.google.com/workspace/gmail/api/guides/threads
 * https://developers.google.com/workspace/gmail/api/guides/labels
 */
import { z } from 'zod';
import { type ConnectorContext, read, write } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { moment } from '../../core/fields.ts';
import {
  addressSchema,
  api,
  idSchema,
  mailboxOf,
  mailIdSchema,
  provider,
  sendingLimit,
  unkept,
} from './client.ts';
import { composeMail } from './compose.ts';
import { headerOf, readFull, readHeaders, textOf } from './message.ts';
import { seconds } from './reads.ts';
import { decodeHeader, readAddress, sameWords } from './words.ts';

/** No sign that ends a line: a header could be written into the mail with it. */
const oneLine = (most: number) =>
  z
    .string()
    .trim()
    .max(most)
    .refine((text) => !/\p{Cc}/u.test(text), 'It has to be one line of text');

const mailFields = {
  /** The person whose mailbox it is, as the reader sees them. */
  sender_name: oneLine(100).min(1),
  /** Optional verified sendAs alias or collaborative group address on the backing Gmail connection. */
  from_address: addressSchema.optional(),
  to: z.strictObject({ name: oneLine(200).default(''), address: addressSchema }),
  subject: oneLine(500).min(1),
  text: z.string().trim().min(1).max(50_000),
  /** For a mail in a thread: Gmail's id of the thread, and the `Message-ID` that is answered. */
  reply: z
    .strictObject({
      thread_id: idSchema,
      in_reply_to: mailIdSchema,
      /** The oldest first. Left out: the one that is answered. */
      references: z.array(mailIdSchema).max(30).optional(),
    })
    .nullable()
    .default(null),
};
interface MailLooks {
  readonly subject: string;
  readonly reply: unknown;
}
const startsHonest = ({ subject, reply }: MailLooks) => reply !== null || !/^re\s*:/i.test(subject);
const notHonest = { error: 'A first message never starts with "Re:"', path: ['subject'] };

const sendSchema = z
  .strictObject({
    ...mailFields,
    /** Only for a mailbox with the header switched on: `mailboxes.header_unsubscribe`. */
    unsubscribe_url: z
      .url({ protocol: /^https$/ })
      // A parser of addresses passes over a line end inside one, and a header would begin there.
      .regex(/^[!-;=?-~]+$/)
      .max(500)
      .nullable()
      .default(null),
  })
  .refine(startsHonest, notHonest);

const sentSchema = z.strictObject({
  message_id: z.string(),
  thread_id: z.string(),
  /** Its `Message-ID`, which the next step answers. Null when Gmail did not say it in time: `thread` has it. */
  mail_id: z.string().nullable(),
  sent_at: z.iso.datetime(),
});
type Sent = z.infer<typeof sentSchema>;

type Looked = Pick<z.infer<typeof sendSchema>, 'to' | 'subject' | 'text' | 'reply'>;

/**
 * The mail among those that were sent to this person since then, or null. The owner of the mailbox may have
 * written to the same person: such a mail is told by its two headers, and is not opened.
 */
async function findSent(context: ConnectorContext, mail: Looked, since: Date): Promise<Sent | null> {
  const { body } = await context.http.send({
    url: `${api}/messages`,
    // A minute before, for the clocks of the two sides.
    query: { q: `in:sent to:${mail.to.address} after:${seconds(since, 60)}`, maxResults: 20 },
    answer: z.object({
      messages: z.array(z.object({ id: idSchema, threadId: z.string() })).default([]),
      resultSizeEstimate: z.int(),
    }),
  });
  for (const { id, threadId } of body.messages) {
    if (mail.reply !== null && mail.reply.thread_id !== threadId) continue;
    const { payload } = await readHeaders(context, id, ['To', 'Subject'], await unkept(context));
    const isLike =
      readAddress(headerOf(payload.headers, 'To'))?.address === mail.to.address &&
      sameWords(decodeHeader(headerOf(payload.headers, 'Subject') ?? ''), mail.subject);
    if (!isLike) continue;
    const message = await readFull(context, id);
    if (!sameWords(await textOf(context, message), mail.text)) continue;
    return {
      message_id: id,
      thread_id: message.threadId,
      mail_id: headerOf(message.payload.headers, 'Message-ID'),
      sent_at: message.internalDate.toISOString(),
    };
  }
  return null;
}

/** A pause of hours before the next mail is the account's own limit, however Gmail words it. */
const limitMs = 10 * 60_000;

async function deliver(context: ConnectorContext, json: { raw: string; threadId?: string }) {
  try {
    const { body } = await context.http.send({
      method: 'POST',
      url: `${api}/messages/send`,
      json,
      answer: z.object({ id: z.string().min(1), threadId: z.string().min(1) }),
    });
    return body;
  } catch (error) {
    if (!(error instanceof ConnectorError) || error.kind !== 'rate_limited' || error.status === null)
      throw error;
    const { retry_at, status, message, happened } = error;
    if (retry_at === null || retry_at.getTime() - context.clock.now().getTime() < limitMs) throw error;
    throw new ConnectorError('invalid', message, {
      provider,
      status,
      retry_at,
      happened,
      code: sendingLimit,
    });
  }
}

const send = write({
  args: sendSchema,
  answer: sentSchema,
  capability: 'mail.send',
  repeat: 'find',
  find: (context, mail, { since }) => findSent(context, mail, since),
  async run(context, { sender_name, from_address, to, subject, text, reply, unsubscribe_url }) {
    const raw = composeMail({
      from: { name: sender_name, address: from_address ?? mailboxOf(context) },
      to,
      subject,
      text,
      in_reply_to: reply?.in_reply_to ?? null,
      references: reply === null ? [] : (reply.references ?? [reply.in_reply_to]),
      unsubscribe_url,
    });
    const { id, threadId } = await deliver(context, {
      raw: Buffer.from(raw).toString('base64url'),
      ...(reply === null ? {} : { threadId: reply.thread_id }),
    });
    const sent = { message_id: id, thread_id: threadId };
    try {
      const { payload, internalDate } = await readHeaders(context, id, ['Message-ID']);
      const at = internalDate ?? context.clock.now();
      return { ...sent, mail_id: headerOf(payload.headers, 'Message-ID'), sent_at: at.toISOString() };
    } catch (error) {
      // The mail has left. Nothing that fails after it may look like a mail that did not.
      if (!(error instanceof ConnectorError)) throw error;
      return { ...sent, mail_id: null, sent_at: context.clock.now().toISOString() };
    }
  },
});

/** Whether a mail that was approved has left already: after a restore, when our own record of it is gone. */
export const sent = read({
  args: z.strictObject({
    to: addressSchema,
    subject: mailFields.subject,
    text: mailFields.text,
    thread_id: idSchema.nullable().default(null),
    since: moment,
  }),
  capability: 'mail.read',
  async run(context, { to, subject, text, thread_id, since }) {
    const reply = thread_id === null ? null : { thread_id, in_reply_to: '' };
    const mail = { to: { name: '', address: to }, subject, text, reply };
    return { sent: await findSent(context, mail, new Date(since)) };
  },
});

// ------------------------------------------------------------------------------------------------------- labels

const labelName = oneLine(200).min(1);
const labelsSchema = z.object({
  labels: z.array(z.object({ id: z.string().min(1), name: z.string(), type: z.string().default('user') })),
});

async function readLabels(context: ConnectorContext) {
  const { body } = await context.http.send({
    url: `${api}/labels`,
    query: { fields: 'labels(id,name,type)' },
    answer: labelsSchema,
  });
  // Gmail tells no two labels apart by capitals. Its own ones, such as the inbox, are never touched.
  return new Map(
    body.labels
      .filter(({ type }) => type === 'user')
      .map(({ id, name }) => [name.toLowerCase(), id] as const),
  );
}

async function makeLabel(context: ConnectorContext, name: string): Promise<string> {
  const { status, body } = await context.http.send({
    method: 'POST',
    url: `${api}/labels`,
    json: { name, labelListVisibility: 'labelShow', messageListVisibility: 'show' },
    // The name is taken when the first one arrived after all.
    repeat: 'safe',
    also_ok: [409],
    answer: z.object({ id: z.string().optional() }),
  });
  const id = status === 409 ? (await readLabels(context)).get(name.toLowerCase()) : body.id;
  if (id !== undefined) return id;
  throw new ConnectorError('invalid', `Gmail did not make the label ${name}`, { provider, status });
}

const label = write({
  args: z
    .strictObject({
      thread_id: idSchema,
      add: z.array(labelName).max(20).default([]),
      remove: z.array(labelName).max(20).default([]),
    })
    .refine(({ add, remove }) => add.length + remove.length > 0, 'It names no label'),
  answer: z.strictObject({ thread_id: z.string() }),
  capability: 'mail.labels',
  repeat: 'safe',
  async run(context, { thread_id, add, remove }) {
    const known = await readLabels(context);
    const addLabelIds: string[] = [];
    for (const name of add) {
      addLabelIds.push(known.get(name.toLowerCase()) ?? (await makeLabel(context, name)));
    }
    const removeLabelIds = remove.flatMap((name) => known.get(name.toLowerCase()) ?? []);
    if (addLabelIds.length + removeLabelIds.length === 0) return { thread_id };
    await context.http.send({
      method: 'POST',
      url: `${api}/threads/${thread_id}/modify`,
      query: { fields: 'id' },
      json: { addLabelIds, removeLabelIds },
      repeat: 'safe',
      answer: z.object({ id: z.string() }),
    });
    return { thread_id };
  },
});

export const mailWrites = { send, label };
