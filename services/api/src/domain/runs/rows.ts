/** Runs as the lists show them: chapter 18 section 6, `Runs` and `RunDetail`. */
import { pausedBy } from '@superseo/agents';
import type { runRowSchema } from '@superseo/api-contract/ops/main/run';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { agentNameOf, namesOf, recordsOf, type StoredRequest, whatOf } from './about.ts';
import { withoutModels } from './models.ts';
import { isPrivateRun } from './private.ts';
import { waitOf } from './waits.ts';

type Shown = z.infer<typeof runRowSchema>;
export type RunState = Shown['state'];
export type RunAgentType = Shown['agent_type'];
type SourceKind = NonNullable<Shown['source']>['kind'];

/** How many runs of one organization work at the same time. Chapter 21 section 15. */
export const runPlaces = 20;
export const endedStates: readonly string[] = ['done', 'failed', 'stopped_budget', 'stopped'];

export interface RunRecord {
  readonly id: string;
  readonly agent_id: string | null;
  readonly agent_type: string;
  readonly agent_name: string | null;
  readonly product_id: string | null;
  readonly product_name: string | null;
  readonly parent_run_id: string | null;
  readonly trigger: string;
  readonly trigger_detail: Readonly<Record<string, unknown>>;
  readonly source_run_id: string | null;
  readonly source_kind: string | null;
  readonly source_step_seq: number | null;
  readonly state: string;
  readonly state_reason: string | null;
  readonly waits_for: unknown;
  readonly wait_until: Date | null;
  readonly budget_micros: number;
  readonly spent_micros: number;
  readonly max_steps: number;
  readonly steps_used: number;
  readonly deadline_at: Date | null;
  readonly waited_seconds: number;
  readonly instruction_version_ids: readonly string[];
  readonly knowledge_item_versions: unknown;
  readonly trace_context: string | null;
  readonly partial: boolean;
  readonly started_by: string | null;
  readonly started_via_login_id: string | null;
  readonly stopped_by: string | null;
  readonly stopped_via_login_id: string | null;
  readonly created_at: Date;
  readonly started_at: Date | null;
  readonly finished_at: Date | null;
  readonly updated_at: Date;
  readonly is_private: boolean;
}

/** Runs that a condition on `r` holds, in the order and the number that `rest` says. */
export async function readRuns(
  ctx: ReadContext,
  where: RawBuilder<unknown>,
  rest: RawBuilder<unknown> = sql`order by r.created_at desc, r.id desc`,
): Promise<RunRecord[]> {
  const hidden = await isPrivateRun(ctx);
  const { rows } = await sql<RunRecord>`
    select r.*, a.name as agent_name, p.name as product_name, ${hidden} as is_private
    from runs r
    left join agents a on a.org_id = r.org_id and a.id = r.agent_id
    left join products p on p.org_id = r.org_id and p.id = r.product_id
    where r.org_id = ${ctx.orgId} and ${where} ${rest}`.execute(ctx.trx);
  return rows.map((row) => ({
    ...row,
    budget_micros: Number(row.budget_micros),
    spent_micros: Number(row.spent_micros),
    waited_seconds: Number(row.waited_seconds),
  }));
}

/** What each run was asked, where that is still kept. */
export async function readRequests(
  ctx: ReadContext,
  runIds: readonly string[],
): Promise<ReadonlyMap<string, StoredRequest>> {
  if (runIds.length === 0) return new Map();
  const { rows } = await sql<{ run_id: string; request: StoredRequest }>`
    select run_id, content->'request' as request from run_content
      where org_id = ${ctx.orgId} and run_id = any(${[...runIds]}::uuid[]) and step_id is null
        and kind = 'job' and not is_shadow and content ? 'request'`.execute(ctx.trx);
  return new Map(rows.map(({ run_id, request }) => [run_id, request]));
}

/** What a run cost with everything that was started under it. */
async function costsBelow(ctx: ReadContext, runIds: readonly string[]): Promise<Map<string, number>> {
  const { rows } = await sql<{ top: string; cost: string }>`
    with recursive below as (
      select id as top, id, spent_micros from runs
        where org_id = ${ctx.orgId} and id = any(${[...runIds]}::uuid[])
      union all
      select b.top, r.id, r.spent_micros from runs r join below b on r.parent_run_id = b.id
        where r.org_id = ${ctx.orgId}
    )
    select top, sum(spent_micros) as cost from below group by top`.execute(ctx.trx);
  return new Map(rows.map(({ top, cost }) => [top, Number(cost)]));
}

/** Who started it: chapter 18 section 6, the filter "Started by". */
function starterOf(run: RunRecord): Shown['started']['from'] {
  if (run.trigger !== 'person') return 'supervisor';
  return run.started_via_login_id === null ? 'page' : 'coding_agent';
}
/** The same as a condition on `r`. */
export const startedFrom = (from: Shown['started']['from']): RawBuilder<boolean> =>
  from === 'supervisor'
    ? sql<boolean>`r.trigger <> 'person'`
    : from === 'page'
      ? sql<boolean>`(r.trigger = 'person' and r.started_via_login_id is null)`
      : sql<boolean>`(r.trigger = 'person' and r.started_via_login_id is not null)`;

const starterRef = (run: RunRecord): ActorRef =>
  run.started_by === null
    ? { run: run.trigger === 'parent' ? run.parent_run_id : null }
    : { by: run.started_by, via: run.started_via_login_id };

export const isTurn = (run: Pick<RunRecord, 'trigger_detail'>): boolean => run.trigger_detail.kind === 'turn';

/** Whether a queued run waits for one of the places, or for another turn of the same agent. */
async function placesTaken(ctx: ReadContext) {
  const active = await sql<{ agent_id: string | null; state: string; is_turn: boolean }>`
    select agent_id, state, trigger_detail->>'kind' = 'turn' as is_turn from runs
      where org_id = ${ctx.orgId} and state in ('running', 'waiting')`.execute(ctx.trx);
  const isFull = active.rows.filter(({ state }) => state === 'running').length >= runPlaces;
  const turning = new Set(active.rows.filter((row) => row.is_turn).map((row) => row.agent_id));
  return (run: RunRecord): boolean => isFull || (isTurn(run) && turning.has(run.agent_id));
}

interface BreakpointStop {
  readonly run_id: string;
  readonly approval_id: string;
  readonly caught_by: string;
  readonly operation: string;
  readonly state: string;
  readonly at: Date;
  readonly decided_by: string | null;
  readonly decided_at: Date | null;
}

/** The newest request of each run that a breakpoint made. The run may have gone on since. */
async function breakpointStops(ctx: ReadContext, runIds: readonly string[]): Promise<BreakpointStop[]> {
  const { rows } = await sql<BreakpointStop>`
    select distinct on (asked_run_id) asked_run_id as run_id, id as approval_id, breakpoint as caught_by,
      operation, state, created_at as at, decided_by, decided_at
    from approvals
    where org_id = ${ctx.orgId} and kind = 'breakpoint' and breakpoint is not null
      and asked_run_id = any(${[...runIds]}::uuid[])
    order by asked_run_id, created_at desc, id desc`.execute(ctx.trx);
  return rows;
}

export type StoppedBy = 'breakpoint' | 'budget';

/** When one of these last stopped the run `r`, or null: "The last stops" of chapter 18 section 7. */
export function lastStop(ctx: ReadContext, by: readonly StoppedBy[]): RawBuilder<Date | null> {
  const atBreakpoint = by.includes('breakpoint')
    ? sql`(select max(p.created_at) from approvals p where p.org_id = ${ctx.orgId}
        and p.kind = 'breakpoint' and p.breakpoint is not null and p.asked_run_id = r.id)`
    : sql`null::timestamptz`;
  const atBudget = by.includes('budget')
    ? sql`case when r.state = 'stopped_budget' then coalesce(r.finished_at, r.updated_at) end`
    : sql`null::timestamptz`;
  return sql<Date | null>`greatest(${atBreakpoint}, ${atBudget})`;
}

/** The rows of a list, with everything a list says about each of them. */
export async function showRuns(ctx: ReadContext, runs: readonly RunRecord[]): Promise<Shown[]> {
  if (runs.length === 0) return [];
  const { trx, orgId, now } = ctx;
  const ids = runs.map(({ id }) => id);
  const requests = await readRequests(ctx, ids);
  const open = runs.filter((run) => !run.is_private);
  const names = await namesOf(
    trx,
    orgId,
    open.flatMap(({ id }) => {
      const request = requests.get(id);
      return request === undefined ? [] : recordsOf(request);
    }),
  );
  const stops = await breakpointStops(ctx, ids);
  const named = await actorsOf(ctx, [
    ...runs.map(starterRef),
    ...stops.map(({ decided_by }) => ({ by: decided_by })),
  ]);
  const costs = await costsBelow(ctx, ids);
  const clean = await withoutModels(ctx, ids);
  const children = await trx
    .selectFrom('runs as r')
    .leftJoin('agents as a', (join) =>
      join.onRef('a.org_id', '=', 'r.org_id').onRef('a.id', '=', 'r.agent_id'),
    )
    .select(['r.id', 'r.parent_run_id', 'r.agent_type', 'r.state', 'a.name'])
    .where('r.org_id', '=', orgId)
    .where('r.parent_run_id', 'in', ids)
    .orderBy('r.created_at')
    .orderBy('r.id')
    .execute();
  const steps = await trx
    .selectFrom('run_steps')
    .select(['run_id', 'seq', 'name', 'state', 'provider', 'tier', 'created_at'])
    .where('org_id', '=', orgId)
    .where('run_id', 'in', ids)
    .where('state', 'in', ['running', 'waiting'])
    .orderBy('seq', 'desc')
    .orderBy('attempt', 'desc')
    .execute();
  const taken = runs.some(({ state }) => state === 'queued') ? await placesTaken(ctx) : () => false;
  const pauses = new Map<string, Shown['paused_by']>();
  for (const run of runs) {
    const key = `${run.product_id}:${run.agent_id}`;
    if (endedStates.includes(run.state) || pauses.has(key)) continue;
    const paused = await pausedBy(
      trx,
      { orgId, productId: run.product_id, agentId: run.agent_id },
      ctx.hard.agents,
    );
    pauses.set(key, paused?.by ?? null);
  }

  return runs.map((run): Shown => {
    const { id, state } = run;
    const request = requests.get(id);
    const mine = steps.filter((step) => step.run_id === id);
    const working = state === 'running' ? mine.find((step) => step.state === 'running') : undefined;
    const waitsSince = mine.find((step) => step.state === 'waiting')?.created_at ?? run.updated_at;
    const wait = state === 'waiting' ? waitOf(run.waits_for, waitsSince, run.wait_until) : null;
    const stop = stops.find(({ run_id }) => run_id === id);
    const until = run.finished_at ?? (state === 'waiting' ? waitsSince : now);
    const worked =
      run.started_at === null ? 0 : until.getTime() - run.started_at.getTime() - run.waited_seconds * 1000;
    return {
      id,
      agent_type: run.agent_type as RunAgentType,
      agent_name: agentNameOf(run.agent_type, run.agent_name),
      agent_id: run.agent_id,
      product: run.product_id === null ? null : { id: run.product_id, name: run.product_name ?? '' },
      what: run.is_private || request === undefined ? null : whatOf(run.agent_type, request, names),
      is_private: run.is_private,
      state: state as RunState,
      state_reason: run.is_private || run.state_reason === null ? null : clean(run.state_reason),
      queued_for: state !== 'queued' ? null : taken(run) ? 'a_free_place' : 'a_worker',
      paused_by: endedStates.includes(state)
        ? null
        : (pauses.get(`${run.product_id}:${run.agent_id}`) ?? null),
      trigger: run.trigger as Shown['trigger'],
      started: { from: starterOf(run), by: named(starterRef(run)) },
      parent_run_id: run.parent_run_id,
      source:
        run.source_run_id === null
          ? null
          : {
              run_id: run.source_run_id,
              kind: run.source_kind as SourceKind,
              step: run.source_step_seq,
            },
      subagents: children
        .filter((child) => child.parent_run_id === id)
        .map((child) => ({
          run_id: child.id,
          agent_type: child.agent_type as RunAgentType,
          agent_name: agentNameOf(child.agent_type, child.name),
          state: child.state as RunState,
        })),
      wait:
        wait === null
          ? null
          : { ...wait, since: wait.since.toISOString(), until: wait.until?.toISOString() ?? null },
      breakpoint_stop:
        stop === undefined
          ? null
          : {
              caught_by: stop.caught_by as NonNullable<Shown['breakpoint_stop']>['caught_by'],
              approval_id: stop.approval_id,
              operation: stop.operation,
              at: stop.at.toISOString(),
              state: stop.state as NonNullable<Shown['breakpoint_stop']>['state'],
              decided:
                stop.decided_at === null
                  ? null
                  : { by: named({ by: stop.decided_by }), at: stop.decided_at.toISOString() },
            },
      now:
        working === undefined
          ? null
          : {
              seq: working.seq,
              name: working.name,
              provider: working.provider,
              tier: working.tier,
              started_at: working.created_at.toISOString(),
            },
      steps_used: run.steps_used,
      max_steps: run.max_steps,
      cost_micros: run.spent_micros,
      cost_with_subagents_micros: costs.get(id) ?? run.spent_micros,
      budget_micros: run.budget_micros,
      partial: run.partial,
      created_at: run.created_at.toISOString(),
      started_at: run.started_at?.toISOString() ?? null,
      finished_at: run.finished_at?.toISOString() ?? null,
      active_ms: Math.max(0, worked),
    };
  });
}
