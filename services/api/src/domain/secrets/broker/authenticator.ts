/**
 * The code of an authenticator app, from the secret of a vault entry of the kind `totp_seed`: RFC 6238.
 * Chapter 24 section 10.1. Only the broker that opened the entry calls this, at the moment of typing. The
 * server never does: it holds no key that opens a vault entry.
 *
 * No error here repeats what it was given.
 */
import { createHmac } from 'node:crypto';

const algorithms = { SHA1: 'sha1', SHA256: 'sha256', SHA512: 'sha512' } as const;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export class AuthenticatorSecretError extends Error {
  constructor(problem: string) {
    super(`This is not an authenticator secret: ${problem}`);
    this.name = 'AuthenticatorSecretError';
  }
}

export interface AuthenticatorSecret {
  readonly key: Buffer;
  readonly algorithm: keyof typeof algorithms;
  readonly digits: number;
  readonly period_seconds: number;
}

function fromBase32(text: string): Buffer {
  const letters = text.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  let held = 0;
  let bits = 0;
  const bytes: number[] = [];
  for (const letter of letters) {
    const value = alphabet.indexOf(letter);
    if (value < 0) throw new AuthenticatorSecretError('it has a character that is not of base32');
    held = ((held << 5) | value) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((held >> bits) & 0xff);
    }
  }
  if (bytes.length < 10) throw new AuthenticatorSecretError('it is too short');
  return Buffer.from(bytes);
}

/** Reads what a site shows: the secret in letters, or the address `otpauth://totp/...` behind its picture. */
export function readAuthenticatorSecret(text: string): AuthenticatorSecret {
  const given = text.trim();
  if (!/^otpauth:/i.test(given)) {
    return { key: fromBase32(given), algorithm: 'SHA1', digits: 6, period_seconds: 30 };
  }
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    throw new AuthenticatorSecretError('the address cannot be read');
  }
  if (url.host.toLowerCase() !== 'totp') throw new AuthenticatorSecretError('it does not go by the time');
  const { searchParams } = url;
  const algorithm = (searchParams.get('algorithm') ?? 'SHA1').toUpperCase().replace('-', '');
  if (!Object.hasOwn(algorithms, algorithm)) throw new AuthenticatorSecretError('its method is not known');
  const digits = Number(searchParams.get('digits') ?? 6);
  const period = Number(searchParams.get('period') ?? 30);
  if (![6, 7, 8].includes(digits)) throw new AuthenticatorSecretError('its codes have 6 to 8 digits');
  if (!Number.isInteger(period) || period < 1 || period > 300) {
    throw new AuthenticatorSecretError('its codes change within 5 minutes');
  }
  return {
    key: fromBase32(searchParams.get('secret') ?? ''),
    algorithm: algorithm as keyof typeof algorithms,
    digits,
    period_seconds: period,
  };
}

export interface AuthenticatorCode {
  readonly code: string;
  /** From here on the site wants another one. A second try after a refused code waits for it. */
  readonly changes_at: Date;
}

export function authenticatorCode(secret: AuthenticatorSecret, at: Date): AuthenticatorCode {
  const { key, algorithm, digits, period_seconds } = secret;
  const step = Math.floor(at.getTime() / 1000 / period_seconds);
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac(algorithms[algorithm], key).update(counter).digest();
  const start = hash.readUInt8(hash.length - 1) & 0x0f;
  const number = (hash.readUInt32BE(start) & 0x7fffffff) % 10 ** digits;
  return {
    code: String(number).padStart(digits, '0'),
    changes_at: new Date((step + 1) * period_seconds * 1000),
  };
}
