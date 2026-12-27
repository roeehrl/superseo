/** The agents as the screens Agents and Diagrams show them. Chapter 18b sections 2.1 and 2.5, chapter 22 section 1. */
import {
  type AgentTypeKey,
  agentType,
  instructionLayers,
  ownSubagentTypes,
} from '@superseo/api-contract/manifest/agents';
import { type ModelTaskKey, modelTask } from '@superseo/api-contract/manifest/model-tasks';
import { refuse } from '@superseo/api-contract/ops';
import contracts, {
  type agentLayerSchema,
  type agentLinkSchema,
  type agentModelTaskSchema,
  type agentNodeSchema,
} from '@superseo/api-contract/ops/main/agent';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  dayStart,
  describeOwnTypes,
  describePlatformType,
  type FoundAgent,
  findAgent,
  labelOf,
  ownTypeWords,
  productAgent,
  productRef,
  readAgentRows,
  readUse,
  readWork,
  subagentTypeKeys,
} from '../../../domain/conversations/index.ts';
import { agentNameOf, readRuns, showRuns } from '../../../domain/runs/index.ts';

type ModelTask = z.infer<typeof agentModelTaskSchema>;
type Layer = z.infer<typeof agentLayerSchema>;
type Node = z.infer<typeof agentNodeSchema>;
type Link = z.infer<typeof agentLinkSchema>;

const recentRuns = 10;

/** An agent of one product sees its own when it names none. */
const productOf = (ctx: ReadContext, given: string | undefined): string | null => given ?? ctx.productId;

async function needProduct(ctx: ReadContext, id: string) {
  const product = await ctx.trx
    .selectFrom('products')
    .select(['id', 'key', 'name'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  return product;
}

/** What each model task of the agent did today, and how its calls are routed. */
async function readModelTasks(
  ctx: ReadContext,
  tasks: readonly ModelTaskKey[],
  ofAgent: RawBuilder<unknown>,
): Promise<ModelTask[]> {
  const { rows: calls } = await sql<{
    task: string;
    provider: string;
    tier: string | null;
    calls: string;
    cost: string;
  }>`
    select c.task, c.provider, c.tier, count(*) as calls, sum(c.cost_micros) as cost
    from model_calls c join runs r on r.org_id = c.org_id and r.id = c.run_id
    where c.org_id = ${ctx.orgId} and c.created_at >= ${await dayStart(ctx)} and not c.is_shadow and ${ofAgent}
    group by 1, 2, 3 order by 4 desc, 2, 3`.execute(ctx.trx);
  // The organization's own route goes before the platform's.
  const { rows: routes } = await sql<{
    task: string;
    kind: string;
    version: number;
    rules: { when?: Record<string, unknown>; pair?: number }[] | null;
    pairs: { provider: string; tier: string | null }[] | null;
  }>`
    select distinct on (r.task) r.task, r.kind, r.version, r.rules, (
      select jsonb_agg(jsonb_build_object('provider', p.pair->>'provider', 'tier', m.tier) order by p.place)
      from jsonb_array_elements(r.pairs) with ordinality as p (pair, place)
      left join ai_providers a on a.key = p.pair->>'provider'
      left join models m on m.provider_id = a.id and m.key = p.pair->>'model'
    ) as pairs
    from model_routes r
    where r.active and r.task = any(${[...tasks]}::text[]) and (r.org_id = ${ctx.orgId} or r.org_id is null)
    order by r.task, r.org_id nulls last`.execute(ctx.trx);
  return tasks.map((task): ModelTask => {
    const answered = calls.filter((row) => row.task === task);
    const route = routes.find((row) => row.task === task);
    return {
      task,
      does: modelTask(task).does,
      calls_today: answered.reduce((sum, row) => sum + Number(row.calls), 0),
      cost_today_micros: answered.reduce((sum, row) => sum + Number(row.cost), 0),
      answered_by: answered.map(({ provider, tier, calls: count, cost }) => ({
        provider,
        tier,
        calls: Number(count),
        cost_micros: Number(cost),
      })),
      route:
        route === undefined
          ? null
          : ({
              kind: route.kind,
              version: route.version,
              candidates: route.pairs ?? [],
              rules: (route.rules ?? []).map((rule) => ({
                when: rule.when ?? {},
                candidate: rule.pair ?? 0,
              })),
            } as ModelTask['route']),
    };
  });
}

/** The layers that a run of the agent starts with, each with the versions in force. */
async function readLayers(
  ctx: ReadContext,
  base: AgentTypeKey,
  ownTypeId: string | null,
  productId: string | null,
): Promise<Layer[]> {
  const wanted = new Set<number>(agentType(base).instruction_layers);
  if (ownTypeId !== null) wanted.add(7);
  const { rows } = await sql<{
    layer: string;
    locked: boolean;
    id: string;
    instruction_id: string;
    version: number;
    items: number;
    current_since: Date | null;
  }>`
    select i.layer, i.locked, v.id, i.id as instruction_id, v.version, jsonb_array_length(v.items) as items,
      v.made_current_at as current_since
    from instructions i join instruction_versions v on v.id = i.current_version_id
    left join products p on p.org_id = ${ctx.orgId} and p.id = ${productId}
    where (i.org_id is null or i.org_id = ${ctx.orgId}) and (
      (i.layer = 'platform' and (i.agent_type is null or i.agent_type = ${base}))
      or (i.layer = 'playbook' and i.product_type = p.type)
      or i.layer = 'organization'
      or (i.layer = 'product' and i.product_id = p.id)
      or (i.layer = 'role' and (i.product_id is null or i.product_id = p.id) and ${
        ownTypeId === null
          ? sql`i.agent_type = ${base} and i.agent_id is null`
          : sql`i.agent_id = ${ownTypeId}`
      }))
    order by i.agent_type nulls first, i.product_id nulls first, i.id`.execute(ctx.trx);
  return instructionLayers
    .filter(({ number }) => wanted.has(number))
    .map(({ number, name, written_by, stored_as, locked }) => ({
      layer: number,
      name,
      written_by,
      is_platform: stored_as === 'platform' || stored_as === 'playbook',
      locked,
      versions: rows
        .filter((row) => row.layer === stored_as && row.locked === locked)
        .map((row) => ({
          id: row.id,
          instruction_id: row.instruction_id,
          version: row.version,
          items: row.items,
          current_since: row.current_since?.toISOString() ?? null,
        })),
    }));
}

/** What `agent.get` was asked for: a row of `agents`, or a subagent type of the platform. */
async function findAsked(
  ctx: ReadContext,
  input: {
    agent_id?: string | undefined;
    agent_type?: AgentTypeKey | undefined;
    product_id?: string | undefined;
  },
): Promise<FoundAgent | AgentTypeKey> {
  if ((input.agent_id === undefined) === (input.agent_type === undefined)) {
    throw refuse.invalid('agent_id', 'Name one agent by `agent_id`, or a type by `agent_type`.');
  }
  // The pipeline fills in the product of an agent that has one, and that names nothing.
  const named = input.product_id === ctx.productId ? undefined : input.product_id;
  if (input.agent_id !== undefined) {
    const agent = await findAgent(ctx, input.agent_id);
    // An own type works for every product, so the product says whose runs are shown. Any other agent has its own.
    if (named !== undefined && agent.kind !== 'custom' && named !== agent.product_id)
      throw refuse.invalid('product_id', 'The agent works for another product, or for all of them.');
    return agent;
  }
  if (input.agent_type === 'orchestrator') {
    if (named !== undefined)
      throw refuse.invalid('product_id', 'The Orchestrator works for every product. Leave it out.');
    return productAgent(ctx, null);
  }
  if (input.agent_type === 'supervisor') {
    const productId = productOf(ctx, input.product_id);
    if (productId === null) {
      throw refuse.invalid('product_id', 'Each product has its own supervisor. Name the product.');
    }
    return productAgent(ctx, productId);
  }
  return input.agent_type as AgentTypeKey;
}

export default mainPart(contracts, {
  'agent.list': {
    async run(ctx, input) {
      const productId = productOf(ctx, input.product_id);
      if (productId !== null) await needProduct(ctx, productId);
      return {
        items: await readAgentRows(ctx, { productId }),
        day_started_at: (await dayStart(ctx)).toISOString(),
        read_at: ctx.now.toISOString(),
      };
    },
  },

  'agent.get': {
    async run(ctx, input) {
      const asked = await findAsked(ctx, input);
      const row = typeof asked === 'string' ? null : asked;
      const isOwn = row?.kind === 'custom';
      const key = (row === null ? asked : row.agent_type) as AgentTypeKey;
      const productId = row !== null && !isOwn ? row.product_id : productOf(ctx, input.product_id);
      const product =
        row !== null && !isOwn
          ? productRef(row)
          : productId === null
            ? null
            : await needProduct(ctx, productId);
      const mine = sql`${isOwn ? sql`r.agent_id = ${row.id}` : sql`r.agent_type = ${key}`} and ${
        productId === null ? sql`true` : sql`r.product_id = ${productId}`
      }`;
      const [type] = isOwn
        ? await describeOwnTypes(ctx, row.id)
        : [describePlatformType(key, (await readUse(ctx))(key))];
      if (type === undefined) throw refuse.notFound('agent');
      const entry = agentType(key);
      const isType = row === null || isOwn;
      const [live] = isType ? [] : await readAgentRows(ctx, { agentIds: [row.id] });
      return {
        id: row?.id ?? null,
        kind: row?.kind ?? ('subagent' as const),
        agent_type: isOwn ? ('custom' as const) : key,
        name: row === null ? entry.name : labelOf(row),
        product,
        purpose: isOwn ? null : entry.purpose,
        started_by: [...(isOwn ? ownTypeWords.started_by : entry.started_by)],
        reads: isOwn ? null : entry.reads,
        returns: isOwn ? [] : entry.returns.map(({ name, holds }) => ({ name, holds })),
        never: [...(isOwn ? ownTypeWords.never : entry.never)],
        limits: [...entry.limits],
        may_start: isOwn ? [] : [...entry.may_start],
        live: live ?? null,
        open_runs: isType ? await readWork(ctx, mine) : [],
        type,
        model_tasks: await readModelTasks(
          ctx,
          isOwn ? [ownSubagentTypes.model_task] : entry.model_tasks,
          mine,
        ),
        instruction_layers: await readLayers(ctx, key, isOwn ? row.id : null, productId),
        recent_runs: await showRuns(
          ctx,
          await readRuns(ctx, mine, sql`order by r.created_at desc, r.id desc limit ${recentRuns}`),
        ),
      };
    },
  },

  'agent.map': {
    async run(ctx, input) {
      const productId = productOf(ctx, input.product_id);
      if (productId !== null) await needProduct(ctx, productId);
      const from = await dayStart(ctx);
      const agents = await readAgentRows(ctx, { productId, withOrchestrator: true });
      const { nodes, links } = await drawMap(ctx, agents, from, productId);
      return { nodes, links, day_started_at: from.toISOString() };
    },
  },

  'agent.type_list': {
    async run(ctx) {
      const use = await readUse(ctx);
      return {
        items: [
          ...subagentTypeKeys.map((key) => describePlatformType(key, use(key))),
          ...(await describeOwnTypes(ctx)),
        ],
      };
    },
  },
});

interface HandedOver {
  readonly product_id: string | null;
  readonly used: string;
  readonly agent_type: string;
  readonly agent_name: string | null;
  readonly parent_used: string | null;
  readonly parent_product_id: string | null;
  readonly by_person: boolean;
  readonly open: string;
  readonly working: string;
  readonly queued: string;
  readonly today: string;
}

const people = 'people';
/** The Orchestrator and each supervisor by their id, a subagent type by the agent whose runs it does. */
const subagentNode = (productId: string | null, used: string): string =>
  `${productId ?? 'organization'}/${used}`;

async function drawMap(
  ctx: ReadContext,
  agents: Awaited<ReturnType<typeof readAgentRows>>,
  from: Date,
  productId: string | null,
): Promise<{ nodes: Node[]; links: Link[] }> {
  const { rows } = await sql<HandedOver>`
    select r.product_id, coalesce(a.id::text, r.agent_type) as used, r.agent_type, a.name as agent_name,
      coalesce(pa.id::text, p.agent_type) as parent_used, p.product_id as parent_product_id,
      p.id is null and r.trigger = 'person' as by_person,
      count(*) filter (where r.finished_at is null) as open,
      count(*) filter (where r.state = 'running') as working,
      count(*) filter (where r.state = 'queued') as queued,
      count(*) filter (where r.created_at >= ${from}) as today
    from runs r
    left join agents a on a.org_id = r.org_id and a.id = r.agent_id and a.kind = 'custom'
    left join runs p on p.org_id = r.org_id and p.id = r.parent_run_id
    left join agents pa on pa.org_id = p.org_id and pa.id = p.agent_id and pa.kind = 'custom'
    where r.org_id = ${ctx.orgId} and r.agent_type not in ('orchestrator', 'supervisor')
      and (r.finished_at is null or r.created_at >= ${from})
      and ${productId === null ? sql`true` : sql`r.product_id = ${productId}`}
    group by 1, 2, 3, 4, 5, 6, 7 order by 3, 2`.execute(ctx.trx);

  const agentNode = (id: string | null) => agents.find(({ product_id }) => product_id === id)?.id;
  const nodes = new Map<string, Node>();
  const links = new Map<string, Link>();
  const join = (link: Omit<Link, 'id' | 'label'>, label: (open: number, today: number) => string) => {
    const id = `${link.kind}:${link.from}:${link.to}`;
    const open = link.open + (links.get(id)?.open ?? 0);
    const today = link.today + (links.get(id)?.today ?? 0);
    links.set(id, { ...link, id, open, today, label: label(open, today) });
  };
  const count = (many: number, one: string, more = `${one}s`) => `${many} ${many === 1 ? one : more}`;

  for (const agent of agents) {
    // What the Orchestrator works on can be about any product, so an agent of one sees that it is there.
    const isBeyond = ctx.productId !== null && agent.product_id !== ctx.productId;
    nodes.set(agent.id, {
      id: agent.id,
      title: agent.name,
      detail: isBeyond
        ? agentType('orchestrator').purpose
        : (agent.runs[0]?.what ?? agent.last_run?.what ?? 'It has not run yet'),
      kind: 'agent',
      level: agent.kind,
      agent_id: agent.id,
      agent_type: agent.kind,
      product_id: agent.product_id,
      state: isBeyond ? null : agent.state,
      open_runs: isBeyond ? 0 : agent.runs.length,
    });
  }
  const orchestrator = agents.find(({ kind }) => kind === 'orchestrator');
  for (const agent of agents) {
    if (orchestrator === undefined || agent.kind !== 'supervisor') continue;
    const [directives, questions] = [agent.directives.length, agent.escalations.length];
    join(
      { from: orchestrator.id, to: agent.id, kind: 'directive', open: directives, today: directives },
      (open) => (open === 0 ? 'Directives' : count(open, 'directive')),
    );
    if (questions > 0) {
      join(
        { from: agent.id, to: orchestrator.id, kind: 'escalation', open: questions, today: questions },
        (open) => count(open, 'question'),
      );
    }
  }
  const needPeople = () => {
    if (nodes.has(people)) return;
    nodes.set(people, {
      id: people,
      title: 'People',
      detail: 'Approve, answer, post by hand and start work',
      kind: 'person',
      level: 'person',
      agent_id: null,
      agent_type: null,
      product_id: null,
      state: null,
      open_runs: 0,
    });
  };
  // A product that is archived has no supervisor on the map, and so none of its runs.
  const shown = rows.filter((row) => agentNode(row.product_id) !== undefined);
  for (const row of shown) {
    const id = subagentNode(row.product_id, row.used);
    // A type has a row for each agent that started runs of it.
    const same = shown.filter((other) => subagentNode(other.product_id, other.used) === id);
    const all = (field: 'open' | 'working' | 'queued') =>
      same.reduce((sum, other) => sum + Number(other[field]), 0);
    const isOwn = row.agent_type === 'custom';
    nodes.set(id, {
      id,
      title: agentNameOf(row.agent_type, row.agent_name),
      detail: isOwn ? 'An own subagent type' : agentType(row.agent_type as AgentTypeKey).purpose,
      kind: 'agent',
      level: 'subagent',
      agent_id: isOwn ? row.used : null,
      agent_type: row.agent_type as Node['agent_type'],
      product_id: row.product_id,
      state:
        all('working') > 0 ? 'working' : all('queued') > 0 ? 'queued' : all('open') > 0 ? 'waiting' : 'idle',
      open_runs: all('open'),
    });
  }
  for (const row of shown) {
    const isAgent = row.parent_used === 'orchestrator' || row.parent_used === 'supervisor';
    const above = isAgent
      ? agentNode(row.parent_product_id)
      : row.parent_used === null
        ? undefined
        : subagentNode(row.parent_product_id, row.parent_used);
    const known = above !== undefined && nodes.has(above) ? above : agentNode(row.product_id);
    if (row.by_person) needPeople();
    join(
      {
        from: row.by_person ? people : (known ?? ''),
        to: subagentNode(row.product_id, row.used),
        kind: 'run',
        open: Number(row.open),
        today: Number(row.today),
      },
      (open, today) => (open > 0 ? count(open, 'open run') : `${count(today, 'run')} today`),
    );
  }
  for (const agent of agents) {
    if (productId !== null && agent.product_id !== productId) continue;
    for (const wait of agent.waits_for_person) {
      const run = [...agent.runs, ...agent.subagents].find(({ id }) => id === wait.run_id);
      const from =
        run === undefined || run.agent_type === agent.kind
          ? agent.id
          : subagentNode(
              agent.product_id,
              run.agent_type === 'custom' ? (run.agent_id ?? '') : run.agent_type,
            );
      needPeople();
      join({ from, to: people, kind: 'person', open: 1, today: 1 }, (open) => count(open, 'waits', 'wait'));
    }
  }
  return { nodes: [...nodes.values()], links: [...links.values()] };
}
