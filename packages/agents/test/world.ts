/** The engine on a real database, with fake models, fake routes and the machine of a run as the manifest has it. */
import { runMachine } from '@superseo/api-contract/manifest/machines/run';
import { type AnyContract, operation, unbuiltContract } from '@superseo/api-contract/ops';
import type { ApiCaller, JobToQueue, MachinePort, PortCall } from '@superseo/api-contract/ports';
import { type Answer, randomIds } from '@superseo/api-contract/primitives';
import { isMainOperation } from '@superseo/api-contract/registry';
import type { Caller, Trx } from '@superseo/db';
import { json } from '@superseo/db';
import { createTestDatabase } from '@superseo/db/testing';
import { createModelLayer, type ModelProvider } from '@superseo/llm';
import modelSeed from '@superseo/llm/seed';
import { createBuild } from '@superseo/testing/builders/build';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildIdentity, buildMembership, buildOrganization } from '@superseo/testing/builders/tenancy';
import { createTestClock } from '@superseo/testing/clock';
import { createFakeModelProvider } from '@superseo/testing/fakes/model-provider';
import { sql } from 'kysely';
import { afterAll } from 'vitest';
import { z } from 'zod';
import { type AnyAgentDefinition, createCatalog } from '../src/define.ts';
import { createEngine } from '../src/engine.ts';
import type { OwnServerPort } from '../src/own-type.ts';
import type { RouteCall } from '../src/route-caller.ts';
import { type StartRun, startRun } from '../src/runs.ts';
import { agentSeed } from '../src/seed.ts';
import type { EngineAlert, EngineDeps } from '../src/session.ts';
import { readTrace } from '../src/trace.ts';
import { takeEvents, trigger } from '../src/turns.ts';
import { definitions as small } from './agents.ts';

export const owner = { kind: 'job', app: 'admin' } as const;
export type Handler = (request: RouteCall, call: PortCall<Trx>) => Promise<Answer<unknown>> | Answer<unknown>;
export const ok = (data: unknown = {}, more: Partial<Answer<unknown>> = {}): Answer<unknown> =>
  ({ status: 'ok', data, ...more }) as Answer<unknown>;
export const refused = (text = 'Not now'): Answer<unknown> => ({
  status: 'refused',
  refusal: { reason: 'state', next: { text } },
});

export const flush = () => new Promise((resolve) => setImmediate(resolve));

/** Each world has a database of its own. A file that left them behind would fill the disk run by run. */
const drops: (() => Promise<void>)[] = [];
afterAll(async () => {
  await Promise.all(drops.splice(0).map((drop) => drop()));
}, 120_000);

export async function createWorld(definitions: readonly AnyAgentDefinition[] = small) {
  const clock = createTestClock();
  const test = await createTestDatabase({ clock });
  drops.push(test.drop);
  const build = createBuild(test.owner, clock);
  await test.owner.transaction(owner, modelSeed);
  await test.owner.transaction(owner, agentSeed(definitions));
  const org = await buildOrganization(build);
  const orgId = org.id;
  const product = await buildProduct(build, { org_id: orgId, type: 'open_source' });
  const person = await buildIdentity(build);
  const member = await buildMembership(build, { org_id: orgId, identity_id: person.id, role: 'admin' });
  const orchestratorAgent = await build.row('agents', {
    org_id: orgId,
    kind: 'orchestrator',
    agent_type: 'orchestrator',
  });
  const supervisorAgent = await build.row('agents', {
    org_id: orgId,
    kind: 'supervisor',
    agent_type: 'supervisor',
    product_id: product.id,
  });

  const jobs: { job: JobToQueue; at: Date }[] = [];
  const alerts: EngineAlert[] = [];
  /** What the page of a chat showed: an entry for each text, also for one that was taken back. */
  const shown: string[] = [];
  let isNewText = true;
  const calls: RouteCall[] = [];
  const handlers = new Map<string, Handler>();

  /** The caller of a call that a person, an agent or a job makes, as the pipeline opens it. */
  const portCall = (trx: Trx, caller: ApiCaller, name: string): PortCall<Trx> => ({
    trx,
    caller,
    operation: name,
    orgId,
    clock,
    ids: randomIds,
    async emit(event) {
      const row = await trx
        .insertInto('events')
        .values({
          org_id: orgId,
          name: event.name,
          record_kind: event.record.kind,
          record_id: event.record.id,
          product_id: event.product_id ?? null,
          state_before: event.state_before ?? null,
          state_after: event.state_after ?? null,
          params: json((event.params ?? {}) as never),
          caller_kind:
            caller.kind === 'platform_agent' ? 'platform_agent' : caller.kind === 'job' ? 'job' : 'person',
        })
        .returning('number')
        .executeTakeFirstOrThrow();
      return Number(row.number);
    },
    async enqueue(job) {
      if (job.key !== undefined) {
        const before = jobs.findIndex(({ job: other }) => other.key === job.key);
        if (before >= 0) jobs.splice(before, 1);
      }
      jobs.push({ job, at: job.run_at ?? clock.now() });
    },
  });
  const jobCaller = (jobKind: string): ApiCaller =>
    ({ kind: 'job', server: 'main', channel: null, orgId, jobKind }) as ApiCaller;
  const personCaller = {
    kind: 'person',
    server: 'main',
    channel: 'app',
    orgId,
    identityId: person.id,
    membershipId: member.id,
    role: 'admin',
  } as unknown as ApiCaller;
  const asJob: EngineDeps['asJob'] = ({ jobKind }, work) =>
    test.api.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
      work(portCall(trx, jobCaller(jobKind), jobKind)),
    );
  const asPerson = <Result>(name: string, work: (call: PortCall<Trx>) => Promise<Result>) => {
    const caller: Caller = { kind: 'person', app: 'app', orgId, identityId: person.id, role: 'admin' };
    return test.api.transaction(caller, (trx) => work(portCall(trx, personCaller, name)));
  };

  /** The rows of 21 section 15, with who may make each change. */
  const whoIs = (caller: ApiCaller): string[] =>
    caller.kind === 'job'
      ? ['job']
      : caller.kind === 'platform_agent'
        ? [caller.agentType]
        : ['member', 'admin'];
  const machines: MachinePort<Trx> = {
    async transition(call, { table, id, to, set = {} }) {
      const held = await sql<{
        state: string;
      }>`select state from ${sql.table(table)} where id = ${id} for update`.execute(call.trx);
      const from = held.rows[0]?.state ?? '';
      if (table === 'runs') {
        const row = runMachine.transitions.find(
          (one) =>
            (one.from as readonly string[]).includes(from) &&
            (one.to as readonly string[]).includes(to) &&
            whoIs(call.caller).some((who) => (one.who as readonly string[]).includes(who)),
        );
        if (row === undefined) throw new Error(`${call.caller.kind} cannot make a run that is ${from} ${to}`);
      }
      const sets = Object.entries({ ...set, state: to }).map(
        ([name, value]) => sql`${sql.ref(name)} = ${value}`,
      );
      const { rows } = await sql<Record<string, unknown>>`
        update ${sql.table(table)} set ${sql.join(sets)} where id = ${id} returning *`.execute(call.trx);
      const row = rows[0] ?? {};
      const name = runMachine.transitions.find(
        ({ from: a, to: b }) =>
          (a as readonly string[]).includes(from) && (b as readonly string[]).includes(to),
      )?.events[0];
      const event =
        table === 'runs' && name !== undefined
          ? await call.emit({
              name,
              record: { kind: 'run', id },
              product_id: row.product_id as string | null,
              state_before: from,
              state_after: to,
            })
          : null;
      return { from, to, row, event };
    },
    async created(call, { table, id, state, product_id }) {
      if (table !== 'runs') return null;
      return call.emit({
        name: 'run.queued',
        record: { kind: 'run', id },
        product_id: product_id ?? null,
        state_after: state,
      });
    },
  };

  const anthropic = createFakeModelProvider({ id: 'anthropic', clock });
  const gemini = createFakeModelProvider({ id: 'gemini', clock });
  /** The routes begin at one of the two, so a script is given to both, which take from one list. */
  const script: typeof anthropic.script = (task, ...answers) => {
    const left = [...answers];
    const next: (typeof answers)[number] = (request) => {
      const one = left.length > 1 ? left.shift() : left[0];
      if (one === undefined) throw new Error(`Nothing is scripted for ${task}`);
      return typeof one === 'function' ? one(request) : one;
    };
    anthropic.script(task, next);
    gemini.script(task, next);
  };
  const asked = (task: string) => [...anthropic.asked(task), ...gemini.asked(task)];
  const providers: ModelProvider[] = [anthropic, gemini];
  const model = createModelLayer({
    database: test.api,
    platform: test.admin,
    providers,
    clock,
    ids: randomIds,
    hooks: { budgetCrossed: async () => {}, alert: () => {}, queueShadow: null },
  });

  const unbuilt: string = 'product.list';
  const contractOf = (name: string): AnyContract =>
    isMainOperation(name) && name !== unbuilt
      ? operation({ input: z.looseObject({ id: z.string().optional() }), output: z.unknown() } as never)
      : unbuiltContract;

  let ownServer: OwnServerPort | null = null;
  const deps: EngineDeps = {
    database: test.api,
    machines,
    catalog: createCatalog(definitions),
    agentsOn: true,
    asJob,
    model,
    routes: {
      async call(request) {
        calls.push(request);
        if (request.caller.kind === 'person_agent') {
          const handler = handlers.get(request.operation);
          if (handler === undefined) return ok({ done: request.operation });
          const caller: Caller = {
            kind: 'person_agent',
            app: 'app',
            orgId,
            identityId: request.caller.identityId,
            role: request.caller.role ?? undefined,
          };
          return test.api.transaction(caller, async (trx) =>
            handler(request, portCall(trx, request.caller, request.operation)),
          );
        }
        // As the pipeline does. A definition that calls what its type does not hold would only be refused there.
        if (!('operations' in request.caller) || !request.caller.operations.has(request.operation)) {
          throw new Error(`${JSON.stringify(request.caller)} does not hold ${request.operation}`);
        }
        const handler = handlers.get(request.operation);
        if (handler === undefined) return ok({ done: request.operation });
        const caller: Caller = { kind: 'platform_agent', app: 'app', orgId, productId: product.id };
        return test.api.transaction(caller, async (trx) =>
          handler(request, portCall(trx, request.caller, request.operation)),
        );
      },
    },
    contracts: (name) => contractOf(name),
    get ownServer() {
      return ownServer;
    },
    clock,
    ids: randomIds,
    hooks: {
      alert: (alert) => void alerts.push(alert),
      chatText(_about, part) {
        if (part.type !== 'text') isNewText = true;
        else if (isNewText) {
          shown.push(part.text);
          isNewText = false;
        } else shown[shown.length - 1] += part.text;
      },
    },
  };
  const engine = createEngine(deps);

  handlers.set('run.start', async ({ input, caller }, call) => {
    const { agent_type, brief, mode, own_type_id } = input as Record<string, unknown>;
    const { runId, event } = await startRun(call, deps, {
      orgId,
      agent:
        own_type_id === undefined ? { type: agent_type as 'drafter' } : { ownTypeId: String(own_type_id) },
      productId: product.id,
      parentRunId: 'runId' in caller ? (caller.runId as string) : null,
      trigger: 'parent',
      brief,
      mode: (mode as string | undefined) ?? null,
    });
    return ok({ run_id: runId }, { event: event ?? undefined });
  });

  /** Advances the clock while a call waits on it. */
  async function settled<Result>(work: Promise<Result>): Promise<Result> {
    let done = false;
    const watched = work.finally(() => {
      done = true;
    });
    watched.catch(() => {});
    while (!done) {
      await flush();
      if (!done && clock.waiting > 0) await clock.advance(500);
    }
    return watched;
  }

  const world = {
    clock,
    test,
    build,
    orgId,
    productId: product.id,
    personId: person.id,
    memberId: member.id,
    supervisorId: supervisorAgent.id,
    orchestratorId: orchestratorAgent.id,
    jobs,
    alerts,
    shown,
    calls,
    handlers,
    deps,
    engine,
    anthropic,
    gemini,
    script,
    asked,
    asJob,
    asPerson,
    settled,
    useOwnServer(port: OwnServerPort) {
      ownServer = port;
    },
    made: (name: string) => calls.filter(({ operation: one }) => one === name),
    work: (runId: string) => settled(engine.work({ orgId, runId })),
    start: (asking: Partial<StartRun> & Pick<StartRun, 'agent'>) =>
      asJob({ orgId, jobKind: 'run.trigger' }, (call) =>
        startRun(call, deps, { orgId, productId: product.id, trigger: 'event', ...asking }),
      ).then(({ runId }) => runId),
    draft: (more: Record<string, unknown> = {}, asking: Partial<StartRun> = {}) =>
      world.start({ agent: { type: 'drafter' }, brief: { task_id: randomIds.next(), ...more }, ...asking }),
    async run(id: string) {
      const trace = await test.owner.transaction(owner, (trx) => readTrace(trx, orgId, id));
      if (trace === null) throw new Error('There is no such run');
      return { ...trace, result: trace.pieces.findLast(({ kind }) => kind === 'result')?.content };
    },
    pauseAgents: (paused: boolean) =>
      world.query((trx) =>
        trx
          .updateTable('org_settings')
          .set({ agents_paused: paused, agents_paused_at: paused ? clock.now() : null })
          .where('org_id', '=', orgId)
          .execute(),
      ),
    query: <Result>(work: (trx: Trx) => Promise<Result>) => test.owner.transaction(owner, work),
    /** Hands the new events to the agents, as the dispatcher does. */
    lastEvent: 0,
    async dispatch() {
      const rows = await world.query((trx) =>
        trx
          .selectFrom('events')
          .select(['number', 'name', 'record_kind', 'record_id', 'product_id'])
          .where('org_id', '=', orgId)
          .where('number', '>', world.lastEvent as never)
          .orderBy('number')
          .execute(),
      );
      const events = rows.map((row) => ({ ...row, number: Number(row.number) }));
      world.lastEvent = events.at(-1)?.number ?? world.lastEvent;
      await asJob({ orgId, jobKind: 'event.dispatch' }, (call) => takeEvents(call, deps, orgId, events));
    },
    /** Works every job that is due, and what comes of it. */
    async drain(most = 60) {
      for (let worked = 0; worked < most; worked += 1) {
        await world.dispatch();
        const next = jobs.findIndex(({ at }) => at <= clock.now());
        if (next < 0) return;
        const [{ job } = { job: undefined }] = jobs.splice(next, 1);
        const payload = job?.payload as { run_id: string; event_number: number };
        if (job?.kind === 'run.step') await world.work(payload.run_id);
        else await settled(trigger(deps, orgId, payload.event_number));
      }
      throw new Error('The jobs go round in circles');
    },
    emit: (event: Parameters<PortCall<Trx>['emit']>[0]) =>
      asJob({ orgId, jobKind: 'event.dispatch' }, (call) => call.emit(event)),
  };
  return world;
}
export type World = Awaited<ReturnType<typeof createWorld>>;
