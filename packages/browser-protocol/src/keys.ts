/**
 * The two key pairs of a runner and of the cloud broker, as raw keys of 32 bytes. One signs and proves who
 * dials in (Ed25519). The other opens what is sealed to it (X25519): the entries of its vault, the key of a
 * cloud profile, a code that came by mail. The private halves never leave the machine (24 section 11).
 *
 * The vault's own boxes are made in a person's page and are the business of `@superseo/api/secrets/broker`.
 * The boxes here are made by the server for one session, and hold what no log and no Redis may have in clear.
 */
import {
  createCipheriv,
  createDecipheriv,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  type KeyObject,
  randomBytes,
  sign,
  verify,
} from 'node:crypto';
import { z } from 'zod';

/** The 32 bytes of a public key of either curve, in base64. */
export const rawKeySchema = z.base64().refine((text) => Buffer.from(text, 'base64').length === 32, {
  error: 'A public key has 32 bytes',
});

type Curve = 'ed25519' | 'x25519';
/** What stands before the 32 bytes in the DER forms (RFC 8410). */
const publicHead = { ed25519: '302a300506032b6570032100', x25519: '302a300506032b656e032100' };
const privateHead = {
  ed25519: '302e020100300506032b657004220420',
  x25519: '302e020100300506032b656e04220420',
};

const publicKeyOf = (curve: Curve, raw: Uint8Array): KeyObject => {
  if (raw.length !== 32) throw new Error('A public key has 32 bytes');
  const key = Buffer.concat([Buffer.from(publicHead[curve], 'hex'), raw]);
  return createPublicKey({ key, format: 'der', type: 'spki' });
};
const privateKeyOf = (curve: Curve, raw: Uint8Array): KeyObject => {
  if (raw.length !== 32) throw new Error('A private key has 32 bytes');
  const key = Buffer.concat([Buffer.from(privateHead[curve], 'hex'), raw]);
  return createPrivateKey({ key, format: 'der', type: 'pkcs8' });
};
const rawPublic = (key: KeyObject): Buffer => key.export({ format: 'der', type: 'spki' }).subarray(-32);

export interface KeyPair {
  readonly private_key: Uint8Array;
  readonly public_key: Uint8Array;
}

function newPair(curve: Curve): KeyPair {
  const { privateKey } = curve === 'ed25519' ? generateKeyPairSync('ed25519') : generateKeyPairSync('x25519');
  const private_key = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  return { private_key, public_key: rawPublic(createPublicKey(privateKey)) };
}
export const newIdentityKey = (): KeyPair => newPair('ed25519');
export const newSealingKey = (): KeyPair => newPair('x25519');

/** The public half of a private key that lies in a file. */
export const publicHalf = (curve: Curve, privateKey: Uint8Array): Uint8Array =>
  rawPublic(createPublicKey(privateKeyOf(curve, privateKey)));

export const signText = (privateKey: Uint8Array, text: string): string =>
  sign(null, Buffer.from(text), privateKeyOf('ed25519', privateKey)).toString('base64');

export function isSignedBy(publicKey: Uint8Array, text: string, signature: string): boolean {
  try {
    const key = publicKeyOf('ed25519', publicKey);
    return verify(null, Buffer.from(text), key, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

/** What a box is for. It is bound in: a box that is moved to another session or purpose does not open. */
export interface BoxFor {
  readonly purpose: 'profile_key' | 'mailed_code';
  /** The profile, or the session. */
  readonly id: string;
}

const boundTo = ({ purpose, id }: BoxFor) => Buffer.from(JSON.stringify(['browser', 1, purpose, id]));

function boxKey(secret: Buffer, sender: Uint8Array, receiver: Uint8Array): Buffer {
  const salt = Buffer.concat([sender, receiver]);
  return Buffer.from(hkdfSync('sha256', secret, salt, 'superseo browser box 1', 32));
}

/** Seals a value to the X25519 key of a broker: a key pair for one use, HKDF, AES-256-GCM. In base64. */
export function sealBox(publicKey: Uint8Array, value: Uint8Array, what: BoxFor): string {
  const pair = newSealingKey();
  const secret = diffieHellman({
    privateKey: privateKeyOf('x25519', pair.private_key),
    publicKey: publicKeyOf('x25519', publicKey),
  });
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', boxKey(secret, pair.public_key, publicKey), nonce);
  cipher.setAAD(boundTo(what));
  const sealed = Buffer.concat([cipher.update(value), cipher.final(), cipher.getAuthTag()]);
  return Buffer.concat([pair.public_key, nonce, sealed]).toString('base64');
}

/** Opens a box with one of the private keys of this machine, the newest first. Throws when none does. */
export function openBox(privateKeys: readonly Uint8Array[], box: string, what: BoxFor): Buffer {
  const bytes = Buffer.from(box, 'base64');
  for (const privateKey of privateKeys) {
    try {
      const sender = bytes.subarray(0, 32);
      const secret = diffieHellman({
        privateKey: privateKeyOf('x25519', privateKey),
        publicKey: publicKeyOf('x25519', sender),
      });
      const key = boxKey(secret, sender, publicHalf('x25519', privateKey));
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(32, 44));
      decipher.setAAD(boundTo(what));
      decipher.setAuthTag(bytes.subarray(-16));
      return Buffer.concat([decipher.update(bytes.subarray(44, -16)), decipher.final()]);
    } catch {
      // The next key may be the one it was sealed to.
    }
  }
  throw new Error('The box does not open with a key of this machine, or it is for something else');
}
