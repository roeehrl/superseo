/**
 * One value under one key: AES-256-GCM, with the place of the value bound in as additional data. Moved to
 * another place, it does not open. Chapter 24 section 8.
 *
 * The bytes are one version byte, a nonce of 12 bytes, the sealed value and a tag of 16 bytes.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const version = 1;
const nonceLength = 12;
const tagLength = 16;

/** Says where, and never what. */
export class SecretDoesNotOpen extends Error {
  constructor(place: string) {
    super(`The secret of ${place} does not open: it was changed, or it belongs to another place`);
    this.name = 'SecretDoesNotOpen';
  }
}

export function encrypt(key: Uint8Array, place: string, value: Uint8Array): Buffer {
  const nonce = randomBytes(nonceLength);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: tagLength });
  cipher.setAAD(Buffer.from(place));
  const sealed = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([Buffer.from([version]), nonce, sealed, cipher.getAuthTag()]);
}

export function decrypt(key: Uint8Array, place: string, ciphertext: Uint8Array): Buffer {
  const all = Buffer.from(ciphertext);
  if (all.length < 1 + nonceLength + tagLength || all[0] !== version) throw new SecretDoesNotOpen(place);
  const decipher = createDecipheriv('aes-256-gcm', key, all.subarray(1, 1 + nonceLength), {
    authTagLength: tagLength,
  });
  decipher.setAAD(Buffer.from(place));
  decipher.setAuthTag(all.subarray(-tagLength));
  try {
    return Buffer.concat([decipher.update(all.subarray(1 + nonceLength, -tagLength)), decipher.final()]);
  } catch {
    throw new SecretDoesNotOpen(place);
  }
}

/** Works with a key and leaves nothing of it in memory. */
export async function withKey<Result>(
  key: Buffer,
  work: (key: Buffer) => Result | Promise<Result>,
): Promise<Result> {
  try {
    return await work(key);
  } finally {
    key.fill(0);
  }
}
