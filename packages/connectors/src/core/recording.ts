/**
 * Recordings: the answers of a provider in a file, which a test plays back. Chapter 26 sections 2 and 10.
 *
 * `recorded` ones were taken from the provider with `createRecorder` and are cleaned of tokens, addresses
 * and names. `written` ones were made from the provider's documentation, because nobody could record them
 * yet, and say so. `shapeDifferences` compares a recording with a new answer: the nightly check that says
 * "the recording is out of date".
 */
import { z } from 'zod';
import { bodyOf, bytesOf, type Exchange, exchangeSchema, keptHeaders } from './exchange.ts';
import { redactText, redactValue } from './redact.ts';

export const recordingSchema = z
  .strictObject({
    provider: z.string(),
    /** What it shows: "two pages of reviews", "a day that is missing". */
    name: z.string().min(1),
    origin: z.enum(['recorded', 'written']),
    recorded_at: z.iso.date().nullable(),
    /** For a written one: the documentation it was written from. */
    source: z.string().nullable(),
    exchanges: z.array(exchangeSchema),
  })
  .refine((recording) => (recording.origin === 'recorded') === (recording.recorded_at !== null), {
    error: 'A recorded one has its date, and a written one has none',
  });
export type Recording = z.infer<typeof recordingSchema>;

/** A test asked for something that the recording does not have. It is never taken for a provider's failure. */
export class RecordingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RecordingError';
  }
}

const sorted = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, item]) => [name, sorted(item)]),
  );
};

/** Two requests are the same when this is, whatever the order of their parameters and the credential. */
function signatureOf(request: Exchange['request']): string {
  const url = new URL(redactText(request.url));
  url.searchParams.sort();
  return `${request.method} ${url.href} ${JSON.stringify(sorted(redactValue(request.body)) ?? null)}`;
}

function requestOf(input: Parameters<typeof fetch>[0], init: RequestInit = {}): Exchange['request'] {
  const { method = 'GET', body } = init;
  const type = new Headers(init.headers).get('content-type') ?? '';
  const read = (): unknown => {
    if (body === undefined || body === null) return undefined;
    if (typeof body !== 'string') return `[${(body as Uint8Array).byteLength} bytes]`;
    if (type.includes('x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(body));
    return type.includes('json') ? JSON.parse(body) : body;
  };
  const sent = read();
  return { method, url: String(input), ...(sent === undefined ? {} : { body: sent }) };
}

export interface Replay {
  readonly fetch: typeof fetch;
  /** The requests that were made, with their headers, for a test that looks at what was sent. */
  readonly asked: readonly { readonly request: Exchange['request']; readonly headers: Headers }[];
  /** The exchanges nobody asked for. */
  readonly left: () => readonly Exchange[];
}

/** Answers each exchange once, in the order of the recording among those that are asked the same. */
export function replay(recording: Pick<Recording, 'name' | 'exchanges'>): Replay {
  const left = [...recording.exchanges];
  const asked: { request: Exchange['request']; headers: Headers }[] = [];
  return {
    asked,
    left: () => left,
    fetch: async (input, init) => {
      const request = requestOf(input, init);
      asked.push({ request, headers: new Headers(init?.headers) });
      const signature = signatureOf(request);
      const index = left.findIndex((exchange) => signatureOf(exchange.request) === signature);
      const [found] = index < 0 ? [] : left.splice(index, 1);
      if (found === undefined) {
        const others = left.map((exchange) => `  ${signatureOf(exchange.request)}`).join('\n');
        throw new RecordingError(
          `The recording "${recording.name}" has no answer to\n  ${signature}\nIt has left\n${others || '  nothing'}`,
        );
      }
      const { response } = found;
      const headers = new Headers(response.headers);
      if (!headers.has('content-type') && response.json !== undefined) {
        headers.set('content-type', 'application/json');
      }
      const empty = [204, 205, 304].includes(response.status);
      return new Response(empty ? null : bytesOf(response), { status: response.status, headers });
    },
  };
}

export interface Cleaning {
  /** Names, addresses and ids of the account that was recorded, and what stands in their place. */
  readonly replace?: Readonly<Record<string, string>>;
}

/** Everything a credential could be in, and every mail address, is replaced. The form of the answer stays. */
export function cleanExchange(exchange: Exchange, { replace = {} }: Cleaning = {}): Exchange {
  let text = JSON.stringify({
    request: redactValue(exchange.request),
    response: redactValue(exchange.response),
  });
  const inside = (value: string) => JSON.stringify(value).slice(1, -1);
  for (const [from, to] of Object.entries(replace).sort(([a], [b]) => b.length - a.length)) {
    text = text
      .replaceAll(inside(from), inside(to))
      .replaceAll(encodeURIComponent(from), encodeURIComponent(to));
  }
  text = text.replace(/[\w.+-]+(@|%40)(?!example\.com)[\w-]+(?:\.[\w-]+)+/g, 'person$1example.com');
  return exchangeSchema.parse(JSON.parse(text));
}

/** Wraps a real `fetch` for the length of one recording. Used by hand, against an account of ours. */
export function createRecorder(options: { fetch: typeof fetch } & Cleaning) {
  const exchanges: Exchange[] = [];
  return {
    fetch: (async (input, init) => {
      const response = await options.fetch(input, init);
      const bytes = new Uint8Array(await response.clone().arrayBuffer());
      const { status, headers } = response;
      const body = bodyOf(bytes, headers.get('content-type') ?? '');
      exchanges.push(
        cleanExchange(
          { request: requestOf(input, init), response: { status, headers: keptHeaders(headers), ...body } },
          options,
        ),
      );
      return response;
    }) as typeof fetch,
    recording: (about: { provider: string; name: string; recorded_at: string }): Recording =>
      recordingSchema.parse({ ...about, origin: 'recorded', source: null, exchanges }),
  };
}

/** Every path of a value with its type. The items of a list share one path. */
function shapeOf(
  value: unknown,
  path = '',
  found = new Map<string, Set<string>>(),
): Map<string, Set<string>> {
  const type = value === null ? 'null' : Array.isArray(value) ? 'list' : typeof value;
  found.set(path, (found.get(path) ?? new Set()).add(type));
  if (Array.isArray(value)) for (const item of value) shapeOf(item, `${path}[]`, found);
  else if (type === 'object') {
    for (const [name, item] of Object.entries(value as object)) shapeOf(item, `${path}.${name}`, found);
  }
  return found;
}

/**
 * What of the recorded form is gone from a new answer, or has another type. A new field is no difference,
 * and neither is a list that is empty today.
 */
export function shapeDifferences(recorded: unknown, now: unknown): string[] {
  const before = shapeOf(recorded);
  const after = shapeOf(now);
  const differences: string[] = [];
  for (const [path, types] of before) {
    const parent = path.replace(/(?:\[\]|\.[^.[\]]+)$/, '');
    if (path !== '' && !after.has(parent)) continue;
    const found = after.get(path);
    if (found === undefined) {
      if (!path.endsWith('[]')) differences.push(`${path || 'the answer'} is gone`);
      continue;
    }
    // Null today and a value in the recording, or the other way round, is the same optional field.
    const other = [...found].filter((type) => type !== 'null' && !types.has(type));
    if (other.length > 0 && !(types.size === 1 && types.has('null'))) {
      differences.push(`${path || 'the answer'} was ${[...types].join(' or ')} and is ${other.join(' or ')}`);
    }
  }
  return differences;
}
