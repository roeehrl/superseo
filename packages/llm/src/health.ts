/**
 * Which pairs are marked down. Chapter 22 section 16.6: five failures in a minute, then a minute of rest. An
 * answer in between takes none of them back: a pair that fails every other call is not healthy.
 */
import type { Clock } from '@superseo/api-contract/primitives';
import type { ProviderErrorKind } from './provider.ts';
import { pairKey } from './routes.ts';

const failuresThatMark = 5;
const windowMs = 60_000;
const downMs = 60_000;
const counted: readonly ProviderErrorKind[] = ['overloaded', 'timeout', 'auth'];

interface PairName {
  provider: string;
  model: string;
}

export interface Health {
  isDown(pair: PairName): boolean;
  failed(pair: PairName, kind: ProviderErrorKind): void;
  /** The provider passed its check: all its pairs serve again. */
  bringBack(provider: string): void;
}

/** One for each process: a process that sees no failure goes on calling. */
export function createHealth(clock: Pick<Clock, 'now'>): Health {
  const failures = new Map<string, number[]>();
  const pairsDown = new Map<string, number>();
  const providersDown = new Map<string, number>();
  const now = () => clock.now().getTime();
  return {
    isDown: (pair) =>
      (pairsDown.get(pairKey(pair)) ?? 0) > now() || (providersDown.get(pair.provider) ?? 0) > now(),
    failed(pair, kind) {
      if (!counted.includes(kind)) return;
      // A rejected key fails every model of the provider alike.
      if (kind === 'auth') providersDown.set(pair.provider, now() + downMs);
      const key = pairKey(pair);
      const recent = [...(failures.get(key) ?? []).filter((at) => at > now() - windowMs), now()];
      if (recent.length < failuresThatMark) {
        failures.set(key, recent);
        return;
      }
      failures.delete(key);
      pairsDown.set(key, now() + downMs);
    },
    bringBack(provider) {
      providersDown.delete(provider);
      for (const key of [...pairsDown.keys(), ...failures.keys()]) {
        if (!key.startsWith(`${provider}/`)) continue;
        pairsDown.delete(key);
        failures.delete(key);
      }
    },
  };
}
