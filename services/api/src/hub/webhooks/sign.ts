/**
 * How a delivery is signed: the headers of the Standard Webhooks specification, so that a receiver can check
 * it with a library that exists.
 *
 *   webhook-id          the same for every try of one event, so that the receiver acts once
 *   webhook-timestamp   seconds, of this try
 *   webhook-signature   v1,<base64 of HMAC-SHA256 over "id.timestamp.body">
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const start = 'whsec_';

/** A new signing secret. It is shown once, and stored encrypted. */
export const newSigningSecret = (): string => `${start}${randomBytes(32).toString('base64')}`;

function signatureOf(secret: string, id: string, timestamp: string, body: string): string {
  const key = Buffer.from(secret.slice(start.length), 'base64');
  return `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`;
}

export function signedHeaders(secret: string, id: string, at: Date, body: string): Record<string, string> {
  const timestamp = String(Math.floor(at.getTime() / 1000));
  return {
    'content-type': 'application/json',
    'user-agent': 'SuperSEO-Webhooks/1',
    'webhook-id': id,
    'webhook-timestamp': timestamp,
    'webhook-signature': signatureOf(secret, id, timestamp, body),
  };
}

/** What a receiver does: true for a body that was signed with the secret in the last 5 minutes. */
export function isSigned(
  secret: string,
  headers: Readonly<Record<string, string | undefined>>,
  body: string,
  now: Date,
): boolean {
  const { 'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': given } = headers;
  if (id === undefined || timestamp === undefined || given === undefined) return false;
  if (!(Math.abs(now.getTime() / 1000 - Number(timestamp)) <= 300)) return false;
  const wanted = Buffer.from(signatureOf(secret, id, timestamp, body));
  return given.split(' ').some((one) => {
    const signature = Buffer.from(one);
    return signature.length === wanted.length && timingSafeEqual(signature, wanted);
  });
}
