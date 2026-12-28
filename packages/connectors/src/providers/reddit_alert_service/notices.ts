/**
 * The webhook of the alert service. https://f5bot.com/docs-api, "Webhooks"
 *
 *   const address = noticeAddress('https://app.example.com', credential, connectionId);
 *   const read = readNotice({ body, token, credential, connection_id });   // `token` of the address
 *
 * The service signs nothing, so the address that the person enters at the service holds a secret of this
 * connection, and a call without it is refused. It is shown to the person who connects, and never logged. A
 * reconnect changes it. A delivery that fails is tried again up to three times, so
 * `delivery_id` is the key against handling one twice. A webhook that keeps failing is switched off by the
 * service.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Credential } from '../../core/adapter.ts';
import { itemSchema, type Match, ofItem } from './matches.ts';

/** Made from the secret that `accept` put into the credential, and good for this connection alone. */
export function noticeToken(credential: Credential, connectionId: string): string {
  const secret = credential.notice_secret;
  if (typeof secret !== 'string' || secret === '')
    throw new Error('The connection has no secret for notices');
  return createHmac('sha256', secret).update(`notice:${connectionId}`).digest('base64url');
}

/** What the person enters at the service as the webhook's address. `origin` is that of the main app. */
export function noticeAddress(origin: string, credential: Credential, connectionId: string): string {
  const url = new URL('/hooks/reddit_alert_service', origin);
  url.searchParams.set('connection', connectionId);
  url.searchParams.set('token', noticeToken(credential, connectionId));
  return url.href;
}

export type ReadNotice =
  /** `match` is null for a match of another site than Reddit. */
  | { readonly ok: true; readonly delivery_id: string; readonly match: Match | null }
  | { readonly ok: false; readonly why: 'unsigned' | 'unreadable'; readonly message: string };

export function readNotice(given: {
  readonly body: Uint8Array;
  /** What the address of the call held. */
  readonly token: string | null;
  readonly credential: Credential;
  readonly connection_id: string;
}): ReadNotice {
  const expected = Buffer.from(noticeToken(given.credential, given.connection_id));
  const sent = Buffer.from(given.token ?? '');
  if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) {
    return { ok: false, why: 'unsigned', message: 'The call does not hold the secret of this connection' };
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(given.body));
  } catch {
    return { ok: false, why: 'unreadable', message: 'The notice is not JSON' };
  }
  const item = itemSchema.safeParse(json);
  if (!item.success) {
    // Only the names of fields: what the notice says stays out of a log.
    const places = item.error.issues.slice(0, 3).map(({ path }) => path.join('.') || 'the whole');
    return { ok: false, why: 'unreadable', message: `The notice is not as expected: ${places.join(', ')}` };
  }
  return { ok: true, delivery_id: item.data.id, match: ofItem(item.data) };
}
