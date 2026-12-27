/**
 * A value that a page seals to the public key of the place that will type it: the cloud broker, or one
 * runner. Chapter 24 section 8. The server stores or relays the box and holds no key that opens it.
 *
 * The page, the phone and the broker run this same file. What differs is where the primitives come from: a
 * browser and Node have them, and a phone's engine does not (`primitives/`). X25519 with a key pair for one
 * use, HKDF with SHA-256, then AES-256-GCM. What the entry is for is bound in: a box that is moved to another
 * account, site or kind does not open.
 *
 * The bytes: one version byte, 8 bytes of the id of the key it was sealed to, the 32 bytes of the public key
 * for one use, a nonce of 12 bytes, and the sealed value with its tag.
 */
import type { Bytes, Primitives, PrivateKey } from './primitives/types.ts';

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

const utf8 = (text: string): Bytes => new Uint8Array(new TextEncoder().encode(text));
const own = (bytes: Uint8Array): Bytes => new Uint8Array(bytes);
const hex = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

const info = utf8('superseo sealed box 1');
const boundTo = ({ org_id, account_id, kind, origin }: SealedFor): Bytes =>
  utf8(JSON.stringify(['vault', org_id, account_id, kind, origin]));

/** The id of the key that a box was sealed to, or null when it is no box. */
export function sealedToKeyId(box: Uint8Array): string | null {
  if (box.length <= shortestBox || box[0] !== version) return null;
  return hex(box.subarray(1, headLength));
}

export class BoxDoesNotOpen extends Error {
  constructor() {
    super('The entry does not open with this key, or it belongs to another account, site or kind');
    this.name = 'BoxDoesNotOpen';
  }
}

export interface SealingKeyPair {
  readonly privateKey: PrivateKey;
  /** The 32 bytes that the page is given. */
  readonly publicKey: Uint8Array;
}

export interface SealedBoxes {
  /** `vault_entries.sealed_to_key_id`. It is worked out from the key, so a key cannot take another's name. */
  sealingKeyId(publicKey: Uint8Array): Promise<string>;
  /** For the page, before the value leaves it. */
  sealTo(publicKey: Uint8Array, value: string, what: SealedFor): Promise<Uint8Array>;
  /** For the broker, at the moment of typing. */
  openBox(pair: SealingKeyPair, box: Uint8Array, what: SealedFor): Promise<string>;
  /** The broker's or a runner's key pair from the 32 random bytes of its file. */
  readSealingKey(secret: Uint8Array): Promise<SealingKeyPair>;
}

export function createSealedBoxes(primitives: Primitives): SealedBoxes {
  const keyIdOf = async (publicKey: Uint8Array): Promise<Bytes> =>
    own((await primitives.sha256(own(publicKey))).subarray(0, 8));

  return {
    sealingKeyId: async (publicKey) => hex(await keyIdOf(publicKey)),

    async sealTo(publicKey, value, what) {
      if (value === '') throw new Error('There is nothing to seal');
      const { sender, key } = await primitives.forOneUse(own(publicKey), info);
      const nonce = primitives.random(nonceLength);
      const sealed = await key.encrypt(nonce, boundTo(what), utf8(value));
      return new Uint8Array([version, ...(await keyIdOf(publicKey)), ...sender, ...nonce, ...sealed]);
    },

    async openBox(pair, box, what) {
      if (sealedToKeyId(box) !== hex(await keyIdOf(pair.publicKey))) throw new BoxDoesNotOpen();
      const nonceAt = headLength + publicKeyLength;
      const sealedAt = nonceAt + nonceLength;
      try {
        const sender = own(box.subarray(headLength, nonceAt));
        const key = await pair.privateKey.boxKey(sender, own(pair.publicKey), info);
        const nonce = own(box.subarray(nonceAt, sealedAt));
        const value = await key.decrypt(nonce, boundTo(what), own(box.subarray(sealedAt)));
        return new TextDecoder().decode(value);
      } catch {
        throw new BoxDoesNotOpen();
      }
    },

    async readSealingKey(secret) {
      if (secret.length !== 32) throw new Error('A sealing key has 32 bytes');
      return primitives.keyPair(own(secret));
    },
  };
}
