/**
 * The one pipeline. Chapter 01 section 1.
 *
 * Every call goes through `call`: a page's request, a tool of the connector, a platform agent in the
 * worker, the `ops` tool. In this order: the rate limit, who may call the line, the input, then in one
 * transaction the pauses, the idempotency key, the confirm rule, the autonomy step, the release step, the
 * handler, the check of the answer, the observability filter, the audit row, the event and the stored
 * answer. A refusal undoes the transaction and is logged in one of its own.
 */

import { levelForRole } from '@superseo/api-contract/manifest/access';
import { eventNameSchema } from '@superseo/api-contract/manifest/events';
import { codingAgentRates } from '@superseo/api-contract/manifest/guardrails';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import {
  filterByLevel,
  isBuiltContract,
  leaveOut,
  levelOf,
  mapTagged,
  type OperationContract,
  RefusedError,
  refuse,
  type Server,
  shownFor,
  wire,
} from '@superseo/api-contract/ops';
import type {
  ActsOn,
  ApiCaller,
  EventToWrite,
  JobToQueue,
  PortCall,
  RateLimit,
} from '@superseo/api-contract/ports';
import {
  type Answer,
  type Clock,
  formatTraceparent,
  type IdSource,
  idempotencyKeySchema,
  type OtelTracer,
  parseTraceparent,
  type Refusal,
  SPAN_KIND_INTERNAL,
  SPAN_STATUS_ERROR,
  SPAN_STATUS_OK,
} from '@superseo/api-contract/primitives';
import type { OperationEntry } from '@superseo/api-contract/registry';
import { type Database, planLimit, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { AboutRecord, ReadContext, WriteContext } from '../context.ts';
import type {
  AnyHandler,
  BeforeContext,
  ByStateHandler,
  DangerHandler,
  PersonHandler,
  ReadHandler,
  Would,
  WriteHandler,
} from '../declare.ts';
import { jobCall, writeEvent, writeEventOptionalNumber } from '../hub/write.ts';
import type { Log } from '../log.ts';
import type { WholePorts } from '../ports.ts';
import {
  currentApiRequestId,
  currentApiSpan,
  elapsedDurationMs,
  nowPerf,
  pipelineTracerOf,
  timeAsyncPort,
} from '../telemetry/index.ts';
import { checkAccess, checkFreshSignIn, checkLevel, checkRole, checkViewAs } from './access.ts';
import { operationAsked, productAsked } from './asked.ts';
import { hashOf } from './canonical.ts';
import { type KeyedCall, keepAnswer, keptAnswer } from './idempotency.ts';
import { type CallRow, type Outcome, writeAdminAccess, writeAudit, writeCall } from './logs.ts';
import { ChangedApprovalError, redeem, release, runRedeemed } from './release.ts';
import type { RouteTable } from './routes.ts';
import { type AnswerSize, cutAnswer } from './size.ts';
import { checkSwitches, type HardSwitches, readSwitches } from './switches.ts';
import { callerKey, databaseCaller } from './who.ts';

export interface CallRequest extends AnswerSize {
  readonly operation: string;
  readonly input: unknown;
  readonly caller: ApiCaller;
  /** A DANGER operation without it answers what would happen, and does nothing. */
  readonly confirm?: boolean | undefined;
  /** Needed for WRITE and DANGER, except from a job of the platform. */
  readonly idempotencyKey?: string | undefined;
  /** The tool that carried the call, for the call log. */
  readonly tool?: string | undefined;
  /** Valid W3C `traceparent` carried into the call, for `runs.trace_context`. */
  readonly traceContext?: string | undefined;
  /**
   * The carrier could not read the call. It is refused with this, after the rate limit and with its logs, as
   * any other wrong call is.
   */
  readonly malformed?: RefusedError | undefined;
}

export interface PipelineOptions {
  readonly server: Server;
  /** The address of this server's app, for links. */
  readonly origin: string;
  readonly routes: RouteTable;
  /** As this server's role. */
  readonly database: Database;
  readonly ports: WholePorts;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly hard: HardSwitches;
  readonly log: Log;
  readonly tracer?: OtelTracer;
}

export interface Pipeline {
  /** Runs one operation as one caller. A refusal is an answer. It throws only for a fault of the platform. */
  call(request: CallRequest): Promise<Answer<unknown>>;
  /**
   * For a job, with a request whose yes was given outside a call: the second reading of an item under a
   * standing approval ended well. What was asked runs in a transaction of its own, once.
   */
  runApproved(caller: Extract<ApiCaller, { kind: 'job' }>, approvalId: string): Promise<Answer<unknown>>;
  /** Logs a tool of the connector that calls no operation, such as superseo_overview. */
  logTool(
    caller: Extract<ApiCaller, { kind: 'person_agent' }>,
    row: { tool: string; outcome: Outcome; refusal?: Refusal; durationMs: number },
  ): Promise<void>;
}

/** The operation is in the registry and nobody has built it. The list must be empty before a release. */
export class UnbuiltOperationError extends Error {
  readonly operation: string;

  constructor(operation: string) {
    super(`${operation} is unbuilt`);
    this.name = 'UnbuiltOperationError';
    this.operation = operation;
  }
}

/** Carries `needs_confirm` out of a transaction that has to be undone. */
class NeedsConfirm extends Error {
  readonly would: Would;

  constructor(would: Would) {
    super('needs confirm');
    this.would = would;
  }
}

/** Chapter 24 section 14. */
const agentLimit: RateLimit = {
  name: 'calls by one agent login',
  amount: codingAgentRates.calls_per_minute,
  per_ms: 60_000,
  burst: codingAgentRates.burst,
};
const personLimit: RateLimit = { name: 'calls by one person', amount: 600, per_ms: 60_000 };

const isPerson = (handler: AnyHandler): handler is PersonHandler => 'request' in handler;
const isByState = (handler: AnyHandler): handler is ByStateHandler => 'by_state' in handler;

interface Prepared {
  readonly entry: OperationEntry;
  readonly contract: OperationContract;
  readonly handler: AnyHandler;
  readonly input: Record<string, unknown>;
  readonly orgId: string | null;
}

/** What stays the same through a call and the calls inside it. */
interface Frame {
  readonly trx: Trx;
  readonly caller: ApiCaller;
  /** The one product whose records it may name: that of the agent that calls, or that asked. Null: any. */
  readonly productId: string | null;
  readonly jobs: WholePorts['jobs'];
  /** Approvals whose stored payload is not what was asked for. They are closed after the transaction. */
  readonly changed: Set<string>;
  /** Valid W3C `traceparent` carried into the call, or null. */
  readonly traceContext: string | null;
  /** Per-call timing accumulator when tracing is enabled; null when disabled. */
  readonly timings: CallTimings | null;
}

interface CallTimings {
  dbMs: number;
  providerMs: number;
  modelMs: number;
  sawDb: boolean;
  sawProvider: boolean;
  sawModel: boolean;
}

/** What a handler said while it ran. */
interface Notes {
  record: AboutRecord | undefined;
  unchanged: boolean;
  event: number | undefined;
  reason: string | undefined;
  details: Record<string, unknown>;
  outside: { from: string; source: string; read_at: string; text: string }[];
  show: Record<string, string>;
}

const noNotes = (): Notes => ({
  record: undefined,
  unchanged: false,
  event: undefined,
  reason: undefined,
  details: {},
  outside: [],
  show: {},
});

export function createPipeline(options: PipelineOptions): Pipeline {
  const { server, origin, routes, database, ports, clock, ids, hard, log } = options;

  const writerOf = ({ trx, caller, jobs }: Frame, entry: OperationEntry, orgId: string | null) => ({
    trx,
    caller,
    operation: entry.name,
    orgId,
    jobs,
  });
  const frameOf = (
    trx: Trx,
    caller: ApiCaller,
    changed: Set<string>,
    traceContext: string | null = null,
    timings: CallTimings | null = null,
  ): Frame => ({
    trx,
    caller,
    productId: productOf(caller),
    jobs: ports.jobs,
    changed,
    traceContext,
    timings,
  });

  async function timeDb<Result>(timings: CallTimings | null, run: () => Promise<Result>): Promise<Result> {
    if (timings === null) return run();
    const startPerf = nowPerf();
    const startClockMs = clock.now().getTime();
    try {
      return await run();
    } finally {
      timings.dbMs += elapsedDurationMs(startPerf, startClockMs, clock.now().getTime());
      timings.sawDb = true;
    }
  }

  /** What can be refused before the transaction of the call, in the order in which a caller has to learn it. */
  async function prepare(
    operation: string,
    rawInput: unknown,
    caller: ApiCaller,
    productId: string | null,
  ): Promise<Prepared> {
    const entry = routes.entry(operation);
    if (entry === undefined) {
      throw refuse.invalid('operation', `There is no operation ${operation}. mcp.operation_list finds one.`);
    }
    checkAccess(entry, caller, server, origin);
    const { contract, handler } = await routes.load(entry);
    if (!isBuiltContract(contract) || 'unbuilt' in handler) throw new UnbuiltOperationError(entry.name);
    checkViewAs(entry, contract, caller);
    checkText(rawInput);
    const parsed = contract.input.safeParse(rawInput ?? {});
    if (!parsed.success) throw invalidInput(parsed.error);
    let input = parsed.data as Record<string, unknown>;
    if (typeof input.product_id === 'string') inScope(productId, input.product_id);
    else if (productId !== null && isLeftOut(rawInput) && 'product_id' in contract.input.shape) {
      // Left out, it means every product. For an agent of one product it means that one.
      input = { ...input, product_id: productId };
    } else if (productId !== null && input.product_id === null && entry.effect !== 'READ') {
      // Null is every product, and an agent of one does not speak for the others.
      throw refuse.scope('This agent works for one product, and null is every product. Name its own.');
    }
    checkFreshSignIn(entry, caller, input, clock.now());
    const orgId =
      'organization' in handler && handler.organization !== undefined
        ? await organizationNamed(handler.organization, caller, input)
        : organizationOf(entry, contract, caller, input);
    return { entry, contract, handler, input, orgId };
  }

  /** For a line that works in an organization which is not yet one of the caller's. */
  async function organizationNamed(
    find: NonNullable<WriteHandler['organization']>,
    caller: ApiCaller,
    input: Record<string, unknown>,
  ): Promise<string> {
    const found = await database.transaction(
      databaseCaller(caller, null),
      async (trx) => find(trx, input as never, clock.now()),
      { readOnly: true },
    );
    if (found === null) throw refuse.notFound('organization');
    return found;
  }

  /** On the admin server an operation that touches one organization names it (24 section 12). */
  function organizationOf(
    entry: OperationEntry,
    contract: OperationContract,
    caller: ApiCaller,
    input: Record<string, unknown>,
  ): string | null {
    if (server === 'main') return caller.orgId;
    const named = 'org_id' in contract.input.shape && typeof input.org_id === 'string' ? input.org_id : null;
    const scope = 'scopeOrgIds' in caller ? caller.scopeOrgIds : null;
    if (scope !== null) {
      if (named !== null && !scope.includes(named)) throw refuse.notFound('organization');
      // A line without the field is about no organization: who may call it is said by its lowest role.
      if (named === null && entry.effect !== 'READ' && 'org_id' in contract.input.shape) {
        throw refuse.invalid('org_id', 'Name one of the organizations in your scope.');
      }
    }
    return named;
  }

  /** The calls a minute of the plan of each organization, read again each minute. It holds for one login. */
  const planRates = new Map<string, { until: number; amount: number | null }>();
  async function limitOfLogin(caller: Extract<ApiCaller, { kind: 'person_agent' }>): Promise<RateLimit> {
    const orgId = server === 'main' ? caller.orgId : null;
    if (orgId === null) return agentLimit;
    const now = clock.now().getTime();
    let held = planRates.get(orgId);
    if (held === undefined || held.until <= now) {
      const amount = await database.transaction(
        { kind: 'job', app: 'app', orgId },
        (trx) => planLimit(trx, orgId, 'calls_a_minute'),
        { readOnly: true },
      );
      held = { until: now + 60_000, amount };
      planRates.set(orgId, held);
    }
    const { amount } = held;
    if (amount === null || amount >= agentLimit.amount) return agentLimit;
    // No limit of a plan stops a login for good: that is what ending it is for.
    const most = Math.max(1, amount);
    return { ...agentLimit, amount: most, burst: Math.min(agentLimit.burst ?? most, most) };
  }

  async function takeRate(caller: ApiCaller): Promise<void> {
    if (caller.kind === 'platform_agent' || caller.kind === 'job') return;
    if (caller.kind === 'person' && caller.channel === 'ops') return;
    const limit = caller.kind === 'person_agent' ? await limitOfLogin(caller) : personLimit;
    const taken = await ports.rates.take(limit, callerKey(caller));
    if (!taken.ok) {
      throw refuse.limit(
        `Over the limit of ${limit.amount} ${limit.name} a minute. Try again after the time given.`,
        taken.retry_at,
      );
    }
  }

  /** What a port takes, for work that no handler does. */
  const portFor = (trx: Trx, { jobKind, orgId }: Extract<ApiCaller, { kind: 'job' }>): PortCall<Trx> =>
    jobCall({ trx, jobKind: jobKind as JobKind, orgId, clock, ids, jobs: ports.jobs, server });

  /** The context of one operation inside a transaction, and what the handler noted in it. */
  function contextFor(frame: Frame, { entry, orgId }: Pick<Prepared, 'entry' | 'orgId'>) {
    const { trx, caller, jobs, productId: onlyProduct } = frame;
    const now = clock.now();
    const notes = noNotes();
    const reads = entry.effect === 'READ';
    const onlyInAChange = (what: string): void => {
      if (reads) throw new Error(`${entry.name} is a READ and ${what}`);
    };

    async function emit(event: EventToWrite): Promise<number> {
      onlyInAChange('writes no event');
      const name = eventNameSchema.parse(event.name);
      const number = await writeEvent(writerOf(frame, entry, orgId), { ...event, name });
      notes.event = number;
      notes.record ??= {
        ...event.record,
        ...(event.product_id === undefined ? {} : { product_id: event.product_id }),
      };
      return number;
    }
    async function enqueue(job: JobToQueue): Promise<void> {
      onlyInAChange('queues no job');
      await jobs.add(trx, {
        kind: job.kind,
        payload: {
          ...job.payload,
          ...(orgId === null ? {} : { org_id: orgId }),
          ...(frame.traceContext === null ? {} : { _traceparent: frame.traceContext }),
        },
        run_at: job.run_at ?? null,
        key: job.key ?? null,
        queue: job.queue ?? null,
      });
    }
    const port: PortCall<Trx> = { trx, caller, operation: entry.name, orgId, clock, ids, emit, enqueue };
    const person = 'identityId' in caller ? caller : null;

    const nested = (name: string, input: unknown, more: { confirm?: boolean } = {}) =>
      callInside(frame, name, input, more.confirm === true);

    const ctx: WriteContext = {
      trx,
      caller,
      who: {
        membership_id: person?.membershipId ?? null,
        identity_id: person?.identityId ?? null,
        login_id: caller.kind === 'person_agent' ? caller.loginId : null,
        run_id:
          caller.kind === 'platform_agent'
            ? caller.runId
            : caller.kind === 'person_agent'
              ? (caller.runId ?? null)
              : null,
      },
      server,
      operation: entry.name,
      get orgId() {
        if (orgId === null) throw new Error(`${entry.name} ran with no organization`);
        return orgId;
      },
      clock,
      ids,
      hard,
      now,
      traceContext: frame.traceContext,
      port,
      files: ports.files,
      secrets: ports.secrets,
      guardrails: ports.guardrails,
      browser: ports.browser,
      page: ports.page,
      connectors:
        frame.timings === null
          ? ports.connectors
          : timeAsyncPort(ports.connectors, clock, (ms) => {
              if (frame.timings === null) return;
              frame.timings.providerMs += ms;
              frame.timings.sawProvider = true;
            }),
      get model() {
        if (!reads) throw new Error('A change queues the job that calls a model');
        return frame.timings === null
          ? ports.model
          : timeAsyncPort(ports.model, clock, (ms) => {
              if (frame.timings === null) return;
              frame.timings.modelMs += ms;
              frame.timings.sawModel = true;
            });
      },
      scopeOrgIds: person?.scopeOrgIds ?? null,
      productId: onlyProduct,
      inScope: (productId) => inScope(onlyProduct, productId),
      needRole(role) {
        if (person === null) return;
        checkRole(person.role, role, server);
        if (caller.kind === 'person_agent')
          checkLevel(caller.level, levelForRole(entry.effect, role, server));
      },
      outside(text) {
        const at = text.read_at instanceof Date ? text.read_at.toISOString() : text.read_at;
        notes.outside.push({ from: text.from, source: text.source, read_at: at, text: text.text });
      },
      show(params) {
        Object.assign(notes.show, params);
      },
      call: nested as ReadContext['call'],
      callAdmin: nested as ReadContext['callAdmin'],
      emit,
      record(record) {
        notes.record = record;
      },
      unchanged() {
        notes.unchanged = true;
      },
      audit(more) {
        if (more.reason !== undefined) notes.reason = more.reason;
        Object.assign(notes.details, more.details);
      },
      enqueue,
      async transition(change) {
        onlyInAChange('changes no state');
        const changed = await ports.machines.transition(port, change);
        if (changed.event !== null) notes.event = changed.event;
        notes.record ??= { kind: singular(change.table), id: change.id };
        return changed;
      },
      async created(made) {
        onlyInAChange('makes no record');
        const number = await ports.machines.created(port, made);
        if (number !== null) notes.event = number;
        notes.record ??= { kind: singular(made.table), id: made.id };
        return number;
      },
      async trip(trip, record) {
        onlyInAChange('trips nothing');
        return (await ports.release.trip(port, { trip, record })).paused;
      },
      runApproved: (approvalId) => runApproved(frame, port, approvalId, notes),
    };
    return { ctx, port, notes };
  }

  /** `approval.give`: the request that a person approved runs now, as its own operation. */
  async function runApproved(
    frame: Frame,
    port: PortCall<Trx>,
    approvalId: string,
    notes: Notes,
  ): Promise<{ operation: string; data: unknown }> {
    const { trx, caller } = frame;
    const redeemed = await redeem(ports.release, port, approvalId);
    const entry = routes.entry(redeemed.operation);
    if (entry === undefined) throw new Error(`An approval of an unknown operation: ${redeemed.operation}`);
    const { contract, handler } = await routes.load(entry);
    if (!isBuiltContract(contract) || 'unbuilt' in handler) throw new UnbuiltOperationError(entry.name);
    // The row of an item that leaves later stays `approved` until it left, so the state alone does not say it.
    // The row is locked: of two that come at once, the second reads what the first wrote.
    const ran = await trx
      .selectFrom('audit_log')
      .select('id')
      .where('org_id', port.orgId === null ? 'is' : '=', port.orgId)
      .where('operation', '=', entry.name)
      .where('outcome', 'in', ['ok', 'released'])
      .where(sql<string>`details ->> 'approval_id'`, '=', redeemed.item.approval_id)
      .executeTakeFirst();
    if (ran !== undefined) throw refuse.state('approved', 'It ran already, and leaves at its time.');
    const input = redeemed.payload_is === 'input' ? inputOf(contract, redeemed.item.payload) : {};
    const asked = redeemed.payload_is === 'input' ? input : redeemed.item.payload;
    checkFreshSignIn(entry, caller, asked, clock.now());
    const inner: Prepared = { entry, contract, handler, input, orgId: port.orgId };
    const limited: Frame = {
      ...frame,
      productId: productOf(caller) ?? (await productAsked(trx, server, port.orgId, approvalId)),
    };
    const { ctx, notes: innerNotes } = contextFor(limited, inner);
    let data: unknown;
    if (redeemed.payload_is === 'item') {
      const personLine = isByState(handler) ? handler.person : handler;
      if (!isPerson(personLine)) throw new Error(`${entry.name} is no person line`);
      data = await runRedeemed(ctx, personLine, redeemed);
    } else {
      const other = isByState(handler) ? handler.confirm : handler;
      if (isPerson(other)) throw new Error(`${entry.name} is a person line, and its approval holds an input`);
      data = await (other as WriteHandler).run(ctx, input as never);
    }
    const done = await finish(limited, inner, innerNotes, 'ok', data, {
      approval_id: redeemed.item.approval_id,
      ...(redeemed.item.standing_approval_id === null
        ? {}
        : { standing_approval_id: redeemed.item.standing_approval_id }),
    });
    notes.event = innerNotes.event ?? notes.event;
    return { operation: entry.name, data: 'data' in done ? done.data : undefined };
  }

  /** Autonomy, release and the handler. It answers with the envelope, and has written its logs. */
  async function act(frame: Frame, prepared: Prepared, confirm: boolean, pre?: unknown) {
    const { caller } = frame;
    const { entry, handler, input } = prepared;
    const { ctx, port, notes } = contextFor(frame, prepared);
    const given = input as never;

    if (entry.effect === 'READ') {
      const data = await (handler as ReadHandler).run(ctx, given, pre);
      return finish(frame, prepared, notes, 'ok', data);
    }

    let line: WriteHandler | DangerHandler | PersonHandler;
    if (isByState(handler)) {
      line = (await handler.by_state(ctx, given)) === 'person' ? handler.person : handler.confirm;
    } else line = handler as WriteHandler | DangerHandler | PersonHandler;

    if ('would' in line && !confirm) throw new NeedsConfirm(await line.would(ctx, given));

    const item = isPerson(line) ? await line.request(ctx, given) : null;
    if (caller.kind === 'platform_agent' || caller.kind === 'person_agent') {
      const actsOn = line.acts_on === undefined ? namedIn(input) : await line.acts_on(ctx, given);
      const stored = withoutSecrets(prepared.contract, input);
      const decided = await ports.autonomy.decide(port, { input: stored, acts_on: actsOn, item });
      if (decided.outcome === 'pending_approval') {
        // An item was checked as it was made. Its refusal undoes the request that was just stored.
        if (!isPerson(line)) await wouldRun(frame, prepared, line, pre);
        notes.details.caught_by = decided.caught_by;
        return waits(frame, prepared, notes, decided.approval);
      }
    }
    if (item === null) {
      return finish(frame, prepared, notes, 'ok', await (line as WriteHandler).run(ctx, given, pre));
    }

    const { decision, data } = await release(ports.release, port, ctx, line as PersonHandler, item);
    if (decision.outcome === 'refused') throw new RefusedError(decision.refusal);
    if (decision.outcome === 'pending_approval') {
      return waits(frame, prepared, notes, decision.approval);
    }
    return finish(
      frame,
      prepared,
      notes,
      'released',
      data,
      {
        approval_id: decision.released_under.approval_id,
        standing_approval_id: decision.released_under.standing_approval_id,
      },
      decision.released_under,
    );
  }

  /**
   * Refuses a call that its handler would refuse, before a person is asked about it: its records are those of
   * this organization and of the agent's product. A line that can say what it would do says it. Any other runs
   * and is undone.
   */
  async function wouldRun(
    frame: Frame,
    prepared: Prepared,
    line: WriteHandler | DangerHandler,
    pre?: unknown,
  ): Promise<void> {
    const input = prepared.input as never;
    const tried: Frame = { ...frame, jobs: { add: async () => {} } };
    const { ctx } = contextFor(tried, prepared);
    if ('would' in line) {
      await line.would(ctx, input);
      return;
    }
    const point = await savepoint(frame.trx);
    try {
      await line.run(ctx, input, pre);
    } finally {
      await point.undo();
    }
  }

  /** A place in the transaction to go back to. */
  async function savepoint(trx: Trx) {
    const name = sql.ref(`call_${ids.next().replaceAll('-', '')}`);
    await sql`savepoint ${name}`.execute(trx);
    return {
      undo: () => sql`rollback to savepoint ${name}`.execute(trx),
      keep: () => sql`release savepoint ${name}`.execute(trx),
    };
  }

  /** A request for a person's yes was stored, and nothing else happened. */
  async function waits(
    { trx, caller }: Frame,
    prepared: Prepared,
    notes: Notes,
    approval: Extract<Answer<unknown>, { status: 'pending_approval' }>['approval'],
  ): Promise<Answer<unknown>> {
    const { entry, orgId } = prepared;
    const record = notes.record ?? { kind: 'approval', id: approval.id };
    const audited = { entry, caller, orgId, record, reason: notes.reason } as const;
    await writeAudit(trx, {
      ...audited,
      outcome: 'pending_approval',
      productId: productIn(prepared.input),
      details: { ...notes.details, approval_id: approval.id },
    });
    if (server === 'admin' && orgId !== null) await writeAdminAccess(trx, { ...audited, orgId });
    return {
      status: 'pending_approval',
      approval,
      ...(notes.event === undefined ? {} : { event: notes.event }),
      ...shown(prepared, undefined, notes),
    };
  }

  /** Checks and filters the data, writes the event that is missing and the logs, and makes the envelope. */
  async function finish(
    frame: Frame,
    prepared: Prepared,
    notes: Notes,
    status: 'ok' | 'released',
    rawData: unknown,
    details: Readonly<Record<string, unknown>> = {},
    releasedUnder?: Extract<Answer<unknown>, { status: 'released' }>['released_under'],
  ): Promise<Answer<unknown>> {
    const { trx, caller } = frame;
    const { entry, contract, orgId, input } = prepared;
    const checked = contract.output.safeParse(wire(rawData));
    if (!checked.success) {
      throw new Error(`The answer of ${entry.name} does not fit its contract: ${checked.error.message}`);
    }
    const clean = mapTagged(contract.output, checked.data, (tag, value) =>
      tag.kind === 'secret' ? leaveOut : value,
    );

    if (entry.effect !== 'READ' && notes.event === undefined && !notes.unchanged) {
      if (notes.record === undefined) {
        throw new Error(
          `${entry.name} changed something and named no record: call ctx.record or ctx.unchanged`,
        );
      }
      const number = await writeEventOptionalNumber(writerOf(frame, entry, orgId), {
        name: entry.name,
        record: notes.record,
        product_id: notes.record.product_id ?? productIn(input),
      });
      if (number !== null) notes.event = number;
    }

    const { data, placeholder } = await filtered(trx, contract, clean, caller, orgId);
    const audited = { entry, caller, orgId, record: notes.record, reason: notes.reason } as const;
    if (entry.effect !== 'READ') {
      await writeAudit(trx, {
        ...audited,
        outcome: status,
        productId: productIn(input),
        details: { ...notes.details, ...details },
      });
    }
    if (server === 'admin' && orgId !== null) await writeAdminAccess(trx, { ...audited, orgId });

    const common = {
      ...(notes.outside.length === 0 ? {} : { outside: notes.outside }),
      ...(placeholder.length === 0 ? {} : { placeholder }),
      ...(notes.event === undefined ? {} : { event: notes.event }),
      ...shown(prepared, data, notes),
    };
    return status === 'released' && releasedUnder !== undefined
      ? { status, released_under: releasedUnder, data, ...common }
      : { status: 'ok', data, ...common };
  }

  /** The observability level holds for the people and the agents of an organization (05 section 4). */
  async function filtered(
    trx: Trx,
    contract: OperationContract,
    data: unknown,
    caller: ApiCaller,
    orgId: string | null,
  ) {
    const subjects = contract.subjects ?? [];
    const holds = server === 'main' && (caller.kind === 'person' || caller.kind === 'person_agent');
    if (subjects.length === 0 || !holds || orgId === null) return { data, placeholder: [] };
    const settings = await trx
      .selectFrom('org_settings')
      .select(['level_ceiling', 'level_ceiling_overrides', 'level_own', 'level_own_overrides'])
      .where('org_id', '=', orgId)
      .executeTakeFirstOrThrow();
    return filterByLevel(contract.output, data, (subject) =>
      levelOf(settings as Parameters<typeof levelOf>[0], subject),
    );
  }

  function shown(prepared: Prepared, data: unknown, notes: Notes) {
    const { entry, contract, input } = prepared;
    const show = shownFor({ server, entry, contract, origin, input, data, more: notes.show });
    return show === undefined ? {} : { show };
  }

  /** `ctx.call`: the same steps in the transaction that is open, inside a savepoint. */
  async function callInside(
    frame: Frame,
    operation: string,
    input: unknown,
    confirm: boolean,
  ): Promise<Answer<unknown>> {
    const point = await savepoint(frame.trx);
    try {
      const prepared = await prepare(operation, input, frame.caller, frame.productId);
      const pre =
        'before' in prepared.handler && prepared.handler.before !== undefined
          ? await prepared.handler.before(
              {
                server,
                caller: frame.caller,
                orgId: prepared.orgId,
                operation: prepared.entry.name,
                clock,
                ids,
                now: clock.now(),
                page: ports.page,
                read: (fn) => fn(frame.trx),
              },
              prepared.input as never,
            )
          : undefined;
      const answer = await act(frame, prepared, confirm, pre);
      await point.keep();
      return answer;
    } catch (error) {
      await point.undo();
      noteChanged(error, frame.changed);
      if (error instanceof RefusedError) return { status: 'refused', refusal: error.refusal };
      if (error instanceof NeedsConfirm) return { status: 'needs_confirm', would: error.would };
      throw error;
    }
  }

  /** Opens the one transaction of the call, running any `before` step outside it after checking switches and idempotency. */
  async function attempt(
    request: CallRequest,
    prepared: Prepared,
    changed: Set<string>,
    traceContext: string | null,
    timings: CallTimings | null,
  ): Promise<Answer<unknown>> {
    const { caller } = request;
    const { entry, contract, handler, input, orgId } = prepared;
    const writes = entry.effect !== 'READ';
    const confirm = request.confirm === true;
    const keyed: KeyedCall | null = writes ? keyOf(request, prepared) : null;
    // A READ, and a call that will only say what it would do, cannot change a row. The one row a READ may
    // leave is that of the access log.
    const onlySays = 'would' in handler && !confirm;
    const logs = 'leaves_log' in handler && handler.leaves_log === true;
    const readOnly = onlySays || (!writes && !logs && !(server === 'admin' && orgId !== null));

    const checkEntry = async (trx: Trx): Promise<Answer<unknown> | undefined> => {
      if (server === 'admin' && orgId !== null) await organizationExists(trx, orgId);
      checkSwitches(entry, caller, server, await readSwitches(trx, orgId), hard);
      if (keyed !== null && !onlySays) {
        const kept = await keptAnswer(trx, keyed, clock.now());
        if (kept !== undefined) return { ...kept, replayed: true };
      }
      return undefined;
    };

    let pre: unknown;
    if ('before' in handler && handler.before !== undefined && !onlySays) {
      const replayed = await timeDb(timings, () =>
        database.transaction(databaseCaller(caller, orgId), checkEntry, {
          readOnly: true,
        }),
      );
      if (replayed !== undefined) return replayed;
      const beforeCtx: BeforeContext = {
        server,
        caller,
        orgId,
        operation: entry.name,
        clock,
        ids,
        now: clock.now(),
        page: ports.page,
        read: (fn) =>
          timeDb(timings, () => database.transaction(databaseCaller(caller, orgId), fn, { readOnly: true })),
      };
      pre = await handler.before(beforeCtx, input as never);
    }

    return timeDb(timings, () =>
      database.transaction(
        databaseCaller(caller, orgId),
        async (trx) => {
          const replayed = await checkEntry(trx);
          if (replayed !== undefined) return replayed;
          const answer = await act(
            frameOf(trx, caller, changed, traceContext, timings),
            prepared,
            confirm,
            pre,
          );
          if (keyed !== null) await keepAnswer(trx, keyed, contract, answer);
          return answer;
        },
        { readOnly },
      ),
    );

    function keyOf(call: CallRequest, { entry: line }: Prepared): KeyedCall | null {
      if (call.idempotencyKey === undefined) {
        if (caller.kind === 'job') return null;
        throw refuse.invalid(
          'idempotency_key',
          'A change needs a key of 8 to 200 characters, new for each act.',
        );
      }
      checkText(call.idempotencyKey, 'idempotency_key');
      if (!idempotencyKeySchema.safeParse(call.idempotencyKey).success) {
        throw refuse.invalid('idempotency_key', 'A key has 8 to 200 characters.');
      }
      return {
        app: server === 'admin' ? 'admin' : 'app',
        orgId: server === 'admin' ? null : orgId,
        caller: callerKey(caller),
        key: call.idempotencyKey,
        operation: line.name,
        bodyHash: hashOf(input),
      };
    }
  }

  /**
   * What a change would do tells of the customer it names, such as how many runs would stop. So the customer reads
   * that somebody asked (24 section 12, D48), in words that say that nothing was done.
   */
  async function logAsked(caller: ApiCaller, { entry, orgId }: Prepared): Promise<void> {
    if (server !== 'admin' || orgId === null) return;
    const record = { kind: 'organization', id: orgId, name: 'Asked what it would do. Nothing was done.' };
    await database.transaction(databaseCaller(caller, orgId), (trx) =>
      writeAdminAccess(trx, { entry, caller, orgId, record }),
    );
  }

  /** What a call left when its transaction was undone: the audit row of a change that did not happen. */
  async function logUndone(
    caller: ApiCaller,
    entry: OperationEntry | undefined,
    outcome: 'refused' | 'needs_confirm' | 'failed',
    input: unknown,
    refusal?: Refusal,
  ): Promise<void> {
    if (entry === undefined || entry.effect === 'READ') return;
    const named =
      server === 'admin' && typeof input === 'object' && input !== null && 'org_id' in input
        ? uuidOrNull(input.org_id)
        : null;
    const orgId = server === 'main' ? caller.orgId : null;
    await database.transaction(databaseCaller(caller, orgId), (trx) =>
      writeAudit(trx, { entry, caller, orgId, aboutOrgId: named, outcome, refusal }),
    );
  }

  /**
   * Closes the approvals whose stored payload was found changed, with their security event. The refusal undid
   * the transaction that found them, so this is one of its own. A fault here changes nothing of the answer.
   */
  async function closeChanged(
    caller: ApiCaller,
    entry: OperationEntry | undefined,
    changed: ReadonlySet<string>,
  ): Promise<void> {
    const orgId = server === 'main' ? caller.orgId : null;
    for (const id of changed) {
      try {
        await database.transaction(databaseCaller(caller, orgId), async (trx) => {
          if (caller.kind === 'job') await ports.release.changed(portFor(trx, caller), id);
          else if (entry !== undefined) {
            const { port } = contextFor(frameOf(trx, caller, new Set()), { entry, orgId });
            await ports.release.changed(port, id);
          }
        });
      } catch (error) {
        log.error({ error, approval_id: id }, 'A changed approval could not be closed');
      }
    }
  }

  /** The audit row of an approved request that did not run. The row of the approval says which operation. */
  async function logNotRun(
    caller: Extract<ApiCaller, { kind: 'job' }>,
    approvalId: string,
    outcome: 'refused' | 'failed',
    refusal?: Refusal,
  ): Promise<void> {
    const { orgId } = caller;
    await database.transaction(databaseCaller(caller, orgId), async (trx) => {
      const operation = await operationAsked(trx, server, orgId, approvalId);
      const entry = operation === undefined ? undefined : routes.entry(operation);
      if (entry === undefined) return;
      const record = { kind: 'approval', id: approvalId };
      await writeAudit(trx, {
        entry,
        caller,
        orgId,
        outcome,
        refusal,
        record,
        details: { approval_id: approvalId },
      });
    });
  }

  async function logCall(row: CallRow): Promise<void> {
    const orgId = server === 'main' ? row.caller.orgId : null;
    await database.transaction(databaseCaller(row.caller, orgId), (trx) => writeCall(trx, row));
  }

  const pipeline: Pipeline = {
    async call(request) {
      const { caller } = request;
      const started = clock.now().getTime();
      const entry = routes.entry(request.operation);
      const operationName = entry?.name ?? 'unknown';
      const tracer = options.tracer ?? pipelineTracerOf(pipeline);
      const activeSpan = currentApiSpan();
      const requestId = currentApiRequestId();
      const parsedRequestTrace = parseTraceparent(request.traceContext);
      const parent = parsedRequestTrace ?? activeSpan?.context ?? null;
      const span = tracer?.enabled
        ? tracer.startSpan(`operation ${operationName}`, {
            kind: SPAN_KIND_INTERNAL,
            parent,
            attributes: {
              'superseo.operation': operationName,
              'superseo.caller_kind': caller.kind,
              ...(server === 'main' ? { 'superseo.org_id': caller.orgId } : {}),
              ...(entry === undefined ? {} : { 'superseo.effect': entry.effect }),
              ...(requestId === undefined ? {} : { 'superseo.request_id': requestId }),
            },
          })
        : null;
      const traceContext =
        parsedRequestTrace !== null ? formatTraceparent(parsedRequestTrace) : (span?.traceparent ?? null);
      const timings: CallTimings | null =
        span === null
          ? null
          : { dbMs: 0, providerMs: 0, modelMs: 0, sawDb: false, sawProvider: false, sawModel: false };
      let outcome: Outcome = 'failed';
      let refusal: Refusal | undefined;
      let faultError: unknown;
      const changed = new Set<string>();
      let prepared: Prepared | undefined;
      try {
        await takeRate(caller);
        if (request.malformed !== undefined) throw request.malformed;
        prepared = await prepare(request.operation, request.input, caller, productOf(caller));
        const answer = await attempt(request, prepared, changed, traceContext, timings);
        outcome = answer.status;
        return caller.kind === 'person_agent' ? cutAnswer(answer, request) : answer;
      } catch (error) {
        noteChanged(error, changed);
        if (error instanceof NeedsConfirm) {
          outcome = 'needs_confirm';
          if (prepared !== undefined) await logAsked(caller, prepared);
          await logUndone(caller, entry, outcome, request.input);
          return { status: 'needs_confirm', would: error.would };
        }
        if (error instanceof RefusedError) {
          outcome = 'refused';
          refusal = error.refusal;
          // A flood of refused calls must not become a flood of rows.
          if (refusal.reason !== 'limit') await logUndone(caller, entry, outcome, request.input, refusal);
          return { status: 'refused', refusal };
        }
        faultError = error;
        if (!(error instanceof UnbuiltOperationError)) {
          log.error({ error, operation: request.operation }, 'A call failed');
          await logUndone(caller, entry, 'failed', request.input).catch((logging: unknown) =>
            log.error({ error: logging, operation: request.operation }, 'A failed call has no audit row'),
          );
        }
        throw error;
      } finally {
        if (span !== null) {
          const resolvedOrgId = prepared?.orgId ?? (server === 'main' ? caller.orgId : null);
          const dbOnlyMs =
            timings === null ? 0 : Math.max(0, timings.dbMs - timings.providerMs - timings.modelMs);
          span.setAttributes({
            'superseo.outcome': outcome,
            ...(resolvedOrgId === null ? {} : { 'superseo.org_id': resolvedOrgId }),
            ...(timings?.sawDb ? { 'db.duration_ms': Math.round(dbOnlyMs * 1000) / 1000 } : {}),
            ...(timings?.sawProvider
              ? { 'provider.duration_ms': Math.round(timings.providerMs * 1000) / 1000 }
              : {}),
            ...(timings?.sawModel ? { 'model.duration_ms': Math.round(timings.modelMs * 1000) / 1000 } : {}),
          });
          if (faultError !== undefined) {
            span.setStatus(SPAN_STATUS_ERROR, formatSpanError(faultError));
          } else {
            span.setStatus(SPAN_STATUS_OK);
          }
          span.end();
        }
        await closeChanged(caller, entry, changed);
        if (caller.kind === 'person_agent') {
          await logCall({
            caller,
            tool: request.tool ?? 'api',
            entry: entry ?? null,
            outcome,
            refusal,
            durationMs: clock.now().getTime() - started,
          });
        }
      }
    },

    async runApproved(caller, approvalId) {
      const { orgId } = caller;
      const changed = new Set<string>();
      try {
        return await database.transaction(databaseCaller(caller, orgId), async (trx) => {
          const port = portFor(trx, caller);
          const notes = noNotes();
          const { operation, data } = await runApproved(
            frameOf(trx, caller, changed),
            port,
            approvalId,
            notes,
          );
          log.info({ operation, approval_id: approvalId }, 'An approved request ran');
          return { status: 'ok', data, ...(notes.event === undefined ? {} : { event: notes.event }) };
        });
      } catch (error) {
        noteChanged(error, changed);
        if (error instanceof RefusedError) {
          await logNotRun(caller, approvalId, 'refused', error.refusal);
          await closeChanged(caller, undefined, changed);
          return { status: 'refused', refusal: error.refusal };
        }
        if (!(error instanceof UnbuiltOperationError)) {
          await logNotRun(caller, approvalId, 'failed').catch((logging: unknown) =>
            log.error({ error: logging, approval_id: approvalId }, 'A failed run has no audit row'),
          );
        }
        throw error;
      }
    },

    logTool: (caller, row) => logCall({ caller, entry: null, ...row }),
  };
  return pipeline;
}

async function organizationExists(trx: Trx, orgId: string): Promise<void> {
  const found = await trx.selectFrom('organizations').select('id').where('id', '=', orgId).executeTakeFirst();
  if (found === undefined) throw refuse.notFound('organization');
}

/** The one product that a platform agent works for. */
const productOf = (caller: ApiCaller): string | null =>
  caller.kind === 'platform_agent' ? caller.productId : null;

function inScope(only: string | null, productId: string | null): void {
  if (only !== null && productId !== null && only !== productId) throw refuse.scope();
}

function noteChanged(error: unknown, changed: Set<string>): void {
  if (error instanceof ChangedApprovalError) changed.add(error.approvalId);
}

/**
 * The database cannot hold the character U+0000 in text, nor half of a pair in JSON. Text that was copied from
 * a page or a file may have one. The walk has no recursion: how deep an input is nested is the caller's choice.
 */
function checkText(input: unknown, name = 'input'): void {
  interface Held {
    readonly value: unknown;
    readonly key: string;
    readonly inside: Held | null;
  }
  const cannotBeKept = (text: string): boolean => text.includes('\u0000') || /\p{Surrogate}/u.test(text);
  const refused = (at: Held, what: string): RefusedError => {
    const path: string[] = [];
    for (let held = at; held.inside !== null; held = held.inside) path.unshift(held.key);
    return refuse.invalid(path.join('.') || name, `${what} a character that cannot be kept.`);
  };
  const waits: Held[] = [{ value: input, key: '', inside: null }];
  for (let next = waits.pop(); next !== undefined; next = waits.pop()) {
    const { value } = next;
    if (typeof value === 'string' && cannotBeKept(value)) throw refused(next, 'It holds');
    if (typeof value !== 'object' || value === null) continue;
    for (const [key, held] of Object.entries(value)) {
      if (cannotBeKept(key)) throw refused(next, 'A name in it holds');
      waits.push({ value: held, key, inside: next });
    }
  }
}

/** Whether the caller gave no product. A contract may say what that means with a default, which is no word of theirs. */
const isLeftOut = (rawInput: unknown): boolean =>
  typeof rawInput !== 'object' ||
  rawInput === null ||
  !('product_id' in rawInput) ||
  rawInput.product_id === undefined;

const productIn = (input: Record<string, unknown>): string | null =>
  typeof input.product_id === 'string' ? input.product_id : null;

/** What a handler with no `acts_on` acts on: the ids of its input that have these names. */
function namedIn(input: Record<string, unknown>): ActsOn {
  const text = (value: unknown) => (typeof value === 'string' ? value : null);
  return {
    product_id: text(input.product_id),
    venue_id: text(input.venue_id),
    account_id: text(input.account_id),
  };
}

const withoutSecrets = (contract: OperationContract, input: Record<string, unknown>) =>
  wire(
    mapTagged(contract.input, input, (tag, value) => (tag.kind === 'secret' ? leaveOut : value)),
  ) as Record<string, unknown>;

function inputOf(contract: OperationContract, stored: unknown): Record<string, unknown> {
  const parsed = contract.input.safeParse(stored);
  if (!parsed.success)
    throw refuse.state('no longer valid', 'What was asked no longer fits. Ask for it again.');
  return parsed.data as Record<string, unknown>;
}

function invalidInput(error: z.ZodError): RefusedError {
  const issue = error.issues[0];
  if (issue === undefined) return refuse.invalid('input', 'The input is wrong.');
  const at = [...issue.path];
  if (issue.code === 'unrecognized_keys') at.push(issue.keys[0] ?? '');
  const field = at.map(String).join('.') || 'input';
  return refuse.invalid(field, issue.message);
}

const uuidOrNull = (value: unknown): string | null =>
  typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : null;

/** Formats an error for a span status without leaking PostgreSQL row values or details. */
function formatSpanError(error: unknown): string {
  if (!(error instanceof Error)) return 'operation failed';
  const { code, constraint, table } = error as { code?: unknown; constraint?: unknown; table?: unknown };
  if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
    const parts = ['PostgreSQL', code];
    if (typeof table === 'string' && table !== '') parts.push(table);
    if (typeof constraint === 'string' && constraint !== '') parts.push(constraint);
    return parts.join(' ');
  }
  return error.message.split('\n', 1)[0] ?? 'operation failed';
}

/** `facts` is `fact`, `opportunities` is `opportunity`, `sequence_messages` is `sequence_message`. */
export function singular(table: string): string {
  if (table.endsWith('ies')) return `${table.slice(0, -3)}y`;
  return table.endsWith('s') && !table.endsWith('ss') ? table.slice(0, -1) : table;
}
