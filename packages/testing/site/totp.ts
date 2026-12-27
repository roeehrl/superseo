/**
 * Small RFC 6238 TOTP helper (HMAC-SHA1, 6 digits, 30 s step) for the test site's `/totp` page.
 */
import { createHmac } from 'node:crypto';
import type { Clock } from '@superseo/api-contract/primitives';

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const stepSeconds = 30;
const digits = 6;

function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s=]+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of cleaned) {
    const index = alphabet.indexOf(char);
    if (index === -1) throw new Error(`Invalid base32 character: ${char}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** Computes the 6-digit TOTP code for `secret` at `atMs`. */
export function totpAt(secret: string, atMs: number): string {
  const counter = BigInt(Math.floor(atMs / 1000 / stepSeconds));
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(counter);
  const digest = createHmac('sha1', decodeBase32(secret)).update(buffer).digest();
  const offset = (digest.at(-1) ?? 0) & 0x0f;
  const binary =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    (((digest[offset + 1] ?? 0) & 0xff) << 16) |
    (((digest[offset + 2] ?? 0) & 0xff) << 8) |
    ((digest[offset + 3] ?? 0) & 0xff);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

/** Checks a submitted code against the current step and one adjacent step on `clock`. */
export function verifyTotp(secret: string, code: string, clock: Clock): boolean {
  const normalized = code.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  const nowMs = clock.now().getTime();
  return [-1, 0, 1].some((skew) => totpAt(secret, nowMs + skew * stepSeconds * 1000) === normalized);
}
