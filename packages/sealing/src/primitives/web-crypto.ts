/** A browser and Node have all of it themselves, and keep a private key where no script reads it. */
import type { BoxKey, Bytes, Primitives, PrivateKey } from './types.ts';

type Key = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
type KeyPair = { readonly publicKey: Key; readonly privateKey: Key };

async function agree(own: Key, theirs: Bytes, sender: Bytes, receiver: Bytes, info: Bytes): Promise<BoxKey> {
  const other = await crypto.subtle.importKey('raw', theirs, 'X25519', false, []);
  const secret = await crypto.subtle.deriveBits({ name: 'X25519', public: other }, own, 256);
  const material = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array([...sender, ...receiver]), info },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
  const settings = (iv: Bytes, additionalData: Bytes) => ({ name: 'AES-GCM', iv, additionalData });
  return {
    encrypt: async (nonce, boundTo, value) =>
      new Uint8Array(await crypto.subtle.encrypt(settings(nonce, boundTo), key, value)),
    decrypt: async (nonce, boundTo, sealed) =>
      new Uint8Array(await crypto.subtle.decrypt(settings(nonce, boundTo), key, sealed)),
  };
}

/** What stands before the 32 bytes of an X25519 private key in its PKCS #8 form (RFC 8410). */
const pkcs8 = [
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20,
];

export const primitives: Primitives = {
  sha256: async (value) => new Uint8Array(await crypto.subtle.digest('SHA-256', value)),
  random: (length) => crypto.getRandomValues(new Uint8Array(length)),

  async forOneUse(receiver, info) {
    const pair = (await crypto.subtle.generateKey('X25519', false, ['deriveBits'])) as KeyPair;
    const sender = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    return { sender, key: await agree(pair.privateKey, receiver, sender, receiver, info) };
  },

  async keyPair(secret) {
    const bytes = new Uint8Array([...pkcs8, ...secret]);
    // Exportable for this one step: the public half is only given out beside the private one.
    const readable = await crypto.subtle.importKey('pkcs8', bytes, 'X25519', true, ['deriveBits']);
    const { x } = await crypto.subtle.exportKey('jwk', readable);
    if (x === undefined) throw new Error('The sealing key has no public half');
    const publicKey = Uint8Array.from(atob(x.replaceAll('-', '+').replaceAll('_', '/')), (letter) =>
      letter.charCodeAt(0),
    );
    const key = await crypto.subtle.importKey('pkcs8', bytes, 'X25519', false, ['deriveBits']);
    const privateKey: PrivateKey = {
      boxKey: (sender, receiver, info) => agree(key, sender, sender, receiver, info),
    };
    return { privateKey, publicKey };
  },
};
