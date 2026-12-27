/** One request and its answer, as a raw file and a recording both hold it. */
import { z } from 'zod';

const jsonSchema: z.ZodType<unknown> = z.unknown();

export const exchangeSchema = z.strictObject({
  request: z.strictObject({
    method: z.string(),
    /** The whole address, its parameters included, with no credential in it. */
    url: z.string(),
    /** The body as JSON or as text. Left out when there was none. */
    body: jsonSchema.optional(),
  }),
  response: z.strictObject({
    status: z.int(),
    headers: z.record(z.string(), z.string()),
    /** One of the three. JSON that is written out can be read by a person and compared in a review. */
    json: jsonSchema.optional(),
    text: z.string().optional(),
    base64: z.string().optional(),
  }),
});
export type Exchange = z.infer<typeof exchangeSchema>;

/** The headers that say something about the answer. The others are left out: some hold a session. */
const kept =
  /^(?:content-type|content-encoding|date|etag|last-modified|link|location|retry-after|server-timing|x-next-page|x-total-count|x-restli-id|(?:x-)?ratelimit(?:-.*)?|x-rate-limit-.*|x-ratelimit-.*)$/;

export const keptHeaders = (headers: Headers): Record<string, string> =>
  Object.fromEntries([...headers].filter(([name]) => kept.test(name) && name !== 'content-encoding'));

export function bodyOf(
  bytes: Uint8Array,
  type: string,
): Pick<Exchange['response'], 'json' | 'text' | 'base64'> {
  const isText = /json|text|xml|csv|javascript|x-www-form-urlencoded/i.test(type);
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return { base64: Buffer.from(bytes).toString('base64') };
  }
  // Bytes that happen to be read as text.
  if (!isText && hasControls(text)) return { base64: Buffer.from(bytes).toString('base64') };
  if (/json/i.test(type)) {
    try {
      const json: unknown = JSON.parse(text);
      // Only where nothing is lost, as a number with more digits than JavaScript keeps would be.
      if (JSON.stringify(json).length <= text.length && !hasLongNumber(text)) return { json };
    } catch {
      // Kept as the text it is.
    }
  }
  return { text };
}

const hasLongNumber = (text: string): boolean => /[:[,]\s*-?\d{16,}/.test(text);

export function bytesOf(response: Exchange['response']): Uint8Array<ArrayBuffer> {
  if (response.base64 !== undefined) return new Uint8Array(Buffer.from(response.base64, 'base64'));
  const text = response.text ?? (response.json === undefined ? '' : JSON.stringify(response.json));
  return new Uint8Array(new TextEncoder().encode(text));
}

/** Whether it has a character that no text has: one before the space that is no tab and no line end. */
const hasControls = (text: string): boolean =>
  [...text].some((letter) => letter < ' ' && !'\t\n\r\f\v'.includes(letter));
