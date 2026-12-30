/**
 * What is read of a mailbox. Chapter 14 section 4.1: the threads that the platform started, the mails that
 * answer one of its own, and the delivery reports about them. Of every other mail three headers, and nothing
 * else: the requests below do not even ask Google for its subject or its preview.
 *
 * https://developers.google.com/workspace/gmail/api/guides/sync
 * https://developers.google.com/workspace/gmail/api/guides/push
 */
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { cursor, moment } from '../../core/fields.ts';
import { readPages } from '../../core/pages.ts';
import { addressSchema, api, historyIdSchema, idSchema, mailboxOf, mailIdSchema, problem } from './client.ts';
import { readProfile } from './connect.ts';
import { headerOf, mailIdsIn, readFull, readHeaders, readMail } from './message.ts';
import { readAddress } from './words.ts';

const mostPages = 20;
const ofPage = 500;
/** The mails that one read opens. Each costs a part of the mailbox's quota of a minute. */
const mostMails = 50;

export const seconds = (moment: string | Date, less = 0) =>
  Math.floor(new Date(moment).getTime() / 1000) - less;

// ------------------------------------------------------------------------------------------------ the mailbox

const consumerDomains = ['gmail.com', 'googlemail.com'];

const mailbox = read({
  args: z.strictObject({ from_address: addressSchema.optional() }),
  capability: 'mail.read',
  /** For the sending checks: the name that people see, verified sendAs aliases, and free-account status. */
  async run(context, { from_address }) {
    const { body } = await context.http.send({
      url: `${api}/settings/sendAs`,
      query: { fields: 'sendAs(sendAsEmail,displayName,isPrimary,verificationStatus)' },
      answer: z.object({
        sendAs: z.array(
          z.object({
            sendAsEmail: z.string(),
            displayName: z.string().default(''),
            isPrimary: z.boolean().default(false),
            verificationStatus: z.string().optional(),
          }),
        ),
      }),
    });
    const { address, history_id } = await readProfile(context);
    const chosen = (from_address ?? address).toLowerCase();
    const matched =
      body.sendAs.find((one) => one.sendAsEmail.toLowerCase() === chosen) ??
      body.sendAs.find(({ isPrimary }) => isPrimary);
    const domain = chosen.slice(chosen.lastIndexOf('@') + 1);
    const send_as = body.sendAs
      .filter(
        (one) =>
          one.isPrimary || one.verificationStatus === undefined || one.verificationStatus === 'accepted',
      )
      .map((one) => ({
        address: one.sendAsEmail.toLowerCase(),
        display_name: one.displayName,
        is_primary: one.isPrimary,
      }));
    return {
      address,
      domain,
      /** Empty when the person set none. */
      sender_name: matched?.displayName ?? '',
      is_consumer: consumerDomains.includes(domain),
      /** Where `changes` goes on from, for a mailbox that was just connected. */
      history_id,
      send_as,
    };
  },
});

// ------------------------------------------------------------------------------------------------ what is new

const listedSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  labelIds: z.array(z.string()).default([]),
});
const historySchema = z.object({
  history: z
    .array(
      z.object({
        id: historyIdSchema,
        messagesAdded: z.array(z.object({ message: listedSchema })).default([]),
      }),
    )
    .default([]),
  historyId: historyIdSchema,
  nextPageToken: z.string().optional(),
});

/** What a new mail is known by. Whose thread it is in decides what may be read of it. */
export interface NewMail {
  readonly id: string;
  readonly thread_id: string;
  /** `outbound`: it was sent from this mailbox, by the platform or by the person themselves. */
  readonly direction: 'inbound' | 'outbound';
}

const changes = read({
  args: z.strictObject({ since: historyIdSchema }),
  capability: 'mail.read',
  async run(context, { since }) {
    const page = async (from: string | null) => {
      const { body } = await context.http.send({
        url: `${api}/history`,
        query: { startHistoryId: since, historyTypes: 'messageAdded', maxResults: ofPage, pageToken: from },
        answer: historySchema,
      });
      return { items: [body], next: body.nextPageToken ?? null };
    };
    let found: Awaited<ReturnType<typeof readPages<z.infer<typeof historySchema>, string>>>;
    try {
      found = await readPages({ provider: 'gmail', page, most_pages: mostPages });
    } catch (error) {
      if (!isConnectorError(error, 'not_found')) throw error;
      // Google keeps the changes for a week, and seldom for a few hours only.
      return { is_expired: true, is_complete: false, history_id: null, messages: [] };
    }
    const messages = new Map<string, NewMail>();
    let last = BigInt(since);
    for (const { history } of found.items) {
      for (const { id, messagesAdded } of history) {
        if (BigInt(id) > last) last = BigInt(id);
        for (const { message } of messagesAdded) {
          if (message.labelIds.includes('DRAFT')) continue;
          const direction = message.labelIds.includes('SENT') ? 'outbound' : 'inbound';
          messages.set(message.id, { id: message.id, thread_id: message.threadId, direction });
        }
      }
    }
    // The first page's point is from before the others were read, so nothing that came meanwhile is missed.
    const now = BigInt(found.items[0]?.historyId ?? since);
    const is_complete = found.next === null;
    const history_id = String(is_complete && now > last ? now : last);
    return { is_expired: false, is_complete, history_id, messages: [...messages.values()] };
  },
});

const received = read({
  args: z.strictObject({ since: moment, cursor }),
  capability: 'mail.read',
  /** Every mail that came in since then, spam with it: for a mailbox whose changes Google no longer has. */
  async run(context, { since, cursor }) {
    const { items, next } = await readPages({
      provider: 'gmail',
      from: cursor,
      most_pages: mostPages,
      async page(token: string | null) {
        const { body } = await context.http.send({
          url: `${api}/messages`,
          query: {
            q: `after:${seconds(since)} -in:sent -in:drafts -in:chats`,
            includeSpamTrash: true,
            maxResults: ofPage,
            pageToken: token,
          },
          answer: z.object({
            messages: z.array(listedSchema).default([]),
            nextPageToken: z.string().optional(),
            resultSizeEstimate: z.int(),
          }),
        });
        return { items: body.messages, next: body.nextPageToken ?? null };
      },
    });
    return {
      messages: items.map(({ id, threadId }): NewMail => ({ id, thread_id: threadId, direction: 'inbound' })),
      next_cursor: next,
    };
  },
});

// -------------------------------------------------------------------------------------- mails of other threads

const threeHeaders = ['In-Reply-To', 'References', 'Auto-Submitted'] as const;

async function threeOf(context: ConnectorContext, id: string) {
  const { threadId, payload } = await readHeaders(context, id, threeHeaders);
  const header = (name: (typeof threeHeaders)[number]) => headerOf(payload.headers, name);
  return {
    id,
    thread_id: threadId,
    /** The ids of the mails that it answers, or reports about. */
    answers: [...new Set([...mailIdsIn(header('In-Reply-To')), ...mailIdsIn(header('References'))])],
    auto_submitted: header('Auto-Submitted'),
  };
}

const headers = read({
  args: z.strictObject({ message_ids: z.array(idSchema).min(1).max(mostMails) }),
  capability: 'mail.read',
  async run(context, { message_ids }) {
    const messages: Awaited<ReturnType<typeof threeOf>>[] = [];
    const gone: string[] = [];
    for (const id of message_ids) {
      try {
        messages.push(await threeOf(context, id));
      } catch (error) {
        // The person deleted it since.
        if (!isConnectorError(error, 'not_found')) throw error;
        gone.push(id);
      }
    }
    return { messages, gone };
  },
});

const message = read({
  args: z.strictObject({
    message_id: idSchema,
    /** The `Message-ID` of our own mails that it may answer. */
    sent_mail_ids: z.array(mailIdSchema).min(1).max(500),
  }),
  capability: 'mail.read',
  /** It is opened only when its own headers say that it answers one of those. Otherwise the answer is null. */
  async run(context, { message_id, sent_mail_ids }) {
    const { answers } = await threeOf(context, message_id);
    if (!answers.some((id) => sent_mail_ids.includes(id))) return { message: null };
    return { message: await readMail(context, await readFull(context, message_id)) };
  },
});

// ------------------------------------------------------------------------------------------------ our threads

const thread = read({
  args: z.strictObject({
    /** One that the platform started: `mail_threads.gmail_thread_id`. */
    thread_id: idSchema,
    /** Those that are stored already. They are not opened again. */
    known_ids: z.array(idSchema).max(1_000).default([]),
  }),
  capability: 'mail.read',
  async run(context, { thread_id, known_ids }) {
    const { body } = await context.http.send({
      url: `${api}/threads/${thread_id}`,
      query: { format: 'minimal', fields: 'id,messages(id,threadId,labelIds)' },
      answer: z.object({ id: z.string(), messages: z.array(listedSchema) }),
    });
    const there = body.messages.filter(({ labelIds }) => !labelIds.includes('DRAFT')).map(({ id }) => id);
    const fresh = there.filter((id) => !known_ids.includes(id));
    const messages = [];
    for (const id of fresh.slice(0, mostMails)) {
      messages.push(await readMail(context, await readFull(context, id)));
    }
    return {
      thread_id,
      /** Every mail that is in it now, the oldest first. */
      message_ids: there,
      /** Those that were not known. */
      messages,
      is_complete: fresh.length <= mostMails,
    };
  },
});

// ------------------------------------------------------------------------------------------------ the DKIM check

const signature = read({
  args: z.strictObject({ message_id: idSchema, from_address: addressSchema.optional() }),
  capability: 'mail.read',
  /** Of the test mail that the mailbox sent to itself (chapter 14 section 4.2). The key is in the DNS. */
  async run(context, { message_id, from_address }) {
    const { labelIds, payload } = await readHeaders(context, message_id, [
      'From',
      'DKIM-Signature',
      'Authentication-Results',
    ]);
    const from = readAddress(headerOf(payload.headers, 'From'));
    const allowed = new Set(
      [mailboxOf(context), ...(from_address === undefined ? [] : [from_address])].map((one) =>
        one.toLowerCase(),
      ),
    );
    if (from === null || !allowed.has(from.address.toLowerCase())) {
      throw problem('invalid', 'Only the signature of a mail from this mailbox itself is read');
    }
    const signatures = payload.headers
      .filter(({ name }) => name.toLowerCase() === 'dkim-signature')
      .map(({ value }) => {
        const tag = (name: string) =>
          new RegExp(`(?:^|;)\\s*${name}\\s*=\\s*([^;\\s]+)`).exec(value)?.[1]?.toLowerCase() ?? null;
        return { domain: tag('d'), selector: tag('s'), algorithm: tag('a') };
      });
    // The first is the one that Gmail itself wrote.
    const results = headerOf(payload.headers, 'Authentication-Results');
    const verdict = (name: string) =>
      new RegExp(`\\b${name}=(\\w+)`, 'i').exec(results ?? '')?.[1]?.toLowerCase() ?? null;
    const in_inbox = labelIds.includes('INBOX') || labelIds.includes('SENT');
    return { signatures, spf: verdict('spf'), dkim: verdict('dkim'), dmarc: verdict('dmarc'), in_inbox };
  },
});

// ------------------------------------------------------------------------------------------------ push notices

const topicSchema = z.string().regex(/^projects\/[^/]+\/topics\/[^/]+$/);

const watch = read({
  args: z.strictObject({}),
  capability: 'mail.read',
  /** Asks Gmail for its notices, or for a longer time of them. It changes nothing in the mailbox. */
  async run(context) {
    const topic = topicSchema.safeParse(context.app.push_topic);
    if (!topic.success) {
      throw problem('not_connected', 'The platform’s Google app has no topic for the notices of Gmail');
    }
    const { body } = await context.http.send({
      method: 'POST',
      url: `${api}/watch`,
      // A draft that a person is writing would send a notice at every pause.
      json: { topicName: topic.data, labelIds: ['DRAFT'], labelFilterBehavior: 'exclude' },
      repeat: 'safe',
      answer: z.object({
        historyId: historyIdSchema,
        expiration: z.string().regex(/^\d{1,15}$/),
      }),
    });
    return { history_id: body.historyId, expires_at: new Date(Number(body.expiration)).toISOString() };
  },
});

export const mailReads = { mailbox, changes, received, headers, message, thread, signature, watch };
