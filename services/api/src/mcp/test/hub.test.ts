/** superseo_wait and superseo_watch over the real hub, with rows that change underneath. */
import { codonic, people, staff, tidewater } from '@superseo/api/testing';
import { buildApiToken, buildLogin, buildMcpClient } from '@superseo/testing/builders/access';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createDispatcher, type Dispatcher } from '../../hub/index.ts';
import { jobIn, someId, tell, until } from '../../hub/test/parts.ts';
import { silentLog } from '../../log.ts';
import { type Agent, createMcpTest, type McpTest, waitsFor } from './app.ts';

let mcp: McpTest;
let dana: Agent;
let dispatcher: Dispatcher;
beforeAll(async () => {
  mcp = await createMcpTest();
  dana = mcp.agent();
  dispatcher = createDispatcher({
    system: mcp.app.database.system,
    database: mcp.app.database.api,
    redis: mcp.app.main.api.redis,
    clock: mcp.app.clock,
    log: silentLog,
    consumers: [],
  });
});
afterAll(() => mcp.close());

test('a watch goes on from its cursor, and holds until something happens', async () => {
  const { cursor } = (await dana.use('watch', { seconds: 0 })).answer.data;
  const id = someId();
  await tell(mcp.app, { name: 'run.started', record: { kind: 'run', id } });
  await tell(mcp.app, { name: 'run.done', record: { kind: 'run', id }, state_after: 'done' });
  const first = await dana.use('watch', { cursor });
  expect(first.answer.data.events).toMatchObject([
    { name: 'run.done', record: { kind: 'run', id }, state_after: 'done', by: { kind: 'job' } },
  ]);
  expect((await dana.use('watch', { cursor, everything: true })).answer.data.events).toHaveLength(2);
  expect((await dana.use('watch', { cursor, record: { kind: 'run', id } })).answer.data.events).toHaveLength(
    2,
  );

  const held = dana.use('watch', { cursor: first.answer.data.cursor, seconds: 50 });
  await until(() => mcp.app.clock.waiting === 1);
  await tell(mcp.app, { name: 'approval.requested', record: { kind: 'approval', id } });
  await dispatcher.drain();
  expect((await held).answer.data.events).toMatchObject([{ name: 'approval.requested' }]);
});

test('an old cursor is told to read the state again', async () => {
  const { answer, isError } = await dana.use('watch', { cursor: 1_000_000 });
  expect(isError).toBe(false);
  expect(answer.data).toMatchObject({ missed: true, events: [], text: 'missed: read the state again' });
});

test('nobody sees the events of another organization', async () => {
  const ravi = mcp.agent('administer', people.ravi.identityId);
  const { cursor } = (await ravi.use('watch', { seconds: 0 })).answer.data;
  await tell(mcp.app, { name: 'run.done', record: { kind: 'run', id: someId() } });
  expect((await ravi.use('watch', { cursor, everything: true, seconds: 0 })).answer.data.events).toEqual([]);
});

test('the admin server watches the platform or a named customer, who reads it in their log', async () => {
  const owner = mcp.agent('read_only', staff.owner.identityId, 'admin');
  const opened = await owner.use('watch', { org_id: tidewater.id, seconds: 0 });
  expect(opened.answer).toMatchObject({ status: 'ok' });
  const { cursor } = opened.answer.data;
  await tell(mcp.app, {
    orgId: tidewater.id,
    caller: jobIn(tidewater.id),
    name: 'run.done',
    record: { kind: 'run', id: someId() },
  });
  const seen = await owner.use('watch', { org_id: tidewater.id, cursor });
  expect(seen.answer.data.events).toMatchObject([{ name: 'run.done' }]);
  const rows = await mcp.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('access_log').selectAll().where('org_id', '=', tidewater.id).execute(),
  );
  expect(rows).toHaveLength(2);
  expect(rows[0]).toMatchObject({ kind: 'admin_operation', person_name: staff.owner.name });
  const held = owner.use('watch', { org_id: tidewater.id, seconds: 20 });
  await until(() => mcp.app.clock.waiting === 1);
  await tell(mcp.app, { orgId: tidewater.id, name: 'run.failed', record: { kind: 'run', id: someId() } });
  await mcp.app.clock.advance(5_000);
  expect((await held).answer.data.events).toMatchObject([{ name: 'run.failed' }]);
  expect((await owner.use('watch', { org_id: someId() })).answer.refusal.reason).toBe('not_found');
  expect((await owner.use('watch', { seconds: 0 })).answer.data.events).toEqual([]);
});

test('a scoped admin watches the customers of the scope alone', async () => {
  const client = await buildMcpClient(mcp.app.build, { server: 'admin' });
  const identity = {
    org_id: null,
    identity_id: staff.scoped.identityId,
    server: 'admin',
    level: 'read_only',
  };
  const login = await buildLogin(mcp.app.build, {
    ...identity,
    client_id: client.id,
    resource: 'https://admin-api.superseo.example/mcp',
  });
  await buildApiToken(mcp.app.build, 'token.of.the.scoped.admin', { ...identity, login_id: login.id });
  const scoped = mcp.agent('read_only', staff.owner.identityId, 'admin');
  scoped.client.useToken('token.of.the.scoped.admin');
  expect((await scoped.use('watch', { org_id: codonic.id, seconds: 0 })).answer.status).toBe('ok');
  expect((await scoped.use('watch', { org_id: tidewater.id, seconds: 0 })).answer.refusal.reason).toBe(
    'not_found',
  );
});

const runs = waitsFor('main', 'run.get');
test.skipIf(runs.length > 0)(
  'a wait ends when the run is done, and says where to go on until then',
  async () => {
    const { id } = await mcp.app.build.row('runs', {
      org_id: codonic.id,
      agent_type: 'learner',
      trigger: 'event',
      state: 'running',
      budget_micros: 1_000_000,
      max_steps: 40,
    });
    const still = await dana.use('wait', { kind: 'run', id, seconds: 0 });
    expect(still.answer.data).toMatchObject({ settled: false, state: 'running' });
    const held = dana.use('wait', { kind: 'run', id, cursor: still.answer.data.cursor });
    await until(() => mcp.app.clock.waiting === 1);
    await mcp.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('runs')
        .set({ state: 'done', finished_at: mcp.app.clock.now() })
        .where('id', '=', id)
        .execute(),
    );
    await tell(mcp.app, {
      name: 'run.done',
      record: { kind: 'run', id },
      state_before: 'running',
      state_after: 'done',
    });
    await dispatcher.drain();
    const done = await held;
    expect(done.answer.data).toMatchObject({ settled: true, state: 'done' });
    expect(done.answer.data.progress.at(-1)).toContain('run.done: running to done');
    const ravi = await mcp.agent('administer', people.ravi.identityId).use('wait', { kind: 'run', id });
    expect(ravi.answer.refusal.reason).toBe('not_found');
  },
);

test('a login holds four calls at a time', async () => {
  const held = [1, 2, 3, 4].map(() => dana.use('watch', { seconds: 20 }));
  await until(() => mcp.app.clock.waiting === 4);
  const fifth = await dana.use('watch', { seconds: 20 });
  expect(fifth.answer.refusal).toMatchObject({ reason: 'limit' });
  await mcp.app.clock.advance(20_000);
  for (const each of await Promise.all(held)) expect(each.answer.data.events).toEqual([]);
  expect((await dana.use('watch', { seconds: 0 })).isError).toBe(false);
});
