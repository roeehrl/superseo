/**
 * For a phone, whose engine has no `crypto.subtle`: the audited implementations of @noble in plain JavaScript.
 * The random bytes come from the phone's own generator, which `@superseo/screens/globals` puts in place.
 */
import { gcm } from '@noble/ciphers/aes.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import type { BoxKey, Bytes, Primitives } from './types.ts';

const own = (bytes: Uint8Array): Bytes => new Uint8Array(bytes);
const random = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length));

function agree(secret: Bytes, theirs: Bytes, sender: Bytes, receiver: Bytes, info: Bytes): BoxKey {
  const shared = x25519.getSharedSecret(secret, theirs);
  const key = hkdf(sha256, shared, new Uint8Array([...sender, ...receiver]), info, 32);
  shared.fill(0);
  return {
    encrypt: async (nonce, boundTo, value) => own(gcm(key, nonce, boundTo).encrypt(value)),
    decrypt: async (nonce, boundTo, sealed) => own(gcm(key, nonce, boundTo).decrypt(sealed)),
  };
}

export const primitives: Primitives = {
  sha256: async (value) => own(sha256(value)),
  random,

  async forOneUse(receiver, info) {
    const secret = random(32);
    const sender = own(x25519.getPublicKey(secret));
    const key = agree(secret, receiver, sender, receiver, info);
    secret.fill(0);
    return { sender, key };
  },

  async keyPair(secret) {
    const kept = own(secret);
    return {
      publicKey: own(x25519.getPublicKey(kept)),
      privateKey: { boxKey: async (sender, receiver, info) => agree(kept, sender, sender, receiver, info) },
    };
  },
};
