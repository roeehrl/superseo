/**
 * The HTTP client of every adapter. It calls only the hosts of its provider, waits for the provider's pace,
 * gives up in time, repeats what can be repeated, hands the raw answer on before anything reads it, and
 * turns every failure into a `ConnectorError` with no credential in it.
 *
 * What it repeats: a read three times. A write only when the first one surely did not happen. Whether a
 * write may be sent again after that is decided in ./writes.ts, and not here.
 */
import type { Clock } from '@superseo/api-contract/primitives';
import { ZodError, type z } from 'zod';
import { ConnectorError, type ConnectorErrorFacts, type ConnectorErrorKind } from './errors.ts';
import { bodyOf, type Exchange, keptHeaders } from './exchange.ts';
import { RecordingError } from './recording.ts';
import type { Redactor } from './redact.ts';

type QueryValue = string | number | boolean | null | undefined;

export interface HttpRequest<Answer> {
  /** GET when it is left out. */
  readonly method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** The whole address. Without its parameters, when `query` has them. */
  readonly url: string;
  /** Null and undefined are left out. A list is sent as the same name again and again. */
  readonly query?: Readonly<Record<string, QueryValue | readonly QueryValue[]>>;
  readonly headers?: Readonly<Record<string, string>>;
  /** At most one of these three. */
  readonly json?: unknown;
  readonly form?: Readonly<Record<string, string>>;
  readonly body?: { readonly type: string; readonly bytes: Uint8Array };
  /** How the answer is read: a schema for JSON. What does not fit it is `unexpected_answer`. */
  readonly answer: z.ZodType<Answer> | 'text' | 'bytes' | 'nothing';
  /** Statuses besides 200 to 299 that are answers and no failures, such as 404 for "not there". */
  readonly also_ok?: readonly number[];
  /**
   * `safe`: sending it twice does no more than sending it once. That is so for a GET unless this says
   * otherwise, and for a POST that only asks, or one with the provider's own idempotency key.
   */
  readonly repeat?: 'safe' | 'once';
  /** False: it is sent without the credential, as the request that fetches a token is. */
  readonly authorize?: boolean;
  /** True: counts toward provider limits marked `writes_only`. */
  readonly writes_content?: true;
  readonly timeout_ms?: number;
  readonly max_bytes?: number;
}

export interface HttpAnswer<Answer> {
  readonly status: number;
  readonly headers: Headers;
  readonly body: Answer;
}

type BodyOf<How> =
  How extends z.ZodType<infer Answer>
    ? Answer
    : How extends 'text'
      ? string
      : How extends 'bytes'
        ? Uint8Array
        : undefined;

export interface Http {
  send<How extends z.ZodType | 'text' | 'bytes' | 'nothing'>(
    request: Omit<HttpRequest<unknown>, 'answer'> & { readonly answer: How },
  ): Promise<HttpAnswer<BodyOf<How>>>;
}

/** What goes out, for an adapter that adds its credential to it. */
export interface OutgoingRequest {
  readonly method: string;
  readonly url: URL;
  readonly headers: Headers;
}

/** What an adapter reads out of a failure in its provider's own form. */
export interface ReadError {
  readonly kind?: ConnectorErrorKind;
  readonly code?: string;
  readonly message?: string;
  readonly retry_at?: Date;
}

export interface FailedAnswer {
  readonly status: number;
  readonly headers: Headers;
  /** The parsed JSON, or the text. */
  readonly body: unknown;
}

/** What a quota is counted by. */
export interface SentRequest {
  readonly method: string;
  readonly url: URL;
  /** Undefined for a request that sends no JSON. */
  readonly json: unknown;
}

export interface HttpOptions {
  readonly provider: string;
  /** The provider's name for a person. */
  readonly name: string;
  /** `api.example.com`, or `*.example.com` for every name under it. */
  readonly hosts: readonly string[];
  /** The platform's own instance: the one address that may be called without https. Never through a redirect. */
  readonly own_origin?: string;
  /** Where a redirect may lead to fetch a file. The credential does not go there. */
  readonly downloads?: readonly string[];
  readonly fetch: typeof fetch;
  readonly clock: Clock;
  readonly redactor: Redactor;
  readonly authorize?: (request: OutgoingRequest) => void | Promise<void>;
  readonly readError?: (answer: FailedAnswer) => ReadError | null;
  /** Waits for the provider's pace. Called before every request, also a repeated one. */
  readonly pace?: (signal?: AbortSignal, kind?: 'all' | 'write') => Promise<void>;
  /** Given every answer as it came, before anything reads it. What it throws ends the call. */
  readonly keep?: (exchange: Exchange) => Promise<void>;
  /** Told of every request that goes out with the credential, a repeated one too: what a quota counts. */
  readonly sent?: (request: SentRequest) => void;
  /** Called when a request that is not safe to repeat has arrived, or may have. */
  readonly arrived?: () => void;
  readonly signal?: AbortSignal;
}

const timeoutMs = 20_000;
const maxBytes = 50 * 1024 * 1024;
/** The waits before the second and the third try. */
const waits = [1_000, 4_000] as const;
/** A longer pause is the caller's: a job is put off, and does not stand still for it. */
const longestWaitMs = 30_000;
const mostRedirects = 5;

/** Failures from before a request could reach the other side. */
const neverArrived = new Set([
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'BLOCKED_ADDRESS',
  'CERT_HAS_EXPIRED',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

const kindOfStatus = (status: number): ConnectorErrorKind => {
  if (status === 401) return 'credential_refused';
  if (status === 403) return 'forbidden';
  if (status === 404 || status === 410) return 'not_found';
  if (status === 408) return 'timeout';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'unavailable';
  return status >= 400 ? 'invalid' : 'unexpected_answer';
};

export const hostMatches = (host: string, patterns: readonly string[]): boolean =>
  patterns.some((pattern) =>
    pattern.startsWith('*.')
      ? host.endsWith(pattern.slice(1)) && host.length > pattern.length - 1
      : host === pattern,
  );

/** `Retry-After`, in seconds or as a date. */
export function readRetryAfter(headers: Headers, now: Date): Date | null {
  const given = headers.get('retry-after')?.trim();
  if (given === undefined || given === '') return null;
  const at = /^\d+(?:\.\d+)?$/.test(given) ? now.getTime() + Number(given) * 1000 : Date.parse(given);
  return Number.isFinite(at) ? new Date(at) : null;
}

export function createHttp(options: HttpOptions): Http {
  const { provider, name, hosts, downloads = [], clock, redactor, keep, pace, signal } = options;

  const failure = (
    kind: ConnectorErrorKind,
    message: string,
    facts: Omit<ConnectorErrorFacts, 'provider'> = {},
  ) => new ConnectorError(kind, redactor.text(message).slice(0, 500), { provider, ...facts });

  function check(url: URL): void {
    if (url.origin === options.own_origin && url.username === '' && url.password === '') return;
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') {
      throw failure('invalid', `${name} is only called over https, with nothing of a sign-in in the address`);
    }
    if (!hostMatches(url.host, hosts)) throw failure('invalid', `${url.host} is not a host of ${name}`);
  }

  /** One request with its redirects. */
  async function attempt(
    request: HttpRequest<unknown>,
    url: URL,
    safe: boolean,
    stop: AbortSignal,
  ): Promise<{ response: Response; bytes: Uint8Array }> {
    const { method = 'GET' } = request;
    const { body, type } = encode(request);
    let at = url;
    for (let hop = 0; ; hop += 1) {
      const ours = hostMatches(at.host, hosts);
      const headers = new Headers({
        accept: 'application/json',
        'user-agent': 'SuperSEO',
        ...request.headers,
      });
      if (type !== null) headers.set('content-type', type);
      if (!ours || at.origin !== url.origin) headers.delete('authorization');
      if (ours && request.authorize !== false) await options.authorize?.({ method, url: at, headers });
      const response = await options.fetch(at.href, {
        method,
        headers,
        body,
        redirect: 'manual',
        signal: stop,
      });
      const to = response.headers.get('location');
      if (response.status < 300 || response.status > 399 || response.status === 304 || to === null) {
        const bytes = await readBytes(response, request.max_bytes ?? maxBytes);
        return { response, bytes };
      }
      await response.body?.cancel();
      const next = new URL(to, at);
      const allowed = hostMatches(next.host, hosts) || hostMatches(next.host, downloads);
      if (!safe || method !== 'GET' || hop >= mostRedirects || next.protocol !== 'https:' || !allowed) {
        throw failure('unexpected_answer', `${name} sent the request on to ${next.host}`, {
          status: response.status,
          happened: safe ? 'no' : 'unknown',
        });
      }
      at = next;
    }
  }

  async function readBytes(response: Response, most: number): Promise<Uint8Array> {
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of (response.body ?? []) as AsyncIterable<Uint8Array>) {
      size += part.byteLength;
      if (size > most) {
        throw failure('unexpected_answer', `The answer of ${name} is larger than ${most} bytes`, {
          status: response.status,
          happened: 'unknown',
        });
      }
      parts.push(part);
    }
    return Buffer.concat(parts);
  }

  /** The same, given up after its time. */
  async function inTime(request: HttpRequest<unknown>, url: URL, safe: boolean) {
    const over = new AbortController();
    const done = new AbortController();
    const stop = signal === undefined ? over.signal : AbortSignal.any([over.signal, signal]);
    void clock
      .wait(request.timeout_ms ?? timeoutMs, done.signal)
      .then(() => over.abort(new Error('Out of time')))
      .catch(() => {});
    // A `fetch` that does not listen to its signal is left behind all the same.
    const stopped = new Promise<never>((_, reject) => {
      if (stop.aborted) reject(stop.reason);
      stop.addEventListener('abort', () => reject(stop.reason), { once: true, signal: done.signal });
    });
    try {
      return await Promise.race([attempt(request, url, safe, stop), stopped]);
    } catch (error) {
      if (error instanceof ConnectorError || error instanceof RecordingError || error instanceof ZodError) {
        throw error;
      }
      if (signal?.aborted) {
        throw failure('cancelled', `The call to ${name} was cancelled`, { happened: 'unknown' });
      }
      if (over.signal.aborted) {
        throw failure('timeout', `${name} did not answer in time`, { happened: 'unknown' });
      }
      const code = codeOf(error);
      if (code === 'BLOCKED_ADDRESS') {
        throw failure('invalid', `${url.host} does not lead to the public internet`, { code });
      }
      const arrived = !neverArrived.has(code ?? '');
      throw failure('unavailable', `${name} cannot be reached${code === null ? '' : ` (${code})`}`, {
        happened: arrived ? 'unknown' : 'no',
        ...(code === null ? {} : { code }),
      });
    } finally {
      done.abort();
    }
  }

  function failed(response: Response, exchange: Exchange, safe: boolean): ConnectorError {
    const { status, headers } = response;
    const body = exchange.response.json ?? exchange.response.text ?? '';
    const read = options.readError?.({ status, headers, body }) ?? null;
    const kind = read?.kind ?? kindOfStatus(status);
    const retryAt = read?.retry_at ?? readRetryAfter(headers, clock.now());
    const words =
      read?.message ?? (typeof body === 'string' && !body.includes('<') ? body.slice(0, 300) : '');
    return failure(kind, `${name} answered ${status}${words === '' ? '' : `: ${words}`}`, {
      status,
      // A refusal is an answer: it did nothing. A server that broke may have done it before.
      happened: !safe && (status >= 500 || status === 408 || status < 400) ? 'unknown' : 'no',
      ...(retryAt === null ? {} : { retry_at: retryAt }),
      ...(read?.code === undefined ? {} : { code: read.code }),
    });
  }

  async function once(request: HttpRequest<unknown>, url: URL, safe: boolean): Promise<HttpAnswer<unknown>> {
    await pace?.(signal, request.writes_content === true ? 'write' : 'all');
    if (request.authorize !== false) {
      options.sent?.({ method: request.method ?? 'GET', url, json: request.json });
    }
    const { response, bytes } = await inTime(request, url, safe);
    const { status, headers } = response;
    const isOk = response.ok || request.also_ok?.includes(status) === true;
    if (!safe && response.ok) options.arrived?.();
    const exchange: Exchange = {
      request: {
        method: request.method ?? 'GET',
        url: redactor.text(url.href),
        ...sentBody(request, redactor),
      },
      response: {
        status,
        headers: keptHeaders(headers),
        ...bodyOf(bytes, headers.get('content-type') ?? ''),
      },
    };
    // What fetches a token has nothing to trace a number back to, and is itself a secret.
    if (request.authorize !== false) await keep?.(withoutSecrets(exchange, redactor));
    if (!isOk) throw failed(response, exchange, safe);
    return { status, headers, body: read(request, bytes, status, safe) };
  }

  function read(request: HttpRequest<unknown>, bytes: Uint8Array, status: number, safe: boolean): unknown {
    const { answer } = request;
    if (answer === 'nothing') return undefined;
    if (answer === 'bytes') return bytes;
    const text = new TextDecoder().decode(bytes);
    if (answer === 'text') return text;
    const wrong = (problem: string) =>
      failure('unexpected_answer', `The answer of ${name} is not as expected: ${problem}`, {
        status,
        happened: safe ? 'no' : 'unknown',
      });
    let json: unknown;
    try {
      json = text === '' ? undefined : JSON.parse(text);
    } catch {
      throw wrong('it is not JSON');
    }
    const parsed = answer.safeParse(json);
    if (parsed.success) return parsed.data;
    const issues = parsed.error.issues.slice(0, 3);
    // The place and the kind of the problem, and never the value.
    throw wrong(issues.map(({ path, code }) => `${path.join('.') || 'the whole'} (${code})`).join(', '));
  }

  return {
    async send(request) {
      const url = new URL(request.url);
      for (const [key, value] of Object.entries(request.query ?? {})) {
        for (const item of Array.isArray(value) ? value : [value]) {
          if (item !== null && item !== undefined) url.searchParams.append(key, String(item));
        }
      }
      check(url);
      const safe = (request.repeat ?? ((request.method ?? 'GET') === 'GET' ? 'safe' : 'once')) === 'safe';
      for (let tried = 0; ; tried += 1) {
        try {
          return (await once(request, url, safe)) as HttpAnswer<never>;
        } catch (error) {
          if (!(error instanceof ConnectorError)) throw error;
          if (!safe && error.happened === 'unknown') {
            options.arrived?.();
            throw error;
          }
          const wait = waits[tried];
          const passes = ['unavailable', 'timeout', 'rate_limited'].includes(error.kind);
          if (!passes || wait === undefined) throw error;
          const pause =
            error.retry_at === null ? wait : Math.max(0, error.retry_at.getTime() - clock.now().getTime());
          if (pause > longestWaitMs) throw error;
          try {
            await clock.wait(pause, signal);
          } catch {
            throw failure('cancelled', `The call to ${name} was cancelled`);
          }
        }
      }
    },
  };
}

function encode(request: HttpRequest<unknown>): {
  body: string | Uint8Array<ArrayBuffer> | null;
  type: string | null;
} {
  if (request.json !== undefined) return { body: JSON.stringify(request.json), type: 'application/json' };
  if (request.form !== undefined) {
    return { body: new URLSearchParams(request.form).toString(), type: 'application/x-www-form-urlencoded' };
  }
  if (request.body !== undefined)
    return { body: new Uint8Array(request.body.bytes), type: request.body.type };
  return { body: null, type: null };
}

function sentBody(request: HttpRequest<unknown>, redactor: Redactor): { body?: unknown } {
  if (request.json !== undefined) return { body: redactor.value(request.json) };
  if (request.form !== undefined) return { body: redactor.value(request.form) };
  // An upload is named by its size: the file itself is ours, and is kept already.
  return request.body === undefined ? {} : { body: `[${request.body.bytes.length} bytes]` };
}

function withoutSecrets(exchange: Exchange, redactor: Redactor): Exchange {
  const { json, text, headers, ...more } = exchange.response;
  return {
    request: exchange.request,
    response: {
      ...more,
      headers: Object.fromEntries(
        Object.entries(headers).map(([name, value]) => [name, redactor.text(value)]),
      ),
      ...(json === undefined ? {} : { json: JSON.parse(redactor.exact(JSON.stringify(json))) }),
      ...(text === undefined ? {} : { text: redactor.exact(text) }),
    },
  };
}

function codeOf(error: unknown): string | null {
  for (let at: unknown = error; at instanceof Error; at = at.cause) {
    const { code } = at as { code?: unknown };
    if (typeof code === 'string') return code;
  }
  return null;
}
