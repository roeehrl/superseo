/** The numbers the platform watches for each task and pair. Chapter 22 section 16.8, step 2. */
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';

export interface PairNumbers {
  task: string;
  provider: string;
  model: string;
  /** Every try, also the failed ones. */
  calls: number;
  answered: number;
  cost_micros: number;
  cost_per_answer_micros: number | null;
  median_ms: number | null;
  slowest_twentieth_ms: number | null;
  /** How many tries failed, by the kind of failure. */
  failures: Record<string, number>;
}

/**
 * Of live calls, not those of shadow runs and batches. On the admin app's handle it covers every
 * organization, and on the main app's the one of the caller.
 */
export async function pairNumbers(
  trx: Trx,
  which: { from: Date; until: Date; task?: string },
): Promise<PairNumbers[]> {
  const { rows } = await sql<PairNumbers>`
    with calls as (
      select * from model_calls
      where created_at >= ${which.from} and created_at < ${which.until} and not is_shadow and not is_batch
        and (${which.task ?? null}::text is null or task = ${which.task ?? null})
    ), failed as (
      select task, provider, model, jsonb_object_agg(outcome, n) as failures from (
        select task, provider, model, outcome, count(*)::int as n from calls where outcome <> 'ok'
        group by task, provider, model, outcome
      ) kinds group by task, provider, model
    )
    select c.task, c.provider, c.model, count(*)::int as calls,
      (count(*) filter (where c.outcome = 'ok'))::int as answered,
      sum(c.cost_micros)::bigint as cost_micros,
      round(sum(c.cost_micros) / nullif(count(*) filter (where c.outcome = 'ok'), 0))::bigint
        as cost_per_answer_micros,
      (percentile_disc(0.5) within group (order by c.duration_ms) filter (where c.outcome = 'ok'))::bigint
        as median_ms,
      (percentile_disc(0.95) within group (order by c.duration_ms) filter (where c.outcome = 'ok'))::bigint
        as slowest_twentieth_ms,
      coalesce(f.failures, '{}') as failures
    from calls c left join failed f using (task, provider, model)
    group by c.task, c.provider, c.model, f.failures
    order by c.task, sum(c.cost_micros) desc`.execute(trx);
  return rows;
}
