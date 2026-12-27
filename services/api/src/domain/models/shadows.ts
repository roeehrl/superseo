/**
 * Shadow runs: a candidate beside what serves. Chapter 22 section 16.8, chapter 18b section 5.10. The groups
 * `model` and `playbook` of the admin registry start and stop them here.
 */
import { isModelTask, type ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import { type OutputOf, refuse, type Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/model';
import { startShadowRun, summarizeShadow } from '@superseo/llm';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { inScopeOf } from '../access/filters.ts';
import { canBeShadowed, fewestGraded, readPromotion, showPromotion } from './promotion.ts';
import { readModelSetting } from './providers.ts';
import { describeRoutes } from './routes.ts';
import { lockRoute, readRow, routeRows } from './rows.ts';

export type ShadowRun = OutputOf<(typeof contracts.operations)['model.shadow_get']>;
type ShadowRequest = ShadowRun['requests'][number];

const day = 86_400_000;
/** How many requests are drawn as those where the two differed most. */
const mostDifferent = 5;

/** The shadow run of a task that has not ended. There is one at a time. */
export const runningShadow = (ctx: ReadContext, task: ModelTaskKey) =>
  ctx.trx
    .selectFrom('shadow_runs')
    .select(['id', 'candidate_route_id'])
    .where('task', '=', task)
    .where('ended_at', 'is', null)
    .executeTakeFirst();

/** Starts one, for as many days as are named. The candidate was checked by who calls. */
export async function startShadow(
  ctx: WriteContext,
  start: {
    task: ModelTaskKey;
    candidate: { routeId: string } | { instructionVersionId: string } | { playbookVersionId: string };
    liveShare: number;
    costCeilingMicros: number;
    days: number;
  },
): Promise<string> {
  const { task } = start;
  await lockRoute(ctx, task, null);
  if (!canBeShadowed(task)) {
    throw refuse.invalid(
      'task',
      `No live call of ${task} is ever sampled: it holds mail, or no agent's run makes it. Compare on its suite.`,
    );
  }
  if ((await runningShadow(ctx, task)) !== undefined) {
    throw refuse.state(
      'in shadow already',
      'One candidate of a task is tried at a time. Stop that run first.',
      'model.shadow_stop',
    );
  }
  const { id } = await startShadowRun(ctx.trx, {
    task,
    ...start.candidate,
    liveShare: start.liveShare,
    costCeilingMicros: start.costCeilingMicros,
    startsAt: ctx.now,
    endsAt: new Date(ctx.now.getTime() + start.days * day),
    startedBy: ctx.who.identity_id,
  });
  return id;
}

/** Ends one by hand, and removes the answers it had kept to be graded. */
export async function stopShadow(ctx: WriteContext, id: string): Promise<void> {
  await ctx.trx
    .updateTable('shadow_runs')
    .set({ ended_at: ctx.now, how_ended: 'by_hand', ended_by: ctx.who.identity_id })
    .where('id', '=', id)
    .where('ended_at', 'is', null)
    .execute();
  await sql`select app.forget_shadow_answers(${id})`.execute(ctx.trx);
}

/**
 * What another active route means for the shadow run of its task. A candidate route was held against the old
 * one, so its run ends. A candidate instruction or playbook is asked on the route that serves, as the live
 * version is, so its run goes on. Answers the run that ended.
 */
export async function followRoute(
  ctx: WriteContext,
  task: ModelTaskKey,
  routeId: string,
): Promise<string | null> {
  const running = await runningShadow(ctx, task);
  if (running === undefined) return null;
  if (running.candidate_route_id !== null) {
    await stopShadow(ctx, running.id);
    return running.id;
  }
  await ctx.trx
    .updateTable('shadow_runs')
    .set({ live_route_id: routeId })
    .where('id', '=', running.id)
    .execute();
  return null;
}

async function readRequests(
  ctx: ReadContext,
  id: string,
  which: 'newest' | 'differed_most',
  limit: number,
): Promise<Wire<ShadowRequest>[]> {
  const better = sql<
    ShadowRequest['better']
  >`case when s.grade is null then null when s.grade = 'same' then 'same'
    when (s.grade = 'first') = s.candidate_was_first then 'candidate' else 'live' end`;
  const base = ctx.trx
    .selectFrom('shadow_calls as s')
    .leftJoin('organizations as o', 'o.id', 's.org_id')
    // The ledger is kept by month, so each call is named by its time too.
    .leftJoin('model_calls as live', (join) =>
      join.onRef('live.id', '=', 's.live_call_id').onRef('live.created_at', '=', 's.live_call_at'),
    )
    .leftJoin('model_calls as tried', (join) =>
      join
        .onRef('tried.id', '=', 's.candidate_call_id')
        .onRef('tried.created_at', '=', 's.candidate_call_at'),
    )
    .select([
      's.id',
      's.live_call_at as at',
      's.org_id',
      'o.name as org_name',
      sql<number | null>`(live.input_tokens + live.cache_read_tokens + live.cache_write_tokens)::bigint`.as(
        'input_tokens',
      ),
      sql<number | null>`(live.output_tokens + live.reasoning_tokens)::bigint`.as('output_tokens'),
      better.as('better'),
      'tried.outcome as candidate_outcome',
      's.cost_difference_micros',
      's.ms_difference',
    ])
    .where('s.shadow_run_id', '=', id)
    .where(inScopeOf(ctx, 's.org_id'));
  const query =
    which === 'newest'
      ? base.orderBy('s.live_call_at', 'desc')
      : base
          .where('s.grade', '!=', 'same')
          .orderBy(sql`abs(coalesce(s.cost_difference_micros, 0))`, 'desc')
          .orderBy(sql`abs(coalesce(s.ms_difference, 0))`, 'desc');
  return query.orderBy('s.id').limit(limit).execute();
}

/** Both sides over the requests that the two of them answered, so that the same work is held together. */
async function readSides(ctx: ReadContext, id: string, deadlineMs: number | null) {
  const { rows } = await sql<{
    side: 'live' | 'candidate';
    cost: number | null;
    median: number | null;
    slow: number | null;
    late: number;
  }>`
    with asked as (
      select live.cost_micros as live_cost, live.duration_ms as live_ms,
        live.cost_micros + s.cost_difference_micros as candidate_cost,
        live.duration_ms + s.ms_difference as candidate_ms
      from shadow_calls s
      join model_calls live on live.id = s.live_call_id and live.created_at = s.live_call_at
      where s.shadow_run_id = ${id} and s.candidate_call_id is not null
    ), sides as (
      select 'live' as side, live_cost as cost, live_ms as ms from asked
      union all select 'candidate', candidate_cost, candidate_ms from asked
    )
    select side, round(avg(cost))::bigint as cost,
      (percentile_disc(0.5) within group (order by ms))::bigint as median,
      (percentile_disc(0.9) within group (order by ms))::bigint as slow,
      (count(*) filter (where ms > ${deadlineMs}::integer))::int as late
    from sides group by side`.execute(ctx.trx);
  const of = (side: 'live' | 'candidate') => {
    const row = rows.find((one) => one.side === side);
    return {
      cost_per_call_micros: row?.cost ?? null,
      median_ms: row?.median ?? null,
      nine_in_ten_ms: row?.slow ?? null,
      late: row?.late ?? 0,
    };
  };
  return { live: of('live'), candidate: of('candidate') };
}

/** One shadow run with its comparison so far. */
export async function describeShadow(
  ctx: ReadContext,
  id: string,
  limit = 200,
): Promise<Wire<ShadowRun> & { readonly id: string; readonly task: ModelTaskKey }> {
  const run = await ctx.trx
    .selectFrom('shadow_runs as s')
    .leftJoin('platform_staff as starter', 'starter.identity_id', 's.started_by')
    .leftJoin('platform_staff as ender', 'ender.identity_id', 's.ended_by')
    .selectAll('s')
    .select(['starter.email as starter', 'ender.email as ender'])
    .where('s.id', '=', id)
    .executeTakeFirst();
  if (run === undefined || !isModelTask(run.task)) throw refuse.notFound('shadow run');
  const ids = [run.candidate_route_id, run.live_route_id].flatMap((one) => (one === null ? [] : [one]));
  const rows =
    ids.length === 0
      ? []
      : (await routeRows(ctx, null).where('r.id', 'in', ids).execute()).map((row) => readRow(row));
  const routes = await describeRoutes(ctx, await readModelSetting(ctx), rows);
  const routeOf = (routeId: string | null) => routes.find((route) => route.id === routeId) ?? null;
  const candidateRow = rows.find((row) => row.id === run.candidate_route_id);
  const live = routeOf(run.live_route_id);

  const summary = await summarizeShadow(ctx.trx, id);
  const sides = await readSides(ctx, id, (candidateRow ?? live)?.deadline_ms ?? null);
  const { rows: days } = await sql<{ day: string; sampled: number }>`
    select to_char(live_call_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as sampled
    from shadow_calls where shadow_run_id = ${id} group by 1 order by 1`.execute(ctx.trx);

  const candidate =
    run.candidate_route_id !== null
      ? { kind: 'route' as const, id: run.candidate_route_id }
      : run.candidate_playbook_version_id !== null
        ? { kind: 'playbook' as const, id: run.candidate_playbook_version_id }
        : { kind: 'instruction' as const, id: run.candidate_instruction_version_id ?? '' };
  return {
    id: run.id,
    task: run.task,
    is_running: run.ended_at === null && run.ends_at > ctx.now,
    candidate: { ...candidate, route: routeOf(run.candidate_route_id) },
    live,
    live_share: Number(run.live_share),
    cost_ceiling_micros: run.cost_ceiling_micros,
    spent_micros: run.spent_micros,
    started_at: run.started_at,
    started_by: run.starter,
    ends_at: run.ends_at,
    ended_at: run.ended_at,
    how_ended: run.how_ended as ShadowRun['how_ended'],
    ended_by: run.ender,
    comparison: {
      sampled: summary.sampled,
      graded: summary.graded,
      wins: summary.wins,
      ties: summary.ties,
      losses: summary.losses,
      win_share: summary.winShare,
      verdict: summary.verdict,
      still_needed: Math.max(0, fewestGraded - summary.graded),
      ...sides,
      cost_difference_micros: summary.costDifferenceMicros,
      ms_difference: summary.msDifference,
    },
    by_day: days,
    requests: await readRequests(ctx, id, 'newest', limit),
    differed_most: await readRequests(ctx, id, 'differed_most', mostDifferent),
    promotion:
      candidateRow === undefined || candidateRow.active
        ? null
        : showPromotion(await readPromotion(ctx, candidateRow)),
  };
}
