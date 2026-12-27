/**
 * Runs that a run started: the hand-off, the one retry and the task for the person after a second failure.
 * Chapter 22 sections 1.4 and 1.8.
 */
import { type AgentTypeKey, agentType, agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Answer } from '@superseo/api-contract/primitives';
import type { Trx } from '@superseo/db';
import { fullReach } from './kit.ts';
import { queueRun, retryRun } from './runs.ts';
import type { EngineDeps, Session, ToolOutcome } from './session.ts';
import { renderResult } from './tools.ts';
import { type RunRow, readRun, readTrace, storePieces, type Trace } from './trace.ts';

const typeOf = (run: RunRow): AgentTypeKey | null =>
  agentTypeKeys.find((key) => key === run.agentType) ?? null;

/** How long a run waits for one that it started. An Operator may stand before a hand-off, and no turn waits for a person. */
const waitForChild = (type: AgentTypeKey | null): number =>
  (type === null ? 1_800 : agentType(type).budget.deadline_seconds) * 2_000;

interface ChildEnd {
  readonly run: RunRow;
  readonly result: Readonly<Record<string, unknown>> | null;
}
async function endOf(session: Session, runId: string): Promise<ChildEnd> {
  const trace = await session.job((call) => readTrace(call.trx, session.orgId, runId));
  if (trace === null) throw new Error(`The run ${runId} is gone`);
  return { run: trace.run, result: trace.pieces.findLast(({ kind }) => kind === 'result')?.content ?? null };
}

interface TellPerson {
  readonly as: 'supervisor' | 'orchestrator';
  readonly operation: 'task.create' | 'chat.thread_open';
  readonly input: Readonly<Record<string, unknown>>;
}

/**
 * The call that tells the person of a second failure: a task in the group `unblock`. A task belongs to a product.
 * For a run without one the Orchestrator opens a thread, as it does when the platform needs something from the
 * person, and a later failure of the same type joins it (22 section 2).
 */
export function couldNotFinish(
  run: Pick<RunRow, 'id' | 'productId' | 'agentType' | 'stateReason'>,
): TellPerson {
  const title = `Could not finish: ${typeName(run.agentType)}`;
  const why = run.stateReason ?? 'The run failed twice.';
  const record = { kind: 'run', id: run.id };
  if (run.productId === null) {
    return {
      as: 'orchestrator',
      operation: 'chat.thread_open',
      input: { title, subject: `could_not_finish.${run.agentType}`, anchor: record, body: why },
    };
  }
  return {
    as: 'supervisor',
    operation: 'task.create',
    input: { product_id: run.productId, kind: 'other', group: 'unblock', title, why, record },
  };
}
const typeName = (key: string): string =>
  agentTypeKeys.some((known) => known === key) ? agentType(key as AgentTypeKey).name : 'your own subagent';

/** Waits for a run that a tool call of the model started, and answers what the model reads of it. */
export async function handOff(
  deps: EngineDeps,
  session: Session,
  key: string,
  started: ToolOutcome,
): Promise<ToolOutcome> {
  let childId = started.childRunId;
  if (childId === null) return started;
  for (let attempt = 1; ; attempt += 1) {
    const waiting = await session.wait(
      `${key}:child:${attempt}`,
      { what: 'run', record: { kind: 'run', id: childId } },
      new Date(deps.clock.now().getTime() + waitForChild(await typeOfRun(session, childId))),
    );
    const { run, result } = await endOf(session, childId);
    if (waiting.timedOut) {
      const text = JSON.stringify({
        status: 'timed out',
        run_id: run.id,
        next: 'The run goes on. Its end comes back as an event of your next turn.',
      });
      return { ...started, text, childRunId: run.id };
    }
    if (session.run.sourceKind === 'replay') {
      // A replay starts nothing live. What failed then has the second try that it had then, and tells nobody.
      const second =
        run.state === 'failed' && attempt === 1 && run.sourceKind !== 'replay'
          ? await session.childBefore(`${key}:retry`)
          : null;
      if (second !== null) {
        childId = second;
        continue;
      }
    } else if (run.state === 'failed' && attempt === 1) {
      const again = await session.act(
        `${key}:retry`,
        { kind: 'handoff', name: 'run.retry', input: { run_id: run.id } },
        async (call) => {
          const { runId } = await retryRun(call, deps, {
            orgId: session.orgId,
            runId: run.id,
            byParent: true,
          });
          return { output: { run_id: runId, retry_of: run.id }, childRunId: runId };
        },
      );
      childId = again.childRunId ?? childId;
      continue;
    }
    if (run.state === 'failed' && session.run.sourceKind !== 'replay') {
      const { as, operation, input } = couldNotFinish(run);
      await session.callOperation(`${key}:unblock`, {
        operation,
        input,
        confirm: false,
        as: fullReach(as, session.runId),
      });
    }
    const type = typeOf(run);
    const readAt = (run.updatedAt ?? deps.clock.now()).toISOString();
    const { text, outside } = renderResult(
      {
        status: run.state,
        run_id: run.id,
        partial: run.partial,
        ...(run.stateReason === null ? {} : { reason: run.stateReason }),
        result: result?.value ?? null,
        ...(result?.recorded === undefined ? {} : { recorded: result.recorded }),
      },
      type === null ? { source: `run ${run.id}`, read_at: readAt } : null,
    );
    if (outside) session.sawOutside();
    return {
      answer: { status: 'ok', data: { run_id: run.id } } satisfies Answer<unknown>,
      text,
      outside,
      isError: run.state === 'failed',
      childRunId: run.id,
      stepSeq: started.stepSeq,
    };
  }
}

async function typeOfRun(session: Session, runId: string): Promise<AgentTypeKey | null> {
  const run = await session.job((call) => readRun(call.trx, session.orgId, runId));
  return run === null ? null : typeOf(run);
}

/** Marks a run whose second failure the person is told of. */
const tellMark = 'tell_person';

/** Whether this ended run is one that the person is still to be told of, or was told of. */
export const isToldOf = ({ pieces }: Pick<Trace, 'pieces'>): boolean =>
  pieces.some(({ content }) => content.once === tellMark);

/**
 * The end of a failed run that nobody waits for, such as a Sorter that a rule started, in the transaction that
 * ends it. It is tried again once. A second failure is marked and queued in the same transaction, so that no
 * worker that dies between the two loses it: `tellPerson` does the rest.
 */
export async function afterFailure(call: PortCall<Trx>, deps: EngineDeps, run: RunRow): Promise<void> {
  if (run.agentType !== 'custom' && agentType(run.agentType).level !== 'subagent') return;
  // A replay and a fork are a person's own experiments.
  if (run.sourceKind === 'replay' || run.sourceKind === 'fork' || run.triggerDetail.kind !== 'job') return;
  if (run.parentRunId !== null) {
    const parent = await call.trx
      .selectFrom('runs')
      .select(['state', 'waits_for'])
      .where('org_id', '=', run.orgId)
      .where('id', '=', run.parentRunId)
      .executeTakeFirst();
    const waitsFor = parent?.waits_for as { record?: { id?: string } | null } | null | undefined;
    if (parent?.state === 'waiting' && waitsFor?.record?.id === run.id) return;
  }
  if (run.sourceKind !== 'retry') {
    await retryRun(call, deps, { orgId: run.orgId, runId: run.id, byParent: true });
    return;
  }
  await storePieces(call.trx, { orgId: run.orgId, runId: run.id, stepId: null }, [
    { direction: 'input', kind: 'reference', subject: 'run_trace', content: { once: tellMark, value: true } },
  ]);
  await queueRun(call, run);
}

const tellAgainMs = 5 * 60_000;

/** The job `run.step` of a run that ended with its second failure. Done again it tells nothing twice. */
export async function tellPerson(deps: EngineDeps, run: RunRow): Promise<void> {
  const { as, operation, input } = couldNotFinish(run);
  const answer = await deps.routes.call({
    operation,
    input,
    caller: {
      kind: 'platform_agent',
      server: 'main',
      channel: null,
      orgId: run.orgId,
      agentType: as,
      runId: run.id,
      productId: run.productId,
      operations: new Set(fullReach(as, run.id).operations),
    },
    idempotencyKey: `run:${run.id}:unblock`,
  });
  if (answer.status !== 'refused') return;
  if (answer.refusal.reason === 'switch') {
    // A pause lies over the agents. The person is told once it is lifted.
    const at = new Date(deps.clock.now().getTime() + tellAgainMs);
    await deps.asJob({ orgId: run.orgId, jobKind: 'run.step' }, (call) => queueRun(call, run, at));
    return;
  }
  deps.hooks.alert({
    kind: 'failed_run',
    orgId: run.orgId,
    runId: run.id,
    agentId: run.agentId,
    detail: `It failed twice, and ${operation} was refused: ${answer.refusal.reason}`,
  });
}
