/** Numbers, cursors, and who sees which event. */
import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import { days } from '@superseo/testing';
import { buildLogin } from '@superseo/testing/builders/access';
import { buildNotification, buildNotificationDelivery } from '@superseo/testing/builders/tenancy';
import { sessionOf } from '@superseo/testing/world';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { type EventQuery, newestNumber, readEvents } from '../read.ts';
import { expireEvents } from '../retention.ts';
import { type HubEvent, type Reader, readerOf, roleNeeded, see, webhookReader } from '../visible.ts';
import { writeEvent, writeEventOptionalNumber } from '../write.ts';
import { bySession, hubFor, jobIn, someId, tell } from './parts.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const all: Reader = { ...readerOf(jobIn(codonic.id)) };
const read = (query: EventQuery, reader = all) =>
  app.database.api.transaction({ kind: 'job', app: 'app', orgId: reader.orgId ?? undefined }, (trx) =>
    readEvents(trx, reader, app.clock.now(), query),
  );
const newest = (orgId: string = codonic.id) =>
  app.database.api.transaction({ kind: 'job', app: 'app', orgId }, (trx) => newestNumber(trx, orgId));
const numbers = (events: readonly HubEvent[]) => events.map((event) => event.number);

test('many writers at once in two organizations: each has its own numbers, with no gap and none seen early', async () => {
  const start = { codonic: await newest(), tidewater: await newest(tidewater.id) };
  const seen: number[] = [];
  let writing = true;
  const reader = (async () => {
    let after = start.codonic;
    for (;;) {
      const last = !writing;
      const page = await read({ after });
      expect(page.missed).toBe(false);
      seen.push(...numbers(page.events));
      after = page.cursor;
      if (last && !page.more) return;
    }
  })();
  await Promise.all(
    Array.from({ length: 60 }, async (_, n) => {
      const work = tell(app, {
        orgId: n % 3 === 0 ? tidewater.id : codonic.id,
        database: n % 2 === 0 ? app.database.api : app.database.owner,
      });
      // Some changes are undone after they took a number.
      if (n % 5 !== 0) return work;
      await work;
      const undone = app.database.api.transaction(
        { kind: 'job', app: 'app', orgId: codonic.id },
        async (trx) => {
          await writeEvent(
            {
              trx,
              caller: jobIn(codonic.id),
              operation: null,
              orgId: codonic.id,
              jobs: app.fakes.ports.jobs,
            },
            { name: 'task.created', record: { kind: 'task', id: someId() } },
          );
          throw new Error('undo');
        },
      );
      await expect(undone).rejects.toThrow('undo');
    }),
  );
  writing = false;
  await reader;
  expect(seen).toEqual(Array.from({ length: 40 }, (_, n) => start.codonic + n + 1));
  expect(await newest()).toBe(start.codonic + 40);
  expect(await newest(tidewater.id)).toBe(start.tidewater + 20);
  const theirs = await read({ after: start.tidewater }, { ...all, orgId: tidewater.id });
  expect(numbers(theirs.events)).toEqual(Array.from({ length: 20 }, (_, n) => start.tidewater + n + 1));
});

test('writing an event queues the dispatcher once for its organization, in the same transaction', async () => {
  const before = app.fakes.jobs.added.length;
  await tell(app);
  expect(app.fakes.jobs.added.slice(before)).toEqual([
    {
      kind: 'event.dispatch',
      payload: { org_id: codonic.id },
      key: `event.dispatch:${codonic.id}`,
      run_at: null,
      queue: null,
    },
  ]);
});

test('a page is cut at the limit, goes on from its cursor, and the filters keep the cursor moving', async () => {
  const after = await newest();
  const task = { kind: 'task', id: someId() };
  await tell(app, { record: task });
  await tell(app, { name: 'approval.requested', record: { kind: 'approval', id: someId() } });
  await tell(app, { name: 'task.done', record: task, state_before: 'sending', state_after: 'done' });
  const first = await read({ after, limit: 2 });
  expect(first).toMatchObject({ missed: false, more: true, cursor: after + 2, newest: after + 3 });
  const second = await read({ after: first.cursor, limit: 2 });
  expect(second).toMatchObject({ more: false, cursor: after + 3 });
  expect(second.events[0]).toMatchObject({
    name: 'task.done',
    at: app.clock.now().toISOString(),
    record: task,
    state_before: 'sending',
    state_after: 'done',
    by: { kind: 'job', job_kind: 'sweep.timers' },
    placeholder: null,
  });
  expect(numbers((await read({ after, names: ['approval.*'] })).events)).toEqual([after + 2]);
  expect(numbers((await read({ after, names: ['task.done'] })).events)).toEqual([after + 3]);
  expect(numbers((await read({ after, records: [task] })).events)).toEqual([after + 1, after + 3]);
  expect(await read({ after, productId: someId() })).toMatchObject({ events: [], cursor: after + 3 });
});

test('a reader goes past more events than one look holds', async () => {
  const after = await newest();
  await app.database.api.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, async (trx) => {
    for (let n = 0; n < 501; n += 1) {
      await writeEvent(
        { trx, caller: jobIn(codonic.id), operation: null, orgId: codonic.id, jobs: app.fakes.ports.jobs },
        { name: n === 500 ? 'task.done' : 'task.created', record: { kind: 'task', id: someId() } },
      );
    }
  });
  expect(numbers((await read({ after, names: ['task.done'] })).events)).toEqual([after + 501]);
});

test('a cursor older than 14 days, or newer than the newest number, answers missed', async () => {
  const old = await newest();
  await tell(app);
  expect((await read({ after: old })).missed).toBe(false);
  await app.clock.advance(days(14));
  const last = old + 1;
  expect(await read({ after: old })).toEqual({
    missed: true,
    events: [],
    cursor: last,
    newest: last,
    more: false,
  });
  expect((await read({ after: last })).missed).toBe(false);
  expect(await read({ after: last + 7 })).toMatchObject({ missed: true, cursor: last });

  const kept = await tell(app);
  await app.clock.advance(1000);
  const removed = await expireEvents(app.database.system, app.clock);
  expect(removed.find(({ table }) => table === 'events')?.rows).toBeGreaterThan(500);
  expect((await app.events()).map((event) => event.number)).toEqual([kept]);
  expect((await read({ after: old })).missed).toBe(true);
  expect(numbers((await read({ after: last })).events)).toEqual([kept]);
  // The number goes on, also when no event is left.
  await app.clock.advance(days(15));
  await expireEvents(app.database.system, app.clock);
  expect(await app.events()).toEqual([]);
  expect(await newest()).toBe(kept);
  expect((await read({ after: last })).missed).toBe(true);
  expect(await tell(app)).toBe(kept + 1);
  app.clock.set('2027-01-12T09:00:00Z');
});

/** What each reader sees of the events after a number. */
async function seenBy(after: number) {
  const names = async (identityId: string) =>
    (await hubFor(app).read(await bySession(app, identityId), { after })).events.map((event) => event.name);
  const { dana, omar, lin, sam } = people;
  return {
    owner: await names(dana.identityId),
    admin: await names(omar.identityId),
    member: await names(lin.identityId),
    viewer: await names(sam.identityId),
  };
}

test('an event is seen by the roles that may read its record', async () => {
  expect(roleNeeded('main', 'webhook.failing')).toBe('admin');
  expect(roleNeeded('main', 'event.webhook_save')).toBe('admin');
  expect(roleNeeded('main', 'run.trace_destination_set')).toBe('admin');
  expect(roleNeeded('main', 'billing.plan_change')).toBe('admin');
  expect(roleNeeded('main', 'run.done')).toBe('viewer');
  expect(roleNeeded('main', 'fact.confirm')).toBe('viewer');
  expect(roleNeeded('admin', 'switch.set')).toBe('support');
  const after = await newest();
  await tell(app, { name: 'webhook.failing', record: { kind: 'webhook', id: someId() } });
  await tell(app, { name: 'run.done', record: { kind: 'run', id: someId() } });
  expect(await seenBy(after)).toEqual({
    owner: ['webhook.failing', 'run.done'],
    admin: ['webhook.failing', 'run.done'],
    member: ['run.done'],
    viewer: ['run.done'],
  });
});

test("a notice and a login are their person's and the admins', and a private chat is its owner's alone", async () => {
  const { lin, sam } = people;
  const after = await newest();
  const notice = await buildNotification(app.build, {
    org_id: codonic.id,
    event: 'approval.requested',
    record_kind: 'approval',
    record_id: someId(),
    urgency: 'needs_you',
  });
  await buildNotificationDelivery(app.build, {
    org_id: codonic.id,
    notification_id: notice.id,
    membership_id: sam.membershipId,
  });
  const client = await app.build.row('mcp_clients', {
    server: 'main',
    client_id: someId(),
    registered_by: 'dynamic',
    redirect_uris: ['http://127.0.0.1/return'],
  });
  const login = await buildLogin(app.build, {
    org_id: codonic.id,
    client_id: client.id,
    identity_id: lin.identityId,
  });
  const chat = (is_shared: boolean) =>
    app.build.row('chat_threads', {
      org_id: codonic.id,
      owner_identity_id: lin.identityId,
      agent_type: 'orchestrator',
      is_shared,
    });
  await tell(app, { name: 'notice.sent', record: { kind: 'notification', id: notice.id } });
  await tell(app, { name: 'login.ended', record: { kind: 'mcp_login', id: login.id } });
  await tell(app, { name: 'chat.send', record: { kind: 'chat_thread', id: (await chat(false)).id } });
  await tell(app, { name: 'chat.thread_open', record: { kind: 'chat_thread', id: (await chat(true)).id } });
  await tell(app, {
    name: 'gui.prefs_set',
    caller: await bySession(app, sam.identityId),
    operation: 'gui.prefs_set',
    record: { kind: 'gui_pref', id: someId() },
  });
  expect(await seenBy(after)).toEqual({
    owner: ['notice.sent', 'login.ended', 'chat.thread_open'],
    admin: ['notice.sent', 'login.ended', 'chat.thread_open'],
    member: ['login.ended', 'chat.send', 'chat.thread_open'],
    viewer: ['notice.sent', 'chat.thread_open', 'gui.prefs_set'],
  });
  const outside = await read({ after }, webhookReader(codonic.id));
  expect(outside.events.map((event) => event.name)).toEqual([
    'notice.sent',
    'login.ended',
    'chat.thread_open',
  ]);
});

test("a platform agent sees its own product, and nothing of a person's", async () => {
  const after = await newest();
  const own = someId();
  await tell(app, { product_id: own });
  await tell(app, { product_id: someId() });
  await tell(app, { product_id: null });
  await tell(app, { name: 'notice.sent', record: { kind: 'notification', id: someId() } });
  const reader = readerOf({
    kind: 'platform_agent',
    server: 'main',
    channel: null,
    orgId: codonic.id,
    agentType: 'supervisor',
    runId: someId(),
    productId: own,
    operations: new Set(),
  });
  expect(numbers((await read({ after }, reader)).events)).toEqual([after + 1, after + 3]);
});

test('an event about a subject above the level is a labelled placeholder', async () => {
  const level = (level_own: string | null, level_own_overrides = '{}') =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('org_settings')
        .set({ level_own, level_own_overrides })
        .where('org_id', '=', codonic.id)
        .execute(),
    );
  const after = await newest();
  const item = { kind: 'knowledge_item', id: someId() };
  await tell(app, { name: 'knowledge.changed', record: item, params: { title: 'A title' } });
  const dana = await bySession(app, people.dana.identityId);
  const look = async () => (await hubFor(app).read(dana, { after })).events[0];
  await level('outcomes');
  expect(await look()).toEqual({
    number: after + 1,
    at: app.clock.now().toISOString(),
    name: 'knowledge.changed',
    record: null,
    product_id: null,
    state_before: null,
    state_after: null,
    by: null,
    operation: null,
    params: {},
    placeholder: { subject: 'shared_knowledge', level_needed: 'summaries' },
  });
  expect((await read({ after }, webhookReader(codonic.id))).events[0]?.record).toBeNull();
  await level('outcomes', '{"shared_knowledge": "read"}');
  expect(await look()).toMatchObject({ record: item, placeholder: null });
  await level(null);
  expect(await look()).toMatchObject({ record: item, params: { title: 'A title' } });
});

test('the main server names no admin operation and nobody of the platform', async () => {
  const after = await newest();
  const caller = await bySession(app, staff.owner.identityId, 'admin');
  const of = { caller, database: app.database.admin };
  await tell(app, { ...of, name: 'customer.note_add', operation: 'customer.note_add' });
  await tell(app, { ...of, name: 'pause.started', operation: 'kill.org_agents' });
  const { events, cursor } = await hubFor(app).read(await bySession(app, people.dana.identityId), { after });
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ name: 'pause.started', operation: null });
  expect(events[0]?.by).toEqual({
    kind: 'platform',
    membership_id: null,
    identity_id: null,
    login_id: null,
    agent_type: null,
    run_id: null,
    job_kind: null,
  });
  expect(cursor).toBe(after + 2);
  expect(JSON.stringify(events)).not.toContain(staff.owner.identityId);
});

test("the platform's own events are the admin server's, and a scoped admin sees those of their customers", async () => {
  const hub = hubFor(app, 'admin');
  const owner = await bySession(app, staff.owner.identityId, 'admin');
  const scoped = await bySession(app, staff.scoped.identityId, 'admin');
  const after = await hub.newest(owner);
  const platform = { orgId: null, caller: owner, database: app.database.admin, operation: 'switch.set' };
  await tell(app, { ...platform, name: 'switch.set', params: {} });
  await tell(app, { ...platform, name: 'switch.set', params: { org_id: tidewater.id } });
  await tell(app, { ...platform, name: 'switch.set', params: { org_id: codonic.id } });
  const all = (await hub.read(owner, { after })).events;
  expect(numbers(all)).toEqual([after + 1, after + 2, after + 3]);
  expect(all[0]?.by).toMatchObject({ kind: 'person', identity_id: staff.owner.identityId });
  expect(numbers((await hub.read(scoped, { after })).events)).toEqual([after + 1, after + 3]);
  // The main server's role has no way to them.
  const none = await app.database.api.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, (trx) =>
    trx.selectFrom('events').selectAll().where('org_id', 'is', null).execute(),
  );
  expect(none).toEqual([]);
});

test('the main server can write a platform event without asking for its unreadable number', async () => {
  const hub = hubFor(app, 'admin');
  const owner = await bySession(app, staff.owner.identityId, 'admin');
  const after = await hub.newest(owner);
  const beforeJobs = app.fakes.jobs.added.length;
  const recordId = someId();
  const number = await app.database.api.transaction({ kind: 'job', app: 'app' }, (trx) =>
    writeEventOptionalNumber(
      { trx, caller: jobIn(null), operation: null, orgId: null, jobs: app.fakes.ports.jobs },
      { name: 'switch.set', record: { kind: 'switch', id: recordId } },
    ),
  );
  expect(number).toBeNull();
  expect(app.fakes.jobs.added.slice(beforeJobs)).toEqual([
    {
      kind: 'event.dispatch',
      payload: {},
      key: 'event.dispatch:platform',
      run_at: null,
      queue: null,
    },
  ]);
  const seen = (await hub.read(owner, { after })).events;
  expect(seen).toMatchObject([{ number: after + 1, name: 'switch.set', record: { id: recordId } }]);
});

test('nothing of an organization is seen under the settings of another', async () => {
  await tell(app);
  const rows = await app.events();
  const hub = hubFor(app);
  const ravi = await bySession(app, people.ravi.identityId);
  const page = await hub.read(ravi, { after: await newest(tidewater.id) });
  expect(page.events).toEqual([]);
  const asRavi = { kind: 'person', app: 'app', orgId: tidewater.id } as const;
  const seen = await app.database.api.transaction(asRavi, (trx) =>
    readEvents(trx, all, app.clock.now(), { after: 0 }),
  );
  expect(seen.events).toEqual([]);
  const shown = await app.database.api.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, (trx) =>
    see(trx, all, rows),
  );
  expect(shown.length).toBeGreaterThan(0);
});

test('a "View as" session reads its organization until it is over, a private chat excepted', async () => {
  const lasts = 30 * 60_000;
  const session = await app.build.row('support_sessions', {
    org_id: codonic.id,
    identity_id: staff.owner.identityId,
    org_name: 'Codonic',
    reads_as_role: 'admin',
    reason: 'A question about a run',
    ends_at: app.build.at(lasts),
  });
  const support = await app.admin.api.identify(
    { kind: 'session', value: sessionOf(staff.owner.identityId) },
    { supportSessionId: session.id },
  );
  const after = await newest();
  const chat = await app.build.row('chat_threads', {
    org_id: codonic.id,
    owner_identity_id: people.lin.identityId,
    agent_type: 'orchestrator',
  });
  await tell(app, { name: 'webhook.failing', record: { kind: 'webhook', id: someId() } });
  await tell(app, { name: 'chat.send', record: { kind: 'chat_thread', id: chat.id } });
  const hub = hubFor(app, 'admin');
  const page = await hub.read(support, { after });
  expect(page.events.map((event) => event.name)).toEqual(['webhook.failing']);
  await app.clock.advance(lasts);
  await expect(hub.read(support, { after })).rejects.toMatchObject({ refusal: { reason: 'expired' } });
});
