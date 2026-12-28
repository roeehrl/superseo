/**
 * Web push: a message for a browser that allowed it, through the push service of that browser. The service
 * carries it and cannot read it.
 *
 *   RFC 8030  the request         RFC 8291  the encryption for the browser
 *   RFC 8292  VAPID, who sends    RFC 8188  the form of the encrypted body, aes128gcm
 */
import {
  createCipheriv,
  createECDH,
  createHash,
  createPrivateKey,
  hkdfSync,
  type KeyObject,
  randomBytes,
  sign,
} from 'node:crypto';
import type { Clock } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import type { PushDevice, PushMessage, PushOutcome, PushPort } from './port.ts';

const keysSchema = z.object({ p256dh: z.string(), auth: z.string() });
const bytes = (text: string): Buffer => Buffer.from(text, 'base64url');
const concat = (...parts: (string | Uint8Array)[]): Buffer =>
  Buffer.concat(parts.map((part) => (typeof part === 'string' ? Buffer.from(part) : part)));

/**
 * The push services of the browsers. The address comes from a page, so the worker posts to these and to no
 * other host (24 section 9).
 */
const services = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^(?:[a-z0-9-]+\.)*push\.apple\.com$/,
  /^(?:[a-z0-9-]+\.)*notify\.windows\.com$/,
];
export function isPushService(address: string): boolean {
  if (!URL.canParse(address)) return false;
  const { protocol, hostname, port, username } = new URL(address);
  return (
    protocol === 'https:' && port === '' && username === '' && services.some((host) => host.test(hostname))
  );
}

export interface Encrypting {
  /** The key pair of this one message, and its salt. Random, except in the test with the vector of the RFC. */
  readonly privateKey: Buffer;
  readonly salt: Buffer;
}

export function encryptFor(
  text: string | Uint8Array,
  keys: { p256dh: string; auth: string },
  { privateKey, salt }: Encrypting = { privateKey: newPrivateKey(), salt: randomBytes(16) },
): Buffer {
  const browser = bytes(keys.p256dh);
  const own = createECDH('prime256v1');
  own.setPrivateKey(privateKey);
  const ours = own.getPublicKey();
  const derive = (secret: Uint8Array, salted: Uint8Array, info: Uint8Array, length: number): Buffer =>
    Buffer.from(hkdfSync('sha256', secret, salted, info, length));

  const shared = derive(
    own.computeSecret(browser),
    bytes(keys.auth),
    concat('WebPush: info\0', browser, ours),
    32,
  );
  const key = derive(shared, salt, concat('Content-Encoding: aes128gcm\0'), 16);
  const nonce = derive(shared, salt, concat('Content-Encoding: nonce\0'), 12);
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  // One record, which is the last: its padding starts with 2.
  const sealed = concat(cipher.update(concat(text, Uint8Array.of(2))), cipher.final(), cipher.getAuthTag());
  const size = Buffer.alloc(4);
  size.writeUInt32BE(4096);
  return concat(salt, size, Uint8Array.of(ours.length), ours, sealed);
}

function newPrivateKey(): Buffer {
  const pair = createECDH('prime256v1');
  pair.generateKeys();
  // A key whose first bytes are zero comes without them.
  return Buffer.concat([Buffer.alloc(32), pair.getPrivateKey()]).subarray(-32);
}

export interface WebPushOptions {
  /** WEBPUSH_PUBLIC_KEY and the text of WEBPUSH_PRIVATE_KEY_FILE, both base64url, as every tool makes them. */
  readonly publicKey: string;
  readonly privateKey: string;
  /** Whom a push service may write to: the origin of the app, or a `mailto:` address. */
  readonly subject: string;
  readonly fetch: typeof fetch;
  readonly clock: Pick<Clock, 'now'>;
}

function vapidKey(publicKey: string, privateKey: string): KeyObject {
  const point = bytes(publicKey);
  if (point.length !== 65 || point[0] !== 4 || bytes(privateKey).length !== 32) {
    throw new Error('The two VAPID keys are not a pair of P-256 in base64url');
  }
  return createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: point.subarray(1, 33).toString('base64url'),
      y: point.subarray(33).toString('base64url'),
      d: privateKey,
    },
  });
}

export function createWebPush(options: WebPushOptions): Pick<PushPort, 'send'> {
  const { publicKey, subject, clock } = options;
  // Read with the first push and not before, so that a wrong key stops no email.
  let known: KeyObject | undefined;
  const key = (): KeyObject => {
    known ??= vapidKey(publicKey, options.privateKey);
    return known;
  };

  function whoSends(address: string): string {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const head = part({ typ: 'JWT', alg: 'ES256' });
    const claims = {
      aud: new URL(address).origin,
      exp: Math.floor(clock.now().getTime() / 1000) + 12 * 3600,
      sub: subject,
    };
    const signed = `${head}.${part(claims)}`;
    const signature = sign('sha256', Buffer.from(signed), { key: key(), dsaEncoding: 'ieee-p1363' });
    return `vapid t=${signed}.${signature.toString('base64url')}, k=${publicKey}`;
  }

  async function sendOne(device: PushDevice, message: PushMessage): Promise<PushOutcome> {
    const keys = keysSchema.safeParse(device.web_push_keys);
    if (!keys.success || !isPushService(device.push_address)) {
      return { state: 'failed', why: 'It is no address of a push service' };
    }
    let body: Buffer;
    try {
      body = encryptFor(JSON.stringify(shown(message)), keys.data);
    } catch {
      return { state: 'failed', why: 'The keys of the browser are wrong' };
    }
    let authorization: string;
    try {
      authorization = whoSends(device.push_address);
    } catch (error) {
      return { state: 'failed', why: error instanceof Error ? error.message : 'The VAPID key is wrong' };
    }
    try {
      const response = await options.fetch(device.push_address, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
        headers: {
          authorization,
          'content-encoding': 'aes128gcm',
          'content-type': 'application/octet-stream',
          ttl: String(message.lasts_seconds),
          urgency: message.urgent ? 'high' : 'normal',
          // At most 32 characters of base64url. A later one with the same topic replaces one that waits.
          topic: createHash('sha256').update(message.tag).digest('base64url').slice(0, 32),
        },
        body: new Uint8Array(body),
      });
      await response.body?.cancel();
      if (response.ok) return { state: 'sent', ticket: null };
      if (response.status === 404 || response.status === 410) return { state: 'refused' };
      const why = `The push service answered ${response.status}`;
      return { state: response.status === 429 || response.status >= 500 ? 'later' : 'failed', why };
    } catch {
      return { state: 'later', why: 'The push service did not answer' };
    }
  }

  return { send: (devices, message) => Promise.all(devices.map((device) => sendOne(device, message))) };
}

/** What the service worker of the app reads. */
const shown = ({ title, body, url, tag, notification_id, event }: PushMessage) => ({
  title,
  body,
  url,
  tag,
  notification_id,
  event,
});
