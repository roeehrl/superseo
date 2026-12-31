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
  failed(pair: PairName, kind: ProviderErrorKind, downForMs?: number): void;
  /** The provider passed its check: all its pairs serve again. What failed after `at` stands. */
  bringBack(provider: string, at?: Date): void;
}

/** One for each process: a process that sees no failure goes on calling. A check that passed counts for all. */
export function createHealth(clock: Pick<Clock, 'now'>): Health {
  const failures = new Map<string, number[]>();
  const pairsDown = new Map<string, number>();
  const providersDown = new Map<string, number>();
  const providerFailedAt = new Map<string, number>();
  const maxDownMs = 24 * 3_600_000;
  const now = () => clock.now().getTime();
  return {
    isDown: (pair) =>
      (pairsDown.get(pairKey(pair)) ?? 0) > now() || (providersDown.get(pair.provider) ?? 0) > now(),
    failed(pair, kind, downForMs) {
      if (!counted.includes(kind)) return;
      // A rejected key or spend limit fails every model of the provider alike.
      if (kind === 'auth') {
        const ms = Math.max(downMs, Math.min(downForMs ?? downMs, maxDownMs));
        providersDown.set(pair.provider, Math.max(providersDown.get(pair.provider) ?? 0, now() + ms));
        providerFailedAt.set(pair.provider, now());
      }
      const key = pairKey(pair);
      const recent = [...(failures.get(key) ?? []).filter((at) => at > now() - windowMs), now()];
      if (recent.length < failuresThatMark) {
        failures.set(key, recent);
        return;
      }
      failures.delete(key);
      pairsDown.set(key, now() + downMs);
    },
    bringBack(provider, checked) {
      const at = checked?.getTime() ?? now();
      if ((providerFailedAt.get(provider) ?? 0) <= at) {
        providersDown.delete(provider);
        providerFailedAt.delete(provider);
      }
      for (const key of [...pairsDown.keys(), ...failures.keys()]) {
        if (!key.startsWith(`${provider}/`)) continue;
        if ((pairsDown.get(key) ?? 0) - downMs <= at) pairsDown.delete(key);
        const later = (failures.get(key) ?? []).filter((failed) => failed > at);
        if (later.length === 0) failures.delete(key);
        else failures.set(key, later);
      }
    },
  };
}
