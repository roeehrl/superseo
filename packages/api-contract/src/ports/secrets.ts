/** Encryption at rest and the passes of a browser session. Chapter 24 sections 8 and 10. */
import type { PortCall } from './call.ts';

/** Bound into the encryption, so a ciphertext copied to another row or organization does not open. */
export interface SecretPlace {
  readonly table: 'connection_secrets' | 'browser_profiles' | 'webhooks';
  readonly id: string;
}

export interface SecretsPort<Trx = unknown> {
  /** Encrypts with the data key of the call's organization, which is made when it has none. */
  seal(call: PortCall<Trx>, place: SecretPlace, value: string | Uint8Array): Promise<Buffer>;
  /** Opens what `seal` made for the same place. Never put what it answers into an answer, a log or a row. */
  open(call: PortCall<Trx>, place: SecretPlace, ciphertext: Uint8Array): Promise<Buffer>;
  /** Writes a model provider's key or an app credential of the platform. Neither can be read back. */
  setPlatformSecret(
    call: PortCall<Trx>,
    place: { table: 'provider_keys' | 'provider_apps'; key: string },
    value: string,
  ): Promise<{ id: string }>;
  /** Signs a short-lived pass for a broker or a runner. The pass names its key. */
  signPass(claims: Readonly<Record<string, unknown>>, lastsSeconds: number): Promise<string>;
}
