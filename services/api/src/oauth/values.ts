/** The codes and tokens: random, kept as a hash, and with a prefix that a secret scanner can recognise. */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Server } from '@superseo/api-contract/ops';

/**
 * One pattern finds every value: sseo(?:adm)?_(?:code|at|rt|pat)_[A-Za-z0-9_-]{43}
 * `at` is an access token, `rt` a refresh token and `pat` the token a person made for a script.
 */
export type ValueKind = 'code' | 'at' | 'rt' | 'pat' | 'client';

export const newValue = (server: Server, kind: ValueKind): string =>
  `${server === 'main' ? 'sseo' : 'sseoadm'}_${kind}_${randomBytes(32).toString('base64url')}`;

/** The S256 form of PKCE, the only one that is taken. */
export function provesChallenge(verifier: string, challenge: string): boolean {
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(verifier)) return false;
  const made = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const kept = Buffer.from(challenge);
  return made.length === kept.length && timingSafeEqual(made, kept);
}

export const isChallenge = (value: string | undefined): value is string =>
  value !== undefined && /^[A-Za-z0-9_-]{43}$/.test(value);
