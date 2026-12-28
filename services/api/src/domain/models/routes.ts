/**
 * The model tasks and the versions of their routes, as the admin app shows them. Chapter 22 sections 16.3 to
 * 16.8, chapter 18b section 5.9.
 */
import {
  type ModelTaskKey,
  type ModelTier,
  modelTask,
  modelTasks,
} from '@superseo/api-contract/manifest/model-tasks';
import type { OutputOf, Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/model';
import { type Pair, pairNumbers, type RouteRule, summarizeShadow } from '@superseo/llm';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { inScopeOf } from '../access/filters.ts';
import { needsOf } from './needs.ts';
import { type ModelSetting, readModelSetting, skipOf } from './providers.ts';
import { activeRoutes, type RouteRow, readRow, routeRows } from './rows.ts';

type Answers = typeof contracts.operations;
export type RouteVersion = OutputOf<Answers['model.task_update']>;
type TaskEntry = OutputOf<Answers['model.task_list']>['tasks'][number];
type RouteAnswer = OutputOf<Answers['model.route_get']>;
type RouteChange = OutputOf<Answers['model.route_history']>['items'][number]['changes'][number];
type ShadowRef = NonNullable<RouteVersion['shadow']>;
type Gate = NonNullable<RouteVersion['gate']>;

const dayMs = 86_400_000;
/** Chapter 16 section 11. */
export const watchMs = 28 * dayMs;

const hasOneProvider = (pairs: readonly Pair[]) => new Set(pairs.map((pair) => pair.provider)).size === 1;

async function readShadows(
  ctx: ReadContext,
  which: { running: true } | { candidates: readonly string[] },
): Promise<(Wire<ShadowRef> & { task: string })[]> {
  if ('candidates' in which && which.candidates.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('shadow_runs as s')
    .leftJoin('model_routes as r', 'r.id', 's.candidate_route_id')
    .select([
      's.id',
      's.task',
      's.candidate_route_id',
      's.started_at',
      's.ends_at',
      's.ended_at',
      'r.version',
    ])
    .where((eb) =>
      'running' in which
        ? eb.and([eb('s.ended_at', 'is', null), eb('s.ends_at', '>', ctx.now)])
        : eb('s.candidate_route_id', 'in', [...which.candidates]),
    )
    .orderBy('s.started_at', 'desc')
    .execute();
  const shadows: (Wire<ShadowRef> & { task: string })[] = [];
  for (const row of rows) {
    const { sampled, graded, verdict } = await summarizeShadow(ctx.trx, row.id);
    shadows.push({
      id: row.id,
      task: row.task,
      candidate_route_id: row.candidate_route_id,
      candidate_version: row.version,
      started_at: row.started_at,
      ends_at: row.ends_at,
      ended_at: row.ended_at,
      sampled,
      graded,
      verdict,
    });
  }
  return shadows;
}
const withoutTask = ({ task: _, ...shadow }: Wire<ShadowRef> & { task: string }): Wire<ShadowRef> => shadow;

/** Runs of the evaluation suite. `won` and the rest of a run are in the group `evaluation`. */
function gateRows(ctx: ReadContext) {
  return ctx.trx
    .selectFrom('eval_runs')
    .select([
      'id as eval_run_id',
      'passed',
      'score',
      'baseline_score',
      'must_pass_failures',
      'finished_at',
      sql<number>`jsonb_array_length(case_results)`.as('cases'),
    ]);
}
type GateRow = Awaited<ReturnType<ReturnType<typeof gateRows>['execute']>>[number];
const gateOf = (row: GateRow): Wire<Gate> => ({
  eval_run_id: row.eval_run_id,
  passed: row.passed,
  score: row.score === null ? null : Number(row.score),
  baseline_score: row.baseline_score === null ? null : Number(row.baseline_score),
  cases: row.cases,
  must_pass_failures: row.must_pass_failures,
  finished_at: row.finished_at,
});

/**
 * Of the versions that the owner made active without the gate, those whose pairs all passed the whole suite
 * since: they are shown as "not evaluated" only until then (26 section 7.4).
 */
async function readProvenSince(ctx: ReadContext, rows: readonly RouteRow[]): Promise<ReadonlySet<string>> {
  const proven = new Set<string>();
  for (const row of rows) {
    // From the owner's yes, not from the last change of a deadline: that keeps the pairs.
    const overriddenAt = row.gate_overridden_at ?? row.activated_at;
    if (row.gate_override_reason === null || overriddenAt === null) continue;
    const { rows: passed } = await sql`
      select 1 from jsonb_array_elements(${JSON.stringify(row.pairs)}::jsonb) pair
      where exists (
        select from eval_runs e
        where e.task = ${row.task} and e.passed and e.finished_at > ${overriddenAt}
          and e.candidate -> 'provider' = pair -> 'provider' and e.candidate -> 'model' = pair -> 'model'
          and e.candidate -> 'settings' = pair -> 'settings' and e.candidate -> 'whole_suite' = 'true'::jsonb
          and e.candidate ->> 'instruction_version_id' is null
      )`.execute(ctx.trx);
    if (passed.length === row.pairs.length) proven.add(row.id);
  }
  return proven;
}

/** Rows as the answers of every operation of a route show them. */
export async function describeRoutes(
  ctx: ReadContext,
  setting: ModelSetting,
  rows: readonly RouteRow[],
): Promise<Wire<RouteVersion>[]> {
  const runIds = rows.flatMap((row) => (row.eval_run_id === null ? [] : [row.eval_run_id]));
  const gates = runIds.length === 0 ? [] : await gateRows(ctx).where('id', 'in', runIds).execute();
  const shadows = await readShadows(ctx, { candidates: rows.map((row) => row.id) });
  const previousIds = rows.flatMap((row) =>
    (row.active || row.rolled_back_at !== null) && row.previous_id !== null ? [row.previous_id] : [],
  );
  const previous =
    previousIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('model_routes')
          .select(['id', 'version'])
          .where('id', 'in', previousIds)
          .execute();
  const provenSince = await readProvenSince(ctx, rows);
  return rows.map((row) => {
    const gate = gates.find((one) => one.eval_run_id === row.eval_run_id);
    const shadow = shadows.find((one) => one.candidate_route_id === row.id);
    const watchedUntil =
      row.active && row.promoted_at !== null ? new Date(row.promoted_at.getTime() + watchMs) : null;
    const before = previous.find((one) => one.id === row.previous_id)?.version ?? null;
    const isProven = provenSince.has(row.id);
    return {
      id: row.id,
      task: row.task,
      org_id: row.org_id,
      version: row.version,
      state: row.active ? 'active' : row.draft ? 'draft' : 'earlier',
      kind: row.kind,
      pairs: row.pairs.map((pair, place) => {
        const model = setting.known.get(`${pair.provider}/${pair.model}`);
        return {
          place,
          provider: pair.provider,
          provider_name: setting.providers.get(pair.provider)?.name ?? pair.provider,
          model: pair.model,
          tier: (model?.tier as ModelTier | undefined) ?? null,
          settings: {
            effort: pair.settings.effort ?? null,
            max_output_tokens: pair.settings.max_output_tokens ?? null,
          },
          ...skipOf(setting, row.task, pair, ctx.now),
        };
      }),
      rules: row.rules as RouteVersion['rules'],
      deadline_ms: row.deadline_ms,
      retries: row.retries,
      // An override proves nothing. The runs that pass after it do.
      is_starting_guess: row.is_starting_guess && !isProven,
      has_one_provider: hasOneProvider(row.pairs),
      gate: gate === undefined ? null : gateOf(gate),
      override:
        row.gate_override_reason === null
          ? null
          : {
              reason: row.gate_override_reason,
              by: row.overrider,
              is_evaluated_since: isProven,
            },
      shadow: shadow === undefined ? null : withoutTask(shadow),
      changed_by: row.changer,
      note: row.note,
      created_at: row.created_at,
      activated_at: row.activated_at,
      promoted_at: row.promoted_at,
      watched_until: watchedUntil !== null && watchedUntil > ctx.now ? watchedUntil : null,
      rolls_back_to: row.active ? before : null,
      rolled_back:
        row.rolled_back_at === null
          ? null
          : {
              at: row.rolled_back_at,
              by: row.returner,
              reason: row.rolled_back_reason ?? '',
              to_version: before,
            },
    };
  });
}

/** One version for the answer of an operation that changed it. */
export async function describeRoute(ctx: ReadContext, id: string, orgId: string | null) {
  const row = readRow(await routeRows(ctx, orgId).where('r.id', '=', id).executeTakeFirstOrThrow());
  const [route] = await describeRoutes(ctx, await readModelSetting(ctx), [row]);
  if (route === undefined) throw new Error(`The route ${id} was not kept`);
  return route;
}

interface Fallback {
  task: string;
  provider: string;
  model: string;
  n: number;
}

/**
 * The answers that one pair gave in the place of another: after a try on it had failed, or without a try, because
 * its failures had marked it down (22 section 16.6). The ledger counts the tries of a call and puts no id on the
 * call itself, so the try before is the last one of the same work with the number before. Which pairs were down
 * is worked out from the failures, by the rule of `createHealth`. A pair that was passed over without a try is
 * known on a route of the kind `fixed` alone: on the others the ledger does not say which pair was to begin.
 */
async function readFallbacks(ctx: ReadContext, from: Date, task: string | null): Promise<Fallback[]> {
  const { rows } = await sql<Fallback>`
    with failures as (
      select provider, model, outcome,
        created_at + make_interval(secs => coalesce(duration_ms, 0) / 1000.0) as at
      from model_calls
      where created_at >= ${from}::timestamptz - interval '15 minutes' and not is_batch
        and outcome in ('overloaded', 'timeout', 'auth')
    ), counted as (
      select *, count(*) over (
          partition by provider, model order by at range between interval '59.999 seconds' preceding and current row
        ) as n
      from failures
    ), downs as (
      select provider, case when n >= 5 then model end as model, at from counted where n >= 5 or outcome = 'auth'
      union all
      -- A rejected key takes every model of the provider along, also with the fifth failure of one.
      select provider, null, at from counted where n >= 5 and outcome = 'auth'
    )
    select c.task, c.provider, c.model, count(*)::int as n
    from model_calls c
    where c.created_at >= ${from} and c.outcome = 'ok' and not c.is_shadow and not c.is_batch
      and (${task}::text is null or c.task = ${task})
      and case when c.attempt > 1 then exists (
        select from (
          select p.provider, p.model, p.outcome from model_calls p
          where p.task = c.task and p.org_id is not distinct from c.org_id
            and p.run_step_id is not distinct from c.run_step_id and p.attempt = c.attempt - 1
            and not p.is_shadow and not p.is_batch
            and p.created_at <= c.created_at and p.created_at > c.created_at - interval '1 hour'
          order by p.created_at desc limit 1
        ) before
        where before.outcome <> 'ok' and (before.provider, before.model) <> (c.provider, c.model)
      ) else c.route_kind = 'fixed' and exists (
        select from (
          -- A version has one number for the platform and one for each organization with a route of its own.
          select r.pairs from model_routes r
          where r.task = c.task and r.version = c.route_version and (r.org_id = c.org_id or r.org_id is null)
            and r.activated_at is not null
            and (r.org_id is null
              or r.created_at <= c.created_at and coalesce(r.rolled_back_at > c.created_at, true))
          order by r.org_id nulls last limit 1
        ) route
        cross join lateral jsonb_array_elements(route.pairs) with ordinality earlier (pair, place)
        join downs d on d.provider = earlier.pair ->> 'provider'
          and (d.model is null or d.model = earlier.pair ->> 'model')
          and d.at <= c.created_at and d.at > c.created_at - interval '1 minute'
        where earlier.place < (
          select own.place from jsonb_array_elements(route.pairs) with ordinality own (pair, place)
          where own.pair ->> 'provider' = c.provider and own.pair ->> 'model' = c.model
        )
      ) end
    group by c.task, c.provider, c.model`.execute(ctx.trx);
  return rows;
}

/** What the design fixes for a task. */
export function factsOf(task: ModelTaskKey) {
  const entry = modelTask(task);
  return {
    task,
    does: entry.does,
    used_by: [...entry.run_by],
    needs: needsOf(task),
    needs_also: entry.needs_also,
    provider_rule: entry.provider_rule,
    fallback: entry.fallback,
    when_none_answers: entry.when_none_answers,
  };
}

const sumFor = <Row extends { task: string }>(rows: readonly Row[], task: string, of: (row: Row) => number) =>
  rows.reduce((sum, row) => (row.task === task ? sum + of(row) : sum), 0);

async function readDrafts(ctx: ReadContext, orgId: string | null, task?: ModelTaskKey) {
  return ctx.trx
    .selectFrom('model_routes')
    .select(['task', 'version'])
    .where('org_id', orgId === null ? 'is' : '=', orgId)
    .where('draft', '=', true)
    .$if(task !== undefined, (query) => query.where('task', '=', task ?? ''))
    .orderBy('version')
    .execute();
}

/** Every task of the manifest with the platform's route, the most used in the last 24 hours first. */
export async function readTasks(ctx: ReadContext): Promise<Wire<TaskEntry>[]> {
  const setting = await readModelSetting(ctx);
  const routes = await describeRoutes(ctx, setting, await activeRoutes(ctx));
  const drafts = await readDrafts(ctx, null);
  const shadows = await readShadows(ctx, { running: true });
  const from = new Date(ctx.now.getTime() - dayMs);
  const { rows: use } = await sql<{ task: string; calls: number; cost_micros: number }>`
    select task, count(*)::int as calls, sum(cost_micros)::bigint as cost_micros from model_calls
    where created_at >= ${from} and not is_shadow group by task`.execute(ctx.trx);
  const fallbacks = await readFallbacks(ctx, from, null);
  const own = await ctx.trx
    .selectFrom('model_routes')
    .select(['task', (eb) => eb.fn.countAll<number>().as('n')])
    .where('org_id', 'is not', null)
    .where('active', '=', true)
    .where(inScopeOf(ctx, 'org_id'))
    .groupBy('task')
    .execute();
  return modelTasks
    .map(({ key }): Wire<TaskEntry> => {
      const route = routes.find((one) => one.task === key) ?? null;
      const shadow = shadows.find((one) => one.task === key);
      return {
        ...factsOf(key),
        route,
        is_served: route?.pairs.some((pair) => pair.skipped === null) ?? false,
        drafts: drafts.filter((one) => one.task === key).map(({ version }) => version),
        shadow: shadow === undefined ? null : withoutTask(shadow),
        own_routes: sumFor(own, key, ({ n }) => Number(n)),
        last_24_hours: {
          calls: sumFor(use, key, ({ calls }) => calls),
          cost_micros: sumFor(use, key, ({ cost_micros }) => cost_micros),
          fallbacks: sumFor(fallbacks, key, ({ n }) => n),
        },
      };
    })
    .sort((a, b) => b.last_24_hours.calls - a.last_24_hours.calls);
}

/** What is watched of a route's task in seven days, pair by pair and for the task as a whole (22 section 16.8). */
export async function readWatched(
  ctx: ReadContext,
  setting: ModelSetting,
  task: ModelTaskKey,
  pairs: readonly Pair[],
): Promise<Wire<Pick<RouteAnswer, 'numbers' | 'signals'>>> {
  const from = new Date(ctx.now.getTime() - 7 * dayMs);
  // The last calls were made at this moment, and the end is left out.
  const seen = await pairNumbers(ctx.trx, { from, until: new Date(ctx.now.getTime() + 1), task });
  const fallbacks = await readFallbacks(ctx, from, task);
  const work = await readSignals(ctx, task);
  // The nightly pass asks a part of the suite only, and says so in its candidate (26 section 7.4).
  const runs = await gateRows(ctx)
    .select([
      sql<string>`candidate ->> 'provider'`.as('provider'),
      sql<string>`candidate ->> 'model'`.as('model'),
    ])
    .where('task', '=', task)
    .where('finished_at', 'is not', null)
    .where(sql<boolean>`candidate -> 'whole_suite' is distinct from 'false'::jsonb`)
    .distinctOn([sql`candidate ->> 'provider'`, sql`candidate ->> 'model'`])
    .orderBy(sql`candidate ->> 'provider'`)
    .orderBy(sql`candidate ->> 'model'`)
    .orderBy('finished_at', 'desc')
    .execute();
  const answers = seen.reduce((sum, row) => sum + row.answered, 0);
  const isOf = (pair: { provider: string; model: string }) => (row: { provider: string; model: string }) =>
    row.provider === pair.provider && row.model === pair.model;
  // Also one whose calls are older than the seven days, and whose work was judged in them.
  const others = [...seen, ...work.pairs].filter(
    (row, at, all) => !pairs.some(isOf(row)) && all.findIndex(isOf(row)) === at,
  );
  const numbers = [
    ...pairs.map((pair, place) => ({ ...pair, place })),
    ...others.map(({ provider, model }) => ({ provider, model, place: null })),
  ].map(({ provider, model, place }) => {
    const pair = { provider, model };
    const row = seen.find(isOf(pair));
    const run = runs.find(isOf(pair));
    return {
      ...pair,
      place,
      tier: (setting.known.get(`${provider}/${model}`)?.tier as ModelTier | undefined) ?? null,
      calls: row?.calls ?? 0,
      answered: row?.answered ?? 0,
      share: answers === 0 ? null : (row?.answered ?? 0) / answers,
      cost_micros: row?.cost_micros ?? 0,
      cost_per_answer_micros: row?.cost_per_answer_micros ?? null,
      median_ms: row?.median_ms ?? null,
      slowest_twentieth_ms: row?.slowest_twentieth_ms ?? null,
      failures: row?.failures ?? {},
      fallbacks: fallbacks.find(isOf(pair))?.n ?? 0,
      evaluation: run === undefined ? null : gateOf(run),
      signals: work.signalsOf(pair),
    };
  });
  return { numbers, signals: work.signals };
}

type Signal = RouteAnswer['signals'][number];
interface SignalRow {
  signal: Signal['signal'];
  /** Null where the record does not say which call it came of. */
  provider: string | null;
  model: string | null;
  n: number;
  of_all: number;
  distance: number | null;
}

/** The signals of each task that has any (22 section 16.8). One with nothing to count is shown as 0 of 0. */
const signalsOf: Partial<Record<ModelTaskKey, readonly Signal['signal'][]>> = {
  'drafter.write': ['sent_back', 'rewritten'],
  'reviewer.check': ['found_after'],
  'reviewer.second': ['disagreed', 'approved_anyway', 'taken_down', 'not_run'],
  'sorter.classify': ['corrected'],
  'listener.score': ['dismissed'],
  'planner.plan': ['disputed'],
  'learner.profile': ['changed'],
  'operator.act': ['not_there'],
};

const summed = (task: ModelTaskKey, rows: readonly SignalRow[]): Signal[] =>
  (signalsOf[task] ?? []).map((signal) => {
    const its = rows.filter((row) => row.signal === signal);
    const of = its.reduce((sum, row) => sum + row.of_all, 0);
    const distance = its.reduce((sum, row) => sum + (row.distance ?? 0), 0);
    return {
      signal,
      count: its.reduce((sum, row) => sum + row.n, 0),
      of,
      mean_distance: signal !== 'rewritten' || of === 0 ? null : Math.min(1, distance / of),
    };
  });

/** What became of the work of the task in the same seven days, as counts: of all of it, and of each pair's. */
async function readSignals(ctx: ReadContext, task: ModelTaskKey) {
  const { rows } = await sql<SignalRow>`
    select signal, provider, model, n, of_all, distance from app.model_task_signals(
      ${task}, ${new Date(ctx.now.getTime() - 7 * dayMs)}, ${new Date(ctx.now.getTime() + 1)}
    )`.execute(ctx.trx);
  return {
    signals: summed(task, rows),
    pairs: rows.flatMap(({ provider, model }) =>
      provider === null || model === null ? [] : [{ provider, model }],
    ),
    signalsOf: (pair: { provider: string; model: string }) =>
      summed(
        task,
        rows.filter((row) => row.provider === pair.provider && row.model === pair.model),
      ),
  };
}

/**
 * Says when choosing a pair costs more than a tenth of the average call it routes, in the last seven days (22
 * section 16.5). The choice is charged to the step it was made for, which joins the two.
 */
export async function readRoutingCost(
  ctx: ReadContext,
  task: ModelTaskKey,
): Promise<RouteAnswer['problems']> {
  const { rows } = await sql<{ choice: number | null; call: number | null }>`
    with routed as (
      select org_id, run_step_id, cost_micros from model_calls
      where task = ${task} and route_kind = 'decision' and outcome = 'ok' and not is_shadow
        and created_at >= ${new Date(ctx.now.getTime() - 7 * dayMs)}
    )
    select (select avg(cost_micros)::float8 from routed) as call,
      (select avg(c.cost_micros)::float8 from model_calls c
        where c.task = 'decide.route' and not c.is_shadow
          and c.created_at >= ${new Date(ctx.now.getTime() - 7 * dayMs)}
          and exists (select from routed r where r.org_id = c.org_id and r.run_step_id = c.run_step_id)
      ) as choice`.execute(ctx.trx);
  const { choice, call } = rows[0] ?? { choice: null, call: null };
  if (choice === null || call === null || choice <= call / 10) return [];
  const why = `Choosing the pair costs ${Math.round(choice)} millionths of a dollar, more than a tenth of the ${Math.round(call)} of the average call it is made for`;
  return [{ place: null, refuses: false, why }];
}

/** The drafts of a task's route, the version that serves, and the shadow run that is on. */
export async function readBeside(ctx: ReadContext, task: ModelTaskKey, orgId: string | null) {
  const active = await routeRows(ctx, orgId)
    .where('r.task', '=', task)
    .where('r.active', '=', true)
    .executeTakeFirst();
  const drafts = await readDrafts(ctx, orgId, task);
  const shadow = (await readShadows(ctx, { running: true })).find((one) => one.task === task);
  return {
    active_version: active?.version ?? null,
    drafts: drafts.map(({ version }) => version),
    shadow: shadow === undefined ? null : withoutTask(shadow),
  };
}

const wordsOf = ({ provider, model, settings }: Pair) =>
  [
    `${provider} / ${model}`,
    ...(settings.effort === undefined ? [] : [`effort ${settings.effort}`]),
    ...(settings.max_output_tokens === undefined ? [] : [`at most ${settings.max_output_tokens} tokens`]),
  ].join(', ');
const rulesOf = (rules: readonly RouteRule[]) => (rules.length === 0 ? null : JSON.stringify(rules));

type Comparable = Pick<RouteRow, 'kind' | 'pairs' | 'rules' | 'deadline_ms' | 'retries'>;

/** What one version has that another did not. */
export function changesBetween(before: Comparable, after: Comparable): RouteChange[] {
  const places = Array.from(
    { length: Math.max(before.pairs.length, after.pairs.length) },
    (_, place) => place,
  );
  const word = (row: Comparable, place: number) => {
    const pair = row.pairs[place];
    return pair === undefined ? null : wordsOf(pair);
  };
  const all: RouteChange[] = [
    { what: 'kind', place: null, before: before.kind, after: after.kind },
    ...places.map((place) => ({
      what: 'pair' as const,
      place,
      before: word(before, place),
      after: word(after, place),
    })),
    { what: 'rules', place: null, before: rulesOf(before.rules), after: rulesOf(after.rules) },
    { what: 'deadline_ms', place: null, before: `${before.deadline_ms}`, after: `${after.deadline_ms}` },
    { what: 'retries', place: null, before: `${before.retries}`, after: `${after.retries}` },
  ];
  return all.filter((change) => change.before !== change.after);
}
