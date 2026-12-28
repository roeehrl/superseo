/** The catalog of metrics: one row of `metric_defs` for each entry of the manifest. Chapter 15 section 7. */
import { metrics } from '@superseo/api-contract/manifest/metrics';
import type { Seed } from '../src/seed.ts';

const rows = metrics.map((metric) => ({
  key: metric.key,
  surface: metric.surface,
  name: metric.name,
  unit: metric.unit,
  aggregation: metric.aggregation,
  definition: metric.computed ?? '',
  // What the platform counts from its own records has no source.
  sources: [...new Set(metric.sources.map(({ provider }) => provider as string))].filter(
    (provider) => provider !== 'platform',
  ),
  floor: metric.floor,
  fresh_days: metric.fresh_days,
  how_to_read: metric.how_to_read,
  never_conclude: metric.never_conclude,
}));

const seed: Seed = async (trx) => {
  await trx
    .insertInto('metric_defs')
    .values(rows)
    .onConflict((conflict) =>
      conflict.column('key').doUpdateSet((row) => ({
        surface: row.ref('excluded.surface'),
        name: row.ref('excluded.name'),
        unit: row.ref('excluded.unit'),
        aggregation: row.ref('excluded.aggregation'),
        definition: row.ref('excluded.definition'),
        sources: row.ref('excluded.sources'),
        floor: row.ref('excluded.floor'),
        fresh_days: row.ref('excluded.fresh_days'),
        how_to_read: row.ref('excluded.how_to_read'),
        never_conclude: row.ref('excluded.never_conclude'),
      })),
    )
    .execute();
};
export default seed;
