/** The whole plan of a product, for its screen and for the agents. Chapter 18a section 9.3. */
import type { ProductState } from '@superseo/api-contract/manifest/machines/product';
import type { RunState } from '@superseo/api-contract/manifest/machines/run';
import type { InputOf, OutputOf } from '@superseo/api-contract/ops';
import { type KnowledgeSurface, knowledgeSurfaceSchema } from '@superseo/api-contract/ops/main/knowledge';
import type contracts from '@superseo/api-contract/ops/main/plan';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { decisionsPaused } from '../machines/guards.ts';
import { findProduct } from '../products/index.ts';
import { agentNameOf } from '../runs/about.ts';
import { readSteps } from '../runs/steps.ts';
import { type ItemRow, type ShownItem, showItems, showKnowledge } from './items.ts';
import { currentVersion, findPlan, leftOutOf, makerOf, showVersion } from './plan-row.ts';

type Operation = (typeof contracts)['operations']['plan.get'];
type Shown = OutputOf<Operation>;

/** How many withdrawn items the plan shows under it. */
const mostEarlier = 50;
const surfaces: readonly KnowledgeSurface[] = knowledgeSurfaceSchema.options;
const openItems: readonly string[] = ['proposed', 'accepted', 'running'];
const atWork: readonly string[] = ['queued', 'running', 'waiting'];

async function newestPlannerRun(ctx: ReadContext, productId: string) {
  const run = await ctx.trx
    .selectFrom('runs')
    .select(['id', 'state', 'state_reason', 'created_at', 'finished_at'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('agent_type', '=', 'planner')
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (run === undefined) return null;
  return {
    id: run.id,
    state: run.state as RunState,
    state_reason: run.state_reason,
    created_at: run.created_at.toISOString(),
    ended_at: run.finished_at?.toISOString() ?? null,
  };
}

async function recentPlanningRuns(
  ctx: ReadContext,
  productId: string,
): Promise<NonNullable<Shown['planning_runs']>> {
  const confirmed = await ctx.trx
    .selectFrom('product_profile')
    .select('confirmed_at')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('confirmed_at', 'is not', null)
    .orderBy('version', 'desc')
    .limit(1)
    .executeTakeFirst();
  const since = confirmed?.confirmed_at ?? null;
  let query = ctx.trx
    .selectFrom('runs')
    .select([
      'id',
      'agent_type',
      'state',
      'state_reason',
      'steps_used',
      'max_steps',
      'spent_micros',
      'budget_micros',
      'created_at',
      'started_at',
      'finished_at',
    ])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('agent_type', 'in', ['auditor', 'researcher', 'planner']);
  if (since !== null) query = query.where('created_at', '>=', since);
  const rows = await query.orderBy('created_at', 'asc').orderBy('id', 'asc').limit(20).execute();
  if (rows.length === 0) return [];
  const stepsByRun = await readSteps(
    ctx,
    rows.map((r) => r.id),
  );
  const nowMs = ctx.now.getTime();
  return rows.map((row) => {
    const startMs = row.started_at?.getTime() ?? null;
    const endMs = row.finished_at?.getTime() ?? nowMs;
    const activeMs = startMs === null ? 0 : Math.max(0, endMs - startMs);
    const steps = (stepsByRun.get(row.id) ?? []).map((step) => ({
      seq: step.seq,
      kind: step.kind,
      state: step.state,
      name: step.name,
      operation: step.operation,
      task: step.task,
      summary: typeof step.summary === 'string' ? step.summary : null,
      duration_ms: step.duration_ms,
      cost_micros: step.cost_micros,
      ...(step.is_error === true ? { is_error: true } : {}),
    }));
    return {
      id: row.id,
      agent_type: row.agent_type,
      agent_name: agentNameOf(row.agent_type, null),
      state: row.state as RunState,
      state_reason: row.state_reason,
      steps_used: row.steps_used,
      max_steps: row.max_steps,
      cost_micros: Number(row.spent_micros),
      budget_micros: Number(row.budget_micros),
      active_ms: activeMs,
      created_at: row.created_at.toISOString(),
      started_at: row.started_at?.toISOString() ?? null,
      ended_at: row.finished_at?.toISOString() ?? null,
      steps,
    };
  });
}
function whyNoPlan(state: ProductState, run: Shown['planner_run']): NonNullable<Shown['no_plan']> {
  if (state === 'archived') return 'archived';
  if (state === 'registered' || state === 'learning') return 'not_learned';
  if (state === 'planning' || (run !== null && atWork.includes(run.state))) return 'planning';
  return state === 'profile_proposed' ? 'profile_waits' : 'not_started';
}

/** What the open items take of a person's time and of money. */
function totalsOf(rows: readonly ItemRow[], shown: readonly ShownItem[]): Shown['totals'] {
  const open = rows.filter(({ state }) => openItems.includes(state));
  const minutes = (of: readonly ItemRow[]) => of.reduce((sum, { effort_minutes }) => sum + effort_minutes, 0);
  const byHand = new Set(shown.filter(({ runs }) => runs.how === 'by_hand').map(({ id }) => id));
  return {
    weekly_minutes: minutes(open.filter(({ is_weekly }) => is_weekly)),
    once_minutes: minutes(open.filter(({ is_weekly }) => !is_weekly)),
    by_hand_minutes: minutes(open.filter(({ id }) => byHand.has(id))),
    cost_cents: open.reduce((sum, { cost_cents }) => sum + Number(cost_cents ?? 0), 0),
  };
}

export async function showPlan(ctx: ReadContext, input: InputOf<Operation>): Promise<Shown> {
  const product = await findProduct(ctx, input.product_id);
  const plan = await findPlan(ctx, product.id);
  const run = await newestPlannerRun(ctx, product.id);
  const planningRuns = await recentPlanningRuns(ctx, product.id);
  const state = product.state as ProductState;
  const rows =
    plan === undefined
      ? []
      : await ctx.trx
          .selectFrom('plan_items')
          .selectAll()
          .where('org_id', '=', ctx.orgId)
          .where('plan_id', '=', plan.id)
          .orderBy('created_at')
          .orderBy('id')
          .execute();
  const placeOf = (surface: string) => surfaces.indexOf(surface as KnowledgeSurface);
  const kept = rows
    .filter((row) => row.state !== 'withdrawn')
    .sort((a, b) => placeOf(a.surface) - placeOf(b.surface));
  const earlier = rows
    .filter((row) => row.state === 'withdrawn')
    .sort((a, b) => (b.withdrawn_at?.getTime() ?? 0) - (a.withdrawn_at?.getTime() ?? 0));
  const shown = await showItems(ctx, kept);
  const isAsked = (item: { readonly state: string; readonly surface: string }) =>
    (input.states === undefined || (input.states as readonly string[]).includes(item.state)) &&
    (input.surface === undefined || item.surface === input.surface);
  const by_state: Shown['counts']['by_state'] = {
    proposed: 0,
    accepted: 0,
    running: 0,
    done: 0,
    disputed: 0,
    withdrawn: 0,
  };
  for (const row of rows) by_state[row.state as keyof typeof by_state] += 1;
  const version = plan === undefined ? null : currentVersion(plan);
  const named = await actorsOf(ctx, version === null ? [] : [makerOf(version)]);
  return {
    product_id: product.id,
    product_state: state,
    plan:
      plan === undefined || version === null
        ? null
        : { id: plan.id, ...showVersion(version, named(makerOf(version))) },
    no_plan: plan === undefined ? whyNoPlan(state, run) : null,
    // An archived product is no paused one: its state says it.
    is_paused: state !== 'archived' && (await decisionsPaused(ctx.port, product.id, ctx.hard)),
    planner_run: run,
    planning_runs: planningRuns,
    items: shown.filter(isAsked),
    earlier_items: await showItems(ctx, earlier.filter(isAsked).slice(0, mostEarlier)),
    counts: {
      by_state,
      by_surface: surfaces.flatMap((surface) => {
        const of = kept.filter((row) => row.surface === surface);
        const done = of.filter((row) => row.state === 'done').length;
        return of.length === 0 ? [] : [{ surface, total: of.length, done }];
      }),
    },
    totals: totalsOf(kept, shown),
    left_out: leftOutOf(plan),
    rests_on: (await showKnowledge(ctx, product.id, rows)).filter(({ items }) => items > 0),
  };
}
