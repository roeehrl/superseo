/**
 * Starting, stopping and copying runs. The handlers of the group `run`, of `chat.send` and of `org.agents_pause`
 * call these inside their own transaction with `ctx.port`, and the jobs that start a run with a call of theirs.
 * Chapter 21 section 15, chapter 22 sections 1.2 and 1.6.
 */
import {
  type AgentTypeKey,
  agentType,
  learnerChangedSourceBudgetMicros,
  ownSubagentTypes,
  type SafetyProfile,
} from '@superseo/api-contract/manifest/agents';
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import { refuse } from '@superseo/api-contract/ops';
import { chatContextSchema } from '@superseo/api-contract/ops/main/chat';
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import { idSchema } from '@superseo/api-contract/primitives';
import { json, type Trx } from '@superseo/db';
import { z } from 'zod';
import { budgetFor, leftOfParent } from './budget.ts';
import { type AgentCatalog, type AgentKey, ownTypeBriefSchema } from './define.ts';
import { readOwnType } from './own-type.ts';
import { pausedBy } from './pauses.ts';
import {
  offeredOperations,
  ownTypeReach,
  productHosts,
  reachOf,
  safetyOf,
  venueHosts,
  widerThanAllowed,
} from './safety.ts';
import { endStates, hasEnded, type RunRow, readRun, readTrace, type Step, storePieces } from './trace.ts';

/** What a run was asked, as the first piece of its content. */
export const requestSchema = z.strictObject({
  kind: z.enum(['job', 'turn', 'chat']),
  brief: z.unknown().optional(),
  mode: z.string().nullable(),
  /** What the parent said the result becomes. */
  becomes: z.string().nullable(),
  campaign_id: idSchema.nullable(),
  /** The budget it was passed, or null. A later try of the same brief is held to it too. */
  passed_micros: z.number().int().nonnegative().nullable().default(null),
  /** A turn, and the schedule that woke it. Which events it reads is settled when a worker takes it. */
  turn: z.strictObject({ schedule: z.string().nullable() }).optional(),
  chat: z
    .strictObject({
      thread_id: idSchema,
      message_id: idSchema,
      owner_identity_id: idSchema,
      context: chatContextSchema.optional(),
    })
    .optional(),
  /** A replay or a fork: the inputs that differ, by the key of their step. */
  changed: z
    .strictObject({
      key: z.string(),
      input: z.record(z.string(), z.unknown()).optional(),
      note: z.string().optional(),
    })
    .optional(),
});
export type RunRequest = z.infer<typeof requestSchema>;

export interface RunDeps {
  readonly machines: MachinePort<Trx>;
  readonly catalog: AgentCatalog;
  /** `AGENTS` of the configuration. */
  readonly agentsOn: boolean;
}

export interface StartRun {
  readonly orgId: string;
  /** A type of the platform, or the id of an own subagent type. */
  readonly agent: { readonly type: AgentTypeKey } | { readonly ownTypeId: string };
  readonly productId: string | null;
  readonly campaignId?: string | null;
  readonly parentRunId?: string | null;
  readonly trigger: RunRow['trigger'];
  /** Ids, names, numbers. Never content. */
  readonly triggerDetail?: Readonly<Record<string, unknown>>;
  readonly brief?: unknown;
  readonly mode?: string | null;
  readonly becomes?: string | null;
  /** The operations that the brief needs. A type that does not hold one is refused. */
  readonly needs?: readonly string[];
  /** The venue that the run reads, for a type whose reach is one venue. */
  readonly venueId?: string | null;
  /** What the parent passes. */
  readonly budgetMicros?: number | null;
  readonly turn?: RunRequest['turn'];
  readonly chat?: RunRequest['chat'];
  readonly startedBy?: { readonly membershipId: string | null; readonly loginId: string | null };
  readonly traceContext?: string | null;
}

export interface Started {
  readonly runId: string;
  /** The number of `run.queued`. */
  readonly event: number | null;
}

/** One supervisor runs one at a time, and so does the Orchestrator. Any other run only waits for itself. */
export function queueOf(run: Pick<RunRow, 'id' | 'orgId' | 'agentType' | 'productId'>): string {
  if (run.agentType === 'supervisor') return `supervisor:${run.productId}`;
  if (run.agentType === 'orchestrator') return `orchestrator:${run.orgId}`;
  return `run:${run.id}`;
}

/** Queues the job that works a run. A second one for the same run takes the place of the first. */
export function queueRun(
  call: PortCall<Trx>,
  run: Pick<RunRow, 'id' | 'orgId' | 'agentType' | 'productId'>,
  at?: Date,
): Promise<void> {
  return call.enqueue({
    kind: 'run.step',
    payload: { org_id: run.orgId, run_id: run.id },
    key: `run:${run.id}`,
    queue: queueOf(run),
    ...(at === undefined ? {} : { run_at: at }),
  });
}

/** The agent of an organization that is a row: the Orchestrator, or the supervisor of a product. */
async function agentIdOf(
  trx: Trx,
  orgId: string,
  type: AgentTypeKey,
  productId: string | null,
): Promise<string | null> {
  const { level } = agentType(type);
  if (level === 'subagent') return null;
  let query = trx.selectFrom('agents').select('id').where('org_id', '=', orgId).where('kind', '=', level);
  if (level === 'supervisor') query = query.where('product_id', '=', productId);
  const row = await query.executeTakeFirst();
  if (row === undefined) throw refuse.notFound(level);
  return row.id;
}

/** The type whose limits hold for a run: its own, or the one that an own subagent type was built from. */
export async function baseOfRun(
  trx: Trx,
  run: Pick<RunRow, 'orgId' | 'agentId' | 'agentType'>,
): Promise<AgentTypeKey | undefined> {
  if (run.agentType !== 'custom') return run.agentType;
  return (await readOwnType(trx, run.orgId, run.agentId ?? ''))?.base;
}

interface Resolved {
  readonly key: AgentKey;
  readonly base: AgentTypeKey;
  readonly agentId: string | null;
  readonly mode: string | null;
  readonly profile: SafetyProfile;
  readonly operations: readonly string[];
  readonly task: ModelTaskKey;
  readonly brief: unknown;
}

async function resolve(trx: Trx, deps: RunDeps, asked: StartRun): Promise<Resolved> {
  const { orgId, agent, productId } = asked;
  const isJob = asked.turn === undefined && asked.chat === undefined;
  if ('ownTypeId' in agent) {
    const own = await readOwnType(trx, orgId, agent.ownTypeId);
    if (own === null) throw refuse.notFound('subagent type');
    const removed = await trx
      .selectFrom('agents')
      .select('removed_at')
      .where('org_id', '=', orgId)
      .where('id', '=', own.id)
      .executeTakeFirst();
    if (removed?.removed_at !== null) throw refuse.state('removed', 'This subagent type can start no run.');
    if (productId === null)
      throw refuse.invalid('product_id', 'A run of an own subagent type names a product.');
    const { profile, operations } = ownTypeReach(own.base, own.mcpServerUrl !== null);
    const brief = isJob ? ownTypeBriefSchema.safeParse(asked.brief) : null;
    if (brief?.success === false) throw refuse.invalid('brief', z.prettifyError(brief.error));
    return {
      key: 'custom',
      base: own.base,
      agentId: own.id,
      mode: null,
      profile,
      operations,
      task: ownSubagentTypes.model_task,
      brief: brief?.data,
    };
  }
  const { type } = agent;
  const manifest = agentType(type);
  // A run of a type that the Orchestrator may start, such as research for a product type, can span products.
  const maySpan = (agentType('orchestrator').may_start as readonly string[]).includes(type);
  if (manifest.one_product && !maySpan && productId === null) {
    throw refuse.invalid('product_id', `A run of the ${manifest.name} names a product.`);
  }
  if (type === 'orchestrator' && productId !== null) {
    throw refuse.invalid('product_id', 'The Orchestrator works across products.');
  }
  const modes: readonly { key: string }[] = manifest.modes;
  const mode = asked.mode ?? null;
  // A chat names no mode. It gets the one that never holds a signed-in session and never searches for people.
  const chatMode = isJob
    ? mode
    : (modes.findLast(({ key }) => key === 'write' || key === 'open_web')?.key ?? null);
  if (isJob && modes.length > 0 && !modes.some(({ key }) => key === mode)) {
    throw refuse.invalid('mode', `One of: ${modes.map(({ key }) => key).join(', ')}.`);
  }
  if (modes.length === 0 && mode !== null) throw refuse.invalid('mode', `The ${manifest.name} has no modes.`);
  const { profile, operations } = reachOf(type, chatMode);
  let brief: unknown;
  if (isJob) {
    const checked = deps.catalog.get(type).brief.safeParse(asked.brief);
    if (!checked.success) throw refuse.invalid('brief', z.prettifyError(checked.error));
    // As it came: a definition reads it through its own schema again.
    brief = asked.brief;
  }
  return {
    key: type,
    base: type,
    agentId: await agentIdOf(trx, orgId, type, productId),
    mode: chatMode,
    profile,
    operations: offeredOperations(profile, operations),
    task: manifest.model_tasks[0] ?? 'supervisor.step',
    brief,
  };
}

/** Makes a run and queues it. Every refusal is thrown, and undoes the call that asked for the run. */
export async function startRun(call: PortCall<Trx>, deps: RunDeps, asked: StartRun): Promise<Started> {
  const { trx } = call;
  const { orgId, productId, campaignId = null, parentRunId = null } = asked;
  const resolved = await resolve(trx, deps, asked);
  const { key, base, agentId, mode, profile, operations, task, brief } = resolved;

  const paused = await pausedBy(trx, { orgId, productId, agentId }, deps.agentsOn);
  if (paused !== null) {
    throw refuse.paused(paused.text, paused.operation === undefined ? {} : { operation: paused.operation });
  }
  const missing = (asked.needs ?? []).filter((name) => !operations.includes(name));
  if (missing.length > 0) {
    throw refuse.state(
      'without what its brief needs',
      `This agent type does not hold ${missing.join(', ')}.`,
    );
  }
  const hosts = {
    product: await productHosts(trx, orgId, productId),
    venue: await venueHosts(trx, asked.venueId ?? null),
  };
  const safety = safetyOf(profile, hosts);
  let passed = asked.budgetMicros ?? null;

  if (parentRunId !== null) {
    const parent = await readRun(trx, orgId, parentRunId);
    if (parent === null) throw refuse.notFound('run');
    if (parent.productId !== null && parent.productId !== productId) throw refuse.scope();
    if (asked.trigger === 'parent') {
      const listed =
        parent.agentType !== 'custom' &&
        (key === 'custom'
          ? parent.agentType === 'supervisor'
          : (agentType(parent.agentType).may_start as readonly string[]).includes(key));
      if (!listed) throw refuse.never({ text: 'This agent may not start a run of that type.' });
    }
    const wider = widerThanAllowed(
      { type: parent.agentType, safety: parent.safety },
      { type: key, base, mode, safety },
    );
    if (wider.length > 0) {
      throw refuse.never({
        text: `A run may not start one with a wider safety profile: ${wider.join(', ')}.`,
      });
    }
    const parentBase = await baseOfRun(trx, parent);
    const left = leftOfParent({ ...parent, base: parentBase ?? base }, base);
    if (left !== null) passed = Math.min(passed ?? left, left);
  } else if (key === 'custom' && asked.chat === undefined) {
    throw refuse.never({ text: "A run of an own subagent type is started by the product's supervisor." });
  }

  const budget = await budgetFor(trx, {
    orgId,
    productId,
    campaignId,
    agentId,
    type: base,
    task,
    passedMicros: passed,
  });
  const limits = agentType(base).budget;
  const request: RunRequest = {
    kind: asked.chat !== undefined ? 'chat' : asked.turn !== undefined ? 'turn' : 'job',
    ...(brief === undefined ? {} : { brief }),
    mode,
    becomes: asked.becomes ?? null,
    campaign_id: campaignId,
    passed_micros: passed === null ? null : Math.floor(passed),
    ...(asked.turn === undefined ? {} : { turn: asked.turn }),
    ...(asked.chat === undefined ? {} : { chat: asked.chat }),
  };
  return insertRun(call, deps, {
    run: { orgId, agentId, agentType: key, productId },
    request,
    values: {
      parent_run_id: parentRunId,
      trigger: asked.trigger,
      trigger_detail: {
        ...asked.triggerDetail,
        kind: request.kind,
        ...(mode === null ? {} : { mode }),
      },
      budget_micros: budget,
      max_steps: limits.max_steps,
      safety,
      started_by: asked.startedBy?.membershipId ?? null,
      started_via_login_id: asked.startedBy?.loginId ?? null,
      trace_context: asked.traceContext ?? null,
    },
  });
}

interface NewRun {
  readonly run: Pick<RunRow, 'orgId' | 'agentId' | 'agentType' | 'productId'>;
  readonly request: RunRequest;
  readonly values: {
    readonly parent_run_id: string | null;
    readonly trigger: RunRow['trigger'];
    readonly trigger_detail: Readonly<Record<string, unknown>>;
    readonly budget_micros: number;
    readonly max_steps: number;
    readonly safety: SafetyProfile;
    readonly started_by: string | null;
    readonly started_via_login_id: string | null;
    readonly trace_context: string | null;
    readonly source_run_id?: string;
    readonly source_kind?: 'retry' | 'replay' | 'fork';
    readonly source_step_seq?: number;
  };
}

async function insertRun(call: PortCall<Trx>, deps: RunDeps, made: NewRun): Promise<Started> {
  const { trx, ids } = call;
  const { run, request, values } = made;
  const id = ids.next();
  await trx
    .insertInto('runs')
    .values({
      ...values,
      id,
      org_id: run.orgId,
      agent_id: run.agentId,
      agent_type: run.agentType,
      product_id: run.productId,
      state: 'queued',
      trigger_detail: JSON.stringify(values.trigger_detail),
      safety: JSON.stringify(values.safety),
    })
    .execute();
  await storePieces(trx, { orgId: run.orgId, runId: id, stepId: null }, [
    { direction: 'input', kind: 'job', content: { request } },
  ]);
  const event = await deps.machines.created(call, {
    table: 'runs',
    id,
    state: 'queued',
    product_id: run.productId,
  });
  await queueRun(call, { ...run, id });
  return { runId: id, event };
}

export interface CopyRun {
  readonly orgId: string;
  readonly runId: string;
  readonly startedBy?: StartRun['startedBy'];
  /** Set where the supervisor asks for it, and not a person. */
  readonly byParent?: boolean;
}

async function sourceOf(trx: Trx, orgId: string, runId: string) {
  const trace = await readTrace(trx, orgId, runId);
  if (trace === null) throw refuse.notFound('run');
  const stored = trace.pieces.find(({ kind, content }) => kind === 'job' && 'request' in content);
  return { trace, request: requestSchema.parse(stored?.content.request) };
}

async function copyRun(
  call: PortCall<Trx>,
  deps: RunDeps,
  asked: CopyRun,
  how: {
    readonly kind: 'retry' | 'replay' | 'fork';
    /** The steps with a lower number are taken over. */
    readonly before: number;
    readonly request: (request: RunRequest) => RunRequest;
    readonly fromStep?: number;
    /** The replay that starts it with another brief. It then waits for the result. */
    readonly parent?: RunRow;
    /** The most it may cost, where that is not what the first run was passed. */
    readonly passedMicros?: number | null;
    /** Whether the prompt is taken over as it was, or is put together again. */
    readonly keepsPrompt: boolean;
  },
): Promise<Started> {
  const { trx } = call;
  const { orgId, runId } = asked;
  const { trace, request } = await sourceOf(trx, orgId, runId);
  const { run } = trace;
  const paused = await pausedBy(trx, run, deps.agentsOn);
  if (paused !== null) {
    throw refuse.paused(paused.text, paused.operation === undefined ? {} : { operation: paused.operation });
  }
  const base = await baseOfRun(trx, run);
  if (base === undefined) throw refuse.notFound('subagent type');
  const budget = await budgetFor(trx, {
    orgId,
    productId: run.productId,
    campaignId: request.campaign_id,
    agentId: run.agentId,
    type: base,
    task:
      run.agentType === 'custom'
        ? ownSubagentTypes.model_task
        : (agentType(base).model_tasks[0] ?? 'supervisor.step'),
    passedMicros: how.passedMicros === undefined ? request.passed_micros : how.passedMicros,
  });
  const started = await insertRun(call, deps, {
    run,
    request: how.request(request),
    values: {
      // Nobody waits for the result of a run that a person made from another one.
      parent_run_id: how.kind === 'retry' ? run.parentRunId : (how.parent?.id ?? null),
      trigger: asked.byParent === true ? 'parent' : 'person',
      trigger_detail: { ...run.triggerDetail },
      budget_micros: budget,
      max_steps: run.maxSteps,
      safety: run.safety,
      started_by: asked.startedBy?.membershipId ?? null,
      started_via_login_id: asked.startedBy?.loginId ?? null,
      trace_context: null,
      source_run_id: run.id,
      source_kind: how.kind,
      ...(how.fromStep === undefined ? {} : { source_step_seq: how.fromStep }),
    },
  });
  const kept = trace.steps.filter(({ seq, state }) => seq < how.before && state === 'done');
  if (!how.keepsPrompt) {
    await copySteps(call, orgId, started.runId, kept);
    return started;
  }

  // What was read and answered until then is the new run's own past. It cost nothing again.
  await trx
    .insertInto('run_content')
    .columns(['org_id', 'run_id', 'direction', 'kind', 'layer', 'subject', 'seq', 'content'])
    .expression((eb) =>
      eb
        .selectFrom('run_content')
        .select((from) => [
          'org_id',
          from.val(started.runId).$castTo<string>().as('run_id'),
          'direction',
          'kind',
          'layer',
          'subject',
          'seq',
          'content',
        ])
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .where('step_id', 'is', null)
        .where('is_shadow', '=', false)
        .where('kind', '!=', 'result')
        .where((where) => where.not(where.and([where('kind', '=', 'job'), where('layer', 'is', null)]))),
    )
    .execute();
  await copySteps(call, orgId, started.runId, kept);
  const source = await trx
    .selectFrom('runs')
    .select(['instruction_version_ids', 'knowledge_item_versions'])
    .where('org_id', '=', orgId)
    .where('id', '=', runId)
    .executeTakeFirstOrThrow();
  await trx
    .updateTable('runs')
    .set({
      instruction_version_ids: source.instruction_version_ids,
      knowledge_item_versions: json(source.knowledge_item_versions),
    })
    .where('org_id', '=', orgId)
    .where('id', '=', started.runId)
    .execute();
  return started;
}

async function copySteps(
  { trx, ids }: PortCall<Trx>,
  orgId: string,
  runId: string,
  steps: readonly Step[],
): Promise<void> {
  for (const step of steps) {
    const id = ids.next();
    await trx
      .insertInto('run_steps')
      .values({
        id,
        org_id: orgId,
        run_id: runId,
        seq: step.seq,
        attempt: step.attempt,
        kind: step.kind,
        state: 'done',
        name: step.name,
        operation: step.operation,
        child_run_id: step.childRunId,
        waits_for: step.kind === 'wait' ? JSON.stringify(step.input) : null,
        finished_at: step.finishedAt,
        created_at: step.createdAt,
      })
      .execute();
    await trx
      .insertInto('run_content')
      .columns(['org_id', 'run_id', 'step_id', 'direction', 'kind', 'layer', 'subject', 'seq', 'content'])
      .expression((eb) =>
        eb
          .selectFrom('run_content')
          .select((from) => [
            'org_id',
            from.val(runId).$castTo<string>().as('run_id'),
            from.val(id).$castTo<string>().as('step_id'),
            'direction',
            'kind',
            'layer',
            'subject',
            'seq',
            'content',
          ])
          .where('org_id', '=', orgId)
          .where('step_id', '=', step.id)
          .where('is_shadow', '=', false),
      )
      .execute();
  }
}

/**
 * `run.retry`: a failed run, again from its beginning with the same brief. A replay is not run again: the new run
 * would be a live one, which reaches outward with what somebody was only trying out.
 */
export async function retryRun(call: PortCall<Trx>, deps: RunDeps, asked: CopyRun): Promise<Started> {
  const run = await readRun(call.trx, asked.orgId, asked.runId);
  if (run === null) throw refuse.notFound('run');
  if (run.state !== 'failed') {
    throw refuse.state(run.state.replace('_', ' '), 'Only a run that failed is tried again.', 'run.replay');
  }
  if (run.sourceKind === 'replay') {
    throw refuse.state(
      'a replay',
      'It cannot reach outward, and a run that is tried again can.',
      'run.replay',
    );
  }
  return copyRun(call, deps, asked, {
    kind: 'retry',
    before: 0,
    keepsPrompt: false,
    request: (request) => request,
  });
}

export interface FromStep extends CopyRun {
  /** `run_steps.seq`. */
  readonly step: number;
  /** For a tool call or a hand-off: the input it gets instead. */
  readonly input?: Readonly<Record<string, unknown>>;
  /** For a model call: what the person adds to it. */
  readonly note?: string;
}

async function stepOf(call: PortCall<Trx>, asked: FromStep) {
  const { trace } = await sourceOf(call.trx, asked.orgId, asked.runId);
  const step = trace.steps.findLast(({ seq }) => seq === asked.step);
  if (step === undefined) throw refuse.notFound('step');
  // What is before a step that is done changes no more, also in a run that waits, for a yes for example.
  if (!hasEnded(trace.run.state) && !(trace.run.state === 'waiting' && step.state === 'done')) {
    throw refuse.state(
      trace.run.state,
      'A run is copied once it has ended, or while it waits, from a step that is done.',
    );
  }
  return { trace, step };
}

const changedAt = (key: string, { input, note }: FromStep): RunRequest['changed'] | undefined =>
  input === undefined && note === undefined
    ? undefined
    : {
        key,
        ...(input === undefined ? {} : { input: { ...input } }),
        ...(note === undefined ? {} : { note }),
      };

/** The fields of a hand-off that a replay may change: what the subagent is told, and what it may cost. */
const changeable = new Set(['brief', 'becomes', 'budget_micros']);
const fixedOf = (input: Readonly<Record<string, unknown>>) =>
  JSON.stringify(
    Object.entries(input)
      .filter(([name, value]) => !changeable.has(name) && value !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

/** A hand-off keeps its subagent, its product and its place, and gets another brief that its type takes. */
async function checkHandOff(call: PortCall<Trx>, deps: RunDeps, asked: FromStep, step: Step): Promise<void> {
  const { input = {} } = asked;
  const child = step.childRunId === null ? null : await readRun(call.trx, asked.orgId, step.childRunId);
  if (step.operation !== 'run.start' || child === null) {
    throw refuse.invalid('input', 'This hand-off started no run that can be tried with another brief.');
  }
  if (fixedOf(input) !== fixedOf((step.input.input ?? {}) as Record<string, unknown>)) {
    throw refuse.invalid('input', `Of a hand-off only these can be changed: ${[...changeable].join(', ')}.`);
  }
  const shape = child.agentType === 'custom' ? ownTypeBriefSchema : deps.catalog.get(child.agentType).brief;
  const brief = shape.safeParse(input.brief);
  if (!brief.success) throw refuse.invalid('input', z.prettifyError(brief.error));
}

/**
 * The subagent of a changed hand-off, started by the replay that changes it. It is a replay itself, of the run
 * that the first hand-off started: what it asks of the world outside is answered from the steps of that run.
 */
export async function replayChild(
  call: PortCall<Trx>,
  deps: RunDeps,
  asked: {
    readonly orgId: string;
    /** The run that the first hand-off started. */
    readonly runId: string;
    readonly parentRunId: string;
    readonly input: Readonly<Record<string, unknown>>;
  },
): Promise<Started> {
  const { orgId, runId, parentRunId, input } = asked;
  const parent = await readRun(call.trx, orgId, parentRunId);
  const child = await readRun(call.trx, orgId, runId);
  if (parent === null || child === null) throw refuse.notFound('run');
  const childBase = await baseOfRun(call.trx, child);
  if (childBase === undefined) throw refuse.notFound('subagent type');
  const left = leftOfParent({ ...parent, base: (await baseOfRun(call.trx, parent)) ?? childBase }, childBase);
  const wanted = typeof input.budget_micros === 'number' ? input.budget_micros : null;
  const passed = [left, wanted].filter((micros) => micros !== null);
  return copyRun(
    call,
    deps,
    { orgId, runId, byParent: true },
    {
      kind: 'replay',
      before: 0,
      keepsPrompt: false,
      parent,
      passedMicros: passed.length === 0 ? null : Math.min(...passed),
      request: ({ changed: _before, ...request }) => ({
        ...request,
        brief: input.brief,
        ...(typeof input.becomes === 'string' ? { becomes: input.becomes } : {}),
      }),
    },
  );
}

/** `run.replay`: from one step on, with changed inputs. Nothing of it reaches outward. */
export async function replayRun(call: PortCall<Trx>, deps: RunDeps, asked: FromStep): Promise<Started> {
  const { step } = await stepOf(call, asked);
  if (asked.input !== undefined && step.kind === 'handoff') await checkHandOff(call, deps, asked, step);
  else if (asked.input !== undefined && step.kind !== 'tool_call') {
    throw refuse.invalid(
      'input',
      'Only the input of a tool call or a hand-off can be changed. A model call takes a note.',
    );
  }
  if (asked.note !== undefined && step.kind !== 'model_call') {
    throw refuse.invalid('note', 'Only a model call takes a note.');
  }
  const changed = changedAt(step.key, asked);
  return copyRun(call, deps, asked, {
    kind: 'replay',
    before: step.seq,
    fromStep: step.seq,
    // What is gathered goes into the prompt, so another input there makes another prompt.
    keepsPrompt: !step.key.startsWith('gather:'),
    request: ({ changed: _before, ...request }) => ({
      ...request,
      ...(changed === undefined ? {} : { changed }),
    }),
  });
}

/** `run.fork`: a copy up to and with one step, which goes on from there. A note is said at its next model call. */
export async function forkRun(
  call: PortCall<Trx>,
  deps: RunDeps,
  asked: Omit<FromStep, 'input'>,
): Promise<Started> {
  const { trace, step } = await stepOf(call, asked);
  const next = trace.steps.find(({ seq, kind }) => seq > step.seq && kind === 'model_call');
  if (asked.note !== undefined && next === undefined) {
    throw refuse.invalid('note', 'No model call follows this step.');
  }
  const changed = next === undefined ? undefined : changedAt(next.key, asked);
  return copyRun(call, deps, asked, {
    kind: 'fork',
    before: step.seq + 1,
    fromStep: step.seq,
    keepsPrompt: true,
    request: ({ changed: _before, ...request }) => ({
      ...request,
      ...(changed === undefined ? {} : { changed }),
    }),
  });
}

export interface StopRuns {
  readonly orgId: string;
  /** Left out: every run of the organization, for `org.agents_pause`. */
  readonly runId?: string;
  readonly reason?: string;
}

/**
 * Stops one run with the runs it started, or all of them. A step that is being worked is finished and stored by
 * its worker, which then sees the state and starts nothing new. What was recorded stays.
 */
export async function stopRuns(
  call: PortCall<Trx>,
  deps: Pick<RunDeps, 'machines'>,
  asked: StopRuns,
): Promise<{ readonly runIds: readonly string[] }> {
  const { trx, caller, clock } = call;
  const { orgId, runId, reason } = asked;
  const active = await trx
    .selectFrom('runs')
    .select(['id', 'parent_run_id'])
    .where('org_id', '=', orgId)
    .where('state', 'not in', [...endStates])
    // The locks are taken in one order, so that two stops at once do not wait for each other.
    .orderBy('id')
    .execute();
  let ids = active.map(({ id }) => id);
  if (runId !== undefined) {
    const run = await readRun(trx, orgId, runId);
    if (run === null) throw refuse.notFound('run');
    if (hasEnded(run.state)) throw refuse.state(run.state.replace('_', ' '), 'It has ended.');
    const under = new Set([runId]);
    // A run is made after the one that started it, so each pass can only add what stands below.
    for (let size = 0; size < under.size; ) {
      size = under.size;
      for (const { id, parent_run_id } of active) if (under.has(parent_run_id ?? '')) under.add(id);
    }
    ids = ids.filter((id) => under.has(id));
  }
  const by = {
    stopped_by: 'membershipId' in caller ? (caller.membershipId ?? null) : null,
    stopped_via_login_id: caller.kind === 'person_agent' ? caller.loginId : null,
  };
  const stopped: string[] = [];
  for (const id of ids) {
    const run = await readRun(trx, orgId, id, true);
    // It ended while the list was read.
    if (run === null || hasEnded(run.state)) continue;
    await deps.machines.transition(call, {
      table: 'runs',
      id,
      to: 'stopped',
      set: {
        ...by,
        finished_at: clock.now(),
        state_reason: reason ?? null,
        waits_for: null,
        wait_until: null,
      },
    });
    stopped.push(id);
  }
  // A run that waited for one of these goes on without it.
  if (runId !== undefined) await wakeParent(call, orgId, runId);
  return { runIds: stopped };
}

/** Queues the run that waits for this one. */
export async function wakeParent(call: PortCall<Trx>, orgId: string, runId: string): Promise<void> {
  const child = await readRun(call.trx, orgId, runId);
  if (child?.parentRunId === null || child?.parentRunId === undefined) return;
  const parent = await readRun(call.trx, orgId, child.parentRunId);
  if (parent?.state === 'waiting') await queueRun(call, parent);
}

/**
 * After a pause is lifted (`org.agents_resume`, `agent.resume`, `product.resume`, a kill switch): the runs that
 * were held go on at once. Each keeps its place: it goes on from its last stored step.
 */
export async function resumeHeld(
  call: PortCall<Trx>,
  of: { readonly orgId: string; readonly productId?: string; readonly agentId?: string },
): Promise<number> {
  let query = call.trx
    .selectFrom('runs')
    .select(['id', 'agent_type', 'product_id'])
    .where('org_id', '=', of.orgId)
    .where('state', 'in', ['queued', 'running', 'waiting']);
  if (of.productId !== undefined) query = query.where('product_id', '=', of.productId);
  if (of.agentId !== undefined) {
    const { agentId } = of;
    // The pause of a supervisor held the subagents of its product too.
    const supervised = call.trx
      .selectFrom('agents')
      .select('product_id')
      .where('org_id', '=', of.orgId)
      .where('id', '=', agentId)
      .where('kind', '=', 'supervisor');
    query = query.where((eb) => eb.or([eb('agent_id', '=', agentId), eb('product_id', 'in', supervised)]));
  }
  const held = await query.orderBy('created_at').execute();
  for (const row of held) {
    await queueRun(call, {
      id: row.id,
      orgId: of.orgId,
      agentType: row.agent_type as AgentKey,
      productId: row.product_id,
    });
  }
  return held.length;
}

/** What the supervisor passes to a Learner that reads one changed source again (22 section 1.6). */
export const changedSourceBudgetMicros = learnerChangedSourceBudgetMicros;
