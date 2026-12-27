/**
 * Client-side sealed box matching `packages/sealing/src/sealed-box.ts` byte-for-byte. Chapter 24 section 8.
 *
 * Uses Web Crypto X25519 + HKDF-SHA256 + AES-256-GCM so a vault secret leaves the browser sealed to the target
 * broker or runner's public key. Replace with `@superseo/screens/sealing` once exported from `@superseo/screens`
 * so native Hermes builds share the same implementation.
 */

export interface SealFor {
  readonly org_id: string;
  readonly account_id: string;
  readonly kind: 'password' | 'totp_seed';
  readonly origin: string;
}

const version = 1;
const nonceLength = 12;
const encoder = new TextEncoder();
const info = encoder.encode('superseo sealed box 1');

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const out = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function boundTo({ org_id, account_id, kind, origin }: SealFor): Uint8Array<ArrayBuffer> {
  return new Uint8Array(encoder.encode(JSON.stringify(['vault', org_id, account_id, kind, origin])));
}

export async function sealVaultValue(publicKeyBase64: string, value: string, what: SealFor): Promise<string> {
  if (value === '') throw new Error('There is nothing to seal');
  const receiver = fromBase64(publicKeyBase64);
  if (receiver.length !== 32) throw new Error('A sealing public key has 32 bytes');
  const subtle = globalThis.crypto.subtle;
  const receiverDigest = new Uint8Array(await subtle.digest('SHA-256', receiver));
  const keyId = receiverDigest.subarray(0, 8);
  const pair = (await subtle.generateKey('X25519', false, ['deriveBits'])) as CryptoKeyPair;
  const sender = new Uint8Array(await subtle.exportKey('raw', pair.publicKey));
  const receiverKey = await subtle.importKey('raw', receiver, 'X25519', false, []);
  const shared = await subtle.deriveBits({ name: 'X25519', public: receiverKey }, pair.privateKey, 256);
  const salt = new Uint8Array(new ArrayBuffer(sender.length + receiver.length));
  salt.set(sender, 0);
  salt.set(receiver, sender.length);
  const hkdfKey = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const aesKey = await subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt'],
  );
  const nonce = globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(nonceLength)));
  const plaintext = new Uint8Array(encoder.encode(value));
  const ciphertext = new Uint8Array(
    await subtle.encrypt({ name: 'AES-GCM', iv: nonce, additionalData: boundTo(what) }, aesKey, plaintext),
  );
  const out = new Uint8Array(1 + keyId.length + sender.length + nonce.length + ciphertext.length);
  let at = 0;
  out[at] = version;
  at += 1;
  out.set(keyId, at);
  at += keyId.length;
  out.set(sender, at);
  at += sender.length;
  out.set(nonce, at);
  at += nonce.length;
  out.set(ciphertext, at);
  return toBase64(out);
}
