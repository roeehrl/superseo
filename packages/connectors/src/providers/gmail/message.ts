/** One mail as Gmail gives it, and as the platform reads it. Chapter 14 sections 3.1, 4.1 and 8.1. */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import type { HttpRequest } from '../../core/http.ts';
import { api, unkept } from './client.ts';
import { type Report, readBlocks, readDeliveryStatus, readFeedback, readPlainReport } from './reports.ts';
import {
  decodeBytes,
  decodeHeader,
  type MailAddress,
  readAddress,
  readAddresses,
  textOfHtml,
  tidy,
} from './words.ts';

const headersSchema = z.array(z.object({ name: z.string(), value: z.string() })).default([]);
type Headers = z.infer<typeof headersSchema>;

interface Part {
  mimeType: string;
  filename: string;
  headers: Headers;
  body?: { data?: string | undefined; attachmentId?: string | undefined } | undefined;
  parts: Part[];
}
const partSchema: z.ZodType<Part> = z.lazy(() =>
  z.object({
    mimeType: z.string().default(''),
    filename: z.string().default(''),
    headers: headersSchema,
    body: z.object({ data: z.string().optional(), attachmentId: z.string().optional() }).optional(),
    parts: z.array(partSchema).default([]),
  }),
);

/** Milliseconds since 1970, as text. When Google took the mail, which a sender cannot write themselves. */
const momentSchema = z
  .string()
  .regex(/^\d{1,15}$/)
  .transform((given) => new Date(Number(given)));

const fullSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  labelIds: z.array(z.string()).default([]),
  internalDate: momentSchema,
  payload: partSchema,
});
export type FullMessage = z.infer<typeof fullSchema>;

/** Without the preview text, which Gmail would put beside it. */
const fullFields = 'id,threadId,labelIds,internalDate,payload';

/** All of one mail. No raw copy of it is kept. */
export async function readFull(context: ConnectorContext, id: string): Promise<FullMessage> {
  const { body } = await context.http.send({
    url: `${api}/messages/${id}`,
    query: { format: 'full', fields: fullFields },
    ...(await unkept(context)),
    answer: fullSchema,
  });
  return body;
}

const someSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  labelIds: z.array(z.string()).default([]),
  internalDate: momentSchema.optional(),
  /** A mail that has none of the headers that were asked for comes without any. */
  payload: z.object({ headers: headersSchema }).default({ headers: [] }),
});
export type SomeHeaders = z.infer<typeof someSchema>;

/**
 * The headers that are named here, and nothing else of the mail: no body and no preview. With `unkept` as the
 * last one, no raw copy of them is kept either.
 */
export async function readHeaders(
  context: ConnectorContext,
  id: string,
  names: readonly string[],
  how: Pick<HttpRequest<unknown>, 'headers' | 'authorize'> = {},
) {
  const { body } = await context.http.send({
    url: `${api}/messages/${id}`,
    query: {
      format: 'metadata',
      metadataHeaders: names,
      fields: 'id,threadId,labelIds,internalDate,payload/headers',
    },
    ...how,
    answer: someSchema,
  });
  return body;
}

/** The first of a header, or null. */
export const headerOf = (headers: Headers, name: string): string | null =>
  headers.find((header) => header.name.toLowerCase() === name.toLowerCase())?.value ?? null;

/** The ids in `References` or `In-Reply-To`. */
export const mailIdsIn = (value: string | null): string[] => value?.match(/<[^<>\s]+>/g) ?? [];

/** What `mail_messages.headers` keeps: the thread it belongs to, and whether a program wrote it. */
const keptHeaders = [
  'Message-ID',
  'In-Reply-To',
  'References',
  'Auto-Submitted',
  'Precedence',
  'Return-Path',
  'Reply-To',
  'Delivered-To',
  'X-Original-To',
  'X-Failed-Recipients',
  'X-Autoreply',
  'X-Autorespond',
  'X-Auto-Response-Suppress',
] as const;

export interface MailMessage {
  readonly id: string;
  readonly thread_id: string;
  readonly direction: 'inbound' | 'outbound';
  readonly from: MailAddress | null;
  readonly to: readonly MailAddress[];
  readonly subject: string;
  readonly happened_at: string;
  /** Those of `keptHeaders` that it has, by their names in small letters. */
  readonly headers: Readonly<Record<string, string>>;
  /** Text from outside, for a mail that came in. */
  readonly text: string;
  /** Null for a mail that somebody wrote. */
  readonly report: Report | null;
  /** The names of the files with it. They are not fetched. */
  readonly attachments: readonly string[];
  readonly is_spam: boolean;
}

/** A mail with more parts than this is a trick. */
const mostParts = 200;

/** The parts from the first to the last, without those of a mail that is attached to it. */
function partsOf(payload: Part): Part[] {
  const found: Part[] = [];
  const left = [payload];
  while (left.length > 0 && found.length < mostParts) {
    const part = left.shift() as Part;
    found.push(part);
    if (!isType(part, 'message/rfc822')) left.unshift(...part.parts);
  }
  return found;
}

const isType = (part: Part, type: string) => part.mimeType.toLowerCase() === type;

/** The words of a part. Gmail keeps a long one apart, like a file. */
async function wordsOf(context: ConnectorContext, message: string, part: Part): Promise<string> {
  let data = part.body?.data;
  if (data === undefined && part.body?.attachmentId !== undefined) {
    const { body } = await context.http.send({
      url: `${api}/messages/${message}/attachments/${encodeURIComponent(part.body.attachmentId)}`,
      query: { fields: 'data' },
      ...(await unkept(context)),
      answer: z.object({ data: z.string() }),
    });
    data = body.data;
  }
  if (data === undefined) return '';
  const type = headerOf(part.headers, 'Content-Type') ?? '';
  const charset = /charset\s*=\s*"?([\w.:-]+)/i.exec(type)?.[1] ?? null;
  return decodeBytes(new Uint8Array(Buffer.from(data, 'base64url')), charset);
}

export async function textOf(context: ConnectorContext, { id, payload }: FullMessage): Promise<string> {
  const parts = partsOf(payload).filter(({ filename }) => filename === '');
  const words = async (type: string) =>
    Promise.all(parts.filter((part) => isType(part, type)).map((part) => wordsOf(context, id, part)));
  const plain = tidy((await words('text/plain')).join('\n\n'));
  return plain === '' ? (await words('text/html')).map(textOfHtml).join('\n\n') : plain;
}

/**
 * The fields of a report. A part of it comes as text, as a file, or as parts whose headers are the fields:
 * Gmail's reference does not say which.
 */
async function blocksOf(context: ConnectorContext, id: string, part: Part) {
  if (part.parts.length > 0) {
    const inside = part.parts.map(
      ({ headers }) => new Map(headers.map(({ name, value }) => [name.toLowerCase(), value] as const)),
    );
    const texts = await Promise.all(part.parts.map((inner) => wordsOf(context, id, inner)));
    return [...inside, ...texts.flatMap(readBlocks)];
  }
  return readBlocks(await wordsOf(context, id, part));
}

/** A person may write from postmaster@. A program says that it is one, or takes no answer: RFC 3834, RFC 5321. */
function isOfServer(headers: Headers, from: MailAddress | null): boolean {
  if (from === null || !/^(?:mailer-daemon|postmaster)@/.test(from.address)) return false;
  const automatic = headerOf(headers, 'Auto-Submitted')?.trim() ?? 'no';
  return (
    from.address.startsWith('mailer-daemon@') ||
    !/^no\b/i.test(automatic) ||
    headerOf(headers, 'Return-Path')?.trim() === '<>'
  );
}

async function reportOf(
  context: ConnectorContext,
  { id, payload }: FullMessage,
  from: MailAddress | null,
  text: string,
): Promise<Report | null> {
  const parts = partsOf(payload);
  const ofType = (type: string) => parts.find((part) => isType(part, type));
  const feedback = ofType('message/feedback-report');
  if (feedback !== undefined) {
    const read = readFeedback(await blocksOf(context, id, feedback));
    if (read !== null) return read;
  }
  const status = ofType('message/delivery-status') ?? ofType('message/global-delivery-status');
  if (status !== undefined) {
    const read = readDeliveryStatus(await blocksOf(context, id, status));
    if (read !== null) return read;
  }
  const failed = headerOf(payload.headers, 'X-Failed-Recipients');
  const isReport = failed !== null || status !== undefined || isOfServer(payload.headers, from);
  return isReport ? readPlainReport(failed, text) : null;
}

export async function readMail(context: ConnectorContext, message: FullMessage): Promise<MailMessage> {
  const { id, threadId, labelIds, internalDate, payload } = message;
  const header = (name: string) => headerOf(payload.headers, name);
  const isOurs = labelIds.includes('SENT');
  const from = readAddress(header('From'));
  const text = await textOf(context, message);
  return {
    id,
    thread_id: threadId,
    direction: isOurs ? 'outbound' : 'inbound',
    from,
    to: readAddresses(header('To')),
    subject: decodeHeader(header('Subject') ?? ''),
    happened_at: internalDate.toISOString(),
    headers: Object.fromEntries(
      keptHeaders.flatMap((name) => {
        const value = header(name);
        return value === null ? [] : [[name.toLowerCase(), value]];
      }),
    ),
    text,
    report: isOurs ? null : await reportOf(context, message, from, text),
    attachments: partsOf(payload).flatMap(({ filename }) => (filename === '' ? [] : [filename])),
    is_spam: labelIds.includes('SPAM'),
  };
}
