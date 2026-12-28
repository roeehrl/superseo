/**
 * Rate limits of a provider, held before it has to refuse. Chapter 04 section 1, chapter 19 section 20.
 *
 * A limit is counted for a connection, for a server, or for the platform's one app at the provider, which
 * all organizations use together. `provider_apps.quota_shares` gives an organization a part of that one:
 * `{"<organization id>": 25}` is 25 percent.
 */
import type { RateLimit, RatePort } from '@superseo/api-contract/ports';
import type { Clock } from '@superseo/api-contract/primitives';
import { ConnectorError } from './errors.ts';

export interface ProviderLimit extends RateLimit {
  readonly scope: 'connection' | 'host' | 'app';
  /** True: consumed only by content-creation/write requests (`writes_content: true`). */
  readonly writes_only?: true;
}

export interface PaceOptions {
  readonly provider: string;
  readonly name: string;
  readonly limits: readonly ProviderLimit[];
  readonly rates: RatePort;
  readonly clock: Clock;
  readonly orgId: string;
  /** The connection's id, or null for a source with none. */
  readonly connectionId: string | null;
  readonly host: string;
  readonly quota_shares?: Readonly<Record<string, unknown>>;
  /** A longer pause ends the call with `rate_limited` and the time it may go on. 30 seconds. */
  readonly longest_wait_ms?: number;
}

/** Every bucket a request takes from. */
function withShares(options: PaceOptions): { limit: RateLimit; who: string; writes_only: boolean }[] {
  const { provider, limits, orgId, connectionId, host, quota_shares = {} } = options;
  const share = quota_shares[orgId];
  const part = typeof share === 'number' && share > 0 && share <= 100 ? share / 100 : null;
  return limits.flatMap(({ scope, writes_only = false, ...limit }) => {
    const named = { ...limit, name: `${provider}.${limit.name}` };
    if (scope === 'connection')
      return [{ limit: named, who: `connection:${connectionId ?? orgId}`, writes_only }];
    if (scope === 'host') return [{ limit: named, who: `host:${host}`, writes_only }];
    const whole = { limit: named, who: `app:${provider}`, writes_only };
    if (part === null) return [whole];
    const amount = Math.max(1, Math.floor(limit.amount * part));
    const burst = limit.burst === undefined ? {} : { burst: Math.max(1, Math.floor(limit.burst * part)) };
    // The share first: an organization that used it up takes nothing from the others.
    return [
      {
        limit: { ...named, name: `${named.name}.share`, amount, ...burst },
        who: `org:${orgId}`,
        writes_only,
      },
      whole,
    ];
  });
}

export function createPace(
  options: PaceOptions,
): (signal?: AbortSignal, kind?: 'all' | 'write') => Promise<void> {
  const { rates, clock, provider, name, longest_wait_ms = 30_000 } = options;
  const buckets = withShares(options);
  return async (signal, kind = 'all') => {
    let waited = 0;
    for (const { limit, who, writes_only } of buckets) {
      if (writes_only && kind !== 'write') continue;
      for (;;) {
        const taken = await rates.take(limit, who);
        if (taken.ok) break;
        const wait = Math.max(1, taken.retry_at.getTime() - clock.now().getTime());
        waited += wait;
        if (waited > longest_wait_ms) {
          throw new ConnectorError('rate_limited', `${name} is called as often as it allows`, {
            provider,
            retry_at: taken.retry_at,
          });
        }
        try {
          await clock.wait(wait, signal);
        } catch {
          throw new ConnectorError('cancelled', `The call to ${name} was cancelled`, { provider });
        }
      }
    }
  };
}

/** How much of a limit is used, from 0 to 1, where a provider answers `<name>-limit` and `<name>-remaining`. */
export function quotaUsed(headers: Headers, name: 'ratelimit' | 'x-ratelimit'): number | null {
  const limit = Number(headers.get(`${name}-limit`) ?? Number.NaN);
  const remaining = Number(headers.get(`${name}-remaining`) ?? Number.NaN);
  if (!(limit > 0) || !Number.isFinite(remaining)) return null;
  return Math.min(1, Math.max(0, 1 - remaining / limit));
}
