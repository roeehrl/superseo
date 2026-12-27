import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { mainOperations } from '@superseo/api-contract/registry';
import {
  buildEvent,
  buildWebhook,
  buildWebhookDelivery,
} from '@superseo/testing/builders/mcp_events_platform';
import { buildFact, buildProduct } from '@superseo/testing/builders/product';
import { buildNotification } from '@superseo/testing/builders/tenancy';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { eventNameProblem, webhookEventProblem } from '../../../src/domain/connected_events/index.ts';
import { type EventRow, see, webhookReader } from '../../../src/hub/index.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let pad: string;
beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id: codonic.id, key: 'pad' })).id;
});
afterAll(() => app.close());

const day = 86_400_000;
const missing = '00000000-0000-4000-8000-000000000001';
const url = 'https://hooks.codonic.dev/superseo';
const newest = async () => (await app.as.viewer.ok('event.cursor_get', {})).cursor;
const save = (input: { webhook_id?: string; url?: string; events?: string[]; new_secret?: boolean }) =>
  app.as.admin.ok('event.webhook_save', { url, events: ['approval.approved'], ...input });
const shown = async (id: string) =>
  (await app.as.admin.ok('event.webhook_list', { limit: 200 })).items.find((item) => item.id === id);

/** One that failed, as it is after its twelfth try, or while it is still tried. */
const failed = (state: 'failing' | 'paused', values: object = {}) =>
  buildWebhook(app.build, {
    org_id: codonic.id,
    url,
    state,
    failing_since: new Date(app.clock.now().getTime() - day),
    ...(state === 'paused' ? { paused_at: app.clock.now() } : {}),
    ...values,
  });

conforms('main', 'event', () => app, {
  'event.cursor_get': () => ({}),
  'event.list': () => ({ after: 0 }),
  'event.webhook_list': () => ({}),
  'event.webhook_save': () => ({ url, events: ['approval.approved'] }),
  'event.webhook_test': async () => ({ webhook_id: (await save({})).webhook.id }),
  'event.webhook_resume': async () => ({ webhook_id: (await failed('paused')).id }),
  'event.webhook_delivery_list': () => ({}),
  'event.webhook_remove': async () => ({ webhook_id: (await save({})).webhook.id }),
});

describe('event.cursor_get', () => {
  test('is the number of the newest event, and of no other organization', async () => {
    const before = await newest();
    await app.as.member.ok('fact.propose', {
      product_id: pad,
      statement: 'Pad opens a file of 1 GB.',
      source: { place: 'The benchmark page' },
    });
    expect(await newest()).toBe(before + 1);
    await buildFact(app.build, { org_id: tidewater.id });
    const theirs = (await app.other.ok('event.cursor_get', {})).cursor;
    await buildEvent(app.build, { org_id: tidewater.id });
    expect((await app.other.ok('event.cursor_get', {})).cursor).toBe(theirs + 1);
    expect(await newest()).toBe(before + 1);
  });
});

describe('event.list', () => {
  test('goes on from a cursor, page by page, to the newest', async () => {
    const after = await newest();
    const ids = [];
    for (const name of ['task.done', 'draft.flagged', 'approval.approved']) {
      ids.push(
        await buildEvent(app.build, { org_id: codonic.id, name, record_kind: name.split('.')[0] ?? '' }),
      );
    }
    const first = await app.as.viewer.ok('event.list', { after, limit: 2 });
    expect(first).toMatchObject({
      missed: false,
      text: null,
      cursor: after + 2,
      newest: after + 3,
      more: true,
    });
    expect(first.events.map(({ name }) => name)).toEqual(['task.done', 'draft.flagged']);
    expect(first.events[0]).toMatchObject({
      number: after + 1,
      record: { kind: 'task', id: ids[0]?.record_id },
      by: { kind: 'person' },
      placeholder: null,
    });
    const second = await app.as.viewer.ok('event.list', { after: first.cursor, limit: 2 });
    expect(second).toMatchObject({ cursor: after + 3, more: false });
    expect(second.events.map(({ number }) => number)).toEqual([after + 3]);
    expect((await app.as.viewer.ok('event.list', { after: second.cursor })).events).toEqual([]);
  });

  test('takes names, all events of a record, one record and one product', async () => {
    const after = await newest();
    const other = (await buildProduct(app.build, { org_id: codonic.id })).id;
    const of = (name: string, product_id: string | null) =>
      buildEvent(app.build, {
        org_id: codonic.id,
        name,
        product_id,
        record_kind: name.split('.')[0] ?? '',
      });
    await of('task.done', pad);
    const draft = await of('draft.flagged', other);
    await of('approval.approved', pad);
    await of('approval.expired', other);
    const numbers = async (input: object) =>
      (await app.as.viewer.ok('event.list', { after, ...input })).events.map(({ number }) => number - after);
    expect(await numbers({ names: ['task.done'] })).toEqual([1]);
    expect(await numbers({ names: ['approval.*'] })).toEqual([3, 4]);
    expect(await numbers({ records: [{ kind: 'draft', id: draft.record_id }] })).toEqual([2]);
    expect(await numbers({ product_id: pad })).toEqual([1, 3]);
    expect(await numbers({ product_id: pad, names: ['approval.*'] })).toEqual([3]);
  });

  test('refuses a name that is no event', async () => {
    for (const names of [['Approval'], ['*'], ['approval.approved; drop'], []]) {
      expect(await app.as.viewer.refused('event.list', { after: 0, names })).toMatchObject({
        reason: 'invalid',
      });
    }
    // Well formed, and nothing writes it: a READ leaves no event.
    for (const wrong of ['task.exploded', 'nothing.*', 'org.get', 'event.list']) {
      const names = ['task.done', wrong];
      expect(await app.as.viewer.refused('event.list', { after: 0, names }), wrong).toMatchObject({
        reason: 'invalid',
        field: 'names',
      });
    }
  });

  test('gives a person the events of their own settings by name', async () => {
    const after = await newest();
    await app.as.viewer.ok('notification.schedule_set', { digest_at: '05:55' });
    const names = ['notification.*'];
    const own = await app.as.viewer.ok('event.list', { after, names });
    expect(own.events.map(({ name }) => name)).toEqual(['notification.schedule_set']);
    expect((await app.as.owner.ok('event.list', { after, names })).events).toEqual([]);
  });

  test('shows an event above the level as a placeholder', async () => {
    const after = await newest();
    await buildEvent(app.build, {
      org_id: codonic.id,
      name: 'knowledge.changed',
      record_kind: 'knowledge_item',
    });
    const level = (level_own: string) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('org_settings').set({ level_own }).where('org_id', '=', codonic.id).execute(),
      );
    await level('outcomes');
    const [event] = (await app.as.owner.ok('event.list', { after })).events;
    expect(event).toMatchObject({
      number: after + 1,
      record: null,
      by: null,
      placeholder: { subject: 'shared_knowledge', level_needed: 'summaries' },
    });
    await level('full');
  });

  test('says that the cursor is too old, or was never given', async () => {
    const start = await newest();
    const missed = { missed: true, text: 'missed: read the state again', events: [], more: false };
    expect(await app.as.viewer.ok('event.list', { after: start + 7 })).toEqual({
      ...missed,
      cursor: start,
      newest: start,
    });
    const at = new Date(app.clock.now().getTime() - 15 * day);
    await buildEvent(app.build, { org_id: codonic.id, at, name: 'task.done' });
    expect(await app.as.viewer.ok('event.list', { after: start })).toEqual({
      ...missed,
      cursor: start + 1,
      newest: start + 1,
    });
  });
});

describe('event.webhook_save', () => {
  test('says what would leave the platform and where to, and makes nothing yet', async () => {
    const count = async () => (await app.as.admin.ok('event.webhook_list', {})).items.length;
    const before = await count();
    const asked = await app.as.admin.call('event.webhook_save', {
      url: 'https://hooks.codonic.dev/a-long-secret-path',
      events: ['approval.approved', 'task.*'],
    });
    expect(asked).toMatchObject({ status: 'needs_confirm' });
    const what = asked.status === 'needs_confirm' ? asked.would.what : '';
    expect(what).toContain('hooks.codonic.dev');
    expect(what).toContain('approval.approved, task.*');
    expect(what).not.toContain('a-long-secret-path');
    expect(await count()).toBe(before);
  });

  test('makes one that starts from now, and shows its secret once', async () => {
    const from = await newest();
    const { webhook, signing_secret } = await save({ events: ['approval.*', 'task.done', 'approval.*'] });
    expect(signing_secret).toBeTypeOf('string');
    expect(webhook).toMatchObject({
      url,
      events: ['approval.*', 'task.done'],
      state: 'active',
      read_missed_after: from,
      last_event_number: null,
      last_delivery: null,
      last_7_days: { tries: 0, arrived: 0 },
      made: { by: { name: 'Omar Haddad' }, at: app.clock.now().toISOString() },
      resumed: null,
    });
    expect(webhook.signing_secret_set_at).not.toBeNull();
    const row = await app.find('webhooks', webhook.id);
    expect(row).toMatchObject({ made_by: people.omar.membershipId, sends_after_number: from });
    expect(await app.find('connection_secrets', row?.secret_id ?? '')).toMatchObject({
      used_for: 'webhook_signing',
    });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'event.webhook_save',
      record_kind: 'webhook',
      record_id: webhook.id,
    });
    const written = JSON.stringify([await shown(webhook.id), await app.audit('event.webhook_save')]);
    expect(written).not.toContain(signing_secret);
  });

  test('refuses an address or an event that no webhook can have', async () => {
    const refused = (input: object) =>
      app.as.admin.refused('event.webhook_save', { url, events: ['task.done'], ...input });
    for (const wrong of [
      'http://hooks.codonic.dev/x',
      'https://127.0.0.1/x',
      'https://localhost/x',
      'nothing',
    ]) {
      expect(await refused({ url: wrong }), wrong).toMatchObject({ reason: 'invalid', field: 'url' });
    }
    for (const wrong of ['task.exploded', 'nothing.*']) {
      expect(await refused({ events: ['task.done', wrong] }), wrong).toMatchObject({
        reason: 'invalid',
        field: 'events',
      });
    }
    for (const wrong of [
      'org.get',
      'event.list',
      'gui.*',
      'notification.*',
      'notification.pref_set',
      'mcp.token_create',
    ]) {
      expect(await refused({ events: ['task.done', wrong] }), wrong).toMatchObject({
        reason: 'invalid',
        field: 'events',
      });
    }
    expect(await refused({ webhook_id: missing })).toMatchObject({ reason: 'not_found' });
    const theirs = await buildWebhook(app.build, { org_id: tidewater.id });
    expect(await refused({ webhook_id: theirs.id })).toMatchObject({ reason: 'not_found' });
  });

  test('takes the operations whose events the hub gives a webhook, and no other', async () => {
    const written = mainOperations.map(({ name }) => name).filter((name) => eventNameProblem(name) === null);
    expect(written.length).toBeGreaterThan(100);
    const row = await buildEvent(app.build, { org_id: codonic.id });
    const rows = written.map(
      (name, index) =>
        ({
          ...row,
          number: index + 1,
          name,
          record_kind: name.startsWith('mcp.token_') ? 'api_token' : 'record',
        }) as EventRow,
    );
    const sent = await app.owner.transaction({ kind: 'job', app: 'app', orgId: codonic.id }, (trx) =>
      see(trx, webhookReader(codonic.id), rows),
    );
    expect(written.filter((name) => webhookEventProblem(name) === null)).toEqual(
      sent.map(({ name }) => name),
    );
  });

  test('changes the address and the events, and keeps the secret and the place in the events', async () => {
    const made = await save({});
    const before = await app.find('webhooks', made.webhook.id);
    await buildEvent(app.build, { org_id: codonic.id });
    const next = 'https://other.codonic.dev/in';
    const changed = await save({ webhook_id: made.webhook.id, url: next, events: ['task.*'] });
    expect(changed.signing_secret).toBeUndefined();
    expect(changed.webhook).toMatchObject({ id: made.webhook.id, url: next, events: ['task.*'] });
    expect(await app.find('webhooks', made.webhook.id)).toMatchObject({
      secret_id: before?.secret_id,
      sends_after_number: before?.sends_after_number,
    });
  });

  test('writes nothing when nothing changed', async () => {
    const { webhook } = await save({ events: ['task.done', 'draft.flagged'] });
    const count = (await app.events()).length;
    const same = await save({ webhook_id: webhook.id, events: ['draft.flagged', 'task.done'] });
    expect(same.webhook.events).toEqual(['task.done', 'draft.flagged']);
    expect((await app.events()).length).toBe(count);
  });

  test('replaces the secret when it is asked to', async () => {
    const made = await save({});
    const before = (await app.find('webhooks', made.webhook.id))?.secret_id ?? '';
    const again = await save({ webhook_id: made.webhook.id, new_secret: true });
    expect(again.signing_secret).toBeTypeOf('string');
    expect(again.signing_secret).not.toBe(made.signing_secret);
    expect(await app.find('connection_secrets', before)).toBeUndefined();
    const after = (await app.find('webhooks', made.webhook.id))?.secret_id;
    expect(after).not.toBe(before);
  });

  test('leaves a paused one paused, and says so', async () => {
    const at = app.clock.now();
    const paused = await buildWebhook(app.build, {
      org_id: codonic.id,
      state: 'paused',
      failing_since: at,
      paused_at: at,
    });
    const input = { webhook_id: paused.id, url, events: ['task.done'] };
    expect(await app.as.admin.call('event.webhook_save', input)).toMatchObject({
      would: { what: expect.stringContaining('paused') },
    });
    expect((await app.as.admin.ok('event.webhook_save', input)).webhook).toMatchObject({
      url,
      state: 'paused',
    });
  });
});

describe('event.webhook_list', () => {
  test('shows how the deliveries went, with the tests apart', async () => {
    const now = app.clock.now().getTime();
    const event = await buildEvent(app.build, { org_id: codonic.id, at: app.clock.now(), name: 'task.done' });
    const number = await newest();
    const hook = await buildWebhook(app.build, {
      org_id: codonic.id,
      state: 'failing',
      failing_since: new Date(now - 1000),
      last_ok_at: new Date(now - day),
      last_event_number: number - 1,
      sends_after_number: 1,
      resumed_at: new Date(now - 2 * day),
      resumed_by: people.dana.membershipId,
    });
    const delivery = (values: object) =>
      buildWebhookDelivery(app.build, { org_id: codonic.id, webhook_id: hook.id, ...values });
    await delivery({ at: new Date(now - 8 * day) });
    await delivery({ at: new Date(now - day) });
    await delivery({ at: new Date(now - 2 * day), event_number: null });
    const last = await delivery({
      at: new Date(now - 1000),
      event_number: number,
      response_code: null,
      state: 'retrying',
      next_try_at: new Date(now + 60_000),
    });
    expect(event.name).toBe('task.done');
    expect(await shown(hook.id)).toMatchObject({
      state: 'failing',
      signing_secret_set_at: null,
      last_event_number: number - 1,
      read_missed_after: number - 1,
      last_7_days: { tries: 2, arrived: 1 },
      last_delivery: {
        id: last.id,
        event_number: number,
        event_name: 'task.done',
        is_test: false,
        response_code: null,
        state: 'retrying',
      },
      resumed: { by: { name: 'Dana Reyes' } },
    });
    await delivery({ at: new Date(now), event_number: null });
    expect((await shown(hook.id))?.last_delivery).toMatchObject({ is_test: true, event_name: null });
  });

  test('filters by state and turns the page', async () => {
    const all = (await app.as.admin.ok('event.webhook_list', { limit: 200 })).items;
    const paused = await app.as.admin.ok('event.webhook_list', { states: ['paused'] });
    expect(paused.items.length).toBeGreaterThan(0);
    expect(paused.items.every(({ state }) => state === 'paused')).toBe(true);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Awaited<ReturnType<typeof list>> = await list(cursor);
      seen.push(...page.items.map(({ id }) => id));
      cursor = page.next_cursor;
    } while (cursor !== null);
    expect(seen).toEqual(all.map(({ id }) => id));
  });
  const list = (cursor: string | null) =>
    app.as.admin.ok('event.webhook_list', { limit: 2, ...(cursor === null ? {} : { cursor }) });
});

test('a paused webhook says who left it and until when, until it is resumed', async () => {
  const hook = await failed('paused');
  expect((await shown(hook.id))?.left).toBeNull();
  const notice = await buildNotification(app.build, {
    org_id: codonic.id,
    event: 'webhook.paused_itself',
    urgency: 'stop',
    record_kind: 'webhook',
    record_id: hook.id,
  });
  const snooze = (until: string | null) =>
    app.as.admin.ok('notification.snooze', { notification_id: notice.id, until });
  const left = { by: { name: 'Omar Haddad' }, until: '2027-01-20T06:00:00.000Z' };
  await snooze('2027-01-20');
  expect(await shown(hook.id)).toMatchObject({ state: 'paused', left });
  const again = await save({ webhook_id: hook.id, events: ['task.done'] });
  expect(again.webhook).toMatchObject({ state: 'paused', left });
  await snooze(null);
  expect((await shown(hook.id))?.left).toBeNull();
  await snooze('2027-01-20');
  const resumed = await app.as.admin.ok('event.webhook_resume', { webhook_id: hook.id });
  expect(resumed.webhook).toMatchObject({ state: 'active', left: null });
});

describe('event.webhook_test', () => {
  test('queues one delivery with no event, also to one that is paused', async () => {
    const { webhook } = await save({});
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('webhooks')
        .set({ state: 'paused', paused_at: app.clock.now(), failing_since: app.clock.now() })
        .where('id', '=', webhook.id)
        .execute(),
    );
    expect(await app.as.admin.ok('event.webhook_test', { webhook_id: webhook.id })).toEqual({
      webhook_id: webhook.id,
      asked_at: app.clock.now().toISOString(),
    });
    const jobs = app.fakes.jobs
      .of('webhook.deliver')
      .filter(({ payload }) => payload.webhook_id === webhook.id);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      payload: { org_id: codonic.id, webhook_id: webhook.id, event_number: null },
    });
    expect((await shown(webhook.id))?.state, 'a test resumes nothing').toBe('paused');
  });

  test('refuses one that is not there, or that nothing can sign for', async () => {
    const refused = (webhook_id: string) => app.as.admin.refused('event.webhook_test', { webhook_id });
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
    const unsigned = await buildWebhook(app.build, { org_id: codonic.id });
    expect(await refused(unsigned.id)).toMatchObject({
      reason: 'state',
      next: { operation: 'event.webhook_save' },
    });
  });
});

describe('event.webhook_resume', () => {
  const resume = (webhook_id: string) => app.as.admin.ok('event.webhook_resume', { webhook_id });

  test('makes a paused one active, from the next event on, and says what it missed', async () => {
    await buildEvent(app.build, { org_id: codonic.id });
    const number = await newest();
    // The event that failed 12 times is older than the last that arrived.
    const hook = await failed('paused', { last_event_number: number - 1, sends_after_number: number - 4 });
    const tried = (event_number: number, state: 'delivered' | 'failed', nth: number) =>
      buildWebhookDelivery(app.build, {
        org_id: codonic.id,
        webhook_id: hook.id,
        event_number,
        state,
        try: nth,
        at: new Date(app.clock.now().getTime() - 1000 * (20 - nth)),
      });
    await tried(number - 2, 'failed', 12);
    await tried(number - 1, 'delivered', 1);
    expect((await shown(hook.id))?.read_missed_after).toBe(number - 3);
    const answer = await resume(hook.id);
    expect(answer).toMatchObject({
      read_missed_after: number - 3,
      sends_after: number,
      webhook: {
        state: 'active',
        failing_since: null,
        paused_at: null,
        read_missed_after: number - 3,
        resumed: { by: { name: 'Omar Haddad' }, at: app.clock.now().toISOString() },
      },
    });
    expect(await app.find('webhooks', hook.id)).toMatchObject({
      sends_after_number: number,
      resumed_by: people.omar.membershipId,
    });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'webhook.resumed',
      record_id: hook.id,
      state_before: 'paused',
      state_after: 'active',
    });
  });

  test('goes on saying what was missed, until those events are gone', async () => {
    await buildEvent(app.build, { org_id: codonic.id });
    const number = await newest();
    const hook = await failed('paused', { last_event_number: number - 3, sends_after_number: 0 });
    const tried = (event_number: number, state: 'delivered' | 'failed') =>
      buildWebhookDelivery(app.build, {
        org_id: codonic.id,
        webhook_id: hook.id,
        event_number,
        state,
        at: app.clock.now(),
      });
    await tried(number - 1, 'failed');
    await resume(hook.id);
    const missed = async () => (await shown(hook.id))?.read_missed_after;
    const change = (values: object) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('webhooks').set(values).where('id', '=', hook.id).execute(),
      );
    expect(await missed()).toBe(number - 3);
    // It arrives again, which brings back nothing of what was lost.
    await buildEvent(app.build, { org_id: codonic.id });
    await tried(number + 1, 'delivered');
    await change({ last_event_number: number + 1 });
    expect(await missed()).toBe(number - 3);
    expect(await resume(hook.id)).toMatchObject({
      read_missed_after: number - 3,
      webhook: { read_missed_after: number - 3 },
    });
    // It pauses again and is resumed again: both gaps are there to read.
    await buildEvent(app.build, { org_id: codonic.id });
    await tried(number + 2, 'failed');
    const at = app.clock.now();
    await change({ state: 'paused', paused_at: at, failing_since: at });
    const from = await newest();
    expect(await resume(hook.id)).toMatchObject({ read_missed_after: number - 3, sends_after: from });
    expect(await missed()).toBe(number - 3);
    await change({ resumed_at: new Date(at.getTime() - 15 * day) });
    expect(await missed()).toBe(number + 1);
  });

  test('ends the tries of one that is failing', async () => {
    const hook = await failed('failing');
    expect((await resume(hook.id)).webhook).toMatchObject({ state: 'active', failing_since: null });
  });

  test('changes nothing on one that is active, and refuses one that is not there', async () => {
    const hook = await buildWebhook(app.build, { org_id: codonic.id, sends_after_number: 3 });
    const events = (await app.events()).length;
    expect(await resume(hook.id)).toMatchObject({
      sends_after: 3,
      webhook: { state: 'active', resumed: null },
    });
    expect((await app.events()).length).toBe(events);
    expect(await app.as.admin.refused('event.webhook_resume', { webhook_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('event.webhook_delivery_list', () => {
  test('shows each try with its outcome, filtered, over the pages', async () => {
    const now = app.clock.now().getTime();
    await buildEvent(app.build, { org_id: codonic.id, at: app.clock.now(), name: 'task.done' });
    const number = await newest();
    const hook = await buildWebhook(app.build, { org_id: codonic.id });
    const other = await buildWebhook(app.build, { org_id: codonic.id });
    const tried = async (ago: number, values: object, webhook_id = hook.id) =>
      (
        await buildWebhookDelivery(app.build, {
          org_id: codonic.id,
          webhook_id,
          at: new Date(now - ago),
          ...values,
        })
      ).id;
    const refused = { response_code: 503, event_number: number };
    const first = await tried(5000, { ...refused, state: 'retrying', next_try_at: new Date(now), try: 1 });
    const second = await tried(4000, { ...refused, state: 'delivered', response_code: 204, try: 2 });
    const testing = await tried(3000, { event_number: null, state: 'failed', response_code: null });
    const others = await tried(2000, {}, other.id);
    const list = (input: object) => app.as.admin.ok('event.webhook_delivery_list', input);
    const ids = async (input: object) =>
      (await list({ webhook_id: hook.id, ...input })).items.map(({ id }) => id);

    const page = await list({ webhook_id: hook.id, limit: 2 });
    expect(page.items.map(({ id }) => id)).toEqual([testing, second]);
    expect(await ids({ limit: 2, cursor: page.next_cursor })).toEqual([first]);
    expect(page.items[1]).toEqual({
      id: second,
      webhook_id: hook.id,
      event_number: number,
      event_name: 'task.done',
      is_test: false,
      state: 'delivered',
      try: 2,
      response_code: 204,
      duration_ms: expect.any(Number),
      at: new Date(now - 4000).toISOString(),
      next_try_at: null,
    });
    expect(page.items[0]).toMatchObject({ is_test: true, event_name: null, response_code: null });
    expect(await ids({ states: ['retrying', 'failed'] })).toEqual([testing, first]);
    expect(await ids({ is_test: true })).toEqual([testing]);
    expect(await ids({ is_test: false })).toEqual([second, first]);
    expect(await ids({ event_number: number })).toEqual([second, first]);
    const all = (await list({ limit: 200 })).items.map(({ id }) => id);
    expect(all).toEqual(expect.arrayContaining([others, testing]));
    expect(await app.as.admin.refused('event.webhook_delivery_list', { webhook_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('event.webhook_remove', () => {
  test('says what ends, then deletes the webhook, its secret and its deliveries', async () => {
    const { webhook } = await save({ url: 'https://old.codonic.dev/secret-path' });
    const secret = (await app.find('webhooks', webhook.id))?.secret_id ?? '';
    const delivery = await buildWebhookDelivery(app.build, { org_id: codonic.id, webhook_id: webhook.id });
    const asked = await app.as.admin.call('event.webhook_remove', { webhook_id: webhook.id });
    const what = asked.status === 'needs_confirm' ? asked.would.what : '';
    expect(what).toContain('old.codonic.dev');
    expect(what).not.toContain('secret-path');
    expect(await app.find('webhooks', webhook.id)).toBeDefined();
    expect(await app.as.admin.ok('event.webhook_remove', { webhook_id: webhook.id })).toEqual({
      webhook_id: webhook.id,
      removed: true,
    });
    expect(await app.find('webhooks', webhook.id)).toBeUndefined();
    expect(await app.find('connection_secrets', secret)).toBeUndefined();
    expect(await app.find('webhook_deliveries', delivery.id)).toBeUndefined();
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'event.webhook_remove',
      record_kind: 'webhook',
      record_id: webhook.id,
    });
    expect(await app.as.admin.refused('event.webhook_remove', { webhook_id: webhook.id })).toMatchObject({
      reason: 'not_found',
    });
  });
});
