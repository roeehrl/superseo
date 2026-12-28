/**
 * The public keys of the cloud broker, `BROKER_PUBLIC_KEYS`: one or two pairs `<Ed25519>:<X25519>` in base64
 * with a comma between them, the newest first. The first half proves the dial-in, the second is what a page
 * seals a secret to. The private halves are in the broker's own container (24 section 8).
 */
export interface BrokerKeys {
  readonly identity: Uint8Array;
  readonly sealing: Uint8Array;
}

export function readBrokerKeys(text: string | undefined): readonly BrokerKeys[] {
  if (text === undefined || text.trim() === '') return [];
  return text.split(',').map((pair) => {
    const [identity, sealing] = pair.split(':').map((key) => Buffer.from(key.trim(), 'base64'));
    if (identity?.length !== 32 || sealing?.length !== 32) {
      throw new Error(
        'BROKER_PUBLIC_KEYS holds pairs of two keys of 32 bytes in base64, as <Ed25519>:<X25519>',
      );
    }
    return { identity, sealing };
  });
}

/** Of the program's configuration. None: the platform has no cloud broker, and says so to one that dials in. */
export const brokerKeysOf = (config: {
  readonly values: object & { readonly BROKER_PUBLIC_KEYS?: string | undefined };
}): readonly BrokerKeys[] => readBrokerKeys(config.values.BROKER_PUBLIC_KEYS);
