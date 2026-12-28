/** The dispatcher: what is handed on, and that nothing is lost when it stops halfway. */
import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { Redis } from 'ioredis';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { silentLog } from '../../log.ts';
import { channelOn, channels } from '../bus.ts';
import { createDispatcher, type EventConsumer } from '../dispatcher.ts';
import { someId, tell, until } from './parts.ts';

let app: TestApp;
let listener: Redis;
const heard: { channel: string; message: string }[] = [];
beforeAll(async () => {
  app = await createTestApp();
  listener = new Redis('redis://127.0.0.1:6379/0');
  listener.on('message', (channel: string, message: string) => heard.push({ channel, message }));
});
afterAll(async () => {
  listener.disconnect();
  await app.close();
});

const eventsOf = (orgId: string) => channelOn(app.main.api.redis, channels.events(orgId));

/** Its organizations are new, so that each test counts from one. */
let orgs: { a: string; b: string };
beforeEach(async () => {
  await dispatcher([]).drain();
  heard.length = 0;
  orgs = { a: someId(), b: someId() };
  for (const id of Object.values(orgs)) await app.build.row('organizations', { id, name: 'Another' });
  await listener.subscribe(eventsOf(orgs.a), eventsOf(orgs.b));
});

const dispatcher = (consumers: readonly EventConsumer[], redis: Redis = app.main.api.redis) =>
  createDispatcher({
    system: app.database.system,
    database: app.database.api,
    redis,
    clock: app.clock,
    log: silentLog,
    consumers,
  });
const unpublished = async (orgId: string) =>
  (await app.events(orgId)).filter((event) => event.published_at === null).map((event) => event.number);

function keeping() {
  const taken: { orgId: string | null; numbers: number[] }[] = [];
  const consumer: EventConsumer = {
    name: 'keeping',
    async take(_trx, orgId, events) {
      taken.push({ orgId, numbers: events.map((event) => event.number) });
    },
  };
  return { taken, consumer };
}

test('each organization gets its own events, in their order, once', async () => {
  // The second change began before the first and was numbered after it.
  await tell(app, { orgId: orgs.a });
  app.clock.set('2027-01-12T08:59:00Z');
  await tell(app, { orgId: orgs.a });
  app.clock.set('2027-01-12T09:00:00Z');
  await tell(app, { orgId: orgs.b });
  // The platform's own events are written by the admin server's role alone.
  await tell(app, { orgId: null, database: app.database.admin });
  const { taken, consumer } = keeping();
  expect(await dispatcher([consumer]).drain()).toBe(4);
  expect(taken.find(({ orgId }) => orgId === orgs.a)?.numbers).toEqual([1, 2]);
  expect(taken.find(({ orgId }) => orgId === orgs.b)?.numbers).toEqual([1]);
  expect(taken.some(({ orgId }) => orgId === null)).toBe(true);
  await until(() => heard.length === 2);
  expect(heard).toContainEqual({ channel: eventsOf(orgs.a), message: '2' });
  expect(heard).toContainEqual({ channel: eventsOf(orgs.b), message: '1' });
  expect(await unpublished(orgs.a)).toEqual([]);
  expect(await dispatcher([consumer]).drain()).toBe(0);
});

test('a consumer works in a transaction of its organization, and reads no other', async () => {
  await tell(app, { orgId: orgs.a });
  const seen: (string | null)[] = [];
  await dispatcher([
    {
      name: 'looking',
      async take(trx) {
        const rows = await trx.selectFrom('events').select('org_id').distinct().execute();
        seen.push(...rows.map((row) => row.org_id));
      },
    },
  ]).drain();
  expect(seen).toEqual([orgs.a]);
});

test('one that stops halfway loses nothing: the next one hands the same events on', async () => {
  await tell(app, { orgId: orgs.a });
  await tell(app, { orgId: orgs.a });
  // It dies after the consumer took them, and before they are marked.
  const died = new Error('the process is gone');
  const { taken, consumer } = keeping();
  const dying = {
    ...app.database.system,
    transaction: ((caller, work) =>
      app.database.system.transaction(caller, async (trx) => {
        await work(trx);
        throw died;
      })) as typeof app.database.system.transaction,
  };
  const halfway = createDispatcher({
    system: dying,
    database: app.database.api,
    redis: app.main.api.redis,
    clock: app.clock,
    log: silentLog,
    consumers: [consumer],
  });
  await expect(halfway.drain()).rejects.toBe(died);
  expect(await unpublished(orgs.a)).toEqual([1, 2]);
  await tell(app, { orgId: orgs.a });
  expect(await dispatcher([consumer]).drain()).toBe(3);
  expect(taken.map(({ numbers }) => numbers)).toEqual([
    [1, 2],
    [1, 2, 3],
  ]);
});

test('without Redis the events wait, and the lag says so', async () => {
  await tell(app, { orgId: orgs.a });
  await app.clock.advance(61_000);
  const nowhere = new Redis('redis://127.0.0.1:1/0', {
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    retryStrategy: () => null,
  });
  nowhere.on('error', () => {});
  const down = dispatcher([], nowhere);
  expect(await down.drain()).toBe(0);
  expect(await down.lagMs()).toBe(61_000);
  expect(await dispatcher([]).drain()).toBe(1);
  expect(await down.lagMs()).toBe(0);
  nowhere.disconnect();
});

test('an organization whose consumer fails holds back only itself, also with a full batch', async () => {
  await app.database.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    for (let n = 0; n < 510; n += 1) {
      await trx
        .insertInto('events')
        .values({
          org_id: orgs.a,
          name: 'task.created',
          record_kind: 'task',
          record_id: someId(),
          caller_kind: 'job',
        })
        .execute();
    }
  });
  await app.clock.advance(1000);
  await tell(app, { orgId: orgs.b });
  let broken = true;
  const { taken, consumer } = keeping();
  const failing: EventConsumer = {
    name: 'failing',
    async take(_trx, orgId) {
      if (broken && orgId === orgs.a) throw new Error('cannot');
    },
  };
  expect(await dispatcher([failing, consumer]).drain()).toBe(1);
  expect(taken).toEqual([{ orgId: orgs.b, numbers: [1] }]);
  broken = false;
  expect(await dispatcher([failing, consumer]).drain()).toBe(510);
  expect(await unpublished(orgs.a)).toEqual([]);
});

test('two at once hand each event on once', async () => {
  for (let n = 0; n < 5; n += 1) await tell(app, { orgId: orgs.a });
  const { taken, consumer } = keeping();
  const handed = await Promise.all([dispatcher([consumer]).drain(), dispatcher([consumer]).drain()]);
  expect(handed.toSorted()).toEqual([0, 5]);
  expect(taken).toEqual([{ orgId: orgs.a, numbers: [1, 2, 3, 4, 5] }]);
});

test('it runs until it is told to stop, and goes on after a fault', async () => {
  const stop = new AbortController();
  let faults = 0;
  const system: typeof app.database.system = {
    ...app.database.system,
    transaction: ((caller, work) => {
      if (faults === 0) {
        faults += 1;
        return Promise.reject(new Error('the database is away'));
      }
      return app.database.system.transaction(caller, work);
    }) as typeof app.database.system.transaction,
  };
  const running = createDispatcher({
    system,
    database: app.database.api,
    redis: app.main.api.redis,
    clock: app.clock,
    log: silentLog,
    consumers: [],
  }).run(stop.signal);
  await until(() => app.clock.waiting === 1);
  await tell(app, { orgId: tidewater.id });
  await tell(app, { orgId: codonic.id });
  await app.clock.advance(1000);
  await until(() => app.clock.waiting === 1);
  expect(faults).toBe(1);
  expect(await unpublished(tidewater.id)).toEqual([]);
  stop.abort();
  await running;
});
