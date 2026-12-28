/**
 * The trace: `runs`, `run_steps` and `run_content`. Chapter 03 section 8, chapter 21 section 15.
 *
 * Everything is always stored whole. What a level shows is decided when it is read (`prompt/view.ts`). Each step
 * has a key that says which act of the run it is, such as `tool:0:2:1`. A worker that takes a run up again
 * runs its code from the beginning, and every act whose key is in the trace is answered from there.
 */
import type { SafetyProfile } from '@superseo/api-contract/manifest/agents';
import type { ObservabilitySubject } from '@superseo/api-contract/manifest/guardrails';
import type { MachinePort, PortCall } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { AgentKey } from './define.ts';
import type { RunSafety } from './safety.ts';

export type RunState = 'queued' | 'running' | 'waiting' | 'done' | 'failed' | 'stopped_budget' | 'stopped';
export const endStates = [
  'done',
  'failed',
  'stopped_budget',
  'stopped',
] as const satisfies readonly RunState[];
export const hasEnded = (state: string): boolean => (endStates as readonly string[]).includes(state);

export type StepKind = 'model_call' | 'tool_call' | 'handoff' | 'wait';
export type ContentKind =
  | 'job'
  | 'instructions'
  | 'reference'
  | 'outside_text'
  | 'message'
  | 'tool_input'
  | 'tool_output'
  | 'model_output'
  | 'result';

/** What a waiting step waits for. It is checked against the records, so a lost signal delays and loses nothing. */
export type WaitFor =
  | { readonly what: 'run'; readonly record: { kind: 'run'; id: string } }
  | { readonly what: 'approval'; readonly record: { kind: 'approval'; id: string } }
  | {
      readonly what: 'event';
      readonly events: readonly string[];
      readonly record: { kind: string; id: string };
      /** Other records whose events end the wait too. */
      readonly also?: readonly { kind: string; id: string }[];
      /** Only events with a higher number count. */
      readonly after: number;
    }
  | { readonly what: 'no_model'; readonly record: null };

export interface RunRow {
  readonly id: string;
  readonly orgId: string;
  readonly agentId: string | null;
  readonly agentType: AgentKey;
  readonly productId: string | null;
  readonly parentRunId: string | null;
  readonly trigger: 'event' | 'schedule' | 'person' | 'parent' | 'rule';
  readonly triggerDetail: Readonly<Record<string, unknown>>;
  readonly sourceRunId: string | null;
  readonly sourceKind: 'retry' | 'replay' | 'fork' | null;
  readonly state: RunState;
  readonly stateReason: string | null;
  readonly budgetMicros: number;
  readonly spentMicros: number;
  readonly maxSteps: number;
  readonly stepsUsed: number;
  readonly deadlineAt: Date | null;
  readonly waitedSeconds: number;
  readonly safety: RunSafety;
  readonly partial: boolean;
  readonly startedAt: Date | null;
  readonly updatedAt: Date;
}

export interface Step {
  readonly id: string;
  readonly seq: number;
  readonly attempt: number;
  readonly key: string;
  readonly kind: StepKind;
  readonly state: 'running' | 'done' | 'failed' | 'waiting';
  readonly name: string;
  readonly operation: string | null;
  readonly childRunId: string | null;
  readonly input: Readonly<Record<string, unknown>>;
  readonly output: Readonly<Record<string, unknown>> | null;
  readonly waitUntil: Date | null;
  readonly failedReason: string | null;
  readonly createdAt: Date;
  readonly finishedAt: Date | null;
}

/** One stored piece that belongs to the whole run: the request, a block of the prompt, the result. */
export interface Piece {
  readonly kind: ContentKind;
  readonly layer: number | null;
  readonly subject: ObservabilitySubject | null;
  readonly content: Readonly<Record<string, unknown>>;
}

export interface Trace {
  readonly run: RunRow;
  readonly steps: readonly Step[];
  readonly pieces: readonly Piece[];
}

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

export async function readRun(trx: Trx, orgId: string, runId: string, lock = false): Promise<RunRow | null> {
  let query = trx.selectFrom('runs').selectAll().where('org_id', '=', orgId).where('id', '=', runId);
  if (lock) query = query.forUpdate();
  const row = await query.executeTakeFirst();
  if (row === undefined) return null;
  return {
    id: row.id,
    orgId: row.org_id,
    agentId: row.agent_id,
    agentType: row.agent_type as AgentKey,
    productId: row.product_id,
    parentRunId: row.parent_run_id,
    trigger: row.trigger as RunRow['trigger'],
    triggerDetail: record(row.trigger_detail),
    sourceRunId: row.source_run_id,
    sourceKind: row.source_kind as RunRow['sourceKind'],
    state: row.state as RunState,
    stateReason: row.state_reason,
    budgetMicros: Number(row.budget_micros),
    spentMicros: Number(row.spent_micros),
    maxSteps: row.max_steps,
    stepsUsed: row.steps_used,
    deadlineAt: row.deadline_at,
    waitedSeconds: Number(row.waited_seconds),
    safety: row.safety as unknown as RunSafety,
    partial: row.partial,
    startedAt: row.started_at,
    updatedAt: row.updated_at,
  };
}

export async function readTrace(trx: Trx, orgId: string, runId: string): Promise<Trace | null> {
  const run = await readRun(trx, orgId, runId);
  if (run === null) return null;
  const steps = await trx
    .selectFrom('run_steps')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .orderBy('seq')
    .orderBy('attempt')
    .execute();
  const content = await trx
    .selectFrom('run_content')
    .select(['step_id', 'direction', 'kind', 'layer', 'subject', 'seq', 'content'])
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('is_shadow', '=', false)
    .orderBy('seq')
    .orderBy('created_at')
    .execute();
  const inputs = new Map<string, Readonly<Record<string, unknown>>>();
  const outputs = new Map<string, Readonly<Record<string, unknown>>>();
  const pieces: Piece[] = [];
  for (const row of content) {
    const held = record(row.content);
    if (row.step_id === null) {
      const { kind, layer, subject } = row;
      pieces.push({
        kind: kind as ContentKind,
        layer,
        subject: subject as ObservabilitySubject | null,
        content: held,
      });
    } else if (row.kind === 'message' || row.kind === 'tool_input') inputs.set(row.step_id, held);
    // The route of a call is stored beside its answer, as a piece of its own subject.
    else if (row.subject === 'model_routes') continue;
    else if (row.kind === 'model_output' || row.kind === 'tool_output') outputs.set(row.step_id, held);
  }
  return {
    run,
    pieces,
    steps: steps.map((row): Step => {
      const input = inputs.get(row.id) ?? record(row.waits_for);
      return {
        id: row.id,
        seq: row.seq,
        attempt: row.attempt,
        key: String(input.key ?? ''),
        kind: row.kind as StepKind,
        state: row.state as Step['state'],
        name: row.name,
        operation: row.operation,
        childRunId: row.child_run_id,
        input,
        output: outputs.get(row.id) ?? null,
        waitUntil: row.wait_until,
        failedReason: row.failed_reason,
        createdAt: row.created_at,
        finishedAt: row.finished_at,
      };
    }),
  };
}

export interface NewPiece {
  readonly direction: 'input' | 'output';
  readonly kind: ContentKind;
  readonly layer?: number | null;
  readonly subject?: ObservabilitySubject | null;
  readonly content: Readonly<Record<string, unknown>>;
}

/** PostgreSQL holds no zero byte in jsonb, and a page can carry one. */
const storable = (value: unknown): JsonObject =>
  JSON.parse(JSON.stringify(value).replaceAll('\\u0000', '')) as JsonObject;

export async function storePieces(
  trx: Trx,
  whose: { orgId: string; runId: string; stepId: string | null },
  pieces: readonly NewPiece[],
): Promise<void> {
  if (pieces.length === 0) return;
  await trx
    .insertInto('run_content')
    .values(
      pieces.map(({ direction, kind, layer = null, subject = null, content }, seq) => ({
        org_id: whose.orgId,
        run_id: whose.runId,
        step_id: whose.stepId,
        direction,
        kind,
        layer,
        subject,
        seq,
        content: json(storable(content)),
      })),
    )
    .execute();
}

/** What the run cost until now: the sum of its calls in the ledger. */
export async function spentBy(trx: Trx, orgId: string, runId: string): Promise<number> {
  const row = await trx
    .selectFrom('model_calls')
    .select((eb) => sql<number>`coalesce(sum(${eb.ref('cost_micros')}), 0)::bigint`.as('spent'))
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .executeTakeFirst();
  return Number(row?.spent ?? 0);
}

export interface StepStart {
  readonly key: string;
  readonly kind: StepKind;
  readonly name: string;
  readonly task?: string;
  readonly operation?: string;
  readonly childRunId?: string;
  /** Beside the key. For a wait: what it waits for. */
  readonly input: Readonly<Record<string, unknown>>;
  /** More that went in, such as the route that was offered. */
  readonly pieces?: readonly NewPiece[];
  readonly waitUntil?: Date;
}

/** Stores the beginning of a step. The same key again is a new attempt on the same step. */
export async function insertStep(
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  run: Pick<RunRow, 'id' | 'orgId'>,
  start: StepStart,
  place: { readonly seq: number; readonly attempt: number },
): Promise<Step> {
  const { trx, ids, clock } = call;
  const { key, kind, name, task, operation, childRunId, input, pieces = [], waitUntil } = start;
  const state = kind === 'wait' ? 'waiting' : 'running';
  const id = ids.next();
  const now = clock.now();
  await trx
    .insertInto('run_steps')
    .values({
      id,
      org_id: run.orgId,
      run_id: run.id,
      ...place,
      kind,
      state,
      name,
      task: task ?? null,
      operation: operation ?? null,
      child_run_id: childRunId ?? null,
      waits_for: kind === 'wait' ? json(storable({ ...input, key })) : null,
      wait_until: waitUntil ?? null,
      created_at: now,
    })
    .execute();
  await storePieces(trx, { orgId: run.orgId, runId: run.id, stepId: id }, [
    ...(kind === 'wait'
      ? []
      : [
          {
            direction: 'input' as const,
            kind: kind === 'model_call' ? ('message' as const) : ('tool_input' as const),
            subject: 'run_trace' as const,
            content: { ...input, key },
          },
        ]),
    ...pieces,
  ]);
  await machines.created(call, { table: 'run_steps', id, state });
  return {
    id,
    ...place,
    key,
    kind,
    state,
    name,
    operation: operation ?? null,
    childRunId: childRunId ?? null,
    input: { ...input, key },
    output: null,
    waitUntil: waitUntil ?? null,
    failedReason: null,
    createdAt: now,
    finishedAt: null,
  };
}

export interface StepEnd {
  readonly state: 'done' | 'failed';
  readonly output?: Readonly<Record<string, unknown>>;
  readonly pieces?: readonly NewPiece[];
  readonly failedReason?: string;
  readonly childRunId?: string | null;
  readonly possibleInjection?: boolean;
  readonly provider?: string;
  readonly tier?: string;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly costMicros?: number;
}

/** Stores the end of a step with all it brought. Answers false when another worker ended it before. */
export async function endStep(
  call: PortCall<Trx>,
  machines: MachinePort<Trx>,
  run: Pick<RunRow, 'id' | 'orgId'>,
  step: Step,
  end: StepEnd,
): Promise<Step | null> {
  const { trx, clock } = call;
  const held = await trx
    .selectFrom('run_steps')
    .select('state')
    .where('org_id', '=', run.orgId)
    .where('run_id', '=', run.id)
    .where('id', '=', step.id)
    .forUpdate()
    .executeTakeFirst();
  if (held?.state !== step.state) return null;
  const now = clock.now();
  await machines.transition(call, {
    table: 'run_steps',
    id: step.id,
    to: end.state,
    set: {
      finished_at: now,
      failed_reason: end.failedReason ?? null,
      child_run_id: end.childRunId ?? step.childRunId,
      possible_injection: end.possibleInjection ?? false,
      provider: end.provider ?? null,
      tier: end.tier ?? null,
      input_tokens: end.inputTokens ?? 0,
      output_tokens: end.outputTokens ?? 0,
      cost_micros: end.costMicros ?? 0,
      duration_ms: now.getTime() - step.createdAt.getTime(),
    },
  });
  await storePieces(trx, { orgId: run.orgId, runId: run.id, stepId: step.id }, [
    ...(end.output === undefined
      ? []
      : [
          {
            direction: 'output' as const,
            kind: step.kind === 'model_call' ? ('model_output' as const) : ('tool_output' as const),
            subject: outputSubject(step.operation),
            content: end.output,
          },
        ]),
    ...(end.pieces ?? []),
  ]);
  return {
    ...step,
    state: end.state,
    output: end.output ?? null,
    failedReason: end.failedReason ?? null,
    childRunId: end.childRunId ?? step.childRunId,
    finishedAt: now,
  };
}

/** The answer of the knowledge base is the platform's own material. Every other answer is of the trace. */
const outputSubject = (operation: string | null): ObservabilitySubject =>
  operation?.startsWith('knowledge.') === true ? 'shared_knowledge' : 'run_trace';

export type { SafetyProfile };
