/**
 * One row for each provider that AdminConnectors shows, so that `connector.key_set` has a row to write its
 * credential into and `connector.disable` one to switch off. Chapter 24 section 8, chapter 27 section 16.
 */
import { providers } from '@superseo/api-contract/manifest/providers';
import type { Seed } from '../src/seed.ts';

const rows = providers
  .filter(({ platform_credential }) => platform_credential !== null)
  .map(({ key, name }) => ({ provider: key, name }));

const disabledWithoutCredential = [{ provider: 'lobsters', name: 'Lobsters', is_enabled: false }];

const seed: Seed = async (trx) => {
  await trx
    .insertInto('provider_apps')
    .values(rows)
    .onConflict((conflict) =>
      conflict.columns(['provider', 'host']).doUpdateSet((row) => ({ name: row.ref('excluded.name') })),
    )
    .execute();
  await trx
    .insertInto('provider_apps')
    .values(disabledWithoutCredential)
    .onConflict((conflict) =>
      conflict.columns(['provider', 'host']).doUpdateSet((row) => ({ name: row.ref('excluded.name') })),
    )
    .execute();
};
export default seed;
