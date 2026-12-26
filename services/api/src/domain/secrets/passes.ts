/** Signing the pass of one browser session. Chapter 24 sections 8, 10 and 11. ./broker/pass.ts reads it. */
import { sign } from 'node:crypto';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import { longestPassSeconds, type PassPublicKey, passType } from './broker/pass.ts';
import type { PassKey } from './keys.ts';

export interface PassSigner {
  signPass(claims: Readonly<Record<string, unknown>>, lastsSeconds: number): Promise<string>;
  /** What a broker and a runner trust: the key that signs, and the one before it during a change. */
  passPublicKeys(): readonly PassPublicKey[];
}

const part = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');
const ownClaims = ['iat', 'exp', 'jti'];

export function createPassSigner(options: {
  readonly keys: readonly PassKey[];
  readonly clock: Pick<Clock, 'now'>;
  readonly ids: IdSource;
}): PassSigner {
  const { keys, clock, ids } = options;
  const [key] = keys;
  if (key === undefined) throw new Error('There is no key to sign a pass with');
  return {
    async signPass(claims, lastsSeconds) {
      if (!Number.isInteger(lastsSeconds) || lastsSeconds < 1 || lastsSeconds > longestPassSeconds) {
        throw new Error(`A pass is good for 1 to ${longestPassSeconds} seconds`);
      }
      const taken = ownClaims.find((name) => name in claims);
      if (taken !== undefined) throw new Error(`The signer gives a pass its own ${taken}`);
      const iat = Math.floor(clock.now().getTime() / 1000);
      const signed = `${part({ alg: 'EdDSA', typ: passType, kid: key.id })}.${part({
        ...claims,
        iat,
        exp: iat + lastsSeconds,
        jti: ids.next(),
      })}`;
      return `${signed}.${sign(null, Buffer.from(signed), key.privateKey).toString('base64url')}`;
    },
    passPublicKeys: () => keys.map(({ id, publicKey }) => ({ id, public_key: publicKey })),
  };
}
