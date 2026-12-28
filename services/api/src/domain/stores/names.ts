/** What a store is called in a sentence. */
import { storeListingRules } from '@superseo/api-contract/manifest/guardrails';

export function storeName(store: string): string {
  const name = storeListingRules.find(({ key }) => key === store)?.store ?? store.replaceAll('_', ' ');
  return name.endsWith('Store') ? `the ${name}` : name;
}
