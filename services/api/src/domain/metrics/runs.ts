/** The runs of the collectors. Chapter 15 sections 3 and 4.1. */
import type { Wire } from '@superseo/api-contract/ops';
import type { CollectorRun, CollectorRunState } from '@superseo/api-contract/ops/main/metric';
import type { CollectorRuns } from '@superseo/db';
import type { Selectable } from 'kysely';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { collectorEntry, sourceName } from './catalog.ts';

export type RunRow = Selectable<CollectorRuns> & { readonly source: string; readonly target: string };

/** The runs with the source of each, to be narrowed by the caller. */
export const selectRuns = (ctx: ReadContext) =>
  ctx.trx
    .selectFrom('collector_runs')
    .innerJoin('metric_sources', (join) =>
      join
        .onRef('metric_sources.org_id', '=', 'collector_runs.org_id')
        .onRef('metric_sources.id', '=', 'collector_runs.metric_source_id'),
    )
    .selectAll('collector_runs')
    .select(['metric_sources.source', 'metric_sources.target'])
    .where('collector_runs.org_id', '=', ctx.orgId);

export const isBrowserSource = (source: string): boolean =>
  collectorEntry(source)?.browser === 'signed_in' || collectorEntry(source)?.browser === 'open_web';

export async function showRuns(ctx: ReadContext, rows: readonly RunRow[]): Promise<Wire<CollectorRun>[]> {
  const ref = (row: RunRow) => ({ by: row.requested_by, via: row.requested_via_login_id });
  const named = await actorsOf(ctx, rows.map(ref));
  for (const row of rows) {
    if (row.error === null) continue;
    ctx.outside({
      from: 'collector_run',
      source: `${sourceName(row.source)}, run ${row.id}`,
      read_at: row.ended_at ?? row.created_at,
      text: row.error,
    });
  }
  return rows.map((row) => ({
    id: row.id,
    product_id: row.product_id,
    metric_source_id: row.metric_source_id,
    source: row.source,
    source_name: sourceName(row.source),
    target: row.target,
    route: isBrowserSource(row.source) ? 'browser' : 'api',
    state: row.state as CollectorRunState,
    attempt: row.attempt,
    requested_by: named(ref(row)),
    created_at: row.created_at,
    started_at: row.started_at,
    ended_at: row.ended_at,
    duration_ms:
      row.started_at === null || row.ended_at === null
        ? null
        : row.ended_at.getTime() - row.started_at.getTime(),
    covered_from: row.covered_from,
    covered_to: row.covered_to,
    rows_read: Number(row.rows_read),
    raw_file:
      row.raw_file_key === null
        ? null
        : {
            size_bytes: row.raw_file_bytes === null ? null : Number(row.raw_file_bytes),
            deleted_at: row.raw_file_deleted_at,
          },
    cost_micros: Number(row.cost_micros),
    failed: row.state === 'failed',
  }));
}
