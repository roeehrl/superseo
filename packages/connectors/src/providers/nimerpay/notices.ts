/**
 * What NimerPay tells the platform of by itself, such as a charge that failed or a plan that was ended on its own
 * page. Chapter 20 section 5: signed by the provider, with no caller.
 *
 *   const read = readNotice({ headers, body, app, now });
 *
 * As the rest of its API (./index.ts), the form of a notice is defined here:
 *
 * - `POST` of `{ id, type, customer }`, where `customer` is the id that `organizations.billing_ref` holds, or null for
 *   what is about none.
 * - The header `nimerpay-signature` is `t=<seconds>,v1=<signature>`: the HMAC-SHA256 of `<seconds>.<body>` in hex, with
 *   the part `webhook_secret` of the platform's credential. While a secret is being changed there may be two `v1`.
 * - One that is not answered with 2xx is sent again under the same `id`, signed anew.
 *
 * A notice says that something changed, and never what: `billing.read` asks. So one that comes late, twice or out of
 * its order can make nothing wrong. `delivery_id` is the key against handling one twice.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Credential } from '../../core/adapter.ts';

/** An older signature could be a notice that somebody kept. */
const signedWithinSeconds = 5 * 60;

export interface PaymentNotice {
  readonly delivery_id: string;
  /** NimerPay's own word for what happened, such as `invoice.charge_failed`. For the log alone. */
  readonly event: string;
  /** `organizations.billing_ref`. Null: it is about no customer. */
  readonly customer: string | null;
}
export type ReadNotice =
  | { readonly ok: true; readonly notice: PaymentNotice }
  | { readonly ok: false; readonly reason: 'unsigned' | 'unreadable'; readonly message: string };

const noticeSchema = z.object({
  id: z.string().min(1).max(200),
  type: z.string().regex(/^[a-z][a-z0-9_.]{0,99}$/),
  customer: z.string().min(1).max(200).nullable(),
});

/** Whether these very bytes were signed with the secret, and not long ago. */
export function isSigned(body: Uint8Array, header: string | null, secret: string, now: Date): boolean {
  if (header === null || secret === '') return false;
  const parts = header.split(',').map((part) => part.trim().split('='));
  const at = parts.find(([name]) => name === 't')?.[1] ?? '';
  if (!/^\d{1,12}$/.test(at)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(at)) > signedWithinSeconds) return false;
  const expected = createHmac('sha256', secret).update(`${at}.`).update(body).digest();
  return parts.some(([name, value = '']) => {
    if (name !== 'v1' || !/^[0-9a-f]{64}$/.test(value)) return false;
    return timingSafeEqual(Buffer.from(value, 'hex'), expected);
  });
}

/** Checks the signature over the bytes as they came, and then reads them. `app` is what `provider_apps` holds. */
export function readNotice(given: {
  readonly headers: Pick<Headers, 'get'>;
  readonly body: Uint8Array;
  readonly app: Credential;
  readonly now: Date;
}): ReadNotice {
  const { headers, body, app, now } = given;
  const secret = typeof app.webhook_secret === 'string' ? app.webhook_secret : '';
  const no = (reason: 'unsigned' | 'unreadable', message: string) =>
    ({ ok: false, reason, message }) as const;
  if (!isSigned(body, headers.get('nimerpay-signature'), secret, now)) {
    return no('unsigned', 'The notice is not signed by NimerPay');
  }
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    return no('unreadable', 'The notice is no JSON');
  }
  const read = noticeSchema.safeParse(json);
  if (!read.success) {
    // Only the names of fields: what the notice says stays out of a log.
    const places = read.error.issues.map(({ path }) => path.join('.') || 'the whole');
    return no('unreadable', `The notice is not as expected: ${places.join(', ')}`);
  }
  const { id, type, customer } = read.data;
  return { ok: true, notice: { delivery_id: id, event: type, customer } };
}
