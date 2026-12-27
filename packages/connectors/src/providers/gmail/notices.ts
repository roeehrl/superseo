/**
 * Gmail's push notice, which Google Cloud Pub/Sub sends to an address of ours. Chapter 14 section 4.1.
 *
 *   const notices = createNoticeReader({ fetch, clock });
 *   const read = await notices.read({ authorization, body, app });
 *
 * It names a mailbox and says that something changed in it: `mail.sync` then reads what. It may come late,
 * twice or never. Any answer from 200 to 299 ends it, and any other one brings it again.
 *
 * `app` is what `provider_apps` holds for `google`. Beside the client it has `push_topic`, which `watch`
 * names, and what the push subscription was made with: `push_audience`, and `push_account`, the address of
 * the service account that signs.
 *
 * https://developers.google.com/workspace/gmail/api/guides/push
 * https://docs.cloud.google.com/pubsub/docs/authenticate-push-subscriptions
 */
import { createPublicKey, type KeyObject, verify } from 'node:crypto';
import type { Clock } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import type { Credential } from '../../core/adapter.ts';
import { addressSchema } from './client.ts';

export interface MailNotice {
  /** The mailbox: `mailboxes.address`, in small letters. More than one organization may have it. */
  readonly address: string;
  /** A point after the change. The sync still begins at the stored one. */
  readonly history_id: string;
  /** Pub/Sub's own id, the same when it sends the notice again. */
  readonly notice_id: string;
}

export type ReadMailNotice =
  | { readonly ok: true; readonly notice: MailNotice }
  | {
      readonly ok: false;
      /**
       * `not_set_up`: the platform's app does not say who signs. `unsigned`: it is not from Google, or not for
       * us. `no_keys`: Google's keys cannot be read now, so let it come again. `unreadable`: signed, and in
       * another form.
       */
      readonly reason: 'not_set_up' | 'unsigned' | 'no_keys' | 'unreadable';
      /** Without a word of what came. */
      readonly message: string;
    };

const keysUrl = 'https://www.googleapis.com/oauth2/v3/certs';
const keysSchema = z.object({
  keys: z.array(z.object({ kid: z.string(), kty: z.literal('RSA'), n: z.string(), e: z.string() })),
});
const appSchema = z.object({ push_audience: z.string().min(1), push_account: z.string().min(1) });

const headSchema = z.object({ alg: z.literal('RS256'), kid: z.string() });
const claimsSchema = z.object({
  iss: z.enum(['https://accounts.google.com', 'accounts.google.com']),
  aud: z.string(),
  email: z.string(),
  email_verified: z.literal(true),
  iat: z.number(),
  exp: z.number(),
});

const envelopeSchema = z.object({
  message: z.object({ data: z.string().min(1).max(4_096), messageId: z.string().min(1).max(200) }),
});
const dataSchema = z.object({
  emailAddress: addressSchema,
  historyId: z.union([z.string().regex(/^\d{1,20}$/), z.int().nonnegative().transform(String)]),
});

const parts = (text: string): unknown => {
  try {
    return JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
};

const minute = 60_000;
/** The two clocks may differ by so much. */
const slackSeconds = 60;
const keysTimeoutMs = 5_000;

export function createNoticeReader({ fetch, clock }: { fetch: typeof globalThis.fetch; clock: Clock }) {
  let held: { keys: ReadonlyMap<string, KeyObject>; until: number; asked: number } | null = null;

  async function askKeys() {
    const now = clock.now().getTime();
    const over = new AbortController();
    const done = new AbortController();
    void clock
      .wait(keysTimeoutMs, done.signal)
      .then(() => over.abort())
      .catch(() => {});
    try {
      const response = await fetch(keysUrl, { signal: over.signal, redirect: 'error' });
      if (!response.ok) return null;
      const { keys } = keysSchema.parse(await response.json());
      const [, seconds = '300'] = /max-age=(\d{1,7})/.exec(response.headers.get('cache-control') ?? '') ?? [];
      held = {
        keys: new Map(
          keys.map(({ kid, kty, n, e }) => [kid, createPublicKey({ key: { kty, n, e }, format: 'jwk' })]),
        ),
        until: now + Number(seconds) * 1000,
        asked: now,
      };
      return held.keys;
    } catch {
      return null;
    } finally {
      done.abort();
    }
  }

  /** Undefined: Google has no such key. Null: nobody knows, for its keys cannot be read. */
  async function keyOf(kid: string): Promise<KeyObject | null | undefined> {
    const now = clock.now().getTime();
    if (held !== null && now < held.until) {
      const key = held.keys.get(kid);
      // Google may have changed its keys since. A made-up name does not ask for them again and again.
      if (key !== undefined || now - held.asked < minute) return key;
    }
    const keys = await askKeys();
    return keys === null ? null : keys.get(kid);
  }

  const no = (reason: Exclude<ReadMailNotice, { ok: true }>['reason'], message: string) =>
    ({ ok: false, reason, message }) as const;

  return {
    async read(given: {
      /** The header `Authorization`, as it came. */
      readonly authorization: string | null;
      readonly body: Uint8Array;
      readonly app: Credential;
    }): Promise<ReadMailNotice> {
      const app = appSchema.safeParse(given.app);
      if (!app.success)
        return no('not_set_up', 'The platform’s Google app does not say who signs its notices');
      const unsigned = no('unsigned', 'The notice is not signed by Google for this address');
      const [, token = ''] = /^Bearer ([\w.-]{1,8192})$/.exec(given.authorization ?? '') ?? [];
      const [head = '', body = '', signature = '', more] = token.split('.');
      const header = headSchema.safeParse(parts(head));
      const claims = claimsSchema.safeParse(parts(body));
      if (more !== undefined || !header.success || !claims.success) return unsigned;
      const { aud, email, iat, exp } = claims.data;
      const now = clock.now().getTime() / 1000;
      const isForUs = aud === app.data.push_audience && email === app.data.push_account;
      if (!isForUs || exp < now - slackSeconds || iat > now + slackSeconds) return unsigned;
      const key = await keyOf(header.data.kid);
      if (key === null) return no('no_keys', 'The keys of Google cannot be read now');
      const signed = Buffer.from(`${head}.${body}`);
      if (key === undefined || !verify('sha256', signed, key, Buffer.from(signature, 'base64url'))) {
        return unsigned;
      }

      const envelope = envelopeSchema.safeParse(parts(Buffer.from(given.body).toString('base64url')));
      const data = dataSchema.safeParse(envelope.success ? parts(envelope.data.message.data) : null);
      if (!envelope.success || !data.success)
        return no('unreadable', 'The notice has another form than Gmail’s');
      const { emailAddress, historyId } = data.data;
      const notice_id = envelope.data.message.messageId;
      return { ok: true, notice: { address: emailAddress, history_id: historyId, notice_id } };
    },
  };
}
export type NoticeReader = ReturnType<typeof createNoticeReader>;
