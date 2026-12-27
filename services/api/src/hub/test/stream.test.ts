/** `GET /v1/stream` over a real connection, on both servers, and the open tabs that agents ask things of. */
import type { AddressInfo } from 'node:net';
import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import type { ApiCaller, PortCall, RatePort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { buildSession } from '@superseo/testing/builders/access';
import { sessionOf } from '@superseo/testing/world';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { createRates } from '../../adapters/rates.ts';
import { silentLog } from '../../log.ts';
import { databaseCaller } from '../../pipeline/who.ts';
import { sessionCookie } from '../../server/security.ts';
import { createDispatcher, type Dispatcher } from '../dispatcher.ts';
import { announceProgress } from '../hub.ts';
import plugin from '../plugin.ts';
import type { PageViewsPort } from '../port.ts';
import { callerToday } from '../still.ts';
import { intentLasts, ownerOf, type ViewOwner } from '../views.ts';
import { roleNeeded } from '../visible.ts';
import { bySession, byToken, jobIn, someId, tell, until } from './parts.ts';

let app: TestApp;
/** The real limits, counted apart from those of every other test. */
const counting = new Redis('redis://127.0.0.1:6379/0', { keyPrefix: `${someId()}:`, lazyConnect: true });
const rates: RatePort = {
  take: (limit, who) => createRates({ redis: counting, clock: app.clock }).take(limit, who),
};
let dispatcher: Dispatcher;
/** Dana's agent, taken while its token was good: the tests let more than 15 minutes pass. */
let agent: ApiCaller;
const base = { main: '', admin: '' };
beforeAll(async () => {
  app = await createTestApp({ plugins: [plugin], ports: { rates } });
  for (const server of ['main', 'admin'] as const) {
    await app[server].http.listen({ host: '127.0.0.1', port: 0 });
    base[server] = `http://127.0.0.1:${(app[server].http.server.address() as AddressInfo).port}`;
  }
  agent = await byToken(app, dana.identityId, 'operate');
  owner = ownerOf(agent) as ViewOwner;
  dispatcher = createDispatcher({
    system: app.database.system,
    database: app.database.api,
    redis: app.main.api.redis,
    clock: app.clock,
    log: silentLog,
    consumers: [],
  });
});
afterAll(async () => {
  // After a request that was broken off, `fetch` opens a connection ahead that asks nothing, and the server
  // would wait for it.
  for (const server of ['main', 'admin'] as const) app[server].http.server.closeAllConnections();
  await app.close();
  counting.disconnect();
});

interface Message {
  readonly id: string | null;
  readonly event: string | null;
  readonly data: unknown;
}
interface Stream {
  readonly status: number;
  readonly headers: Headers;
  readonly messages: Message[];
  readonly comments: string[];
  readonly ended: () => boolean;
  close(): Promise<void>;
}
const opened: Stream[] = [];
afterEach(async () => {
  for (const stream of opened.splice(0)) await stream.close();
  await until(() => app.clock.waiting === 0);
});

const cookieOf = (identityId: string, server: 'main' | 'admin' = 'main') => ({
  cookie: `${sessionCookie(server)}=${sessionOf(identityId)}`,
});

async function open(
  headers: Record<string, string>,
  { query = '', server = 'main' as 'main' | 'admin' } = {},
): Promise<Stream> {
  const stop = new AbortController();
  const response = await fetch(`${base[server]}/v1/stream${query}`, { headers, signal: stop.signal });
  const messages: Message[] = [];
  const comments: string[] = [];
  let over = false;
  const reading = (async () => {
    let text = '';
    const decoder = new TextDecoder();
    try {
      for await (const chunk of response.body ?? []) {
        text += decoder.decode(chunk, { stream: true });
        for (let end = text.indexOf('\n\n'); end >= 0; end = text.indexOf('\n\n')) {
          const lines = text.slice(0, end).split('\n');
          text = text.slice(end + 2);
          const field = (name: string) =>
            lines.find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2) ?? null;
          if (lines[0]?.startsWith(':')) comments.push(lines[0]);
          else
            messages.push({
              id: field('id'),
              event: field('event'),
              data: JSON.parse(field('data') ?? 'null'),
            });
        }
      }
    } catch (error) {
      if (!stop.signal.aborted) throw error;
    } finally {
      over = true;
    }
  })();
  const stream: Stream = {
    status: response.status,
    headers: response.headers,
    messages,
    comments,
    ended: () => over,
    async close() {
      stop.abort();
      await reading;
    },
  };
  opened.push(stream);
  return stream;
}
const named = (stream: Stream, name: string) => stream.messages.filter(({ event }) => event === name);
const { dana, sam, ravi, lin } = people;

test('it takes a signed-in member, and nobody else', async () => {
  const status = async (headers: Record<string, string>, server: 'main' | 'admin' = 'main') => {
    const response = await fetch(`${base[server]}/v1/stream`, { headers });
    await response.text();
    return response.status;
  };
  expect(await status({})).toBe(401);
  expect(await status({ cookie: `${sessionCookie('main')}=nobody` })).toBe(401);
  // A session of one server says nothing to the other.
  expect(await status(cookieOf(dana.identityId), 'admin')).toBe(401);
  const bad = await fetch(`${base.main}/v1/stream?after=soon`, { headers: cookieOf(dana.identityId) });
  expect(bad.status).toBeGreaterThanOrEqual(400);
  expect(await bad.json()).toMatchObject({ refusal: { reason: 'invalid' } });
});

test('it opens with the cursor, then sends each event with its number as id', async () => {
  const stream = await open(cookieOf(dana.identityId));
  expect(stream.status).toBe(200);
  expect(stream.headers.get('content-type')).toBe('text/event-stream; charset=utf-8');
  expect(stream.headers.get('cache-control')).toContain('no-store');
  await until(() => stream.messages.length === 1);
  const cursor = (stream.messages[0]?.data as { cursor: number } | undefined)?.cursor ?? -1;
  expect(stream.messages[0]).toEqual({ id: String(cursor), event: 'start', data: { cursor } });
  const theirs = await open(cookieOf(ravi.identityId));
  await until(() => theirs.messages.length === 1);

  const number = await tell(app, { name: 'task.done', state_after: 'done' });
  await tell(app, { orgId: tidewater.id, name: 'run.done', record: { kind: 'run', id: someId() } });
  await dispatcher.drain();
  await until(() => named(stream, 'event').length === 1 && named(theirs, 'event').length === 1);
  expect(number).toBe(cursor + 1);
  expect(named(stream, 'event')[0]).toMatchObject({
    id: String(number),
    data: { number, name: 'task.done', state_after: 'done' },
  });
  expect(named(theirs, 'event')[0]?.data).toMatchObject({ name: 'run.done' });
});

test('a page that comes back goes on from the last number it had', async () => {
  const first = await tell(app);
  const second = await tell(app);
  const third = await tell(app);
  const back = await open(
    { ...cookieOf(dana.identityId), 'last-event-id': String(second) },
    { query: `?after=${first}` },
  );
  await until(() => named(back, 'event').length === 1);
  expect(named(back, 'event').map(({ id }) => id)).toEqual([String(third)]);
  const asked = await open(cookieOf(dana.identityId), { query: `?after=${first}` });
  await until(() => named(asked, 'event').length === 2);
  const behind = await open({ ...cookieOf(dana.identityId), 'last-event-id': String(third + 50) });
  await until(() => named(behind, 'missed').length === 1);
  expect(named(behind, 'missed')[0]).toMatchObject({ id: String(third), data: { cursor: third } });
});

test('what a role may not see only moves the cursor', async () => {
  expect(roleNeeded('main', 'webhook.failing')).toBe('admin');
  const viewer = await open(cookieOf(sam.identityId));
  const owner = await open(cookieOf(dana.identityId));
  await until(() => viewer.messages.length === 1 && owner.messages.length === 1);
  const number = await tell(app, { name: 'webhook.failing', record: { kind: 'webhook', id: someId() } });
  await dispatcher.drain();
  await until(() => viewer.messages.length === 2 && owner.messages.length === 2);
  expect(viewer.messages[1]).toEqual({ id: String(number), event: null, data: null });
  expect(owner.messages[1]).toMatchObject({ event: 'event', data: { name: 'webhook.failing' } });
});

test('a step of a run comes as progress, to its own organization', async () => {
  const stream = await open(cookieOf(sam.identityId));
  const theirs = await open(cookieOf(ravi.identityId));
  await until(() => stream.messages.length === 1 && theirs.messages.length === 1);
  const record = { kind: 'run', id: someId() };
  await announceProgress(app.main.api.redis, codonic.id, record);
  await until(() => stream.messages.length === 2);
  expect(stream.messages[1]).toEqual({ id: null, event: 'progress', data: record });
  expect(theirs.messages).toHaveLength(1);
});

test('every 25 seconds it says that it is there, and finds an event that nobody announced', async () => {
  const stream = await open(cookieOf(sam.identityId));
  await until(() => app.clock.waiting === 1);
  const number = await tell(app);
  await app.clock.advance(25_000);
  await until(() => stream.comments.length === 1 && named(stream, 'event').length === 1);
  expect(named(stream, 'event')[0]?.id).toBe(String(number));
  await dispatcher.drain();
});

test('it ends when the session does, when the role is taken, and it keeps no session alive', async () => {
  const outsider = await app.build.row('identities', { email: `${someId()}@example.com`, name: 'Someone' });
  const membership = await app.build.row('memberships', {
    org_id: codonic.id,
    identity_id: outsider.id,
    role: 'viewer',
    state: 'active',
  });
  const values = [someId(), someId()];
  const [one] = await Promise.all(
    values.map((value) =>
      buildSession(app.build, value, { identity_id: outsider.id, current_org_id: codonic.id }),
    ),
  );
  const streams = await Promise.all(
    values.map((value) => open({ cookie: `${sessionCookie('main')}=${value}` })),
  );
  await until(() => streams.every((stream) => stream.messages.length === 1));
  const used = (await app.find('sessions', one?.id ?? ''))?.last_used_at;
  expect(used).toEqual(one?.last_used_at);
  await until(() => app.clock.waiting === 2);
  await app.clock.advance(25_000);
  await until(() => streams.every((stream) => stream.comments.length === 1) && app.clock.waiting === 2);
  await app.clock.advance(50_000);
  await until(() => streams.every((stream) => stream.comments.length >= 2) && app.clock.waiting === 2);
  expect((await app.find('sessions', one?.id ?? ''))?.last_used_at).toEqual(used);

  // Signed out on one of two devices.
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .deleteFrom('sessions')
      .where('id', '=', one?.id ?? '')
      .execute(),
  );
  await tell(app);
  await dispatcher.drain();
  await until(() => streams[0]?.ended() === true);
  expect(streams[0]?.messages.at(-1)).toMatchObject({ event: 'ended', data: { reason: 'expired' } });
  await until(() => streams[1]?.messages.at(-1)?.event === 'event');

  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable('memberships')
      .set({ state: 'removed', removed_at: app.clock.now() })
      .where('id', '=', membership.id)
      .execute(),
  );
  await tell(app);
  await dispatcher.drain();
  await until(() => streams[1]?.ended() === true);
  expect(named(streams[1] as Stream, 'ended')).toHaveLength(1);
  expect(streams[1]?.messages.at(-1)?.event).toBe('ended');
});

test("the admin server's stream has the platform's events, and none of a customer", async () => {
  const stream = await open(cookieOf(staff.owner.identityId, 'admin'), { server: 'admin' });
  await until(() => stream.messages.length === 1);
  await tell(app);
  const caller = await bySession(app, staff.owner.identityId, 'admin');
  await tell(app, {
    orgId: null,
    caller,
    database: app.database.admin,
    name: 'switch.set',
    operation: 'switch.set',
  });
  await dispatcher.drain();
  await until(() => named(stream, 'event').length === 1);
  expect(named(stream, 'event')[0]?.data).toMatchObject({ name: 'switch.set', operation: 'switch.set' });
});

test('a server that closes ends its streams', async () => {
  const other = await createTestApp({ plugins: [plugin], ports: { rates } });
  await other.main.http.listen({ host: '127.0.0.1', port: 0 });
  const { port } = other.main.http.server.address() as AddressInfo;
  const response = await fetch(`http://127.0.0.1:${port}/v1/stream`, { headers: cookieOf(dana.identityId) });
  const text = response.text();
  await until(() => other.clock.waiting === 1);
  await other.close();
  expect(await text).toContain('event: start');
});

/* The tabs. */

const page = () => app.main.api.ports.page as PageViewsPort;
const views = () => page().views;
const shows = (screen: string, focused = true) => ({ screen, params: {}, focused, dirty: false });
let owner: ViewOwner;
beforeEach(async () => {
  // A minute and a bit: the limits of the test before are over, and its tabs are gone.
  await app.clock.advance(61_000);
  // What an earlier run of this file left in Redis.
  await app.main.api.redis.del(`hub:views:main:${codonic.id}:${dana.identityId}`);
});
/** The first intent that a tab got. */
const intentIn = (tab: Stream): { id: string } =>
  (named(tab, 'intent')[0]?.data as { intent: { id: string } } | undefined)?.intent ?? { id: 'none' };
const ask = (kind: 'show' | 'mark' | 'clear' | 'look' = 'mark') => {
  const call = { caller: agent } as PortCall<Trx>;
  return page().intend(call, { id: someId(), kind, body: { screen: 'Approvals' } });
};

test('an agent links to the tab in front, its intent reaches that tab alone, and the answer comes back', async () => {
  expect(await ask()).toEqual({ accepted: false, view_id: null, result: { answer: 'no_view' } });
  const [back, front] = [someId(), someId()];
  await views().register(owner, back, shows('Today', false));
  await views().register(owner, front, shows('Queue'));
  const tabs = await Promise.all(
    [back, front].map((id) => open(cookieOf(dana.identityId), { query: `?view=${id}` })),
  );
  const [behind, before] = tabs as [Stream, Stream];
  await until(() => tabs.every((tab) => tab.messages.length === 1));
  expect(await views().link(owner, agent)).toMatchObject({ id: front, screen: 'Queue', stopped: false });
  await until(() => named(before, 'view').length === 1);
  expect(named(before, 'view')[0]?.data).toMatchObject({
    view_id: front,
    stopped: false,
    link: { name: expect.any(String) },
  });

  const asked = ask('show');
  await until(() => named(before, 'intent').length === 1);
  const intent = intentIn(before);
  expect(intent).toMatchObject({ kind: 'show', body: { screen: 'Approvals' } });
  // Another person, and another tab, cannot answer for it.
  const other = { ...owner, identityId: lin.identityId };
  expect(await views().answer(other, front, intent.id, { answer: 'ok' })).toBe(false);
  expect(await views().answer(owner, back, intent.id, { answer: 'ok' })).toBe(false);
  expect(await views().answer(owner, front, intent.id, { answer: 'held', result: { why: 'edits' } })).toBe(
    true,
  );
  expect(await views().answer(owner, front, intent.id, { answer: 'ok' })).toBe(false);
  expect(await asked).toEqual({ accepted: true, view_id: front, result: { answer: 'held', why: 'edits' } });
  expect(named(behind, 'intent')).toEqual([]);

  // Linking again moves the link to the tab that is now in front.
  await app.clock.advance(1000);
  await views().report(owner, front, shows('Queue', false));
  await views().report(owner, back, shows('Today'));
  expect(await views().link(owner, agent)).toMatchObject({ id: back });
  await until(() => named(before, 'view').length === 2);
  expect(named(before, 'view')[1]?.data).toEqual({ view_id: front, link: null, stopped: false });
});

test('a tab that does not answer is a timeout, and its late answer moves nothing', async () => {
  const id = someId();
  await views().register(owner, id, shows('Queue'));
  const tab = await open(cookieOf(dana.identityId), { query: `?view=${id}` });
  await until(() => app.clock.waiting === 1);
  await views().link(owner, agent);
  const asked = ask();
  await until(() => named(tab, 'intent').length === 1 && app.clock.waiting === 2);
  await app.clock.advance(intentLasts);
  expect(await asked).toEqual({ accepted: false, view_id: id, result: { answer: 'timeout' } });
  const intent = intentIn(tab);
  expect(await views().answer(owner, id, intent.id, { answer: 'ok' })).toBe(false);
});

test('after Stop showing nothing reaches the tab until the person resumes it', async () => {
  const id = someId();
  await views().register(owner, id, shows('Queue'));
  await views().link(owner, agent);
  await views().stop(owner, id, true);
  expect(await ask()).toEqual({ accepted: false, view_id: id, result: { answer: 'stopped' } });
  // Linking again does not get around it.
  expect(await views().link(owner, agent)).toMatchObject({ stopped: true });
  expect(await views().stop(owner, id, false)).toMatchObject({
    stopped: false,
    link: { login_id: expect.any(String) },
  });
  expect(await views().unlink(owner, { viewId: id })).toEqual([id]);
  expect((await ask()).result).toEqual({ answer: 'no_view' });
});

test('30 intents a minute, one navigation a second, and only for a person', async () => {
  await ask('show');
  await expect(ask('show')).rejects.toMatchObject({ refusal: { reason: 'limit' } });
  for (let n = 0; n < 28; n += 1) await ask('mark');
  await expect(ask('mark')).rejects.toMatchObject({ refusal: { reason: 'limit' } });
  const job = { caller: jobIn(codonic.id) } as PortCall<Trx>;
  expect(await page().intend(job, { id: someId(), kind: 'mark', body: {} })).toMatchObject({
    accepted: false,
  });
});

test('a silent tab is gone after a minute, and an open stream keeps its tab', async () => {
  const [kept, silent] = [someId(), someId()];
  await views().register(owner, kept, shows('Queue'));
  await views().register(owner, silent, shows('Today', false));
  const tab = await open(cookieOf(dana.identityId), { query: `?view=${kept}` });
  for (let n = 1; n <= 3; n += 1) {
    await until(() => app.clock.waiting === 1);
    await app.clock.advance(25_000);
    await until(() => tab.comments.length === n);
  }
  await until(() => app.clock.waiting === 1);
  expect((await views().list(owner)).map(({ id }) => id)).toEqual([kept]);
  expect(await views().report(owner, silent, shows('Today'))).toBeNull();
  const gone = await fetch(`${base.main}/v1/stream?view=${silent}`, { headers: cookieOf(dana.identityId) });
  expect(await gone.json()).toMatchObject({ refusal: { reason: 'not_found' } });
});

test('staffToday keeps scopeOrgIds to the single organization of an open "View as" session', async () => {
  const session = await app.build.row('support_sessions', {
    org_id: codonic.id,
    org_name: codonic.name,
    identity_id: staff.owner.identityId,
    reads_as_role: 'viewer',
    reason: 'Check stream scope',
    started_at: app.clock.now(),
    ends_at: new Date(app.clock.now().getTime() + 30 * 60_000),
  });
  const adminSession = await buildSession(app.build, `admin-stream-${someId()}`, {
    identity_id: staff.owner.identityId,
    app: 'admin',
    current_org_id: null,
    signed_in_at: app.clock.now(),
    last_used_at: app.clock.now(),
    expires_at: new Date(app.clock.now().getTime() + 60 * 60_000),
  });
  const supportCaller: ApiCaller = {
    server: 'admin',
    kind: 'support',
    channel: 'app',
    orgId: codonic.id,
    identityId: staff.owner.identityId,
    name: staff.owner.name,
    membershipId: null,
    role: 'owner',
    scopeOrgIds: [codonic.id],
    sessionId: adminSession.id,
    signedInAt: app.clock.now(),
    supportSessionId: session.id,
    mayWrite: false,
  };
  const today = await app.database.admin.transaction(databaseCaller(supportCaller, null), (trx) =>
    callerToday(trx, supportCaller, app.clock.now()),
  );
  expect(today).toMatchObject({ kind: 'support', orgId: codonic.id, scopeOrgIds: [codonic.id] });
});
