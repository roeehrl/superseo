/**
 * One worker's hold on one run: the primitives that every part of a run is made of. Each act of a run has a key.
 * An act whose end is in the trace is answered from there, so a run that is taken up again after a crash, a
 * wait or a pause goes on where it stood and does nothing twice. Chapter 21 section 15, chapter 22 section 1.8.
 */
import { createHash } from 'node:crypto';
import type { AgentTypeKey, SafetyProfile } from '@superseo/api-contract/manifest/agents';
import {
  type JudgeQuestionKey,
  type ModelTaskKey,
  modelTaskDefaults,
} from '@superseo/api-contract/manifest/model-tasks';
import {
  ModelError,
  type PersonAgentCaller,
  type PlatformAgentCaller,
  type PortCall,
} from '@superseo/api-contract/ports';
import type { Answer, Clock, IdSource } from '@superseo/api-contract/primitives';
import { isMainOperation, type MainOperationName } from '@superseo/api-contract/registry';
import { type Database, json, type Trx } from '@superseo/db';
import {
  CallCancelled,
  CallFailed,
  isNoModel,
  type Message,
  type ModelCall,
  type ModelLayer,
  type ModelResult,
  type OutputShape,
  type SystemBlock,
  type ToolDefinition,
} from '@superseo/llm';
import { z } from 'zod';
import type { OwnServerPort } from './own-type.ts';
import { type PausedBy, pausedBy } from './pauses.ts';
import type { RouteCaller } from './route-caller.ts';
import { queueRun, type RunDeps, type RunRequest, replayChild, wakeParent } from './runs.ts';
import { reachesOutward } from './safety.ts';
import { type Contracts, renderAnswer } from './tools.ts';
import {
  endStep,
  hasEnded,
  insertStep,
  type NewPiece,
  type Piece,
  type RunRow,
  type RunState,
  readRun,
  readTrace,
  type Step,
  type StepEnd,
  type StepStart,
  spentBy,
  storePieces,
  type WaitFor,
} from './trace.ts';

const minute = 60_000;
const day = 24 * 60 * minute;
/** How long a run waits for anything with no time of its own. Chapter 21 section 22. */
export const longestWaitMs = 7 * day;
/** A run that a pause holds is looked at again this often, in case nobody queued it when the pause was lifted. */
const heldAgainMs = 5 * minute;
/** An awaited event wakes the run. This look catches one that came while the wait was being stored. */
const lookAgainMs = 15 * minute;
/** How often a step whose call broke is tried before the run gives it up. */
const mostAttempts = 3;

export interface EngineAlert {
  readonly kind: 'failed_turns' | 'failed_run';
  readonly orgId: string;
  readonly runId: string;
  readonly agentId: string | null;
  readonly detail: string;
}

export interface EngineHooks {
  /** Two turns of one agent failed in a row, or the platform itself broke a run. */
  alert(alert: EngineAlert): void;
  /** After a step was stored, for whoever watches the run. */
  progress?(about: { readonly orgId: string; readonly runId: string }): void;
  /** The answer of a chat as it is written, for the page that shows the thread. */
  chatText?(
    about: { readonly orgId: string; readonly runId: string; readonly threadId: string },
    part: ChatPart,
  ): void;
}

/** `restart`: what was shown before it is void. `done`: the answer stands in the thread. */
export type ChatPart =
  { readonly type: 'text'; readonly text: string } | { readonly type: 'restart' } | { readonly type: 'done' };

export interface EngineDeps extends RunDeps {
  /** One transaction as a job of this organization. `asJob` of the API makes it. */
  asJob<Result>(
    job: { readonly orgId: string; readonly jobKind: string },
    work: (call: PortCall<Trx>) => Promise<Result>,
  ): Promise<Result>;
  /** For the rows of one person: a private chat is read and written as its owner's. */
  readonly database: Database;
  readonly model: Pick<ModelLayer, 'call' | 'judge' | 'embed'>;
  readonly routes: RouteCaller;
  readonly contracts: Contracts;
  readonly ownServer: OwnServerPort | null;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly hooks: EngineHooks;
}

/** Leaves the run's code. The definitions never catch it. */
export class Leave extends Error {
  readonly how: How;
  constructor(how: How) {
    super(how.kind);
    this.name = 'Leave';
    this.how = how;
  }
}
type How =
  /** Someone else ended it, or another worker has it. */
  | { readonly kind: 'gone' }
  | { readonly kind: 'waiting'; readonly until: Date }
  | { readonly kind: 'held'; readonly by: PausedBy }
  /** The run ends here, and not with its result. */
  | { readonly kind: 'end'; readonly state: 'failed' | 'stopped_budget'; readonly reason: string };

export const failRun = (reason: string): Leave => new Leave({ kind: 'end', state: 'failed', reason });

/** The same value gives the same words, whatever the order of its keys. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, held: unknown) =>
    typeof held === 'object' && held !== null && !Array.isArray(held)
      ? Object.fromEntries(Object.entries(held).sort(([a], [b]) => (a < b ? -1 : 1)))
      : held,
  );
export const fingerprint = (operation: string, input: unknown): string =>
  createHash('sha256')
    .update(`${operation} ${canonical(input)}`)
    .digest('hex')
    .slice(0, 24);

/** The end of a tool step, as it is stored. */
export interface ToolOutcome {
  readonly answer: Answer<unknown> | null;
  /** What the model reads. The fences in it are kept as they were. */
  readonly text: string;
  readonly outside: boolean;
  readonly isError: boolean;
  readonly childRunId: string | null;
  readonly stepSeq: number;
}

export interface CallAs {
  readonly type: AgentTypeKey;
  readonly runId: string;
  readonly operations: readonly string[];
  /** The platform's code asks, and not the agent: the step does not count against the agent's ceiling. */
  readonly byCode?: boolean;
}

export interface WaitOutcome {
  readonly timedOut: boolean;
  readonly found: Readonly<Record<string, unknown>>;
}

export interface AskModel {
  readonly key: string;
  readonly task: ModelTaskKey;
  readonly system: readonly SystemBlock[];
  readonly messages: readonly Message[];
  /** How many of the messages an earlier step stored already. */
  readonly storedMessages: number;
  readonly tools?: readonly ToolDefinition[];
  readonly output?: OutputShape;
  readonly effort?: ModelCall['effort'];
  readonly maxOutputTokens?: number;
  readonly mayShadow?: boolean;
  /** The job in the platform's own words, for a route that looks at it. Never text from outside. */
  readonly job?: string;
  readonly language?: string;
  /** Which try of the same brief this is. */
  readonly attempt?: number;
  /** Whose text the call judges. Empty: not known, which the trace says. */
  readonly notProviders?: readonly string[];
  readonly stream?: ModelCall['stream'];
  readonly byCode?: boolean;
  /** What happens with every model down: the run waits and tries again, or the caller deals with it. */
  readonly noModel?: 'wait' | 'throw';
}

const toolCallSchema = z.object({
  type: z.literal('tool_call'),
  id: z.string(),
  name: z.string(),
  input: z.unknown(),
});
export interface ModelSaid {
  readonly text: string;
  readonly output: unknown;
  readonly toolCalls: readonly z.infer<typeof toolCallSchema>[];
  /** The conversation to go on with. */
  readonly messages: readonly Message[];
}

const notInReplay = 'A replay reaches nothing outside, and the run before did not make this call.';

/** A call that failed or was cancelled may have cost something all the same. */
const costOf = (error: unknown): number =>
  error instanceof CallFailed || error instanceof CallCancelled ? error.costMicros : 0;

const heldSince = 'paused since ';

/** Marks a run that a pause holds. It keeps its state, and is looked at again in case nobody queues it. */
export async function holdRun(call: PortCall<Trx>, run: RunRow): Promise<void> {
  const now = call.clock.now();
  await queueRun(call, run, new Date(now.getTime() + heldAgainMs));
  if (run.state !== 'running' || run.stateReason?.startsWith(heldSince) === true) return;
  await call.trx
    .updateTable('runs')
    .set({ state_reason: `${heldSince}${now.toISOString()}` })
    .where('org_id', '=', run.orgId)
    .where('id', '=', run.id)
    .execute();
}

/** The time under a pause counts against no deadline, as other waiting does not. */
export async function releaseHold(call: PortCall<Trx>, run: RunRow): Promise<void> {
  if (run.stateReason?.startsWith(heldSince) !== true) return;
  const ms = call.clock.now().getTime() - new Date(run.stateReason.slice(heldSince.length)).getTime();
  await call.trx
    .updateTable('runs')
    .set({
      state_reason: null,
      waited_seconds: run.waitedSeconds + Math.round(ms / 1000),
      deadline_at: run.deadlineAt === null ? null : new Date(run.deadlineAt.getTime() + ms),
    })
    .where('org_id', '=', run.orgId)
    .where('id', '=', run.id)
    .execute();
}

export type Session = Awaited<ReturnType<typeof openSession>>;

export async function openSession(
  deps: EngineDeps,
  of: {
    readonly orgId: string;
    readonly runId: string;
    readonly request: RunRequest;
    /** What the ceiling of the run counts: `steps_are` of its type. */
    readonly stepsAre: 'steps' | 'actions';
    readonly signal?: AbortSignal;
  },
) {
  const { clock, machines, model, routes, hooks } = deps;
  const { orgId, runId, request, signal } = of;
  const job = <Result>(work: (call: PortCall<Trx>) => Promise<Result>) =>
    deps.asJob({ orgId, jobKind: 'run.step' }, work);

  const opened = await job((call) => readTrace(call.trx, orgId, runId));
  if (opened === null) throw new Error(`There is no run ${runId}`);
  let run: RunRow = opened.run;
  const pieces: Piece[] = [...opened.pieces];
  const byKey = new Map<string, Step[]>();
  const remember = (step: Step): Step => {
    const past = byKey.get(step.key) ?? [];
    byKey.set(step.key, [...past.filter(({ id }) => id !== step.id), step]);
    return step;
  };
  for (const step of opened.steps) remember(step);
  let nextSeq = Math.max(-1, ...opened.steps.map(({ seq }) => seq)) + 1;
  let readOutside =
    pieces.some(({ kind }) => kind === 'outside_text') ||
    opened.steps.some(({ output }) => output?.outside === true);
  const openedAt = clock.now();
  let sourceSteps: readonly Step[] | null = null;

  const last = (key: string): Step | undefined => byKey.get(key)?.at(-1);

  /** Inside a transaction that holds the run's lock: whether a new step may start now. */
  async function gate(call: PortCall<Trx>): Promise<{ now: RunRow } | { leave: Leave }> {
    const now = await readRun(call.trx, orgId, runId, true);
    if (now === null || hasEnded(now.state)) return { leave: new Leave({ kind: 'gone' }) };
    const paused = await pausedBy(call.trx, now, deps.agentsOn);
    if (paused !== null) {
      await holdRun(call, now);
      return { leave: new Leave({ kind: 'held', by: paused }) };
    }
    return { now };
  }

  /** Whether a step counts against the ceiling of the agent's type. */
  const counts = (start: StepStart, byCode: boolean): boolean =>
    !byCode &&
    start.kind !== 'wait' &&
    // A model call that ends in no action ends its part, so the ceiling of actions bounds the calls too.
    !(of.stepsAre === 'actions' && start.kind === 'model_call');

  /** Begins a step, or a new attempt on one that did not finish. Nothing new starts under a pause or past a limit. */
  async function begin(start: StepStart, byCode = false): Promise<Step> {
    const begun = await job(async (call) => {
      const open = await gate(call);
      if ('leave' in open) return open;
      const { now } = open;
      if (now.state !== 'running') return { leave: new Leave({ kind: 'gone' }) };
      if (now.deadlineAt !== null && clock.now() >= now.deadlineAt) {
        return { leave: failRun('It passed its deadline') };
      }
      const past = last(start.key);
      const held = await call.trx
        .selectFrom('run_steps')
        .select(['seq', 'attempt', 'state'])
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .orderBy('seq', 'desc')
        .orderBy('attempt', 'desc')
        .limit(1)
        .executeTakeFirst();
      // Another worker has gone further than this one knows.
      if (
        held !== undefined &&
        (held.seq >= nextSeq || (past?.seq === held.seq && past.attempt !== held.attempt))
      ) {
        return { leave: new Leave({ kind: 'gone' }) };
      }
      if (past?.state === 'running') {
        const broken = await endStep(call, machines, now, past, {
          state: 'failed',
          failedReason: 'The worker stopped before the step was finished',
        });
        if (broken === null) return { leave: new Leave({ kind: 'gone' }) };
      }
      const isNew = past === undefined;
      const isCounted = isNew && counts(start, byCode);
      if (isCounted && now.stepsUsed >= now.maxSteps) {
        return { leave: failRun(`It reached its ceiling of ${now.maxSteps} ${of.stepsAre}`) };
      }
      const place = isNew ? { seq: nextSeq, attempt: 1 } : { seq: past.seq, attempt: past.attempt + 1 };
      const step = await insertStep(call, machines, now, start, place);
      if (isCounted) {
        await call.trx
          .updateTable('runs')
          .set({ steps_used: now.stepsUsed + 1 })
          .where('org_id', '=', orgId)
          .where('id', '=', runId)
          .execute();
      }
      return { step, now };
    });
    if ('leave' in begun) throw begun.leave;
    run = begun.now;
    if (begun.step.seq === nextSeq) nextSeq += 1;
    return remember(begun.step);
  }

  /** Stores what a step brought. It is stored also when the run was stopped meanwhile: a running step finishes. */
  async function end(step: Step, brought: StepEnd, versions: readonly object[] = []): Promise<Step> {
    const ended = await job(async (call) => {
      const done = await endStep(call, machines, run, step, brought);
      if (done === null) return null;
      const spent = await spentBy(call.trx, orgId, runId);
      await call.trx
        .updateTable('runs')
        .set({ spent_micros: spent })
        .where('org_id', '=', orgId)
        .where('id', '=', runId)
        .execute();
      if (versions.length > 0) await noteKnowledge(call.trx, versions);
      return done;
    });
    if (ended === null) throw new Leave({ kind: 'gone' });
    if (ended.output?.outside === true) readOutside = true;
    hooks.progress?.({ orgId, runId });
    return remember(ended);
  }

  /** `runs.knowledge_item_versions`: which version of which item the run was given. */
  async function noteKnowledge(trx: Trx, versions: readonly object[]): Promise<void> {
    const row = await trx
      .selectFrom('runs')
      .select('knowledge_item_versions')
      .where('org_id', '=', orgId)
      .where('id', '=', runId)
      .executeTakeFirstOrThrow();
    const known = new Map(
      [...(row.knowledge_item_versions as object[]), ...versions].map((entry) => [
        JSON.stringify(entry),
        entry,
      ]),
    );
    await trx
      .updateTable('runs')
      .set({ knowledge_item_versions: json([...known.values()] as never) })
      .where('org_id', '=', orgId)
      .where('id', '=', runId)
      .execute();
  }

  /** Something that is worked out once in the life of a run and is the same for every worker after. */
  async function once<Value>(
    key: string,
    work: (call: PortCall<Trx>) => Promise<{ value: Value; pieces?: readonly NewPiece[] }>,
  ): Promise<Value> {
    const kept = pieces.find(({ content }) => content.once === key);
    if (kept !== undefined) return kept.content.value as Value;
    const made = await job(async (call) => {
      const { value, pieces: more = [] } = await work(call);
      const all: NewPiece[] = [
        ...more,
        { direction: 'input', kind: 'reference', subject: 'run_trace', content: { once: key, value } },
      ];
      await storePieces(call.trx, { orgId, runId, stepId: null }, all);
      return { value, all };
    });
    pieces.push(...made.all.map((piece) => ({ layer: null, subject: null, ...piece })));
    if (made.all.some(({ kind }) => kind === 'outside_text')) readOutside = true;
    return JSON.parse(JSON.stringify(made.value ?? null)) as Value;
  }

  // ------------------------------------------------------------------------------------------------ waits

  /** Whether what is waited for has come, read from the records themselves. */
  async function arrived(trx: Trx, wait: WaitFor): Promise<Readonly<Record<string, unknown>> | null> {
    switch (wait.what) {
      case 'run': {
        // The lock lets the end of the other run and the beginning of this wait pass one after the other.
        const row = await trx
          .selectFrom('runs')
          .select(['state', 'state_reason'])
          .where('org_id', '=', orgId)
          .where('id', '=', wait.record.id)
          .forShare()
          .executeTakeFirst();
        if (row === undefined) return { state: 'failed', reason: 'The run is gone' };
        return hasEnded(row.state) ? { state: row.state, reason: row.state_reason } : null;
      }
      case 'approval': {
        const row = await trx
          .selectFrom('approvals')
          .select(['state', 'decision_note'])
          .where('org_id', '=', orgId)
          .where('id', '=', wait.record.id)
          .forShare()
          .executeTakeFirst();
        if (row === undefined) return { state: 'cancelled', note: null };
        return row.state === 'pending' ? null : { state: row.state, note: row.decision_note };
      }
      case 'event': {
        const row = await trx
          .selectFrom('events')
          .select(['number', 'name', 'state_after', 'params'])
          .where('org_id', '=', orgId)
          .where((eb) =>
            eb.or(
              [wait.record, ...(wait.also ?? [])].map(({ kind, id }) =>
                eb.and([eb('record_kind', '=', kind), eb('record_id', '=', id)]),
              ),
            ),
          )
          .where('name', 'in', [...wait.events])
          .where('number', '>', wait.after)
          .orderBy('number')
          .limit(1)
          .executeTakeFirst();
        return row === undefined
          ? null
          : { event: row.name, number: Number(row.number), state: row.state_after, params: row.params };
      }
      case 'no_model':
        return null;
    }
  }

  const nextLook = (wait: WaitFor, until: Date): Date => {
    const look = new Date(clock.now().getTime() + lookAgainMs);
    return wait.what === 'event' && look < until ? look : until;
  };

  /**
   * Waits without holding a process: the step and the time are stored, and the job ends. The awaited record
   * queues the next job. When the time passes the run goes on with "timed out". Waited time counts against no
   * deadline.
   */
  async function wait(
    key: string,
    wait: WaitFor,
    until: Date,
    reason: string | null = null,
  ): Promise<WaitOutcome> {
    const stored = last(key);
    if (stored?.state === 'done') {
      return {
        timedOut: stored.output?.timed_out === true,
        found: (stored.output?.found ?? {}) as WaitOutcome['found'],
      };
    }
    if (stored === undefined) {
      const left = await job(async (call) => {
        const open = await gate(call);
        if ('leave' in open) return open.leave;
        const { now } = open;
        const start: StepStart = { key, kind: 'wait', name: wait.what, input: { ...wait }, waitUntil: until };
        await insertStep(call, machines, now, start, { seq: nextSeq, attempt: 1 });
        await machines.transition(call, {
          table: 'runs',
          id: runId,
          to: 'waiting',
          set: { wait_until: until, waits_for: { ...wait, key }, state_reason: reason },
        });
        const found = await arrived(call.trx, wait);
        await queueRun(call, now, found === null ? nextLook(wait, until) : clock.now());
        return new Leave({ kind: 'waiting', until });
      });
      hooks.progress?.({ orgId, runId });
      throw left;
    }
    const gone = await job(async (call) => {
      const open = await gate(call);
      if ('leave' in open) return open;
      const { now } = open;
      const at = clock.now();
      const ends = stored.waitUntil ?? until;
      const found = await arrived(call.trx, wait);
      if (found === null && at < ends) {
        await queueRun(call, now, nextLook(wait, ends));
        return { leave: new Leave({ kind: 'waiting', until: ends }) };
      }
      const waitedMs = at.getTime() - stored.createdAt.getTime();
      const outcome = { timed_out: found === null, found: found ?? {} };
      const step = await endStep(call, machines, now, stored, { state: 'done', output: outcome });
      if (step === null) return { leave: new Leave({ kind: 'gone' }) };
      if (now.state === 'waiting') {
        const { row } = await machines.transition(call, {
          table: 'runs',
          id: runId,
          to: 'running',
          set: {
            wait_until: null,
            waits_for: null,
            state_reason: null,
            waited_seconds: now.waitedSeconds + Math.round(waitedMs / 1000),
            deadline_at: now.deadlineAt === null ? null : new Date(now.deadlineAt.getTime() + waitedMs),
          },
        });
        run = { ...now, state: 'running', deadlineAt: row.deadline_at as Date | null };
      }
      return { step, outcome };
    });
    if ('leave' in gone) throw gone.leave;
    remember(gone.step);
    return { timedOut: gone.outcome.timed_out, found: gone.outcome.found };
  }

  /**
   * The wait for one item of an agent that goes on with its other work. The step says what waits. The end of it
   * comes back to the agent as an event of its next turn.
   */
  async function noteWait(key: string, wait: WaitFor, until: Date): Promise<void> {
    if (last(key) !== undefined) return;
    const step = await job(async (call) => {
      const now = await readRun(call.trx, orgId, runId, true);
      if (now === null || hasEnded(now.state)) return null;
      const start: StepStart = { key, kind: 'wait', name: wait.what, input: { ...wait }, waitUntil: until };
      return insertStep(call, machines, now, start, { seq: nextSeq, attempt: 1 });
    });
    if (step === null) throw new Leave({ kind: 'gone' });
    nextSeq += 1;
    remember(step);
  }

  // ------------------------------------------------------------------------------------------------ tools

  async function stepsBefore(): Promise<readonly Step[]> {
    const { sourceRunId } = run;
    if (sourceRunId === null) return [];
    sourceSteps ??= (await job((call) => readTrace(call.trx, orgId, sourceRunId)))?.steps ?? [];
    return sourceSteps;
  }

  /** The run that the same hand-off of the run before started. */
  const childBefore = async (key: string): Promise<string | null> =>
    (await stepsBefore()).findLast((step) => step.key === key && step.childRunId !== null)?.childRunId ??
    null;

  /**
   * The subagent of a hand-off that a replay changed. A worker that died after it was made finds it by its
   * parent, so there is only one.
   */
  async function changedChild(key: string, input: Readonly<Record<string, unknown>>): Promise<string | null> {
    const first = await childBefore(key);
    if (first === null) return null;
    const made = await newChild(runId);
    if (made !== null) return made;
    const started = await job((call) =>
      replayChild(call, deps, { orgId, runId: first, parentRunId: runId, input }),
    );
    return started.runId;
  }

  /** What the run before answered to the same call. A replay reaches outward in no other way. */
  async function storedAnswer(name: string, input: unknown): Promise<Step | null> {
    const wanted = fingerprint(name, input);
    return (
      (await stepsBefore()).findLast(
        (step) =>
          (step.operation ?? step.name) === name &&
          step.state === 'done' &&
          fingerprint(name, step.input.input) === wanted,
      ) ?? null
    );
  }

  const outcomeOf = (step: Step): ToolOutcome => {
    const { answer = null, text = '', outside, is_error } = step.output ?? {};
    return {
      answer: answer as Answer<unknown> | null,
      text: String(text),
      outside: outside === true,
      isError: is_error === true,
      childRunId: step.childRunId,
      stepSeq: step.seq,
    };
  };

  const callerOf = (as: CallAs): PlatformAgentCaller => ({
    kind: 'platform_agent',
    server: 'main',
    channel: null,
    orgId,
    agentType: as.type,
    runId: as.runId,
    productId: as.type === 'orchestrator' ? null : run.productId,
    operations: new Set(as.operations),
  });

  /** The run that `run.start` made: the one under this run that no step names yet. */
  async function newChild(parentRunId: string): Promise<string | null> {
    const known = [...byKey.values()]
      .flat()
      .flatMap(({ childRunId }) => (childRunId === null ? [] : [childRunId]));
    const row = await job((call) => {
      let query = call.trx
        .selectFrom('runs')
        .select('id')
        .where('org_id', '=', orgId)
        .where('parent_run_id', '=', parentRunId);
      if (known.length > 0) query = query.where('id', 'not in', known);
      return query.orderBy('created_at', 'desc').orderBy('id').limit(1).executeTakeFirst();
    });
    return row?.id ?? null;
  }

  const refusedHere = (reason: 'scope' | 'never', text: string): Answer<unknown> => ({
    status: 'refused',
    refusal: { reason, next: { text } },
  });

  /** One call of an operation, as a step. A refusal is an outcome. A fault of the platform is tried again. */
  async function callOperation(
    key: string,
    asked: {
      readonly operation: string;
      readonly input: Readonly<Record<string, unknown>>;
      readonly confirm: boolean;
      readonly as: CallAs;
      /** An answer that is given without the call: the run may not make it. */
      readonly refused?: string;
    },
  ): Promise<ToolOutcome> {
    const { operation, confirm, as, refused } = asked;
    const { changed } = request;
    const input = changed?.key === key && changed.input !== undefined ? changed.input : asked.input;
    const start: StepStart = {
      key,
      kind: operation === 'run.start' ? 'handoff' : 'tool_call',
      name: operation,
      ...(isMainOperation(operation) ? { operation } : {}),
      input: { input, confirm, ...(as.runId === runId ? {} : { as: as.type }) },
    };
    for (;;) {
      const past = last(key);
      if (past?.state === 'done') return outcomeOf(past);
      const step = await begin(start, as.byCode);
      const kept =
        run.sourceKind === 'replay' && (reachesOutward(operation) || operation === 'run.start')
          ? await storedAnswer(operation, input)
          : null;
      let answer: Answer<unknown>;
      let childRunId: string | null = null;
      try {
        const isChanged = changed?.key === key && changed.input !== undefined;
        const other =
          refused === undefined && run.sourceKind === 'replay' && operation === 'run.start' && isChanged
            ? await changedChild(key, input)
            : null;
        if (refused !== undefined) answer = refusedHere('scope', refused);
        else if (other !== null) {
          answer = { status: 'ok', data: { run_id: other } };
          childRunId = other;
        } else if (run.sourceKind === 'replay' && (reachesOutward(operation) || operation === 'run.start')) {
          answer =
            kept === null ? refusedHere('never', notInReplay) : (kept.output?.answer as Answer<unknown>);
          childRunId = kept?.childRunId ?? null;
        } else {
          answer = await routes.call({
            operation,
            input,
            caller: callerOf(as),
            confirm,
            // The step's number and not the attempt's: a step that is tried again changes things once.
            idempotencyKey: `run:${runId}:${step.seq}`,
          });
          if (operation === 'run.start' && answer.status === 'ok') {
            const named = z.looseObject({ run_id: z.uuid() }).safeParse(answer.data);
            childRunId = named.success ? named.data.run_id : await newChild(as.runId);
          }
        }
      } catch (error) {
        await end(step, { state: 'failed', failedReason: (error as Error).message });
        if (step.attempt >= mostAttempts) throw failRun(`${operation} broke ${mostAttempts} times`);
        await clock.wait(1_000 * step.attempt, signal);
        continue;
      }
      const { text, outside, signs } = renderAnswer(answer);
      const done = await end(
        step,
        {
          state: 'done',
          output: { answer, text, outside, signs, is_error: answer.status === 'refused' },
          childRunId,
          possibleInjection: signs.length > 0,
        },
        operation.startsWith('knowledge.') ? versionsIn(answer) : [],
      );
      return outcomeOf(done);
    }
  }

  /** One call of a Companion tool as the thread owner's `PersonAgentCaller`, recorded in `run_steps`. */
  async function callAsPersonAgent(
    key: string,
    asked: {
      readonly tool: string;
      readonly operation: string;
      readonly input: Readonly<Record<string, unknown>>;
      readonly confirm: boolean;
      readonly caller: PersonAgentCaller;
    },
  ): Promise<ToolOutcome> {
    const { tool, operation, input, confirm, caller } = asked;
    const start: StepStart = {
      key,
      kind: 'tool_call',
      name: operation,
      ...(isMainOperation(operation) ? { operation } : {}),
      input: { input, confirm, tool },
    };
    for (;;) {
      const past = last(key);
      if (past?.state === 'done') return outcomeOf(past);
      const step = await begin(start);
      let answer: Answer<unknown>;
      try {
        answer = await routes.call({
          operation,
          input,
          caller,
          confirm,
          idempotencyKey: `run:${runId}:${step.seq}`,
        });
      } catch (error) {
        await end(step, { state: 'failed', failedReason: (error as Error).message });
        if (step.attempt >= mostAttempts) throw failRun(`${operation} broke ${mostAttempts} times`);
        await clock.wait(1_000 * step.attempt, signal);
        continue;
      }
      const { text, outside, signs } = renderAnswer(answer);
      const done = await end(
        step,
        {
          state: 'done',
          output: { answer, text, outside, signs, is_error: answer.status === 'refused' },
          possibleInjection: signs.length > 0,
        },
        operation.startsWith('knowledge.') ? versionsIn(answer) : [],
      );
      return outcomeOf(done);
    }
  }

  /** A step of the platform's own that is no route call, such as a read of the organization's own MCP server. */
  async function callOther(
    key: string,
    name: string,
    input: Readonly<Record<string, unknown>>,
    work: () => Promise<{ text: string; outside: boolean; signs: readonly string[]; isError: boolean }>,
  ): Promise<ToolOutcome> {
    const past = last(key);
    if (past?.state === 'done') return outcomeOf(past);
    const step = await begin({ key, kind: 'tool_call', name, input: { input } });
    const brought = run.sourceKind === 'replay' ? await fromTheRunBefore(name, input) : await work();
    const { text, outside, signs, isError } = brought;
    const done = await end(step, {
      state: 'done',
      output: { answer: null, text, outside, signs, is_error: isError },
      possibleInjection: signs.length > 0,
    });
    return outcomeOf(done);
  }

  /** For a replay: what the run before was answered. Its text was fenced then, and stays as it was. */
  async function fromTheRunBefore(name: string, input: Readonly<Record<string, unknown>>) {
    const kept = await storedAnswer(name, input);
    if (kept === null) return { text: notInReplay, outside: false, signs: [], isError: true };
    const { text, outside, is_error, signs } = kept.output ?? {};
    return {
      text: String(text ?? ''),
      outside: outside === true,
      signs: z.array(z.string()).catch([]).parse(signs),
      isError: is_error === true,
    };
  }

  /** A step whose whole work is one change in the database, stored together with the step's end. */
  async function act(
    key: string,
    start: {
      readonly kind: 'handoff' | 'tool_call';
      readonly name: string;
      readonly input: Readonly<Record<string, unknown>>;
    },
    work: (
      call: PortCall<Trx>,
    ) => Promise<{ readonly output: Readonly<Record<string, unknown>>; readonly childRunId?: string }>,
  ): Promise<Step> {
    const past = last(key);
    if (past?.state === 'done') return past;
    // The platform's own work beside the agent, such as the second try of a subagent.
    const step = await begin({ key, ...start }, true);
    const done = await job(async (call) => {
      const { output, childRunId = null } = await work(call);
      return endStep(call, machines, run, step, { state: 'done', output, childRunId });
    });
    if (done === null) throw new Leave({ kind: 'gone' });
    return remember(done);
  }

  // ------------------------------------------------------------------------------------------------ models

  /** The run waits as "no model" and tries again every 5 minutes, for 6 hours at most (22 section 16.6). */
  async function waitForModel(key: string): Promise<void> {
    const past = byKey.get(key) ?? [];
    const first = past[0]?.createdAt ?? clock.now();
    const { no_model_retry_minutes: every, no_model_give_up_hours: hours } = modelTaskDefaults;
    const waitKey = `${key}:no_model:${past.length}`;
    const isNew = last(waitKey) === undefined;
    if (isNew && clock.now().getTime() - first.getTime() >= hours * 60 * minute) {
      throw failRun(`No model answered for ${hours} hours`);
    }
    await wait(
      waitKey,
      { what: 'no_model', record: null },
      new Date(clock.now().getTime() + every * minute),
      'no model',
    );
  }

  /** The tries of a step that failed before one answered, from the ledger: a retry or another pair. */
  const triesBefore = (stepId: string, answeredBy: string) =>
    job((call) =>
      call.trx
        .selectFrom('model_calls')
        .select(['provider', 'model', 'outcome', 'attempt'])
        .where('org_id', '=', orgId)
        .where('run_id', '=', runId)
        .where('run_step_id', '=', stepId)
        .where('id', '!=', answeredBy)
        .where('is_shadow', '=', false)
        .where('outcome', '!=', 'ok')
        .orderBy('created_at')
        .execute(),
    );

  /** What the trace keeps of a model that answered: who it was, by which route, after which failures, at what cost. */
  async function answeredBy(
    step: Step,
    by: Pick<
      ModelResult,
      'provider' | 'model' | 'tier' | 'route' | 'changedFrom' | 'usage' | 'costMicros' | 'callId'
    >,
    notProviders?: readonly string[],
  ) {
    const { provider, model: name, tier, route, changedFrom, usage, costMicros, callId } = by;
    const failedTries = await triesBefore(step.id, callId);
    const before = failedTries.findLast((tried) => tried.provider !== provider || tried.model !== name);
    const piece: NewPiece = {
      direction: 'output',
      kind: 'model_output',
      subject: 'model_routes',
      layer: null,
      content: {
        route,
        provider,
        model: name,
        changed_from: changedFrom,
        failed_tries: failedTries,
        // An empty list says that nobody knew which provider wrote the text.
        ...(notProviders === undefined ? {} : { not_providers: notProviders }),
      },
    };
    const stored = {
      pieces: [piece],
      provider,
      tier,
      inputTokens: usage.input + usage.cacheRead + usage.cacheWrite,
      outputTokens: usage.output + usage.reasoning,
      costMicros,
    };
    return { failedTries, before, stored };
  }

  async function askModel(asked: AskModel): Promise<ModelSaid> {
    const { key, task, system, messages, storedMessages, tools = [], output, noModel = 'wait' } = asked;
    const { changed } = request;
    const note = changed?.key === key ? changed.note : undefined;
    const sent: readonly Message[] =
      note === undefined ? messages : [...messages, { role: 'user', parts: [{ type: 'text', text: note }] }];
    const start: StepStart = {
      key,
      kind: 'model_call',
      name: task,
      task,
      input: { task, tools: tools.map(({ name }) => name), messages: sent.slice(storedMessages) },
    };
    for (;;) {
      const past = last(key);
      if (past?.state === 'done') return saidIn(past, sent);
      // The attempt before found no model: its wait is stored, or is stored now.
      if (past?.state === 'failed' && past.failedReason?.startsWith('no model') === true)
        await waitForModel(key);
      const step = await begin(start, asked.byCode);
      try {
        const result = await model.call({
          task,
          orgId,
          productId: run.productId,
          campaignId: request.campaign_id,
          agentType: run.agentType,
          runId,
          stepId: step.id,
          system,
          messages: sent,
          ...(tools.length === 0 ? {} : { tools }),
          ...(output === undefined ? {} : { output }),
          ...(asked.effort === undefined ? {} : { effort: asked.effort }),
          ...(asked.maxOutputTokens === undefined ? {} : { maxOutputTokens: asked.maxOutputTokens }),
          ...(run.deadlineAt === null ? {} : { deadlineAt: run.deadlineAt }),
          ...(signal === undefined ? {} : { signal }),
          ...(asked.job === undefined ? {} : { job: asked.job }),
          ...(asked.language === undefined ? {} : { language: asked.language }),
          ...(asked.attempt === undefined ? {} : { attempt: asked.attempt }),
          ...(asked.notProviders === undefined ? {} : { notProviders: asked.notProviders }),
          ...(asked.stream === undefined ? {} : { stream: asked.stream }),
          mayShadow: asked.mayShadow === true,
        });
        const { failedTries, before, stored } = await answeredBy(step, result, asked.notProviders);
        const done = await end(step, {
          state: 'done',
          output: {
            parts: result.parts,
            text: result.text,
            output: result.output ?? null,
            stop: result.stop,
            // The trace says that another pair took over, and which provider it was before.
            changed_from: result.changedFrom?.provider ?? before?.provider ?? null,
            tries: failedTries.length + 1,
            // Cut to fit: the next call goes on from the shorter one.
            ...(result.trimmed ? { history: result.history } : {}),
          },
          ...stored,
        });
        return saidIn(done, sent);
      } catch (error) {
        if (error instanceof Leave) throw error;
        const costMicros = costOf(error);
        const failed = (failedReason: string) => end(step, { state: 'failed', failedReason, costMicros });
        const message = (error as Error).message;
        if (error instanceof ModelError && error.kind === 'budget') {
          await failed(`budget: ${message}`);
          throw new Leave({ kind: 'end', state: 'stopped_budget', reason: message });
        }
        const late = run.deadlineAt !== null && clock.now() >= run.deadlineAt;
        if (isNoModel(error) && !late) {
          await failed(`no model: ${message}`);
          if (noModel === 'throw') throw error;
          continue;
        }
        await failed(message);
        if (late) throw failRun('It passed its deadline');
        if (error instanceof ModelError) throw failRun(`${task}: ${message}`);
        // The worker is going down, or the platform broke. The job comes back and goes on from here.
        if (error instanceof CallCancelled || step.attempt < mostAttempts) throw error;
        throw failRun(`${task} broke ${mostAttempts} times: ${message}`);
      }
    }
  }

  async function judge(
    key: string,
    question: JudgeQuestionKey,
    material: string,
    { noModel = 'wait', byCode = false }: { noModel?: 'wait' | 'throw'; byCode?: boolean } = {},
  ): Promise<{ choice: string | null; reason: string }> {
    for (;;) {
      const past = last(key);
      if (past?.state === 'done') return past.output as { choice: string | null; reason: string };
      if (
        past?.state === 'failed' &&
        past.failedReason?.startsWith('no model') === true &&
        noModel === 'wait'
      ) {
        await waitForModel(key);
      }
      const step = await begin(
        {
          key,
          kind: 'model_call',
          name: 'decide.judge',
          task: 'decide.judge',
          input: { question, material },
        },
        byCode,
      );
      try {
        const judged = await model.judge(question, {
          orgId,
          productId: run.productId,
          campaignId: request.campaign_id,
          agentType: run.agentType,
          runId,
          stepId: step.id,
          ...(run.deadlineAt === null ? {} : { deadlineAt: run.deadlineAt }),
          ...(signal === undefined ? {} : { signal }),
          material,
        });
        const { choice, chosen, reason, confidence } = judged;
        const { failedTries, before, stored } = await answeredBy(step, judged);
        await end(step, {
          state: 'done',
          output: {
            choice,
            chosen,
            reason,
            confidence,
            changed_from: judged.changedFrom?.provider ?? before?.provider ?? null,
            tries: failedTries.length + 1,
          },
          ...stored,
        });
        return { choice, reason };
      } catch (error) {
        if (error instanceof Leave) throw error;
        const message = (error as Error).message;
        const costMicros = costOf(error);
        if (error instanceof ModelError && error.kind === 'budget') {
          await end(step, { state: 'failed', failedReason: `budget: ${message}`, costMicros });
          throw new Leave({ kind: 'end', state: 'stopped_budget', reason: message });
        }
        const late = run.deadlineAt !== null && clock.now() >= run.deadlineAt;
        const isDown = isNoModel(error) && !late;
        await end(step, {
          state: 'failed',
          failedReason: isDown ? `no model: ${message}` : message,
          costMicros,
        });
        if (late) throw failRun('It passed its deadline');
        if (isDown && noModel === 'wait') continue;
        if (isDown || error instanceof CallCancelled || !(error instanceof ModelError)) {
          if (!isDown && !(error instanceof CallCancelled) && step.attempt >= mostAttempts) {
            throw failRun(`decide.judge broke ${mostAttempts} times: ${message}`);
          }
          throw error;
        }
        throw failRun(`decide.judge: ${message}`);
      }
    }
  }

  /** Ends the run, tells whoever waits for it, and stores what it returned. */
  async function finish(
    state: Exclude<RunState, 'queued' | 'running' | 'waiting' | 'stopped'>,
    brought: {
      readonly result?: Readonly<Record<string, unknown>>;
      readonly reason?: string;
      readonly partial?: boolean;
    },
    also?: (call: PortCall<Trx>, run: RunRow) => Promise<void>,
  ): Promise<RunState> {
    const landed = await job(async (call) => {
      const now = await readRun(call.trx, orgId, runId, true);
      if (now === null) return 'stopped' as const;
      if (hasEnded(now.state)) return now.state;
      if (now.state !== 'running') throw new Error(`A run that is ${now.state} cannot end as ${state}`);
      const { result, reason, partial = false } = brought;
      if (result !== undefined) {
        await storePieces(call.trx, { orgId, runId, stepId: null }, [
          { direction: 'output', kind: 'result', content: { ...result, partial } },
        ]);
      }
      await machines.transition(call, {
        table: 'runs',
        id: runId,
        to: state,
        set: {
          finished_at: clock.now(),
          state_reason: reason ?? null,
          partial,
          spent_micros: await spentBy(call.trx, orgId, runId),
        },
      });
      await wakeParent(call, orgId, runId);
      await also?.(call, now);
      return state;
    });
    hooks.progress?.({ orgId, runId });
    return landed;
  }

  return {
    orgId,
    runId,
    request,
    openedAt,
    pieces: pieces as readonly Piece[],
    get run() {
      return run;
    },
    get readOutside() {
      return readOutside;
    },
    /** Something from outside came in by a way that is no answer of a route. */
    sawOutside() {
      readOutside = true;
    },
    job,
    step: last,
    steps: (): readonly Step[] =>
      [...byKey.values()].flat().sort((a, b) => a.seq - b.seq || a.attempt - b.attempt),
    once,
    wait,
    noteWait,
    callOperation,
    callAsPersonAgent,
    childBefore,
    callOther,
    act,
    askModel,
    judge,
    finish,
  };
}

function saidIn(step: Step, sent: readonly Message[]): ModelSaid {
  const { parts = [], text = '', output, history } = step.output ?? {};
  const assistant = { role: 'assistant', parts } as Message;
  return {
    text: String(text),
    output: output ?? undefined,
    toolCalls: (parts as unknown[]).flatMap((part) => {
      const call = toolCallSchema.safeParse(part);
      return call.success ? [call.data] : [];
    }),
    messages: (history as readonly Message[] | undefined) ?? [...sent, assistant],
  };
}

const itemSchema = z.looseObject({ id: z.uuid(), version: z.int().positive() });
/** The items in an answer of the knowledge base: `data.items`, or one item as `data`. */
function versionsIn(answer: Answer<unknown>): object[] {
  if (answer.status !== 'ok') return [];
  const data = z.looseObject({ items: z.array(z.unknown()).optional() }).safeParse(answer.data);
  const items = data.success ? (data.data.items ?? [answer.data]) : [];
  return items.flatMap((item) => {
    const found = itemSchema.safeParse(item);
    return found.success ? [{ item_id: found.data.id, version: found.data.version }] : [];
  });
}

export type { MainOperationName, SafetyProfile };
