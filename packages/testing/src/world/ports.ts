/**
 * A fake of every port, for the tests of the operations. Each keeps what it was asked. A test sets how one
 * answers before it makes the call.
 */
import { createHash } from 'node:crypto';
import type {
  AutonomyRowKey,
  BreakpointKey,
  GuardrailCheckKey,
} from '@superseo/api-contract/manifest/guardrails';
import { machinesOfWork } from '@superseo/api-contract/manifest/machines/index.a';
import { machinesB } from '@superseo/api-contract/manifest/machines/index.b';
import { recordMachines } from '@superseo/api-contract/manifest/machines/index.c';
import type { Machine, MachineTransition } from '@superseo/api-contract/manifest/machines/shape.b';
import { refuse } from '@superseo/api-contract/ops';
import type {
  ActsOn,
  ApprovedItem,
  CheckResult,
  MachinePort,
  ModelAsk,
  ModelPort,
  PortCall,
  Ports,
  QueuedJob,
  RecordRef,
  ReleaseItem,
  StandingTripKey,
} from '@superseo/api-contract/ports';
import type { Clock, IdSource, Refusal } from '@superseo/api-contract/primitives';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { createFakeFiles } from '../fakes/files.ts';

const day = 86_400_000;
const appOrigin = 'https://app.superseo.example';

// ---------------------------------------------------------------------------------------------- machines

const machines: readonly Machine[] = [
  ...Object.values(machinesOfWork),
  ...machinesB,
  ...Object.values(recordMachines),
];

function machineOf(table: string): Machine & { state_column: string } {
  // `tasks` has two: the task's own, and that of its gates, which are no state column.
  const machine = machines.find((entry) => entry.table === table);
  if (machine === undefined || machine.state_column === null) throw new Error(`${table} has no machine`);
  return machine as Machine & { state_column: string };
}

/** The rows of the machine that allow the change for the operation that runs. */
function allowed(
  machine: Machine,
  from: string | null,
  to: string,
  call: PortCall<Trx>,
  operation: string,
): MachineTransition[] {
  return machine.transitions.filter((row) => {
    if (!row.to.includes(to)) return false;
    if (from === null ? row.from.length > 0 : !row.from.includes(from)) return false;
    if (row.lands === 'same' && from !== to) return false;
    if (row.lands === 'other' && from === to) return false;
    if (call.caller.kind === 'job' && row.operations.length === 0) return true;
    return (row.operations as readonly string[]).includes(operation);
  });
}

async function writeEvent(
  call: PortCall<Trx>,
  rows: readonly MachineTransition[],
  change: { event?: string; params?: Readonly<Record<string, unknown>> },
  about: { record: RecordRef; product_id: string | null; from: string | null; to: string },
): Promise<number | null> {
  const names = [...new Set(rows.flatMap((row) => row.events))];
  if (change.event === undefined && names.length > 1) {
    throw new Error(`Say which event: ${names.join(', ')}`);
  }
  const name = change.event ?? names[0];
  if (name === undefined) return null;
  return call.emit({
    name: name as Parameters<typeof call.emit>[0]['name'],
    record: about.record,
    product_id: about.product_id,
    state_before: about.from,
    state_after: about.to,
    ...(change.params === undefined ? {} : { params: change.params }),
  });
}

const singular = (table: string): string =>
  table.endsWith('ies') ? `${table.slice(0, -3)}y` : table.replace(/([^s])s$/, '$1');
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);

/** Holds every change to the manifest of its machine, as the real one does, without the guards in words. */
export function createFakeMachines(): MachinePort<Trx> {
  return {
    async transition(call, change) {
      const machine = machineOf(change.table);
      const table = sql.table(change.table);
      const column = sql.ref(machine.state_column);
      const held = await sql<{ state: string }>`
        select ${column} as state from ${table} where id = ${change.id} for update`.execute(call.trx);
      const from = held.rows[0]?.state;
      if (from === undefined) throw refuse.notFound(machine.record.toLowerCase());
      const operation = change.as ?? call.operation;
      const rows = allowed(machine, from, change.to, call, operation);
      if (rows.length === 0 || (change.from !== undefined && !change.from.includes(from))) {
        throw refuse.state(from, `${machine.record} is ${from}. ${operation} cannot make it ${change.to}.`);
      }
      const sets = Object.entries({ ...change.set, [machine.state_column]: change.to }).map(
        ([name, value]) => sql`${sql.ref(name)} = ${value}`,
      );
      const written = await sql<Record<string, unknown>>`
        update ${table} set ${sql.join(sets)} where id = ${change.id} returning *`.execute(call.trx);
      const row = written.rows[0] ?? {};
      const event = await writeEvent(call, rows, change, {
        record: { kind: singular(change.table), id: change.id },
        product_id: text(row.product_id),
        from,
        to: change.to,
      });
      return { from, to: change.to, row, event };
    },
    async created(call, made) {
      const rows = allowed(machineOf(made.table), null, made.state, call, call.operation);
      if (rows.length === 0)
        throw new Error(`${call.operation} makes no row of ${made.table} in ${made.state}`);
      return writeEvent(call, rows, made, {
        record: { kind: singular(made.table), id: made.id },
        product_id: made.product_id ?? null,
        from: null,
        to: made.state,
      });
    },
  };
}

// ------------------------------------------------------------------------------------ release, autonomy

const hash = (payload: unknown): string => createHash('sha256').update(JSON.stringify(payload)).digest('hex');

type ReleaseAnswer = 'pending_approval' | 'released' | Refusal;

export function createFakeRelease(options: { clock: Clock; ids: IdSource }) {
  const { clock, ids } = options;
  const asked: { operation: string; item: ReleaseItem }[] = [];
  const trips: { trip: StandingTripKey; record: RecordRef }[] = [];
  const changed: string[] = [];
  const caught: { operation: string; acts_on: ActsOn; item: ReleaseItem | null }[] = [];
  const rows = new Map<
    string,
    { operation: string; item: ApprovedItem; payload_is: 'item' | 'input'; state: string }
  >();
  let answer: ReleaseAnswer = 'pending_approval';
  let catches: AutonomyRowKey | BreakpointKey | null = null;
  let paused: string[] = [];

  function store(
    operation: string,
    item: Partial<ReleaseItem>,
    payload: ReleaseItem['payload'],
    is: 'item' | 'input',
  ) {
    const id = ids.next();
    const standing = item.standing_kind == null || answer !== 'released' ? null : ids.next();
    const approved: ApprovedItem = {
      approval_id: id,
      kind: is === 'input' ? 'breakpoint' : standing === null ? 'item' : 'standing',
      standing_approval_id: standing,
      payload,
      payload_hash: hash(payload),
      product_id: item.product_id ?? null,
      record: item.record ?? null,
      draft_version_id: item.draft_version_id ?? null,
      leaves_at: clock.now(),
    };
    rows.set(id, { operation, item: approved, payload_is: is, state: 'pending' });
    const fingerprint = approved.payload_hash.slice(0, 8);
    const link = `${appOrigin}/approve/${id}`;
    return {
      approved,
      request: {
        id,
        state: 'pending' as const,
        fingerprint,
        expires_at: new Date(clock.now().getTime() + 7 * day).toISOString(),
        link,
      },
    };
  }

  const release: Ports<Trx>['release'] = {
    async decide(call, item) {
      asked.push({ operation: call.operation, item });
      if (typeof answer === 'object') return { outcome: 'refused', refusal: answer };
      const { approved, request } = store(call.operation, item, item.payload, 'item');
      if (answer === 'pending_approval') return { outcome: 'pending_approval', approval: request };
      return {
        outcome: 'released',
        item: approved,
        released_under: {
          standing_approval_id: approved.standing_approval_id ?? approved.approval_id,
          approval_id: approved.approval_id,
          fingerprint: request.fingerprint,
          leaves_at: approved.leaves_at.toISOString(),
          link: request.link,
        },
      };
    },
    async redeem(_call, approvalId) {
      const row = rows.get(approvalId);
      if (row === undefined) throw refuse.notFound('approval request');
      if (row.state !== 'approved') throw refuse.state(row.state, `The request is ${row.state}.`);
      row.state = 'used';
      return { operation: row.operation, item: row.item, payload_is: row.payload_is };
    },
    async changed(_call, approvalId) {
      changed.push(approvalId);
    },
    async trip(_call, trip) {
      trips.push(trip);
      return { paused };
    },
  };

  const autonomy: Ports<Trx>['autonomy'] = {
    async decide(call, { input, acts_on, item }) {
      caught.push({ operation: call.operation, acts_on, item });
      if (catches === null) return { outcome: 'go' };
      const { request } = store(
        call.operation,
        item ?? {},
        item?.payload ?? input,
        item === null ? 'input' : 'item',
      );
      return { outcome: 'pending_approval', caught_by: catches, approval: request };
    },
  };

  return {
    release,
    autonomy,
    /** The real steps, with a note of what they were asked in the three lists below. */
    watching(real: Pick<Ports<Trx>, 'release' | 'autonomy'>): Pick<Ports<Trx>, 'release' | 'autonomy'> {
      return {
        release: {
          decide(call, item) {
            asked.push({ operation: call.operation, item });
            return real.release.decide(call, item);
          },
          redeem: (call, approvalId) => real.release.redeem(call, approvalId),
          changed(call, approvalId) {
            changed.push(approvalId);
            return real.release.changed(call, approvalId);
          },
          trip(call, trip) {
            trips.push(trip);
            return real.release.trip(call, trip);
          },
        },
        autonomy: {
          decide(call, about) {
            caught.push({ operation: call.operation, acts_on: about.acts_on, item: about.item });
            return real.autonomy.decide(call, about);
          },
        },
      };
    },
    /** Each item that a `person` line asked to release. */
    asked: asked as readonly (typeof asked)[number][],
    /** Each call the autonomy step was asked about. */
    considered: caught as readonly (typeof caught)[number][],
    trips: trips as readonly (typeof trips)[number][],
    /** The approvals that were closed because their stored payload had changed. */
    changed: changed as readonly string[],
    /** What `decide` answers from now on. At first every item waits for a person. */
    answerWith(next: ReleaseAnswer): void {
      answer = next;
    },
    /** From now on the autonomy step catches every call of an agent, by this row or breakpoint. */
    catchBy(row: AutonomyRowKey | BreakpointKey | null): void {
      catches = row;
    },
    /** The standing approvals that the next trips say they paused. */
    pausesOnTrip(standingApprovalIds: string[]): void {
      paused = standingApprovalIds;
    },
    /** A person approves the row, so that `ctx.runApproved` can run it. */
    approve(approvalId: string): void {
      const row = rows.get(approvalId);
      if (row === undefined) throw new Error(`No request ${approvalId}`);
      row.state = 'approved';
    },
  };
}

// ------------------------------------------------------------------------------------------- the others

/** Kept with the transaction, not in the queue: a test reads which jobs an operation asked for. */
function createFakeJobs() {
  const added: QueuedJob[] = [];
  const port: Ports<Trx>['jobs'] = {
    async add(_trx, job) {
      added.push(job);
    },
  };
  return {
    port,
    /** All of them, with the `event.dispatch` that each event queues. */
    added: added as readonly QueuedJob[],
    of: (kind: QueuedJob['kind']): QueuedJob[] => added.filter((job) => job.kind === kind),
  };
}

function createFakeGuardrails() {
  const changed: { record: RecordRef; product_id: string | null }[] = [];
  const checked: string[] = [];
  const state = { drafts: 0, failing: new Set<GuardrailCheckKey>() };
  const port: Ports<Trx>['guardrails'] = {
    async check(_call, { draft_version_id }) {
      checked.push(draft_version_id);
      return [...state.failing].map((check): CheckResult => ({ check, state: 'fail', flags: [] }));
    },
    async sheetChanged(_call, change) {
      changed.push(change);
      return { drafts: state.drafts };
    },
    waitingDrafts: async () => ({ drafts: state.drafts }),
  };
  return {
    port,
    changed: changed as readonly (typeof changed)[number][],
    checked: checked as readonly string[],
    /** How many waiting drafts every change touches from now on. */
    waitingDrafts(count: number): void {
      state.drafts = count;
    },
    /** The checks that fail from now on. */
    fail(...checks: GuardrailCheckKey[]): void {
      state.failing = new Set(checks);
    },
  };
}

/** Seals by turning the value around its place, so that a value of another place does not open. */
function createFakeSecrets(ids: IdSource) {
  const platform = new Map<string, string>();
  const mark = (place: { table: string; id: string }) => `sealed for ${place.table} ${place.id}:`;
  const port: Ports<Trx>['secrets'] = {
    seal: async (_call, place, value) =>
      Buffer.concat([Buffer.from(mark(place)), Buffer.from(Buffer.from(value).toString('base64'))]),
    async open(_call, place, ciphertext) {
      const all = Buffer.from(ciphertext).toString();
      if (!all.startsWith(mark(place))) throw new Error('This ciphertext belongs to another place');
      return Buffer.from(all.slice(mark(place).length), 'base64');
    },
    async setPlatformSecret(_call, place, value) {
      platform.set(`${place.table}.${place.key}`, value);
      return { id: ids.next() };
    },
    signPass: async (claims, lastsSeconds) =>
      `pass.${Buffer.from(JSON.stringify({ ...claims, lasts: lastsSeconds })).toString('base64url')}`,
  };
  return { port, platform: platform as ReadonlyMap<string, string> };
}

function createFakeModel(ids: IdSource) {
  const asked: Omit<ModelAsk<unknown>, 'output'>[] = [];
  const answers = new Map<string, unknown>();
  const port: ModelPort = {
    async ask(request) {
      const { output, ...rest } = request;
      asked.push(rest);
      if (!answers.has(request.task)) throw new Error(`Say what the model answers to ${request.task}`);
      return {
        output: output.parse(answers.get(request.task)),
        provider: 'fake',
        cost_micros: 0,
        call_id: ids.next(),
      };
    },
    embed: async ({ texts }) => ({
      model: 'fake',
      vectors: texts.map((words) => [...createHash('sha256').update(words).digest()]),
    }),
  };
  return {
    port,
    asked: asked as readonly (typeof asked)[number][],
    /** What the model answers to a task from now on. */
    answer(task: ModelAsk<unknown>['task'], output: unknown): void {
      answers.set(task, output);
    },
  };
}

type Handler<Asked> = (asked: Asked) => unknown;

/** One white 1x1 PNG pixel, matching `commands.frame.answer` when unscripted. */
const emptyFramePng =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/** An edge that waits for someone outside: a test says what comes back. */
function scripted<Asked>(what: string, fallback?: Handler<Asked>) {
  const asked: Asked[] = [];
  let handle: Handler<Asked> =
    fallback ??
    (() => {
      throw new Error(`Say what ${what} answers`);
    });
  return {
    asked: asked as readonly Asked[],
    answer(next: Handler<Asked>): void {
      handle = next;
    },
    async run(request: Asked): Promise<unknown> {
      asked.push(request);
      return handle(request);
    },
  };
}

type Second<Method> = Method extends (call: never, asked: infer Asked) => unknown ? Asked : never;

export interface FakePortsOptions {
  readonly clock: Clock;
  readonly ids: IdSource;
}

/** The fakes, and `ports`: the same as the ports that a server is assembled from. */
export function createFakePorts(options: FakePortsOptions) {
  const { clock, ids } = options;
  const release = createFakeRelease({ clock, ids });
  const jobs = createFakeJobs();
  const guardrails = createFakeGuardrails();
  const secrets = createFakeSecrets(ids);
  const files = createFakeFiles({ clock });
  const model = createFakeModel(ids);
  const browser = scripted<Second<Ports<Trx>['browser']['command']>>('the browser', (asked) => {
    if (asked.command === 'frame') {
      return {
        url: 'about:blank',
        at: clock.now().toISOString(),
        width: 1,
        height: 1,
        content_type: 'image/png',
        base64: emptyFramePng,
      };
    }
    throw new Error('Say what the browser answers');
  });
  const page = scripted<Second<Ports<Trx>['page']['intend']>>('the open page');
  const connectors = scripted<Second<Ports<Trx>['connectors']['call']>>('the provider');
  const taken: { limit: string; amount: number; who: string }[] = [];
  let retryAt: Date | null = null;

  const ports: Ports<Trx> = {
    release: release.release,
    autonomy: release.autonomy,
    machines: createFakeMachines(),
    guardrails: guardrails.port,
    secrets: secrets.port,
    jobs: jobs.port,
    files: files.files,
    model: model.port,
    browser: { command: async (_call, session) => (await browser.run(session)) as Record<string, unknown> },
    page: {
      intend: async (_call, intent) =>
        (await page.run(intent)) as Awaited<ReturnType<Ports<Trx>['page']['intend']>>,
    },
    connectors: { call: (_call, request) => connectors.run(request) },
    rates: {
      async take(limit, who) {
        taken.push({ limit: limit.name, amount: limit.amount, who });
        return retryAt === null ? { ok: true } : { ok: false, retry_at: retryAt };
      },
    },
  };
  return {
    ports,
    release,
    jobs,
    guardrails,
    secrets,
    files,
    model,
    browser,
    page,
    connectors,
    rates: {
      taken: taken as readonly (typeof taken)[number][],
      /** Every call is over its limit until this moment. Null: none is. */
      stopUntil(moment: Date | null): void {
        retryAt = moment;
      },
    },
  };
}
export type FakePorts = ReturnType<typeof createFakePorts>;
