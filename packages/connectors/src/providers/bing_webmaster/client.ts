/**
 * How the Bing Webmaster API is asked, and how it says that something is wrong.
 *
 * https://learn.microsoft.com/en-us/bingwebmaster/getting-started and
 * https://learn.microsoft.com/en-us/dotnet/api/microsoft.bing.webmaster.api.interfaces.iwebmasterapi
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind } from '../../core/errors.ts';
import type { FailedAnswer, ReadError } from '../../core/http.ts';

export const provider = 'bing_webmaster';
const endpoint = 'https://ssl.bing.com/webmaster/api.svc/json';

/** `ApiErrorCode`. Bing answers 400 for all of them, a wrong key included. */
const errors: Readonly<Record<number, readonly [kind: ConnectorErrorKind, message: string]>> = {
  1: ['unavailable', 'Bing had an internal error'],
  2: ['unavailable', 'Bing had an error that it does not name'],
  3: ['credential_refused', 'The API key is not valid'],
  4: ['rate_limited', 'This account asks more often than Bing allows'],
  5: ['rate_limited', 'Requests come more often than Bing allows'],
  6: ['forbidden', 'Bing has blocked this account'],
  7: ['invalid', 'Bing does not take this address'],
  8: ['invalid', 'Bing does not take one of the parameters'],
  10: ['credential_refused', 'Bing knows no account for this API key'],
  11: ['not_found', 'Bing knows nothing of this'],
  13: ['forbidden', 'Bing does not allow this for the account'],
  14: ['forbidden', 'The account of this API key has no access to the site'],
  15: ['unavailable', 'Bing cannot do this at the moment'],
};
/** `NotFound`, which is told apart from an address of the API that is gone. */
export const nothingFound = '11';

/**
 * Bing does not say how long it wants to be left alone. This is longer than the client waits by itself, so the
 * call ends, and the connection rests until then.
 */
const pauseMs = 5 * 60_000;

export function readBingError({ body, headers }: FailedAnswer): ReadError | null {
  const parsed = z.object({ ErrorCode: z.int(), Message: z.string().nullish() }).safeParse(body);
  if (!parsed.success) return null;
  const { ErrorCode: code, Message } = parsed.data;
  const known = errors[code];
  if (known === undefined) return { code: String(code), message: Message ?? `error ${code}` };
  const [kind, message] = known;
  const answered = Date.parse(headers.get('date') ?? '');
  // No clock is at hand here, so the pause begins at the answer's own time. `ask` sees to one without it.
  const paused = kind === 'rate_limited' && !headers.has('retry-after') && Number.isFinite(answered);
  return {
    code: String(code),
    kind,
    message,
    ...(paused ? { retry_at: new Date(answered + pauseMs) } : {}),
  };
}

export async function ask<Answer>(
  context: ConnectorContext,
  method: string,
  query: Readonly<Record<string, string | number>>,
  answer: z.ZodType<Answer>,
): Promise<Answer> {
  try {
    const { body } = await context.http.send({
      url: `${endpoint}/${method}`,
      query,
      answer: z.object({ d: answer }),
    });
    return body.d;
  } catch (error) {
    if (!(error instanceof ConnectorError) || error.kind !== 'rate_limited') throw error;
    // Without a status it is our own pace that ran out. With a time it is known how long to wait.
    if (error.status === null || error.retry_at !== null) throw error;
    const { status, code, message } = error;
    throw new ConnectorError('rate_limited', message, {
      provider,
      status,
      ...(code === null ? {} : { code }),
      retry_at: new Date(context.clock.now().getTime() + pauseMs),
    });
  }
}

/** Bing writes null as well as an empty list where it has nothing. */
export const listOf = <Item>(item: z.ZodType<Item>) =>
  z
    .array(item)
    .nullable()
    .transform((items) => items ?? []);

/** A page, a link or a query stands in quotes, as JSON: a query may hold quotes of its own. */
export const quoted = (text: string): string => JSON.stringify(text);

const minuteMs = 60_000;
export const dayMs = 24 * 60 * minuteMs;

const pacific = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Los_Angeles',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** `/Date(1316156400000-0700)/`: milliseconds of UTC, and the offset of the clock that Bing read them from. */
const moment = z
  .string()
  .regex(/^\/Date\(-?\d+(?:[+-]\d{4})?\)\/$/)
  .transform((text) => {
    const [, ms, sign, hours, minutes] = /(-?\d+)(?:([+-])(\d{2})(\d{2}))?\)/.exec(text) ?? [];
    const offset = (Number(hours) * 60 + Number(minutes)) * minuteMs * (sign === '-' ? -1 : 1);
    return { at: new Date(Number(ms)), offset: sign === undefined ? null : offset };
  });

const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10);

/**
 * A day of a report is a midnight, written in one of three ways: in Redmond with its offset, in Redmond without
 * it, and, of late, in UTC without one. A midnight of UTC is still the day before in Redmond, so the last two
 * are told apart by the time.
 */
export const bingDay = moment.transform(({ at, offset }) => {
  if (offset !== null) return dayOf(at.getTime() + offset);
  return at.getTime() % dayMs === 0 ? dayOf(at.getTime()) : pacific.format(at);
});

/** Null for the year 1, which stands for "never". */
export const bingTime = moment.transform(({ at }) => (at.getUTCFullYear() < 1990 ? null : at.toISOString()));
