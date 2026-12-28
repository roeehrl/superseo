/**
 * Which providers of the manifest an adapter of this package has to be behind. Chapter 04 section 1: each
 * provider is an adapter, and it arrives with a release. A program of a release does not start without one.
 *
 * A place has no connection, and a sampling account is read in its own browser profile. What the platform
 * itself is configured with (sign-in, mail, push, files) belongs to the code that uses it.
 */
import { type ProviderKey, providers } from '@superseo/api-contract/manifest/providers';
import type { Connector } from './adapter.ts';

/** The platform’s own services that are adapters of this package all the same. */
const services: readonly ProviderKey[] = [
  // "A search adapter in packages/connectors": chapter 22 section 17.
  'web_search',
  // Paid readings of a ranking that has no public page: chapter 11 section 4.3.
  'store_rank_vendor',
  // The payment provider, whose calls go out like all others: D47 and chapter 20 section 3.
  'nimerpay',
];

/** Public sources that are pages and not an API: the open-web browser reads them, and no connector can. */
const throughBrowser: readonly ProviderKey[] = [
  // Chapter 04 section 2.
  'customer_site',
  // Chapter 09 section 4.
  'search_results',
  // Chapter 10 sections 4.1 and 4.2.
  'perplexity',
  'google_ai_overviews',
];

/** In the order of the manifest. */
export const neededProviders: readonly ProviderKey[] = providers
  .filter(
    ({ key, role }) =>
      services.includes(key) ||
      ((role === 'customer_connection' || role === 'public_source') && !throughBrowser.includes(key)),
  )
  .map(({ key }) => key);

/** The providers that need an adapter and are not among these. */
export function missingAdapters(connectors: readonly Pick<Connector, 'provider'>[]): ProviderKey[] {
  const loaded = new Set<string>(connectors.map(({ provider }) => provider));
  return neededProviders.filter((key) => !loaded.has(key));
}
