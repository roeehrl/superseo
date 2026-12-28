/** What the adapters say of themselves: how a provider is connected, its limits and its budget. */
import { type ProviderKey, provider } from '@superseo/api-contract/manifest/providers';
import { type Connector, loadConnectors } from '@superseo/connectors';

export type Adapters = ReadonlyMap<string, Connector>;

let loaded: Promise<Adapters> | undefined;

/** Adapters are code and hold no state, so they are read once. */
export function adapters(): Promise<Adapters> {
  loaded ??= loadConnectors().then((found) => new Map(found.map((adapter) => [adapter.provider, adapter])));
  return loaded;
}

const per = (ms: number): string => {
  const units = [
    [86_400_000, 'day'],
    [3_600_000, 'hour'],
    [60_000, 'minute'],
    [1_000, 'second'],
  ] as const;
  for (const [length, name] of units) {
    if (ms >= length && ms % length === 0) return ms === length ? `a ${name}` : `in ${ms / length} ${name}s`;
  }
  return `in ${ms} ms`;
};

/** The limits in words: those of the design, or the ones the adapter keeps where the design names none. */
export function limitsOf(key: ProviderKey, adapter: Connector | undefined): string[] {
  const { rate_and_pacing } = provider(key);
  if (rate_and_pacing.length > 0 || adapter === undefined) return [...rate_and_pacing];
  return adapter.limits.map(
    ({ name, amount, per_ms }) =>
      `${amount.toLocaleString('en-US')} ${name.replaceAll('_', ' ')} ${per(per_ms)}`,
  );
}

/** What the provider gives, as the catalog of providers says it. */
export function givesOf(key: ProviderKey) {
  const { reads, writes, gaps } = provider(key);
  return {
    reads: [...reads],
    writes: writes.map(({ what, route, when }) => ({ what, route, when: when ?? null })),
    gaps,
  };
}
