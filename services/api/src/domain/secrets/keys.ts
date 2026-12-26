/**
 * The two files of keys that the API holds: the master key, and the key that signs passes. Chapter 24
 * section 8, chapter 25 section 5.
 *
 * Both have the same form: 32 random bytes in base64 on each line, as `openssl rand -base64 32` writes them.
 * The first line is the key in use. A second line is the one before it, for as long as a change takes. A key
 * has no name in the file: its id is worked out from it, so that a name cannot be given to the wrong key.
 */
import { createHash, createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';

/** Never holds what was in the file. */
export class KeyFileError extends Error {
  constructor(file: string, problem: string) {
    super(`${file}: ${problem}`);
    this.name = 'KeyFileError';
  }
}

const idOf = (prefix: string, bytes: Uint8Array): string =>
  `${prefix}_${createHash('sha256').update(`superseo ${prefix}`).update(bytes).digest('hex').slice(0, 16)}`;

function readLines(file: string, text: string): Buffer[] {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (lines.length === 0) throw new KeyFileError(file, 'there is no key in it');
  const keys = lines.map((line, index) => {
    const key = Buffer.from(line, 'base64');
    if (key.length !== 32 || key.toString('base64') !== line) {
      throw new KeyFileError(file, `line ${index + 1} is not 32 bytes in base64`);
    }
    return key;
  });
  if (new Set(keys.map((key) => key.toString('hex'))).size !== keys.length) {
    throw new KeyFileError(file, 'the same key is in it twice');
  }
  return keys;
}

export interface MasterKey {
  /** `org_keys.master_key_id`, `provider_apps.master_key_id` and `provider_keys.master_key_id`. */
  readonly id: string;
  readonly key: Buffer;
}

export interface MasterKeys {
  readonly current: MasterKey;
  /** Throws for a key that is not in the file. */
  byId(id: string): MasterKey;
}

export function readMasterKeys(text: string): MasterKeys {
  const keys = readLines('MASTER_KEY_FILE', text).map((key) => ({ id: idOf('mk', key), key }));
  const byId = new Map(keys.map((key) => [key.id, key]));
  return {
    current: keys[0] as MasterKey,
    byId(id) {
      const key = byId.get(id);
      if (key === undefined) {
        throw new Error(
          `A data key is wrapped with the master key ${id}, which MASTER_KEY_FILE does not have`,
        );
      }
      return key;
    },
  };
}

export interface PassKey {
  readonly id: string;
  readonly privateKey: KeyObject;
  /** The 32 bytes of the public half in base64: what a broker and a runner are given. */
  readonly publicKey: string;
}

/** What stands before the 32 bytes of an Ed25519 key in its PKCS #8 form (RFC 8410). */
const pkcs8 = Buffer.from('302e020100300506032b657004220420', 'hex');

/** The first one signs. A broker and a runner accept all of them. */
export const readPassKeys = (text: string): readonly PassKey[] =>
  readLines('PASS_SIGNING_KEY_FILE', text).map((seed) => {
    const privateKey = createPrivateKey({
      key: Buffer.concat([pkcs8, seed]),
      format: 'der',
      type: 'pkcs8',
    });
    const raw = createPublicKey(privateKey).export({ format: 'der', type: 'spki' }).subarray(-32);
    return { id: idOf('pk', raw), privateKey, publicKey: raw.toString('base64') };
  });
