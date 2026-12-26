/**
 * What a broker and a runner do with the pass of a session: check who signed it, that it is in time, and
 * that it was not used before. Chapter 24 section 11. This folder imports nothing of the server, because it
 * runs where the server's keys are not.
 */
import { createPublicKey, verify } from 'node:crypto';

export const passType = 'superseo-pass';
export const longestPassSeconds = 60;

export interface PassPublicKey {
  /** The pass names it. */
  readonly id: string;
  /** The 32 bytes of the Ed25519 key in base64. */
  readonly public_key: string;
}

export type PassProblem =
  'malformed' | 'unknown_key' | 'bad_signature' | 'expired' | 'not_yet_valid' | 'used';

export class PassRefused extends Error {
  readonly problem: PassProblem;

  constructor(problem: PassProblem) {
    super(`The pass was refused: ${problem.replaceAll('_', ' ')}`);
    this.name = 'PassRefused';
    this.problem = problem;
  }
}

export interface PassClaims extends Readonly<Record<string, unknown>> {
  readonly iat: number;
  readonly exp: number;
  readonly jti: string;
}

/** The two clocks may differ by so much. It never makes a pass last longer. */
const clockDifferenceSeconds = 5;
/** What stands before the 32 bytes of an Ed25519 public key in its SPKI form (RFC 8410). */
const spki = Buffer.from('302a300506032b6570032100', 'hex');

function readPart(text: string): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  } catch {
    // It is no JSON: refused below, like everything else that is no pass.
  }
  throw new PassRefused('malformed');
}

export interface PassGate {
  /** Answers what the pass says, once. The second time it is `used`. */
  accept(pass: string): PassClaims;
}

/**
 * `keys` is asked at every pass, so that a key that arrives during a change counts at once. Used passes are
 * kept in memory: a pass from before this program started is refused, because it may have been used.
 */
export function createPassGate(options: {
  readonly keys: () => readonly PassPublicKey[];
  readonly clock: { now(): Date };
}): PassGate {
  const { keys, clock } = options;
  const seconds = () => clock.now().getTime() / 1000;
  const startedAt = Math.floor(seconds());
  const used = new Map<string, number>();
  return {
    accept(pass) {
      const parts = pass.split('.');
      const [head, body, signature] = parts;
      if (parts.length !== 3 || head === undefined || body === undefined || signature === undefined) {
        throw new PassRefused('malformed');
      }
      const { alg, typ, kid } = readPart(head);
      if (alg !== 'EdDSA' || typ !== passType) throw new PassRefused('malformed');
      const key = keys().find(({ id }) => id === kid);
      if (key === undefined) throw new PassRefused('unknown_key');
      const publicKey = createPublicKey({
        key: Buffer.concat([spki, Buffer.from(key.public_key, 'base64')]),
        format: 'der',
        type: 'spki',
      });
      if (!verify(null, Buffer.from(`${head}.${body}`), publicKey, Buffer.from(signature, 'base64url'))) {
        throw new PassRefused('bad_signature');
      }
      const claims = readPart(body);
      const { iat, exp, jti } = claims;
      if (typeof iat !== 'number' || typeof exp !== 'number' || typeof jti !== 'string') {
        throw new PassRefused('malformed');
      }
      const now = seconds();
      if (exp <= now || exp - iat > longestPassSeconds) throw new PassRefused('expired');
      if (iat > now + clockDifferenceSeconds) throw new PassRefused('not_yet_valid');
      if (used.has(jti) || iat < startedAt) throw new PassRefused('used');
      for (const [id, until] of used) if (until <= now) used.delete(id);
      used.set(jti, exp);
      return { ...claims, iat, exp, jti };
    },
  };
}
