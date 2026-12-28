/**
 * The client of NimerPay's own SDK, inside the frame of the connectors. The SDK knows the addresses, the keys, the
 * paths, the envelope and the types. The host keeps the credential, the pace, the raw answers, the log, the tries and
 * the guard of addresses. So the SDK opens no connection by itself: what sends for it is `context.http`.
 *
 *   const { environment, data } = await ask(context, { system, answer: schema }, (pay) => pay.api.customersGet(id));
 */
import { NimerPay, type Transport } from 'nimerpay-sdk/client';
import { ConfigurationError, NimerPayError, WrongEnvironment } from 'nimerpay-sdk/errors';
import { ADDRESSES, type Environment, environmentOf } from 'nimerpay-sdk/keys';
import { z } from 'zod';
import type { ConnectorContext, Credential } from '../../core/adapter.ts';
import { ConnectorError, type ConnectorErrorKind } from '../../core/errors.ts';
import type { FailedAnswer, ReadError } from '../../core/http.ts';

export const provider = 'nimerpay';

export const systemSchema = z.enum(['live', 'sandbox']);

/** Both, so that a new key can be tried while the key of the other system is still held. */
export const hosts = Object.values(ADDRESSES).map((address) => new URL(address).host);

/** Expected hosts for customer-facing checkout, portal, and cancel pages. */
const redirectHosts = ['checkout.codonic.dev', 'sandbox.checkout.codonic.dev', ...hosts] as const;

/**
 * Checks that a provider redirect URL is https, carries no embedded userinfo, and points to an expected NimerPay
 * origin (built-in hosts or the configured `api_host`).
 */
export function isAllowedRedirectUrl(value: string, credential?: Credential): boolean {
  if (!URL.canParse(value)) return false;
  const parsed = new URL(value);
  if (parsed.protocol !== 'https:' || parsed.username !== '' || parsed.password !== '') return false;
  const custom = credential === undefined ? null : hostOf(credential);
  return (
    (redirectHosts as readonly string[]).includes(parsed.hostname) ||
    (custom !== null && parsed.hostname === custom)
  );
}

const refused = (text: string) => new ConnectorError('app_refused', text, { provider });

const textOf = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * Letters, digits and signs without a space. A key with a line break inside, or with a sign that is not seen, comes of
 * copying it. `Headers` refuses such a one in words that hold all of it, so it goes no further than this.
 */
const headerWord = /^[\x21-\x7e]+$/;

function keyOf({ api_key }: Credential): string {
  const key = textOf(api_key);
  if (key === '') throw refused('The platform has no key for NimerPay');
  if (!headerWord.test(key)) {
    throw refused('The key of the platform for NimerPay has a character inside that no key has');
  }
  return key;
}

/** A name of the public web, in small letters: no address of a machine, no port and no path. */
const hostName = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** The host that the credential names, for the day that NimerPay moves. Null: it names none, or no host. */
export function hostOf({ api_host }: Credential): string | null {
  const host = textOf(api_host).toLowerCase();
  return hostName.test(host) ? host : null;
}

/** Null: the address that the SDK has for the system. */
function addressOf(credential: Credential): string | null {
  const host = hostOf(credential);
  if (host === null && textOf(credential.api_host) !== '') {
    throw refused(
      'What the credential of the platform names as the host of NimerPay (`api_host`) is no host',
    );
  }
  return host === null ? null : `https://${host}`;
}

export const authorization = (credential: Credential): string => `Bearer ${keyOf(credential)}`;

/** The field that every answer has beside its data. It is checked by the SDK, against the system that was asked. */
const envelope = <Data extends z.ZodType>(data: Data) => z.object({ environment: systemSchema, data });

export interface Asked<Data extends z.ZodType> {
  /**
   * The system that the question is about. A key of the other one sends nothing: for 24 hours after a change the host
   * tries the credential from before it, which may be of the other system. Left out: that of the key.
   */
  readonly system?: Environment | undefined;
  /** What `data` has to be. The types of the SDK check nothing while the program runs. */
  readonly answer: Data;
  /** A credential that is only being tried, in place of the platform's. */
  readonly given?: Credential;
  /** The answer holds the address of a page, which is a key to it: so no raw file, no log and no error may have it. */
  readonly is_private?: true;
}

export interface Told<Data> {
  /** The system that answered. */
  readonly environment: Environment;
  readonly data: Data;
}

/** One client for one question: an adapter holds no state, and to make one asks nobody. */
export async function ask<Data extends z.ZodType>(
  context: ConnectorContext,
  { system, answer, given, is_private }: Asked<Data>,
  question: (pay: NimerPay) => Promise<unknown>,
): Promise<Told<z.output<Data>>> {
  const credential = given ?? context.app;
  const isBare = given !== undefined || is_private === true;
  let failed: { readonly error: unknown } | null = null;

  const transport: Transport = async (url, { method, headers, body }) => {
    // Nothing may be thrown out of here: the SDK would take it for no answer, print it and ask again.
    try {
      const once = new Headers(headers).get('idempotency-key');
      const told = await context.http.send({
        method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        url,
        ...(typeof body === 'string' ? { json: JSON.parse(body) as unknown } : {}),
        headers: {
          ...(once === null ? {} : { 'idempotency-key': once }),
          // `authorize` of the adapter puts the same on where the raw answer may be kept.
          ...(isBare ? { authorization: authorization(credential) } : {}),
        },
        ...(isBare ? { authorize: false } : {}),
        // A read, or a write under a key of its own, which NimerPay does once however often it is sent.
        repeat: 'safe',
        answer: envelope(answer),
      });
      return Response.json(told.body);
    } catch (error) {
      // `context.http` has tried again already, by our clock and at our pace. The SDK would do so as well, by the
      // machine's clock, after no answer and after 429, 502, 503 and 504, and never after 500.
      failed = { error };
      return new Response(null, { status: 500 });
    }
  };

  try {
    const pay = clientOf(context, credential, system, transport);
    const data = (await question(pay)) as z.output<Data>;
    return { environment: pay.environment, data };
  } catch (error) {
    // TypeScript does not follow the assignment inside `transport`.
    const kept = failed as { readonly error: unknown } | null;
    throw kept === null ? ofSdk(error) : kept.error;
  }
}

/** The SDK refuses here, before any request, a key that is none, one of the other system, and a live one out of place. */
function clientOf(
  { deployment }: ConnectorContext,
  credential: Credential,
  system: Environment | undefined,
  transport: Transport,
): NimerPay {
  const key = keyOf(credential);
  const base_url = addressOf(credential);
  return (system ?? environmentOf(key)) === 'live'
    ? // Always given: left out, the SDK takes `production`.
      NimerPay.live(key, { deployment, base_url, transport })
    : NimerPay.sandbox(key, { base_url, transport });
}

/** What the SDK itself refuses, in our words. Anything else is a fault of ours and stays one. */
function ofSdk(error: unknown): unknown {
  if (error instanceof ConfigurationError) return refused(error.message);
  if (error instanceof WrongEnvironment) {
    return new ConnectorError('unexpected_answer', 'NimerPay answered as the other system', { provider });
  }
  if (error instanceof NimerPayError) {
    return new ConnectorError('unexpected_answer', 'The answer of NimerPay is not as expected', { provider });
  }
  return error;
}

const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string().optional() }) });

/** Where the code says more than the status does. `ConnectorError.code` carries every one of them to who asked. */
const kinds: Readonly<Record<string, ConnectorErrorKind>> = {
  no_api_key: 'app_refused',
  bad_api_key: 'app_refused',
  wrong_environment: 'app_refused',
  idempotency_in_progress: 'in_progress',
  not_live: 'forbidden',
};

export function readError({ body }: FailedAnswer): ReadError | null {
  const parsed = errorSchema.safeParse(body);
  if (!parsed.success) return null;
  const { code, message } = parsed.data.error;
  const kind = Object.hasOwn(kinds, code) ? kinds[code] : undefined;
  return { code, ...(kind === undefined ? {} : { kind }), ...(message === undefined ? {} : { message }) };
}
