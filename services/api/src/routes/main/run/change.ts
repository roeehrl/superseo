/** Starting, stopping and copying runs. Chapter 21 section 15, chapter 22 sections 1.2 and 1.6. */

import {
  forkRun,
  type RunDeps,
  replayRun,
  retryRun,
  type StartRun,
  startRun,
  stopRuns,
} from '@superseo/agents/runs';
import type { AgentTypeKey } from '@superseo/api-contract/manifest/agents';
import { type MainInput, refuse } from '@superseo/api-contract/ops';
import contracts, { type runStartedSchema } from '@superseo/api-contract/ops/main/run';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { agentNameOf } from '../../../domain/runs/about.ts';
import { budgetItWouldGet, runDeps, startedBy } from '../../../domain/runs/engine.ts';
import { type FoundRun, findOpenRun, findRun } from '../../../domain/runs/private.ts';
import {
  endedStates,
  type RunAgentType,
  type RunState,
  readRuns,
  showRuns,
} from '../../../domain/runs/rows.ts';
import { waitsForReading } from '../../../domain/tasks_drafts/let-go.ts';
import { mustBeThere } from '../../../named.ts';

type StartedRun = z.infer<typeof runStartedSchema>;

/** What a start answers, and the run named for the audit log. */
async function answerFor(ctx: WriteContext, runId: string): Promise<StartedRun> {
  const [run] = await readRuns(ctx, sql`r.id = ${runId}`);
  if (run === undefined) throw new Error(`The run ${runId} was not made`);
  ctx.record({
    kind: 'run',
    id: runId,
    name: `Run of the ${agentNameOf(run.agent_type, run.agent_name)}`,
    product_id: run.product_id,
  });
  ctx.audit({
    details: {
      agent_type: run.agent_type,
      budget_micros: run.budget_micros,
      ...(run.parent_run_id === null ? {} : { parent_run_id: run.parent_run_id }),
      ...(run.source_run_id === null ? {} : { source_run_id: run.source_run_id, source: run.source_kind }),
    },
  });
  return {
    run_id: runId,
    state: run.state as RunState,
    agent_type: run.agent_type as RunAgentType,
    product_id: run.product_id,
    budget_micros: run.budget_micros,
  };
}

type CopyOf = Parameters<typeof retryRun>[2];

/** The earlier run that a new one is made of. Only who may read it goes on with what is in it. */
async function copyOf(ctx: ReadContext, runId: string): Promise<{ run: FoundRun; of: CopyOf }> {
  const run = await findOpenRun(ctx, runId);
  const { rows } = await sql`
    select 1 from run_content where org_id = ${ctx.orgId} and run_id = ${runId} and step_id is null
      and kind = 'job' and content ? 'request' limit 1`.execute(ctx.trx);
  if (rows.length === 0) {
    throw refuse.state(
      'no longer kept',
      'What this run was asked is no longer kept, so it cannot run again.',
    );
  }
  return {
    run,
    of: {
      orgId: ctx.orgId,
      runId,
      startedBy: startedBy(ctx),
      byParent: ctx.caller.kind === 'platform_agent',
    },
  };
}

/** A line that makes a new run of an earlier one, and says before what the new one may cost. */
const copies = <Input extends { readonly run_id: string }>(
  copy: (
    port: ReadContext['port'],
    deps: RunDeps,
    of: CopyOf,
    input: Input,
  ) => Promise<{ readonly runId: string }>,
) => ({
  async acts_on(ctx: ReadContext, input: Input) {
    const { run, of } = await copyOf(ctx, input.run_id);
    return {
      product_id: run.product_id,
      record: { kind: 'run', id: run.id },
      cost_micros: await budgetItWouldGet(ctx, (port, deps) => copy(port, deps, of, input)),
    };
  },
  async run(ctx: WriteContext, input: Input): Promise<StartedRun> {
    const { of } = await copyOf(ctx, input.run_id);
    const { runId } = await copy(ctx.port, await runDeps(ctx), of, input);
    return answerFor(ctx, runId);
  },
});

/**
 * Only a failed run is run again: chapter 18 section 6.2. What a person or a budget stopped is replayed or forked,
 * and so is a replay: run again it would be a live run of what somebody was only trying out.
 */
async function mustHaveFailed(port: ReadContext['port'], { orgId, runId }: CopyOf): Promise<void> {
  const { state, source_kind, source_run_id } = await port.trx
    .selectFrom('runs')
    .select(['state', 'source_kind', 'source_run_id'])
    .where('org_id', '=', orgId)
    .where('id', '=', runId)
    .executeTakeFirstOrThrow();
  if (!endedStates.includes(state)) throw refuse.state(state, 'Only a run that failed is run again.');
  if (state !== 'failed') {
    throw refuse.state(
      state.replaceAll('_', ' '),
      'Only a run that failed is run again. Replay this one from a step, or fork it.',
      'run.replay',
    );
  }
  if (source_kind === 'replay') {
    throw refuse.state(
      'a replay',
      `It cannot reach outward, and a run that is run again can. Replay the run ${source_run_id} once more.`,
      'run.replay',
    );
  }
}

/** The run a new one works for. An agent starts for itself alone. */
async function parentFor(ctx: ReadContext, asked: string | undefined): Promise<FoundRun | null> {
  const { caller } = ctx;
  if (caller.kind === 'platform_agent') {
    if (asked !== undefined && asked !== caller.runId) {
      throw refuse.invalid('parent_run_id', 'An agent starts runs under its own run. Leave this out.');
    }
    return findRun(ctx, caller.runId);
  }
  if (asked === undefined) return null;
  const parent = await findOpenRun(ctx, asked);
  if (endedStates.includes(parent.state)) {
    throw refuse.state(parent.state.replaceAll('_', ' '), 'The run that this one would work for has ended.');
  }
  return parent;
}

/** The daily turn starts a Drafter for a task that is due: the task is then being prepared. 21 section 4. */
async function prepareTask(
  ctx: WriteContext,
  agentType: RunAgentType,
  brief: unknown,
  productId: string | null,
) {
  const { caller } = ctx;
  const isSupervisor = caller.kind === 'platform_agent' && caller.agentType === 'supervisor';
  const taskId = (brief as { task_id?: unknown } | null | undefined)?.task_id;
  if (!isSupervisor || agentType !== 'drafter' || typeof taskId !== 'string') return;
  const task = await ctx.trx
    .selectFrom('tasks')
    .select(['state', 'product_id', 'kind', 'venue_id', 'due_date'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (task === undefined || task.product_id !== productId) throw refuse.notFound('task');
  if (task.state !== 'scheduled') return;
  if (await waitsForReading(ctx, task))
    throw refuse.state(
      'waiting for the rulebook',
      'The rules of its place are read again before the launch. It goes on once they are verified.',
      'task.get',
    );
  await ctx.transition({ table: 'tasks', id: taskId, to: 'preparing' });
}

/** What a call of `run.start` asks of the engine, with its records looked up. */
async function askedOf(ctx: ReadContext, input: MainInput<'run.start'>): Promise<StartRun> {
  const parent = await parentFor(ctx, input.parent_run_id);
  const productId = input.product_id ?? parent?.product_id ?? null;
  if (input.agent_type === 'custom' && input.own_type_id === undefined) {
    throw refuse.invalid('own_type_id', 'Name the subagent type of your organization.');
  }
  if (input.agent_type !== 'custom' && input.own_type_id !== undefined) {
    throw refuse.invalid('own_type_id', 'Only a run of the type custom names an own subagent type.');
  }
  if (productId !== null) await needProduct(ctx, productId);
  await mustBeThere(ctx, { venue_id: input.venue_id });
  if (input.campaign_id !== undefined) await needCampaign(ctx, input.campaign_id, productId);
  return {
    orgId: ctx.orgId,
    agent:
      input.own_type_id === undefined
        ? { type: input.agent_type as AgentTypeKey }
        : { ownTypeId: input.own_type_id },
    productId,
    campaignId: input.campaign_id ?? null,
    parentRunId: parent?.id ?? null,
    trigger: ctx.caller.kind === 'platform_agent' ? 'parent' : 'person',
    brief: input.brief,
    mode: input.mode ?? null,
    becomes: input.becomes ?? null,
    ...(input.needs === undefined ? {} : { needs: input.needs }),
    venueId: input.venue_id ?? null,
    budgetMicros: input.budget_micros ?? null,
    startedBy: startedBy(ctx),
    traceContext: ctx.traceContext ?? null,
  };
}

export const change = mainPart(contracts, {
  'run.start': {
    async acts_on(ctx, input) {
      const asked = await askedOf(ctx, input);
      return {
        product_id: asked.productId,
        venue_id: input.venue_id ?? null,
        cost_micros: await budgetItWouldGet(ctx, (port, deps) => startRun(port, deps, asked)),
      };
    },
    async run(ctx, input) {
      const asked = await askedOf(ctx, input);
      const { runId } = await startRun(ctx.port, await runDeps(ctx), asked);
      await prepareTask(ctx, input.agent_type, input.brief, asked.productId);
      return answerFor(ctx, runId);
    },
  },

  'run.stop': {
    async would(ctx, { run_id: runId }) {
      const found = await findRun(ctx, runId);
      const [run] = await showRuns(ctx, await readRuns(ctx, sql`r.id = ${runId}`));
      if (run === undefined) throw refuse.notFound('run');
      if (endedStates.includes(found.state)) {
        throw refuse.state(found.state.replaceAll('_', ' '), 'It has ended.');
      }
      const below = run.subagents.filter(({ state }) => !endedStates.includes(state)).length;
      const under = below === 0 ? '' : ` and ${below === 1 ? 'the run' : `the ${below} runs`} it started`;
      const product = run.product === null ? '' : ` for ${run.product.name}`;
      return {
        what: `Stops the run of the ${run.agent_name}${product}${under}. What was already recorded stays.`,
      };
    },
    async run(ctx, { run_id: runId, reason }) {
      await findRun(ctx, runId);
      const { machines } = await runDeps(ctx);
      const { runIds } = await stopRuns(
        ctx.port,
        { machines },
        { orgId: ctx.orgId, runId, ...(reason === undefined ? {} : { reason }) },
      );
      const [run] = await readRuns(ctx, sql`r.id = ${runId}`);
      if (run === undefined) throw refuse.notFound('run');
      ctx.record({
        kind: 'run',
        id: runId,
        name: `Run of the ${agentNameOf(run.agent_type, run.agent_name)}`,
        product_id: run.product_id,
      });
      ctx.audit({
        ...(reason === undefined ? {} : { reason }),
        details: { stopped_run_ids: runIds, cost_micros: run.spent_micros },
      });
      return { run_id: runId, state: run.state as RunState, stopped_run_ids: [...runIds] };
    },
  },

  'run.retry': copies<MainInput<'run.retry'>>(async (port, deps, of) => {
    await mustHaveFailed(port, of);
    return retryRun(port, deps, of);
  }),
  'run.replay': copies<MainInput<'run.replay'>>((port, deps, of, { seq, input, note }) =>
    replayRun(port, deps, {
      ...of,
      step: seq,
      ...(input === undefined ? {} : { input }),
      ...(note === undefined ? {} : { note }),
    }),
  ),
  'run.fork': copies<MainInput<'run.fork'>>((port, deps, of, { seq, note }) =>
    forkRun(port, deps, { ...of, step: seq, ...(note === undefined ? {} : { note }) }),
  ),
});

async function needProduct(ctx: ReadContext, productId: string): Promise<void> {
  ctx.inScope(productId);
  const product = await ctx.trx
    .selectFrom('products')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', productId)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  if (product.state === 'archived') throw refuse.state('archived', 'An archived product runs no agents.');
}

async function needCampaign(ctx: ReadContext, campaignId: string, productId: string | null): Promise<void> {
  const campaign = await ctx.trx
    .selectFrom('campaigns')
    .select('product_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', campaignId)
    .executeTakeFirst();
  if (campaign === undefined) throw refuse.notFound('campaign');
  ctx.inScope(campaign.product_id);
  if (campaign.product_id !== productId) {
    throw refuse.invalid('campaign_id', 'The campaign belongs to another product.');
  }
}
