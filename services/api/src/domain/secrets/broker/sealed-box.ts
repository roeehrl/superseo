/**
 * A value that a page seals to the public key of the place that will type it: the cloud broker, or one
 * runner. Chapter 24 section 8. The server stores or relays the box and holds no key that opens it.
 *
 * The page and the broker run this same file, so it uses only what a browser has too: Web Crypto, and no
 * module of Node. X25519 with a key pair for one use, HKDF with SHA-256, then AES-256-GCM. What the entry is
 * for is bound in: a box that is moved to another account, site or kind does not open.
 *
 * The bytes: one version byte, 8 bytes of the id of the key it was sealed to, the 32 bytes of the public key
 * for one use, a nonce of 12 bytes, and the sealed value with its tag.
 */

/** What a vault entry is, as the page and the broker both know it. */
export interface SealedFor {
  readonly org_id: string;
  readonly account_id: string;
  readonly kind: 'password' | 'totp_seed';
  readonly origin: string;
}

const version = 1;
const headLength = 1 + 8;
const publicKeyLength = 32;
const nonceLength = 12;
const tagLength = 16;
export const shortestBox = headLength + publicKeyLength + nonceLength + tagLength;

type Bytes = Uint8Array<ArrayBuffer>;
/** Named by what makes them, because a page and Node call these types differently. */
type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
type KeyPair = { readonly publicKey: Key; readonly privateKey: Key };
const utf8 = (text: string): Bytes => new Uint8Array(new TextEncoder().encode(text));
const own = (bytes: Uint8Array): Bytes => new Uint8Array(bytes);
const hex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const boundTo = ({ org_id, account_id, kind, origin }: SealedFor): Bytes =>
  utf8(JSON.stringify(['vault', org_id, account_id, kind, origin]));

/** `vault_entries.sealed_to_key_id`. It is worked out from the key, so a key cannot take another's name. */
export async function sealingKeyId(publicKey: Uint8Array): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', own(publicKey));
  return hex(new Uint8Array(hash).subarray(0, 8));
}

/** The id of the key that a box was sealed to, or null when it is no box. */
export function sealedToKeyId(box: Uint8Array): string | null {
  if (box.length <= shortestBox || box[0] !== version) return null;
  return hex(box.subarray(1, headLength));
}

async function sharedKey(
  privateKey: Key,
  otherPublicKey: Uint8Array,
  sender: Uint8Array,
  receiver: Uint8Array,
  use: 'encrypt' | 'decrypt',
): Promise<Key> {
  const theirs = await crypto.subtle.importKey('raw', own(otherPublicKey), 'X25519', false, []);
  const secret = await crypto.subtle.deriveBits({ name: 'X25519', public: theirs }, privateKey, 256);
  const material = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const salt = new Uint8Array([...sender, ...receiver]);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: utf8('superseo sealed box 1') },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    [use],
  );
}

/** For the page, before the value leaves it. */
export async function sealTo(publicKey: Uint8Array, value: string, what: SealedFor): Promise<Uint8Array> {
  if (value === '') throw new Error('There is nothing to seal');
  const pair = (await crypto.subtle.generateKey('X25519', false, ['deriveBits'])) as KeyPair;
  const sender = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const key = await sharedKey(pair.privateKey, publicKey, sender, publicKey, 'encrypt');
  const nonce = crypto.getRandomValues(new Uint8Array(nonceLength));
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: boundTo(what) },
    key,
    utf8(value),
  );
  const id = new Uint8Array(await crypto.subtle.digest('SHA-256', own(publicKey))).subarray(0, 8);
  return new Uint8Array([version, ...id, ...sender, ...nonce, ...new Uint8Array(sealed)]);
}

export class BoxDoesNotOpen extends Error {
  constructor() {
    super('The entry does not open with this key, or it belongs to another account, site or kind');
    this.name = 'BoxDoesNotOpen';
  }
}

export interface SealingKeyPair {
  readonly privateKey: Key;
  /** The 32 bytes that the page is given. */
  readonly publicKey: Uint8Array;
}

/** For the broker, at the moment of typing. */
export async function openBox(pair: SealingKeyPair, box: Uint8Array, what: SealedFor): Promise<string> {
  if (sealedToKeyId(box) !== (await sealingKeyId(pair.publicKey))) throw new BoxDoesNotOpen();
  const sender = own(box.subarray(headLength, headLength + publicKeyLength));
  const nonceAt = headLength + publicKeyLength;
  try {
    const key = await sharedKey(pair.privateKey, sender, sender, pair.publicKey, 'decrypt');
    const value = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: own(box.subarray(nonceAt, nonceAt + nonceLength)),
        additionalData: boundTo(what),
      },
      key,
      own(box.subarray(nonceAt + nonceLength)),
    );
    return new TextDecoder().decode(value);
  } catch {
    throw new BoxDoesNotOpen();
  }
}

/** What stands before the 32 bytes of an X25519 private key in its PKCS #8 form (RFC 8410). */
const pkcs8 = [
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20,
];

/** The broker's or a runner's key pair from the 32 random bytes of its file. */
export async function readSealingKey(secret: Uint8Array): Promise<SealingKeyPair> {
  if (secret.length !== 32) throw new Error('A sealing key has 32 bytes');
  const bytes = new Uint8Array([...pkcs8, ...secret]);
  // Exportable for this one step: the public half is only given out beside the private one.
  const readable = await crypto.subtle.importKey('pkcs8', bytes, 'X25519', true, ['deriveBits']);
  const { x } = await crypto.subtle.exportKey('jwk', readable);
  if (x === undefined) throw new Error('The sealing key has no public half');
  const publicKey = Uint8Array.from(atob(x.replaceAll('-', '+').replaceAll('_', '/')), (letter) =>
    letter.charCodeAt(0),
  );
  const privateKey = await crypto.subtle.importKey('pkcs8', bytes, 'X25519', false, ['deriveBits']);
  return { privateKey, publicKey };
}
