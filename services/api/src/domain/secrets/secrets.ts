/** The port `secrets` of @superseo/api-contract/ports, and what only the services see beside it. */
import type { PortCall, SecretsPort } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import type { Trx } from '@superseo/db';
import { readMasterKeys, readPassKeys } from './keys.ts';
import { open, seal } from './organization.ts';
import { createPassSigner, type PassSigner } from './passes.ts';
import {
  addPlatformAppHost,
  openPlatformApp,
  openProviderKey,
  type PlatformApp,
  setPlatformSecret,
} from './platform.ts';

/** `open...` answers a value in the clear, for one call to a provider inside the worker. */
export interface Secrets extends SecretsPort<Trx>, PassSigner {
  openProviderKey(call: PortCall<Trx>, provider: string): Promise<string | null>;
  openPlatformApp(
    call: PortCall<Trx>,
    at: { readonly provider: string; readonly host?: string },
  ): Promise<PlatformApp | null>;
  addPlatformAppHost(
    call: PortCall<Trx>,
    app: { readonly provider: string; readonly host: string; readonly name: string },
    value: string,
  ): Promise<boolean>;
}

export interface SecretsOptions {
  /** The texts of MASTER_KEY_FILE and PASS_SIGNING_KEY_FILE. */
  readonly masterKeys: string;
  readonly passKeys: string;
  readonly clock: Pick<Clock, 'now'>;
  readonly ids: IdSource;
}

/** Throws when a file holds no good key, so that a server does not start with one. */
export function createSecrets(options: SecretsOptions): Secrets {
  const { clock, ids } = options;
  const keys = readMasterKeys(options.masterKeys);
  return {
    ...createPassSigner({ keys: readPassKeys(options.passKeys), clock, ids }),
    seal: (call, place, value) => seal(call, keys, place, value),
    open: (call, place, ciphertext) => open(call, keys, place, ciphertext),
    setPlatformSecret: (call, place, value) => setPlatformSecret(call, keys, place, value),
    openProviderKey: (call, provider) => openProviderKey(call, keys, provider),
    openPlatformApp: (call, at) => openPlatformApp(call, keys, at),
    addPlatformAppHost: (call, app, value) => addPlatformAppHost(call, keys, app, value),
  };
}
