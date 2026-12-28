export type Bytes = Uint8Array<ArrayBuffer>;

/** The 32 bytes that all agree on, before they are made into a key. Only `sealed-box.ts` knows the format. */
export interface OneUse {
  /** The public half of the key pair that was made for this one box. */
  readonly sender: Bytes;
  readonly key: BoxKey;
}

/** The key of one box: AES with 256 bits, in Galois counter mode with a tag of 16 bytes. */
export interface BoxKey {
  encrypt(nonce: Bytes, boundTo: Bytes, value: Bytes): Promise<Bytes>;
  /** Rejects when the tag does not fit. */
  decrypt(nonce: Bytes, boundTo: Bytes, sealed: Bytes): Promise<Bytes>;
}

/** The private half of a key pair that stays where it is. Nothing outside the primitives looks into it. */
export interface PrivateKey {
  boxKey(sender: Bytes, receiver: Bytes, info: Bytes): Promise<BoxKey>;
}

export interface Primitives {
  sha256(value: Bytes): Promise<Bytes>;
  random(length: number): Bytes;
  /** A key pair for one box to `receiver`, and what it agrees on with it. */
  forOneUse(receiver: Bytes, info: Bytes): Promise<OneUse>;
  /** The key pair of 32 bytes. */
  keyPair(secret: Bytes): Promise<{ readonly privateKey: PrivateKey; readonly publicKey: Bytes }>;
}
