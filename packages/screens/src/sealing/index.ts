/**
 * Portable client-side vault sealing for web, phone (Hermes), and Node. Chapter 24 section 8.
 *
 * Uses `@superseo/sealing` so native builds run the pure-JS primitives while browsers and Node use Web Crypto.
 */
import { type SealedFor, sealTo } from '@superseo/sealing';

export {
  BoxDoesNotOpen,
  openBox,
  readSealingKey,
  type SealedFor,
  type SealingKeyPair,
  sealedToKeyId,
  sealingKeyId,
  sealTo,
  shortestBox,
} from '@superseo/sealing';

export { packSignIn, type SignInSecret } from './sign-in.ts';
export {
  type ParsedAuthenticatorResult,
  type ParsedTotpEntry,
  parseAuthenticatorInput,
} from './totp.ts';

export type SealFor = SealedFor;

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const decodeTable = new Int16Array(128).fill(-1);
for (let i = 0; i < alphabet.length; i += 1) {
  decodeTable[alphabet.charCodeAt(i)] = i;
}

function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/\s+/g, '');
  if (clean.length === 0 || clean.length % 4 !== 0) throw new Error('Invalid base64 value');
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - padding);
  let at = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = clean.charCodeAt(i);
    const c1 = clean.charCodeAt(i + 1);
    const c2 = clean.charCodeAt(i + 2);
    const c3 = clean.charCodeAt(i + 3);
    const a = c0 < 128 ? (decodeTable[c0] ?? -1) : -1;
    const b = c1 < 128 ? (decodeTable[c1] ?? -1) : -1;
    const c = c2 === 61 ? 0 : c2 < 128 ? (decodeTable[c2] ?? -1) : -1;
    const d = c3 === 61 ? 0 : c3 < 128 ? (decodeTable[c3] ?? -1) : -1;
    if (a < 0 || b < 0 || c < 0 || d < 0 || (c2 === 61 && (c3 !== 61 || i + 4 !== clean.length))) {
      throw new Error('Invalid base64 value');
    }
    if (c3 === 61 && i + 4 !== clean.length) throw new Error('Invalid base64 value');
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    out[at] = (triple >> 16) & 255;
    at += 1;
    if (c2 !== 61) {
      out[at] = (triple >> 8) & 255;
      at += 1;
    }
    if (c3 !== 61) {
      out[at] = triple & 255;
      at += 1;
    }
  }
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(triple >> 18) & 63];
    out += alphabet[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? alphabet[(triple >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? alphabet[triple & 63] : '=';
  }
  return out;
}

/** Seal a vault secret to a base64-encoded 32-byte X25519 public key and return the base64 sealed box. */
export async function sealVaultValue(publicKeyBase64: string, value: string, what: SealFor): Promise<string> {
  const receiver = fromBase64(publicKeyBase64);
  if (receiver.length !== 32) throw new Error('A sealing public key has 32 bytes');
  const box = await sealTo(receiver, value, what);
  return toBase64(box);
}
