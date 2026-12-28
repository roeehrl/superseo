/** Held calls: superseo_watch and superseo_wait. */
import { codonic, createTestApp, people, staff, type TestApp } from '@superseo/api/testing';
import { RefusedError } from '@superseo/api-contract/ops';
import type { PersonAgentCaller } from '@superseo/api-contract/ports';
import { buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { silentLog } from '../../log.ts';
import { createDispatcher, type Dispatcher } from '../dispatcher.ts';
import { announceProgress, type Hub } from '../hub.ts';
import { byToken, hubFor, jobIn, someId, tell, until } from './parts.ts';

let app: TestApp;
let hub: Hub;
let dispatcher: Dispatcher;
let agent: PersonAgentCaller;
beforeAll(async () => {
  app = await createTestApp();
  hub = hubFor(app);
  dispatcher = createDispatcher({
    system: app.database.system,
    database: app.database.api,
    redis: app.main.api.redis,
    clock: app.clock,
    log: silentLog,
    consumers: [],
  });
});
afterAll(() => app.close());
beforeEach(async () => {
  // A login of its own for each test: its places are counted in Redis, which the tests share.
  const client = await buildMcpClient(app.build, {});
  const login = await buildLogin(app.build, {
    id: someId(),
    org_id: codonic.id,
    client_id: client.id,
    identity_id: people.dana.identityId,
  });
  agent = {
    ...((await byToken(app, people.dana.identityId, 'operate')) as PersonAgentCaller),
    loginId: login.id,
  };
});

const run = (state = 'running') =>
  app.build.row('runs', {
    org_id: codonic.id,
    agent_type: 'learner',
    trigger: 'event',
    state,
    budget_micros: 1_000_000,
    max_steps: 40,
    ...(state === 'done' ? { finished_at: app.clock.now() } : {}),
  });

test('a watch answers at once with what is there, and else with the next event', async () => {
  const after = await hub.newest(agent);
  await tell(app);
  expect((await hub.watch(agent, { after })).events).toHaveLength(1);

  const next = hub.watch(agent, { names: ['approval.*'] });
  await until(() => app.clock.waiting === 1);
  await tell(app);
  const number = await tell(app, { name: 'approval.requested', record: { kind: 'approval', id: someId() } });
  await dispatcher.drain();
  expect(await next).toMatchObject({
    missed: false,
    cursor: number,
    events: [{ name: 'approval.requested' }],
  });
  expect(app.clock.waiting).toBe(0);
});

test('a watch ends after 50 seconds with its cursor, also when more was asked', async () => {
  const after = await hub.newest(agent);
  let answered = false;
  const quiet = hub.watch(agent, { forMs: 600_000 }).finally(() => {
    answered = true;
  });
  await until(() => app.clock.waiting === 1);
  await app.clock.advance(25_000);
  await until(() => app.clock.waiting === 1);
  await app.clock.advance(24_999);
  expect(answered).toBe(false);
  await app.clock.advance(1);
  expect(await quiet).toMatchObject({ missed: false, events: [], cursor: after });
});

test('without a dispatcher a watch still finds the event at its next look', async () => {
  const quiet = hub.watch(agent, {});
  await until(() => app.clock.waiting === 1);
  const number = await tell(app);
  await app.clock.advance(25_000);
  expect((await quiet).cursor).toBe(number);
  await dispatcher.drain();
});

test('a cursor behind the kept window answers missed at once', async () => {
  const newest = await hub.newest(agent);
  expect(await hub.watch(agent, { after: newest + 100 })).toMatchObject({ missed: true, cursor: newest });
});

test('a wait follows a run to its end, with its steps and events as progress lines', async () => {
  const { id } = await run();
  const step = (seq: number, name: string, state = 'done') =>
    app.build.row('run_steps', { org_id: codonic.id, run_id: id, seq, kind: 'tool_call', name, state });
  await step(1, 'browser.fetch');
  const lines: string[] = [];
  let reads = 0;
  const waited = hub.follow(agent, {
    records: [{ kind: 'run', id }],
    onLine: (line) => lines.push(line),
    async read() {
      reads += 1;
      const row = await app.find('runs', id);
      return { done: row?.state === 'done', value: row?.state };
    },
  });
  await until(() => lines.length === 1 && app.clock.waiting === 1);
  // Another run is no reason to look.
  const before = reads;
  await announceProgress(app.main.api.redis, codonic.id, { kind: 'run', id: someId() });
  await step(2, 'source.finding_list', 'running');
  await announceProgress(app.main.api.redis, codonic.id, { kind: 'run', id });
  await until(() => lines.length === 2 && app.clock.waiting === 1);
  expect(reads).toBe(before + 1);

  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('runs')
      .set({ state: 'done', finished_at: app.clock.now() })
      .where('id', '=', id)
      .execute(),
  );
  const number = await tell(app, {
    name: 'run.done',
    record: { kind: 'run', id },
    state_before: 'running',
    state_after: 'done',
  });
  await dispatcher.drain();
  expect(await waited).toEqual({ done: true, value: 'done', lines, cursor: number });
  const at = app.clock.now().toISOString();
  expect(lines).toEqual([
    `${at} step 1: tool call browser.fetch, done`,
    `${at} step 2: tool call source.finding_list, running`,
    `${at} run.done: running to done`,
  ]);
});

test('a wait that is not done in time says how it stands, and where to go on', async () => {
  const id = someId();
  const start = await hub.newest(agent);
  const waited = hub.follow(agent, {
    records: [{ kind: 'approval', id }],
    after: start,
    forMs: 3000,
    read: async () => ({ done: false, value: 'pending' }),
  });
  await until(() => app.clock.waiting === 1);
  await app.clock.advance(3000);
  expect(await waited).toEqual({ done: false, value: 'pending', lines: [], cursor: start });
});

test('a caller who goes away ends the wait', async () => {
  const gone = new AbortController();
  const waited = hub.watch(agent, { signal: gone.signal });
  await until(() => app.clock.waiting === 1);
  gone.abort();
  expect(await waited).toMatchObject({ events: [] });
  expect(app.clock.waiting).toBe(0);
});

test('a login holds four waits at a time, and a place is given back', async () => {
  const stop = new AbortController();
  const wait = (forMs?: number) =>
    hub.follow(agent, {
      records: [],
      forMs,
      signal: stop.signal,
      read: async () => ({ done: false, value: null }),
    });
  const four = [wait(), wait(), wait(), wait()];
  await until(() => app.clock.waiting === 4);
  await expect(wait(0)).rejects.toMatchObject({ refusal: { reason: 'limit' } });
  // A watch has places of its own, and a platform job is not counted.
  await hub.watch(agent, { forMs: 0 });
  await hub.watch(jobIn(codonic.id), { forMs: 0 });
  stop.abort();
  await Promise.all(four);
  await wait(0);
});

test('staff read the events of one organization with their own token, until it is taken back', async () => {
  const place = staff.owner.identityId;
  const { tokenOf } = await import('@superseo/testing/world');
  const known = await app.admin.api.identify({ kind: 'token', value: tokenOf(place, 'read_only') });
  const looking = { ...known, orgId: codonic.id } as PersonAgentCaller;
  const admins = hubFor(app, 'admin');
  expect((await admins.watch(looking, { forMs: 0 })).events).toEqual([]);
  await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .updateTable('platform_staff')
      .set({ state: 'removed', removed_at: app.clock.now() })
      .where('identity_id', '=', place)
      .execute(),
  );
  await expect(admins.watch(looking, { forMs: 0 })).rejects.toMatchObject({ refusal: { reason: 'expired' } });
});

test('a login that is ended while it waits gets the refusal, and not the events', async () => {
  const waited = hub.watch(agent, {}).catch((error: unknown) => error);
  await until(() => app.clock.waiting === 1);
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('mcp_logins')
      .set({ state: 'ended', ended_at: app.clock.now(), ended_reason: 'by_person' })
      .where('id', '=', agent.loginId)
      .execute(),
  );
  await tell(app);
  await dispatcher.drain();
  const refusal = await waited;
  expect(refusal).toBeInstanceOf(RefusedError);
  expect((refusal as RefusedError).refusal.reason).toBe('expired');
});
