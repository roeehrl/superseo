/**
 * The turns of the Orchestrator and of the supervisors, and what an event starts. Chapter 22 section 1.2.
 *
 * An event reaches the agents in two steps. `takeEvents` is a consumer of the dispatcher: it only queues the job
 * `run.trigger` for an event that means something here. `trigger` is that job. Doing it twice changes nothing.
 */
import {
  type AgentTypeKey,
  agentType,
  agentTypeKeys,
  runLimits,
} from '@superseo/api-contract/manifest/agents';
import { jobKindSchema } from '@superseo/api-contract/manifest/jobs';
import { RefusedError } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import { type Answer, formatTraceparent, parseTraceparent } from '@superseo/api-contract/primitives';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { converse, promptFor, recordResults, shapesOf, type Working } from './conversation.ts';
import type { RunAbout, RunKit, Turn, TurnDefinition, TurnEvent } from './define.ts';
import { type DoneCalls, fullReach, kitFor } from './kit.ts';
import { pausedBy } from './pauses.ts';
import { queueRun, type Started, startRun } from './runs.ts';
import type { EngineDeps } from './session.ts';
import { endStep, type RunRow, readRun, readTrace } from './trace.ts';

/** How many events one turn reads at most. The rest is the next turn's. */
const eventsPerTurn = 200;
const alertAfterFailed = 2;
const activeStates = ['queued', 'running', 'waiting'];

export interface EventRowLike {
  readonly number: number;
  readonly name: string;
  readonly record_kind: string;
  readonly record_id: string;
  readonly product_id: string | null;
}

const listensTo = (deps: Pick<EngineDeps, 'catalog'>, name: string): AgentTypeKey[] =>
  deps.catalog.all.filter(({ turn }) => turn !== undefined && name in turn.rules).map(({ key }) => key);
const startsOn = (deps: Pick<EngineDeps, 'catalog'>, name: string) =>
  deps.catalog.all.flatMap(({ key, startsOn: starts = [] }) =>
    starts.filter(({ event }) => event === name).map((start) => ({ key, start })),
  );

const triggerJob = (orgId: string, number: number) => ({
  kind: jobKindSchema.parse('run.trigger'),
  payload: { org_id: orgId, event_number: number },
});

/** For the dispatcher, in its transaction: queues `run.trigger` for each event that starts or wakes something. */
export async function takeEvents(
  call: PortCall<Trx>,
  deps: Pick<EngineDeps, 'catalog'>,
  orgId: string,
  events: readonly EventRowLike[],
): Promise<number> {
  const waited = await waitedFor(call.trx, orgId);
  const wanted = events.filter(
    (event) =>
      listensTo(deps, event.name).length > 0 ||
      startsOn(deps, event.name).length > 0 ||
      waited.has(`${event.record_kind}:${event.record_id}`),
  );
  for (const { number } of wanted) {
    await call.enqueue({ ...triggerJob(orgId, number), key: `run.trigger:${orgId}:${number}` });
  }
  return wanted.length;
}

interface StoredWait {
  readonly record?: { readonly kind: string; readonly id: string } | null;
  readonly also?: readonly { readonly kind: string; readonly id: string }[];
}
const recordsOf = (waits_for: unknown) => {
  const { record, also = [] } = (waits_for ?? {}) as StoredWait;
  return record == null ? [] : [record, ...also];
};

/** The records that a run or one of its items waits for now. */
async function waitedFor(trx: Trx, orgId: string): Promise<Set<string>> {
  const rows = await trx
    .selectFrom('run_steps')
    .select('waits_for')
    .where('org_id', '=', orgId)
    .where('state', '=', 'waiting')
    .execute();
  return new Set(
    rows.flatMap(({ waits_for }) => recordsOf(waits_for).map(({ kind, id }) => `${kind}:${id}`)),
  );
}

/**
 * A turn acts on what a subagent brought back. The end of a turn is nobody's result, and one that woke the next turn
 * would do so for ever.
 */
const isNoTurn = sql<boolean>`not exists (select from runs as run where run.org_id = events.org_id
  and run.id = events.record_id and run.agent_type in ('orchestrator', 'supervisor'))`;

async function readEvent(trx: Trx, orgId: string, number: number): Promise<TurnEvent | null> {
  return (
    (await readEvents(trx, orgId, { after: number - 1, most: 1 })).find((event) => event.number === number) ??
    null
  );
}

async function readEvents(
  trx: Trx,
  orgId: string,
  /** With `names` it is what a turn reads. */
  of: { after: number; most: number; names?: readonly string[]; productId?: string | null },
): Promise<TurnEvent[]> {
  let query = trx
    .selectFrom('events')
    .select([
      'number',
      'name',
      'record_kind',
      'record_id',
      'product_id',
      'state_before',
      'state_after',
      'params',
      'run_id',
      'at',
    ])
    .where('org_id', '=', orgId)
    .where('number', '>', of.after);
  if (of.names !== undefined) {
    query = query.where('name', 'in', [...of.names]).where(isNoTurn);
  }
  if (of.productId != null) query = query.where('product_id', '=', of.productId);
  const rows = await query.orderBy('number').limit(of.most).execute();
  return rows.map((row) => ({
    number: Number(row.number),
    name: row.name,
    record: { kind: row.record_kind, id: row.record_id },
    product_id: row.product_id,
    state_before: row.state_before,
    state_after: row.state_after,
    params: row.params as Readonly<Record<string, unknown>>,
    run_id: row.run_id,
    at: row.at.toISOString(),
  }));
}

/** The job `run.trigger`: wakes what waits for the event, starts what a rule gives it, and starts the turns that are due. */
export async function trigger(
  deps: EngineDeps,
  orgId: string,
  eventNumber: number,
): Promise<readonly Started[]> {
  const inJob = <Result>(work: (call: PortCall<Trx>) => Promise<Result>) =>
    deps.asJob({ orgId, jobKind: 'run.trigger' }, work);
  const started = await inJob((call) => startDueTurns(call, deps, orgId));
  const event = await inJob((call) => readEvent(call.trx, orgId, eventNumber));
  if (event === null) return started;
  await inJob((call) => wakeWaiting(call, deps, orgId, event));
  for (const { key, start } of startsOn(deps, event.name)) {
    const asked = start.brief(event);
    if (asked === null) continue;
    const run = await inJob((call) => startByRule(call, deps, orgId, event, key, asked));
    if (run !== null) started.push(run);
  }
  await inJob((call) => markWakes(call, deps, orgId, event));
  return started;
}

/** Queues each run that waits for the record, and closes the noted waits of runs that went on. */
async function wakeWaiting(
  call: PortCall<Trx>,
  deps: EngineDeps,
  orgId: string,
  event: TurnEvent,
): Promise<void> {
  const steps = await call.trx
    .selectFrom('run_steps')
    .select(['id', 'run_id', 'waits_for'])
    .where('org_id', '=', orgId)
    .where('state', '=', 'waiting')
    .execute();
  for (const { id, run_id, waits_for } of steps) {
    const isWaitedFor = recordsOf(waits_for).some(
      ({ kind, id }) => kind === event.record.kind && id === event.record.id,
    );
    if (!isWaitedFor) continue;
    const run = await readRun(call.trx, orgId, run_id, true);
    if (run === null) continue;
    if (run.state === 'waiting') {
      const own = await call.trx
        .selectFrom('runs')
        .select('waits_for')
        .where('org_id', '=', orgId)
        .where('id', '=', run_id)
        .executeTakeFirst();
      if (recordsOf(own?.waits_for).some(({ id }) => id === event.record.id)) {
        await queueRun(call, run);
        continue;
      }
    }
    if ((waits_for as { what?: string } | null)?.what !== 'approval' || event.state_after === 'pending')
      continue;
    const step = (await readTrace(call.trx, orgId, run_id))?.steps.find((one) => one.id === id);
    if (step === undefined) continue;
    const output = { timed_out: false, found: { state: event.state_after, event: event.number } };
    await endStep(call, deps.machines, run, step, { state: 'done', output });
  }
}

/** Preserves the W3C `trace_context` of the run that emitted an event when starting a child run. */
async function traceContextOfRun(trx: Trx, orgId: string, runId: string | null): Promise<string | null> {
  if (runId === null) return null;
  const row = await trx
    .selectFrom('runs')
    .select('trace_context')
    .where('org_id', '=', orgId)
    .where('id', '=', runId)
    .executeTakeFirst();
  const parsed = parseTraceparent(row?.trace_context);
  return parsed === null ? null : formatTraceparent(parsed);
}

/** One run for one event and type, however often the event is handed on. */
async function startByRule(
  call: PortCall<Trx>,
  deps: EngineDeps,
  orgId: string,
  event: TurnEvent,
  key: AgentTypeKey,
  asked: { readonly brief: unknown; readonly mode?: string },
): Promise<Started | null> {
  const { trx } = call;
  // Two deliveries at once take turns at this row, and the second finds the run of the first.
  await trx.selectFrom('org_settings').select('org_id').where('org_id', '=', orgId).forUpdate().execute();
  const before = await trx
    .selectFrom('runs')
    .select('id')
    .where('org_id', '=', orgId)
    .where('agent_type', '=', key)
    .where('trigger', '=', 'rule')
    .where((eb) =>
      eb(eb.ref('trigger_detail', '->>').key('event_number' as never), '=', String(event.number) as never),
    )
    .executeTakeFirst();
  if (before !== undefined) return null;
  const traceContext = await traceContextOfRun(trx, orgId, event.run_id);
  return startRun(call, deps, {
    orgId,
    agent: { type: key },
    productId: event.product_id,
    trigger: 'rule',
    triggerDetail: { event_number: event.number, event: event.name, record: event.record },
    brief: asked.brief,
    mode: asked.mode ?? null,
    traceContext,
  });
}

interface AgentRow {
  readonly id: string;
  readonly kind: 'orchestrator' | 'supervisor';
  readonly productId: string | null;
  readonly cursor: number;
  readonly wakeAt: Date | null;
  readonly failedTurns: number;
}
async function agentRows(trx: Trx, orgId: string, ids?: readonly string[]): Promise<AgentRow[]> {
  let query = trx
    .selectFrom('agents')
    .select(['id', 'kind', 'product_id', 'event_cursor', 'wake_at', 'failed_turns'])
    .where('org_id', '=', orgId)
    .where('kind', 'in', ['orchestrator', 'supervisor'])
    .where('removed_at', 'is', null);
  if (ids !== undefined) query = query.where('id', 'in', [...ids]);
  const rows = await query.orderBy('id').forUpdate().execute();
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind as AgentRow['kind'],
    productId: row.product_id,
    cursor: Number(row.event_cursor),
    wakeAt: row.wake_at,
    failedTurns: row.failed_turns,
  }));
}

const activeTurn = async (trx: Trx, orgId: string, agentId: string, but?: string): Promise<boolean> => {
  const rows = await trx
    .selectFrom('runs')
    .select(['id', 'trigger_detail'])
    .where('org_id', '=', orgId)
    .where('agent_id', '=', agentId)
    .where('state', 'in', activeStates)
    .execute();
  return rows.some(
    ({ id, trigger_detail }) => id !== but && (trigger_detail as { kind?: unknown }).kind === 'turn',
  );
};

/** Under a pause no turn starts. The events wait behind the cursor, and the wake looks again. */
const pausedLookSeconds = 300;

/** Sets the wake 30 seconds from now so bursts batch, or 1 second when a person confirms a product profile. */
async function wakeLater(
  call: PortCall<Trx>,
  orgId: string,
  agent: AgentRow,
  eventNumber: number,
  immediate = false,
): Promise<void> {
  const { id, productId } = agent;
  const paused = await pausedBy(call.trx, { orgId, productId, agentId: id }, true);
  const seconds = paused === null ? (immediate ? 1 : runLimits.wake_delay_seconds) : pausedLookSeconds;
  const at = new Date(call.clock.now().getTime() + seconds * 1000);
  await call.trx
    .updateTable('agents')
    .set({ wake_at: at })
    .where('org_id', '=', orgId)
    .where('id', '=', agent.id)
    .execute();
  await call.enqueue({ ...triggerJob(orgId, eventNumber), key: `wake:${agent.id}`, run_at: at });
}

async function markWakes(
  call: PortCall<Trx>,
  deps: EngineDeps,
  orgId: string,
  event: TurnEvent,
): Promise<void> {
  const kinds = listensTo(deps, event.name);
  if (kinds.length === 0) return;
  const [read] = await readEvents(call.trx, orgId, {
    after: event.number - 1,
    most: 1,
    names: [event.name],
  });
  if (read?.number !== event.number) return;
  for (const agent of await agentRows(call.trx, orgId)) {
    if (!kinds.includes(agent.kind) || agent.cursor >= event.number || agent.wakeAt !== null) continue;
    if (agent.kind === 'supervisor' && agent.productId !== event.product_id) continue;
    // A turn that is under way looks for newer events when it ends.
    if (await activeTurn(call.trx, orgId, agent.id)) continue;
    await wakeLater(call, orgId, agent, event.number, event.name === 'product.profile_confirmed');
  }
}

async function traceContextForAgent(
  trx: Trx,
  deps: Pick<EngineDeps, 'catalog'>,
  orgId: string,
  agent: AgentRow,
): Promise<string | null> {
  const rules = deps.catalog.all.find(({ key }) => key === agent.kind)?.turn?.rules ?? {};
  const names = Object.keys(rules);
  if (names.length === 0) return null;
  const events = await readEvents(trx, orgId, {
    after: agent.cursor,
    most: eventsPerTurn,
    names,
    productId: agent.productId,
  });
  const sourceRunId = events.findLast((event) => event.run_id !== null)?.run_id ?? null;
  return traceContextOfRun(trx, orgId, sourceRunId);
}

async function startDueTurns(call: PortCall<Trx>, deps: EngineDeps, orgId: string): Promise<Started[]> {
  const now = call.clock.now();
  const started: Started[] = [];
  for (const agent of await agentRows(call.trx, orgId)) {
    if (agent.wakeAt === null || agent.wakeAt > now) continue;
    await call.trx
      .updateTable('agents')
      .set({ wake_at: null })
      .where('org_id', '=', orgId)
      .where('id', '=', agent.id)
      .execute();
    if (await activeTurn(call.trx, orgId, agent.id)) continue;
    const traceContext = await traceContextForAgent(call.trx, deps, orgId, agent);
    const run = await startTurn(call, deps, orgId, agent, null, traceContext);
    if (run !== null) started.push(run);
  }
  return started;
}

/** Null where a pause holds the agent. Its events stay behind the cursor for the turn after the pause. */
async function startTurn(
  call: PortCall<Trx>,
  deps: EngineDeps,
  orgId: string,
  agent: AgentRow,
  schedule: string | null,
  traceContext: string | null = null,
): Promise<Started | null> {
  try {
    return await startRun(call, deps, {
      orgId,
      agent: { type: agent.kind },
      productId: agent.productId,
      trigger: schedule === null ? 'event' : 'schedule',
      triggerDetail: schedule === null ? {} : { schedule },
      turn: { schedule },
      traceContext,
    });
  } catch (error) {
    if (error instanceof RefusedError && error.refusal.reason === 'switch') return null;
    throw error;
  }
}

/** The jobs `run.orchestrator_turn` and `run.supervisor_turn`. A turn that is under way ends before this one begins. */
export function scheduledTurn(
  deps: EngineDeps,
  of: {
    readonly orgId: string;
    readonly productId: string | null;
    readonly schedule?: string;
    readonly traceContext?: string | null;
  },
): Promise<Started | null> {
  const { orgId, productId, schedule = 'daily', traceContext = null } = of;
  const jobKind = productId === null ? 'run.orchestrator_turn' : 'run.supervisor_turn';
  return deps.asJob({ orgId, jobKind }, async (call) => {
    const kind = productId === null ? 'orchestrator' : 'supervisor';
    const agent = (await agentRows(call.trx, orgId)).find(
      (row) => row.kind === kind && row.productId === productId,
    );
    return agent === undefined ? null : startTurn(call, deps, orgId, agent, schedule, traceContext);
  });
}

/** After a pause was lifted: a wake for each agent with unread events. */
export async function wakeAfterPause(call: PortCall<Trx>, deps: EngineDeps, orgId: string): Promise<void> {
  for (const agent of await agentRows(call.trx, orgId)) {
    await wakeForNewer(call, deps, orgId, agent, agent.cursor, undefined);
  }
}

async function wakeForNewer(
  call: PortCall<Trx>,
  deps: EngineDeps,
  orgId: string,
  agent: AgentRow,
  after: number,
  but: string | undefined,
): Promise<void> {
  const rules = deps.catalog.all.find(({ key }) => key === agent.kind)?.turn?.rules ?? {};
  const names = Object.keys(rules);
  if (names.length === 0 || (await activeTurn(call.trx, orgId, agent.id, but))) return;
  const [next] = await readEvents(call.trx, orgId, { after, most: 1, names, productId: agent.productId });
  if (next !== undefined) await wakeLater(call, orgId, agent, next.number);
}

// -------------------------------------------------------------------------------------------------- one turn

interface TurnEvents {
  readonly events: readonly TurnEvent[];
  /** The cursor after this turn. */
  readonly to: number;
}

/** Rules first. A model is asked only for what no rule settled. */
export async function runTurn(working: Working): Promise<void> {
  const { deps, session, about, key } = working;
  if (key === 'custom') throw new Error('An own subagent type has no turns');
  const { turn } = deps.catalog.get(key);
  if (turn === undefined) throw new Error(`${agentType(key).name} has no turns`);
  const { orgId, productId, runId } = about;
  const names = Object.keys(turn.rules);
  const { events } = await session.once<TurnEvents>('events', async ({ trx }) => {
    const agent = await trx
      .selectFrom('agents')
      .select('event_cursor')
      .where('org_id', '=', orgId)
      .where('id', '=', session.run.agentId ?? '')
      .executeTakeFirstOrThrow();
    const after = Number(agent.event_cursor);
    const found =
      names.length === 0
        ? []
        : await readEvents(trx, orgId, { after, most: eventsPerTurn, names, productId });
    return { value: { events: found, to: found.at(-1)?.number ?? after } };
  });

  const reach = fullReach(key, runId);
  const before = await session.job((call) => doneBefore(call.trx, orgId, session.run.agentId ?? ''));
  const open: TurnEvent[] = [];
  for (const event of events) {
    const kit = kitFor(session, `rule:${event.number}`, reach, false, before);
    const verdict = await settle(turn, event, about, kit);
    if (verdict === 'model') open.push(event);
  }
  const schedule = session.request.turn?.schedule ?? null;
  let asks = open.length > 0;
  if (schedule !== null) {
    const kit = kitFor(session, `schedule:${schedule}`, reach, false);
    asks = (await turn.scheduled?.(schedule, about, kit)) !== 'settled' || asks;
  }
  const counts = { events: events.length, settled_by_rule: events.length - open.length };
  if (!asks) {
    await session.finish('done', { result: { value: counts, recorded: [] } }, (call, run) =>
      closeTurn(call, deps, run, { failed: false }),
    );
    return;
  }
  const given: Turn = { trigger: session.run.trigger, schedule, events: open };
  const gathered = (await turn.gather?.(given, about, kitFor(session, 'gather', reach, false))) ?? {};
  const { results } = deps.catalog.get(key);
  const conversed = await converse(working, {
    prompt: await promptFor(working, turn.job(given, about), gathered),
    phases: turn.phases(given),
    shapes: shapesOf(results),
    waitAfter: deps.catalog.get(key).waitAfter,
  });
  const recorded = await recordResults(working, results, conversed.values);
  const { values, last, text } = conversed;
  const value = last === null ? text : values[last];
  await session.finish('done', { result: { value, values, recorded, ...counts } }, (call, run) =>
    closeTurn(call, deps, run, { failed: false }),
  );
}

/**
 * What the rules of the failed turns before this one already did. Their events are read again, and one event
 * leads to one record (22 section 3).
 */
async function doneBefore(trx: Trx, orgId: string, agentId: string): Promise<DoneCalls> {
  const done = new Map<string, { operation: string; answer: Answer<unknown> }>();
  const agent = await trx
    .selectFrom('agents')
    .select('failed_turns')
    .where('org_id', '=', orgId)
    .where('id', '=', agentId)
    .executeTakeFirst();
  if (agent === undefined || agent.failed_turns === 0) return done;
  const runs = await trx
    .selectFrom('runs')
    .select('id')
    .where('org_id', '=', orgId)
    .where('agent_id', '=', agentId)
    .where('state', 'not in', ['done', ...activeStates])
    .orderBy('created_at', 'desc')
    .limit(agent.failed_turns)
    .execute();
  for (const { id } of runs) {
    for (const { key, operation, state, output } of (await readTrace(trx, orgId, id))?.steps ?? []) {
      const answer = output?.answer as Answer<unknown> | null | undefined;
      if (!key.startsWith('rule:') || operation === null || state !== 'done' || answer == null) continue;
      if (answer.status !== 'refused') done.set(key, { operation, answer });
    }
  }
  return done;
}

async function settle(turn: TurnDefinition, event: TurnEvent, about: RunAbout, kit: RunKit) {
  const rule = turn.rules[event.name as keyof typeof turn.rules];
  return rule === undefined ? 'settled' : rule(event, about, kit);
}

/**
 * The end of a turn, in the transaction that ends its run. A good one moves the cursor. After a failed one the
 * events stay behind it, and one more turn reads them. After two failed in a row a person is told.
 */
export async function closeTurn(
  call: PortCall<Trx>,
  deps: EngineDeps,
  run: RunRow,
  how: { readonly failed: boolean; readonly reason?: string },
): Promise<void> {
  const { orgId, agentId, id: runId } = run;
  if (agentId === null) return;
  const [agent] = await agentRows(call.trx, orgId, [agentId]);
  if (agent === undefined) return;
  const failedTurns = how.failed ? agent.failedTurns + 1 : 0;
  const read = (await readTrace(call.trx, orgId, runId))?.pieces.find(
    ({ content }) => content.once === 'events',
  );
  const cursor = how.failed
    ? agent.cursor
    : Math.max(agent.cursor, (read?.content.value as TurnEvents | undefined)?.to ?? 0);
  await call.trx
    .updateTable('agents')
    .set({ event_cursor: cursor, failed_turns: failedTurns })
    .where('org_id', '=', orgId)
    .where('id', '=', agentId)
    .execute();
  if (failedTurns === alertAfterFailed) {
    const detail = how.reason ?? 'Two turns failed';
    deps.hooks.alert({ kind: 'failed_turns', orgId, runId, agentId, detail });
  }
  // A third try waits for the next event or the next day, so that a broken turn does not spend the day's budget.
  if (failedTurns < alertAfterFailed) await wakeForNewer(call, deps, orgId, agent, cursor, runId);
}

export const agentTypesWithTurns: readonly AgentTypeKey[] = agentTypeKeys.filter(
  (key) => agentType(key).level !== 'subagent',
);
