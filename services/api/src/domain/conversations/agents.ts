/** The Orchestrator and the supervisors as the map shows them. Chapter 18b section 2.1, chapter 22 section 1.2. */
import { pausedBy } from '@superseo/agents';
import { orchestratorDayBudgetMicros } from '@superseo/api-contract/manifest/agents';
import { refuse } from '@superseo/api-contract/ops';
import type { agentRowSchema, agentWorkSchema } from '@superseo/api-contract/ops/main/agent';
import type { runRowSchema } from '@superseo/api-contract/ops/main/run';
import type { JsonObject } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { agentNameOf, readRuns, showRuns } from '../runs/index.ts';

type AgentRow = z.infer<typeof agentRowSchema>;
type Work = z.infer<typeof agentWorkSchema>;
type RunRow = z.infer<typeof runRowSchema>;

/** What a run can wait for that only a person ends. */
const forPerson: ReadonlySet<string> = new Set(['approval', 'handoff', 'question', 'post_by_hand']);

export interface FoundAgent {
  readonly id: string;
  readonly kind: 'orchestrator' | 'supervisor' | 'custom';
  readonly agent_type: string;
  readonly name: string | null;
  readonly product_id: string | null;
  readonly product_key: string | null;
  readonly product_name: string | null;
  readonly product_state: string | null;
  readonly paused: boolean;
  readonly paused_at: Date | null;
  readonly paused_by: string | null;
  readonly paused_via_login_id: string | null;
  readonly next_turn_at: Date | null;
  readonly removed_at: Date | null;
}

const readRowsOf = async (ctx: ReadContext, where: RawBuilder<unknown>): Promise<FoundAgent[]> => {
  const { rows } = await sql<FoundAgent>`
    select a.id, a.kind, a.agent_type, a.name, a.product_id, p.key as product_key, p.name as product_name,
      p.state as product_state, a.paused, a.paused_at, a.paused_by, a.paused_via_login_id, a.next_turn_at,
      a.removed_at
    from agents a left join products p on p.org_id = a.org_id and p.id = a.product_id
    where a.org_id = ${ctx.orgId} and ${where}
    order by array_position(array['orchestrator', 'supervisor', 'custom'], a.kind), p.created_at, a.name, a.id`.execute(
    ctx.trx,
  );
  return rows;
};

/** How a person reads its name: a supervisor by its product, an own type by the name it was given. */
export const agentLabel = (type: string, ownName: string | null, productName: string | null): string =>
  type === 'supervisor' && productName !== null ? `${productName} supervisor` : agentNameOf(type, ownName);

export const labelOf = (agent: FoundAgent): string =>
  agentLabel(agent.kind === 'custom' ? 'custom' : agent.agent_type, agent.name, agent.product_name);

export const productRef = (agent: Pick<FoundAgent, 'product_id' | 'product_key' | 'product_name'>) =>
  agent.product_id === null
    ? null
    : { id: agent.product_id, key: agent.product_key ?? '', name: agent.product_name ?? '' };

/** The agent that a call names. That of another product is out of scope for an agent of one. */
export async function findAgent(ctx: ReadContext, agentId: string): Promise<FoundAgent> {
  const [agent] = await readRowsOf(ctx, sql`a.id = ${agentId}`);
  if (agent === undefined) throw refuse.notFound('agent');
  ctx.inScope(agent.product_id);
  return agent;
}

/** The supervisor of a product, or the Orchestrator where none is named. */
export async function productAgent(ctx: ReadContext, productId: string | null): Promise<FoundAgent> {
  if (productId !== null) ctx.inScope(productId);
  const [agent] = await readRowsOf(
    ctx,
    productId === null
      ? sql`a.kind = 'orchestrator'`
      : sql`a.kind = 'supervisor' and a.product_id = ${productId}`,
  );
  if (agent === undefined) throw refuse.notFound(productId === null ? 'orchestrator' : 'supervisor');
  return agent;
}

/** The supervisor of one product, or with null the Orchestrator and every supervisor that still works. */
export const readLiveAgents = (ctx: ReadContext, productId: string | null): Promise<FoundAgent[]> =>
  readRowsOf(
    ctx,
    productId === null
      ? sql`a.kind <> 'custom' and p.state is distinct from 'archived'`
      : sql`a.kind = 'supervisor' and a.product_id = ${productId} and p.state <> 'archived'`,
  );

/** The own subagent type that a call names. */
export async function readOwnRow(ctx: ReadContext, agentId: string): Promise<FoundAgent> {
  const [agent] = await readRowsOf(ctx, sql`a.id = ${agentId} and a.kind = 'custom'`);
  if (agent === undefined) throw refuse.notFound('subagent type');
  return agent;
}

/** When today began in the organization's time zone: the day of a budget (23 section 16). */
export async function dayStart(ctx: ReadContext): Promise<Date> {
  const { rows } = await sql<{ starts: Date }>`
    select date_trunc('day', ${ctx.now}::timestamptz at time zone time_zone) at time zone time_zone as starts
    from organizations where id = ${ctx.orgId}`.execute(ctx.trx);
  const [row] = rows;
  if (row === undefined) throw refuse.notFound('organization');
  return row.starts;
}

const workOf = (run: RunRow): Work => ({
  id: run.id,
  agent_type: run.agent_type,
  agent_name: run.agent_name,
  agent_id: run.agent_id,
  parent_run_id: run.parent_run_id,
  what: run.what,
  is_private: run.is_private,
  state: run.state,
  queued_for: run.queued_for,
  paused_by: run.paused_by,
  wait: run.wait,
  now: run.now,
  steps_used: run.steps_used,
  max_steps: run.max_steps,
  cost_micros: run.cost_micros,
  cost_with_subagents_micros: run.cost_with_subagents_micros,
  budget_micros: run.budget_micros,
  created_at: run.created_at,
  started_at: run.started_at,
  active_ms: run.active_ms,
});

const oldestFirst = sql`order by r.created_at, r.id`;
export const isOpen = sql`r.state in ('queued', 'running', 'waiting')`;

/** Runs that have not ended, the oldest first. */
export const readWork = async (ctx: ReadContext, where: RawBuilder<unknown>): Promise<Work[]> =>
  (await showRuns(ctx, await readRuns(ctx, sql`${isOpen} and ${where}`, oldestFirst))).map(workOf);

interface Standing {
  readonly id: string;
  readonly product_id: string;
  readonly kind: string;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly expires_at: Date | null;
  readonly created_at: Date;
  readonly run_id: string | null;
  readonly set_by: string | null;
  readonly set_via_login_id: string | null;
}
const setterOf = (row: Standing): ActorRef =>
  row.set_by === null ? { run: row.run_id } : { by: row.set_by, via: row.set_via_login_id };

/** The directives that stand and the questions that nobody has answered yet, by product. */
async function readStanding(ctx: ReadContext, productIds: readonly string[]) {
  const rows: Standing[] =
    productIds.length === 0
      ? []
      : ((await ctx.trx
          .selectFrom('agent_directives')
          .select([
            'id',
            'product_id',
            'kind',
            'payload',
            'expires_at',
            'created_at',
            'run_id',
            'set_by',
            'set_via_login_id',
          ])
          .where('org_id', '=', ctx.orgId)
          .where('product_id', 'in', [...productIds])
          .where('replaced_at', 'is', null)
          .where((eb) => eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', ctx.now)]))
          .orderBy('created_at')
          .orderBy('id')
          .execute()) as unknown as Standing[]);
  const named = await actorsOf(ctx, rows.map(setterOf));
  const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
  return (productId: string | null): Pick<AgentRow, 'directives' | 'escalations'> => {
    const own = rows.filter((row) => row.product_id === productId);
    const shared = (row: Standing) => ({
      id: row.id,
      product_id: row.product_id,
      expires_at: row.expires_at?.toISOString() ?? null,
      created_at: row.created_at.toISOString(),
      run_id: row.run_id,
    });
    return {
      directives: own
        .filter(({ kind }) => kind !== 'escalation')
        .map((row) => ({
          ...shared(row),
          kind: row.kind as AgentRow['directives'][number]['kind'],
          payload: { ...row.payload } as JsonObject,
          set_by: named(setterOf(row)),
        })),
      escalations: own
        .filter(({ kind }) => kind === 'escalation')
        .map((row) => ({
          ...shared(row),
          question: text(row.payload.question) ?? '',
          subject: text(row.payload.subject),
          asked_by: named(setterOf(row)),
        })),
    };
  };
}

/** What stands between the Orchestrator and the supervisor of one product. */
export const readStandingOf = async (ctx: ReadContext, productId: string) =>
  (await readStanding(ctx, [productId]))(productId);

type Today = Omit<AgentRow['today'], 'budget_micros'>;

/**
 * Since the day began: what the agent of each product did with its subagents, and each of them alone. What has no
 * product is the Orchestrator's. A run that began before midnight counts with what it cost since.
 */
async function readToday(ctx: ReadContext, from: Date): Promise<(productId: string | null) => Today> {
  const { rows } = await sql<{
    product_id: string | null;
    agent_type: Work['agent_type'];
    agent_id: string | null;
    agent_name: string | null;
    runs: string;
    calls: string;
    cost: string;
  }>`
    select d.product_id, d.agent_type, a.id as agent_id, a.name as agent_name,
      sum(d.runs) as runs, sum(d.calls) as calls, sum(d.cost) as cost
    from (
      select product_id, agent_type, agent_id, 1 as runs, 0 as calls, 0 as cost from runs
        where org_id = ${ctx.orgId} and created_at >= ${from}
      union all
      select c.product_id, r.agent_type, r.agent_id, 0, 1, c.cost_micros
        from model_calls c join runs r on r.org_id = c.org_id and r.id = c.run_id
        where c.org_id = ${ctx.orgId} and c.created_at >= ${from} and not c.is_shadow
    ) d left join agents a on a.org_id = ${ctx.orgId} and a.id = d.agent_id and a.kind = 'custom'
    group by 1, 2, 3, 4 order by 7 desc, 2, 3`.execute(ctx.trx);
  return (productId) => {
    const theirs = rows.filter(({ product_id }) => product_id === productId);
    const sum = (field: 'runs' | 'calls' | 'cost') =>
      theirs.reduce((total, row) => total + Number(row[field]), 0);
    return {
      cost_micros: sum('cost'),
      runs: sum('runs'),
      model_calls: sum('calls'),
      subagents: theirs
        .filter(({ agent_type }) => agent_type !== 'orchestrator' && agent_type !== 'supervisor')
        .map((row) => ({
          agent_type: row.agent_type,
          agent_id: row.agent_id,
          agent_name: agentNameOf(row.agent_type, row.agent_name),
          cost_micros: Number(row.cost),
          runs: Number(row.runs),
          model_calls: Number(row.calls),
        })),
    };
  };
}

/**
 * The budget of a day: the product's for its supervisor, and else the one of the agent itself. The Orchestrator
 * uses its own budget if set, shares the organization's day budget when one is configured, and otherwise falls
 * back to `orchestratorDayBudgetMicros`.
 */
async function readDayBudgets(ctx: ReadContext) {
  const rows = await ctx.trx
    .selectFrom('budgets')
    .select(['subject', 'product_id', 'agent_id', 'amount_micros'])
    .where('org_id', '=', ctx.orgId)
    .where('period', '=', 'day')
    .where('subject', 'in', ['organization', 'product', 'agent'])
    .execute();
  const hasOrgDayBudget = rows.some((row) => row.subject === 'organization');
  return (agent: FoundAgent): number | null => {
    const own =
      rows.find((row) => row.subject === 'product' && row.product_id === agent.product_id) ??
      rows.find((row) => row.subject === 'agent' && row.agent_id === agent.id);
    const set = own === undefined ? null : Number(own.amount_micros);
    if (agent.kind !== 'orchestrator') return set;
    if (set !== null) return set;
    return hasOrgDayBudget ? null : orchestratorDayBudgetMicros;
  };
}

/** Since when the pause lies over it that `pausedBy` named. The platform's own has no date here. */
async function pausedSince(ctx: ReadContext, agent: FoundAgent, by: string): Promise<Date | null> {
  if (by === 'agent') return agent.paused_at;
  if (by === 'product' && agent.product_id !== null) {
    const row = await ctx.trx
      .selectFrom('products')
      .select('paused_at')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', agent.product_id)
      .executeTakeFirst();
    return row?.paused_at ?? null;
  }
  if (by !== 'organization') return null;
  const settings = await ctx.trx
    .selectFrom('org_settings')
    .select('agents_paused_at')
    .where('org_id', '=', ctx.orgId)
    .executeTakeFirst();
  return settings?.agents_paused_at ?? null;
}

/**
 * The state of an agent that no pause lies over, from its open runs and those of its subagents. It waits only where no
 * model answers its own run. A run that waits for a person, its own or a subagent's, holds that one item and not
 * the agent, which is then between its turns (18b section 2.1).
 */
function stateOf(own: readonly Work[], subagents: readonly Work[], last: RunRow | undefined) {
  const all = [...own, ...subagents];
  const running =
    own.find(({ state }) => state === 'running') ?? all.find(({ state }) => state === 'running');
  if (running !== undefined) {
    return { state: 'working' as const, since: running.started_at ?? running.created_at };
  }
  const queued = all.find(({ state }) => state === 'queued');
  if (queued !== undefined) return { state: 'queued' as const, since: queued.created_at };
  const stuck = own.find(({ state, wait }) => state === 'waiting' && wait?.for === 'no_model');
  if (stuck !== undefined) return { state: 'waiting' as const, since: stuck.wait?.since ?? stuck.created_at };
  return { state: 'idle' as const, since: last?.finished_at ?? null };
}

/**
 * The Orchestrator and the supervisors, or those that `agentIds` names. A run belongs to the supervisor of its
 * product, whoever started it, and one without a product to the Orchestrator: they are the two that start any.
 * `withOrchestrator` adds it to the supervisor of one product.
 */
export async function readAgentRows(
  ctx: ReadContext,
  which:
    | { readonly productId: string | null; readonly withOrchestrator?: boolean }
    | { readonly agentIds: readonly string[] },
): Promise<AgentRow[]> {
  const agents = await readRowsOf(
    ctx,
    'agentIds' in which
      ? sql`a.kind <> 'custom' and a.id = any(${[...which.agentIds]}::uuid[])`
      : which.productId === null
        ? sql`a.kind <> 'custom' and p.state is distinct from 'archived'`
        : sql`((a.kind = 'supervisor' and a.product_id = ${which.productId})
            or (${which.withOrchestrator === true} and a.kind = 'orchestrator'))`,
  );
  if (agents.length === 0) return [];
  const productIds = agents.flatMap(({ product_id }) => (product_id === null ? [] : [product_id]));
  const theirs = sql`(r.product_id = any(${productIds}::uuid[])
    or (r.product_id is null and ${agents.some(({ product_id }) => product_id === null)}))`;
  const open = await readWorkByProduct(ctx, theirs);
  const ended = await showRuns(
    ctx,
    await readRuns(
      ctx,
      sql`r.id in (select distinct on (e.product_id) e.id from runs e
        where e.org_id = ${ctx.orgId} and e.finished_at is not null
          and (e.product_id = any(${productIds}::uuid[]) or e.product_id is null)
        order by e.product_id, e.finished_at desc, e.id desc) and ${theirs}`,
    ),
  );
  const todayOf = await readToday(ctx, await dayStart(ctx));
  const budgetOf = await readDayBudgets(ctx);
  const standing = await readStanding(ctx, productIds);
  const pauser = (agent: FoundAgent): ActorRef => ({ by: agent.paused_by, via: agent.paused_via_login_id });
  const named = await actorsOf(ctx, agents.map(pauser));

  const shown: AgentRow[] = [];
  for (const agent of agents) {
    const work = open.get(agent.product_id) ?? [];
    const own = work.filter((run) => run.agent_type === agent.kind);
    const subagents = work.filter((run) => run.agent_type !== agent.kind);
    const last = ended.find((run) => (run.product?.id ?? null) === agent.product_id);
    const paused = await pausedBy(
      ctx.trx,
      { orgId: ctx.orgId, productId: agent.product_id, agentId: agent.id },
      ctx.hard.agents,
    );
    const { state, since } =
      paused === null
        ? stateOf(own, subagents, last)
        : {
            state: 'paused' as const,
            since: (await pausedSince(ctx, agent, paused.by))?.toISOString() ?? null,
          };
    shown.push({
      id: agent.id,
      kind: agent.kind as AgentRow['kind'],
      name: labelOf(agent),
      product_id: agent.product_id,
      product: productRef(agent),
      state,
      since,
      paused_by: paused?.by ?? null,
      pause:
        agent.paused && agent.paused_at !== null
          ? { at: agent.paused_at.toISOString(), by: named(pauser(agent)) }
          : null,
      runs: own,
      subagents,
      waits_for_person: work.flatMap(({ id, wait }) =>
        wait !== null && forPerson.has(wait.for)
          ? [{ run_id: id, for: wait.for, record: wait.record, since: wait.since }]
          : [],
      ),
      last_run:
        last === undefined
          ? null
          : {
              id: last.id,
              agent_type: last.agent_type,
              agent_name: last.agent_name,
              what: last.what,
              state: last.state,
              finished_at: last.finished_at,
            },
      today: { ...todayOf(agent.product_id), budget_micros: budgetOf(agent) },
      next_turn_at: agent.next_turn_at?.toISOString() ?? null,
      ...standing(agent.product_id),
    });
  }
  return shown;
}

async function readWorkByProduct(ctx: ReadContext, where: RawBuilder<unknown>) {
  const shown = await showRuns(ctx, await readRuns(ctx, sql`${isOpen} and ${where}`, oldestFirst));
  const found = new Map<string | null, Work[]>();
  for (const run of shown) {
    const key = run.product?.id ?? null;
    found.set(key, [...(found.get(key) ?? []), workOf(run)]);
  }
  return found;
}
