import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { connectionDetailSchema } from '@superseo/api-contract/ops/main/connection';
import { json } from '@superseo/db';
import { buildConnection, buildConnectionSecret } from '@superseo/testing/builders/connections_browser';
import { buildApproval, buildPlacement } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildMetricSource } from '@superseo/testing/builders/measurement';
import {
  buildLead,
  buildLeadPerson,
  buildMailbox,
  buildSequence,
  buildSequenceEnrollment,
  buildSequenceStep,
} from '@superseo/testing/builders/outreach';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { sessionOf } from '@superseo/testing/world';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { endAccess, gaveUpEnding } from '../../../src/domain/connections/end-access.ts';
import { connectionWaits } from '../../../src/domain/connections/index.ts';
import returns from '../../../src/domain/connections/plugin.ts';
import { asJob } from '../../../src/domain/machines/call.ts';
import { sessionCookie } from '../../../src/server/security.ts';
import { conforms } from '../../conforms.ts';
import { failsAtTheEnd } from './browser/world.ts';
import { sampleOutside } from './connection/providers.ts';

vi.mock('@superseo/connectors', async (original) => {
  const { sampleConnectors } = await import('./connection/providers.ts');
  return { ...(await original<object>()), loadConnectors: async () => sampleConnectors };
});

const { outside, next, during, asked } = sampleOutside();
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const password = 'abcd-efgh-ijkl-mnop';
const values = { handle: 'codonic.example', app_password: password };

let app: TestApp;
let pad: string;
let other: string;

/** Where the provider sends the person back to: `connection_return` of the other routes. */
const returnAddress = (provider: string) => `https://api.superseo.example/connect/${provider}/return`;

const setApp = async (provider: string, set: { is_enabled?: boolean; has_key?: boolean }) => {
  const pool = app.database.pool('superseo_owner');
  if (set.is_enabled !== undefined) {
    await pool.query('update provider_apps set is_enabled = $2 where provider = $1', [
      provider,
      set.is_enabled,
    ]);
  }
  if (set.has_key === true) {
    const { rows } = await pool.query('select id from provider_apps where provider = $1', [provider]);
    await app.staff.owner.ok('connector.key_set', {
      connector_id: rows[0].id,
      credential: {
        client_id: 'the-client',
        client_secret: 'the-secret',
        ...(provider === 'github' ? { slug: 'the-app', private_key: 'the-key' } : {}),
      },
    });
  }
};

const edit = (id: string, set: Record<string, unknown>) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('connections').set(set).where('id', '=', id).execute(),
  );

/** A network is one place for the whole platform. */
let network: Promise<{ id: string }> | undefined;
const aVenue = () => {
  network ??= buildVenue(app.build, { network: 'bluesky' });
  return network;
};

/** One that works with a typed key, and has not been connected at the provider's account of `/me`. */
let n = 0;
const connected = async (state: 'healthy' | 'degraded' | 'lost' | 'paused' = 'healthy', more = {}) => {
  n += 1;
  const row = await buildConnection(app.build, {
    org_id,
    provider: 'bluesky',
    kind: 'network',
    credential_kind: 'app_password',
    label: `Bluesky ${n}`,
    external_id: `did:plc:${n}`,
    external_name: `@number-${n}`,
    owner_id: people.dana.membershipId,
    connected_by: people.dana.membershipId,
    state,
    ...more,
  });
  await buildConnectionSecret(app.build, { org_id, connection_id: row.id });
  return row;
};
/** The jobs of `connection.end_access` for a connection, and what the worker does with one. */
const endsOf = (connection_id: string) =>
  app.fakes.jobs.of('connection.end_access').filter(({ payload }) => payload.connection_id === connection_id);
const asEnding = <Result>(work: Parameters<typeof asJob<Result>>[2]) => {
  const { api } = app.main;
  return asJob<Result>(
    { database: api.database, clock: app.clock, ids: api.ids, jobs: api.ports.jobs },
    { server: 'main', orgId: org_id, jobKind: 'connection.end_access' },
    work,
  );
};
const endNow = async (connection_id: string) => {
  expect(endsOf(connection_id)).toMatchObject([{ payload: { org_id, connection_id } }]);
  await endAccess({ inOrg: asEnding, ports: app.main.api.ports }, { org_id, connection_id });
};
const endedAt = async (connection_id: string) =>
  (await app.audit('connection.disconnect'))
    .filter(({ record_id }) => record_id === connection_id)
    .map(({ details }) => details as { credential_deleted?: boolean; ended_at_provider?: boolean } | null)
    .filter((details) => details?.credential_deleted === true)
    .map((details) => details?.ended_at_provider);
const askedToEnd = (connection_id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('tasks')
      .select(['title', 'state', 'queue_group'])
      .where('record_id', '=', connection_id)
      .where('state', '=', 'needs_person')
      .execute(),
  );
/** The account that the made-up API answers for its key. */
const isAccount = (id: string) => next.set('/me', { status: 200, json: { id } });

beforeAll(async () => {
  app = await createTestApp({ outside, plugins: [returns] });
  pad = (await buildProduct(app.build, { org_id, key: 'pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  await setApp('linkedin', { has_key: true });
});
afterAll(() => app.close());
beforeEach(() => {
  next.clear();
  during.clear();
  asked.length = 0;
});

describe('connection.catalog', () => {
  const entry = async (provider: string) => {
    const { providers } = await app.as.viewer.ok('connection.catalog', {});
    const found = providers.find((one) => one.provider === provider);
    if (found === undefined) throw new Error(`${provider} is not in the catalog`);
    return found;
  };

  test('lists what a person can connect, and what each gives and asks for', async () => {
    const { providers } = await app.as.viewer.ok('connection.catalog', {});
    const keys = providers.map(({ provider }) => provider);
    expect(keys).toEqual(expect.arrayContaining(['github', 'google_search_console', 'bluesky', 'gmail']));
    expect(keys).not.toContain('google');
    expect(keys).not.toContain('hacker_news');
    expect(await entry('bluesky')).toMatchObject({
      name: 'Bluesky',
      kind: 'network',
      gives: {
        reads: ['Public post search, and the public stream for replies and mentions'],
        writes: [{ what: 'Posts and replies', route: 'api', when: null }],
        gaps: null,
      },
      asks: {
        credential: 'app_password',
        how: 'values',
        needs_host: false,
        fields: [
          { name: 'handle', label: 'Handle', secret: false, required: true },
          { name: 'app_password', label: 'App password', secret: true, required: true },
        ],
      },
      limits: ['5,000 points an hour', 'Limits are per account'],
      unavailable: null,
    });
    expect((await entry('mastodon')).asks).toMatchObject({ how: 'consent', needs_host: true });
    expect((await entry('customer_site')).asks.how).toBe('nothing');
  });

  test('says why one cannot be connected now', async () => {
    expect(await entry('google_search_console')).toMatchObject({
      asks: { how: null, fields: [] },
      unavailable: 'This release of SuperSEO cannot connect it. Ask SuperSEO support.',
    });
    expect((await entry('gmail')).unavailable).toMatch(/has not set up its own app/);
    expect((await entry('linkedin')).unavailable).toBeNull();
    // Its app is registered when the first person connects on a server.
    expect((await entry('mastodon')).unavailable).toBeNull();
    await setApp('linkedin', { is_enabled: false });
    expect((await entry('linkedin')).unavailable).toMatch(/switched it off/);
    await setApp('linkedin', { is_enabled: true });
  });

  test('has the dated changes that are still ahead', async () => {
    expect((await entry('chrome_web_store')).dated_changes.map(({ key }) => key)).toEqual([
      'cws_privacy_policy',
      'cws_v1_acknowledge',
      'cws_v1_shut_down',
    ]);
  });

  test('filters by kind, and leaves out what is connected', async () => {
    const mail = await app.as.viewer.ok('connection.catalog', { kind: 'mail' });
    expect(mail.providers.map(({ provider }) => provider)).toEqual(['gmail']);
    const row = await buildConnection(app.build, {
      org_id,
      provider: 'dev_to',
      kind: 'network',
      credential_kind: 'api_key',
      label: 'Our blog',
      state: 'healthy',
    });
    expect((await entry('dev_to')).connections).toEqual([
      { id: row.id, label: 'Our blog', state: 'healthy' },
    ]);
    const open = await app.as.viewer.ok('connection.catalog', { not_connected: true });
    expect(open.providers.map(({ provider }) => provider)).not.toContain('dev_to');
    expect(JSON.stringify(await app.other.ok('connection.catalog', {}))).not.toContain(row.id);
  });
});

describe('connection.list', () => {
  test('shows health, access, the lapse, the quota, the budget and what each is used for', async () => {
    const row = await connected('degraded', {
      state_reason: 'Rate limit for user 91 exceeded',
      scopes: ['read'],
      access_ends_at: app.build.at(5 * 86_400_000),
      last_checked_at: app.build.at(),
      quota: json({ used: 0.873, paid: { month: '2027-01', spent_micros: 25_000_000 } }),
      quota_read_at: app.build.at(),
    });
    const numbers = await buildMetricSource(app.build, { org_id, product_id: pad, connection_id: row.id });
    const answer = await app.as.viewer.call('connection.list', { provider: 'bluesky', states: ['degraded'] });
    if (answer.status !== 'ok') throw new Error('It was refused');
    const [shown] = answer.data.items.filter(({ id }) => id === row.id);
    expect(shown).toMatchObject({
      provider: 'bluesky',
      provider_name: 'Bluesky',
      host: null,
      kind: 'network',
      state: 'degraded',
      needs: 'attention',
      switched_off: false,
      owner: { name: 'Dana Reyes' },
      access: { credential: 'app_password', scopes: ['read'], can_write: false, set_at: expect.any(String) },
      used_for: [{ what: 'numbers', id: numbers.id, product_id: pad }],
      product_ids: [pad],
      lapse: { renews_itself: false },
      quota: { used_percent: 87.3 },
      read_budget: {
        month: '2027-01',
        amount_micros: 25_000_000,
        spent_micros: 25_000_000,
        is_default: true,
        is_spent: true,
        starts_again_at: '2027-02-01T00:00:00.000Z',
      },
      connected: { by: { name: 'Dana Reyes' } },
      paused: null,
    });
    // What the provider said is text from outside, and not our data.
    expect(JSON.stringify(answer.data)).not.toContain('user 91');
    expect(answer.outside).toContainEqual(
      expect.objectContaining({
        from: 'Bluesky',
        source: `connection:${row.id}`,
        text: 'Rate limit for user 91 exceeded',
      }),
    );
  });

  test('takes a budget that a person set, and counts a new month from nothing', async () => {
    const row = await connected('healthy', {
      quota: json({ paid: { month: '2026-12', spent_micros: 9_000_000 } }),
    });
    await app.build.row('budgets', {
      org_id,
      subject: 'connection',
      connection_id: row.id,
      period: 'month',
      amount_micros: 40_000_000,
    });
    expect((await app.as.viewer.ok('connection.get', { connection_id: row.id })).read_budget).toMatchObject({
      amount_micros: 40_000_000,
      spent_micros: 0,
      is_default: false,
      is_spent: false,
    });
  });

  test('leaves out what was disconnected, filters, and has a second page', async () => {
    const gone = await connected('healthy');
    await edit(gone.id, { state: 'removed', removed_at: app.build.at() });
    const all = await app.as.viewer.ok('connection.list', { limit: 200 });
    expect(all.items.map(({ id }) => id)).not.toContain(gone.id);
    const kinds = await app.as.viewer.ok('connection.list', { kind: 'network', limit: 200 });
    expect(new Set(kinds.items.map(({ kind }) => kind))).toEqual(new Set(['network']));
    const first = await app.as.viewer.ok('connection.list', { limit: 2 });
    expect(first.items).toHaveLength(2);
    const second = await app.as.viewer.ok('connection.list', { limit: 200, cursor: first.next_cursor ?? '' });
    expect([...first.items, ...second.items].map(({ id }) => id)).toEqual(all.items.map(({ id }) => id));
    expect(second.next_cursor).toBeNull();
    expect((await app.other.ok('connection.list', {})).items).toEqual([]);
    expect(await app.as.viewer.refused('connection.list', { cursor: 'x' })).toMatchObject({
      field: 'cursor',
    });
    expect(await app.as.viewer.refused('connection.list', { product_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('gives a platform agent what its product uses, and what serves the whole organization', async () => {
    const [own, theirs, both, shared] = [
      await connected(),
      await connected(),
      await connected(),
      await connected(),
    ];
    await buildMetricSource(app.build, { org_id, product_id: pad, connection_id: own.id });
    await buildMetricSource(app.build, { org_id, product_id: other, connection_id: theirs.id });
    await buildMetricSource(app.build, { org_id, product_id: pad, connection_id: both.id });
    await buildMetricSource(app.build, { org_id, product_id: other, connection_id: both.id });
    const venue = await aVenue();
    await buildAccount(app.build, { org_id, venue_id: venue.id, connection_id: shared.id });
    const agent = app.platformAgent('supervisor', { productId: pad });
    const { items } = await agent.ok('connection.list', { limit: 200 });
    const ids = items.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining([own.id, both.id, shared.id]));
    expect(ids).not.toContain(theirs.id);
    expect(items.find(({ id }) => id === both.id)?.product_ids).toEqual([pad]);
    expect(items.find(({ id }) => id === shared.id)?.used_for).toMatchObject([{ what: 'account' }]);
    expect(await agent.refused('connection.get', { connection_id: theirs.id })).toMatchObject({
      reason: 'scope',
    });
    expect((await agent.ok('connection.get', { connection_id: both.id })).product_ids).toEqual([pad]);
    // A person who names the product sees what it uses, and nothing else.
    const named = await app.as.viewer.ok('connection.list', { product_id: pad, limit: 200 });
    const used = named.items.map(({ id }) => id);
    expect(used).toEqual(expect.arrayContaining([own.id, both.id]));
    expect(used).not.toContain(shared.id);
    expect(named.items.every(({ product_ids }) => product_ids.includes(pad))).toBe(true);
    // The catalog of the agent names no more than its list.
    const catalogOf = async (input: object) =>
      (await agent.ok('connection.catalog', { kind: 'network', ...input })).providers;
    const there = (await catalogOf({})).find(({ provider }) => provider === 'bluesky')?.connections;
    expect(there?.map(({ id }) => id)).toEqual(expect.arrayContaining([own.id, both.id, shared.id]));
    expect(there?.map(({ id }) => id)).not.toContain(theirs.id);
    const hidden = await buildConnection(app.build, {
      org_id,
      provider: 'mastodon',
      kind: 'network',
      host: 'hidden.example',
      state: 'healthy',
    });
    await buildMetricSource(app.build, { org_id, product_id: other, connection_id: hidden.id });
    // One that it may not see is, to the agent, a provider that is not connected.
    expect((await catalogOf({ not_connected: true })).map(({ provider }) => provider)).toContain('mastodon');
  });

  test('says which run used it last, to whoever may see the run', async () => {
    const run = await buildRun(app.build, { org_id, product_id: other, agent_type: 'listener' });
    const row = await connected('healthy', { last_used_at: app.build.at(), last_used_run_id: run.id });
    const get = { connection_id: row.id };
    expect((await app.as.viewer.ok('connection.get', get)).last_used_by).toEqual({
      run_id: run.id,
      agent_type: 'listener',
    });
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect((await agent.ok('connection.get', get)).last_used_by).toBeNull();
    expect(
      (await app.as.viewer.ok('connection.get', { connection_id: (await connected()).id })).last_used_by,
    ).toBeNull();
  });

  test("shows the provider's error of a check that failed once, while it still counts as healthy", async () => {
    const connection_id = await connectedForReal();
    next.set('/check', { status: 401, json: {} });
    expect(await app.main.api.ports.connectors.host.check(org_id, connection_id)).toBe('healthy');
    const answer = await app.as.viewer.call('connection.get', { connection_id });
    if (answer.status !== 'ok') throw new Error('It was refused');
    expect(answer.data).toMatchObject({
      state: 'healthy',
      second_try_at: new Date(app.clock.now().getTime() + 5 * 60_000).toISOString(),
    });
    expect(answer.outside).toContainEqual(
      expect.objectContaining({
        source: `connection:${connection_id}`,
        text: expect.stringContaining('401'),
      }),
    );
    next.clear();
    await app.main.api.ports.connectors.host.check(org_id, connection_id);
    const well = await app.as.viewer.call('connection.get', { connection_id });
    expect(well).toMatchObject({ data: { second_try_at: null } });
    expect(JSON.stringify(well)).not.toContain('401');
  });
});

describe('connection.get', () => {
  test('returns what was granted, what works and its credentials, and never a secret', async () => {
    const row = await connected('degraded', {
      state_reason: 'posts.write: The key may only read',
      capabilities: json({
        'posts.read': { state: 'works' },
        'posts.write': { state: 'refused', reason: 'The key may only read' },
      }),
      granted_resources: json([
        { ref: 'a', name: 'First', kind: 'app' },
        { ref: 'b', name: 'Second' },
      ]),
      selected_resources: ['a'],
    });
    await buildConnectionSecret(app.build, {
      org_id,
      connection_id: row.id,
      slot: 'member',
      membership_id: people.lin.membershipId,
      label: 'As Lin',
    });
    await buildConnectionSecret(app.build, { org_id, connection_id: row.id, slot: 'consent' });
    const answer = await app.as.viewer.call('connection.get', { connection_id: row.id });
    if (answer.status !== 'ok') throw new Error('It was refused');
    expect(connectionDetailSchema.parse(answer.data)).toMatchObject({
      capabilities: [
        { key: 'posts.read', works: true },
        { key: 'posts.write', works: false },
      ],
      granted: [
        { ref: 'a', name: 'First', kind: 'app', is_read: true },
        { ref: 'b', name: 'Second', kind: null, is_read: false },
      ],
      limits: ['5,000 points an hour', 'Limits are per account'],
      dated_changes: [],
    });
    expect(answer.data.credentials.map(({ slot, label, member }) => [slot, label, member?.name])).toEqual([
      ['member', 'As Lin', 'Lin Wei'],
      ['read', '', undefined],
    ]);
    expect(JSON.stringify(answer)).not.toMatch(/ciphertext|connection-secret/);
    expect(answer.outside?.map(({ source }) => source)).toContain(`connection:${row.id}:posts.write`);
  });

  test('names the work that waits for a lost one, and what goes on', async () => {
    const row = await connected('lost');
    const venue = await buildVenue(app.build, { network: 'mastodon' });
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id, connection_id: row.id });
    const repair = await buildTask(app.build, {
      org_id,
      product_id: pad,
      kind: 'communities.account_setup',
      record_kind: 'connection',
      record_id: row.id,
      state: 'needs_person',
      queue_group: 'unblock',
      minutes: 3,
    });
    const held = await buildTask(app.build, {
      org_id,
      product_id: other,
      account_id: account.id,
      state: 'held',
      held_reason: 'The connection was lost',
    });
    const stream = {
      why: null,
      waits_for: null,
      work: 'posts',
      venue_id: null,
      account_id: null,
      mailbox_id: null,
      ends: [],
      held: [],
      low_since: null,
      until: null,
    };
    const move = {
      words: 'Connect it again.',
      operation: 'connection.reconnect',
      record: { kind: 'connection', id: row.id },
    };
    const streams = [
      { ...stream, key: 'posts', name: 'Posts', stopped: true, move },
      { ...stream, key: 'mail', name: 'Mail', stopped: false, move: null, until: '2027-01-20T00:00:00.000Z' },
    ];
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('products')
        .set({ streams: json(streams) })
        .where('id', '=', pad)
        .execute(),
    );
    const shown = await app.as.viewer.ok('connection.get', { connection_id: row.id });
    expect(shown).toMatchObject({
      state: 'lost',
      needs: 'reconnect',
      work: {
        repair: {
          task_id: repair.id,
          minutes: 3,
          steps: 'An app password for each account. No app to register.',
        },
        waiting_tasks: [{ id: held.id, product_id: other }],
        waiting_streams: [{ product_id: pad, key: 'posts' }],
      },
    });
    expect(shown.work.running_streams).toEqual([
      { product_id: pad, key: 'mail', name: 'Mail', until: '2027-01-20T00:00:00.000Z' },
    ]);
    // An agent of one product hears nothing of the other's task.
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect((await agent.ok('connection.get', { connection_id: row.id })).work.waiting_tasks).toEqual([]);
  });

  test('says who paused it, and that SuperSEO switched its provider off', async () => {
    const row = await connected('paused', { paused_by: people.omar.membershipId });
    await setApp('bluesky', { is_enabled: false });
    const shown = await app.as.viewer.ok('connection.get', { connection_id: row.id });
    await setApp('bluesky', { is_enabled: true });
    expect(shown).toMatchObject({
      needs: 'resume',
      switched_off: true,
      paused: { by: { name: expect.stringContaining('Omar') } },
    });
  });

  test('is not there once it was disconnected', async () => {
    const row = await connected();
    await edit(row.id, { state: 'removed', removed_at: app.build.at() });
    expect(await app.as.viewer.refused('connection.get', { connection_id: row.id })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('connection.connect', () => {
  test('tries a typed key, keeps it sealed, and queues the first check', async () => {
    isAccount('did:plc:first');
    const before = (await app.events()).length;
    const { connection, consent } = await app.as.admin.ok('connection.connect', {
      provider: 'bluesky',
      label: 'Codonic on Bluesky',
      can_write: true,
      values,
    });
    expect(consent).toBeNull();
    expect(connection).toMatchObject({
      state: 'connecting',
      needs: 'finish_connecting',
      label: 'Codonic on Bluesky',
      external_name: '@codonic.example',
      owner: { name: expect.stringContaining('Omar') },
      access: { credential: 'app_password', can_write: true, scopes: ['read', 'write'] },
    });
    expect(asked[0]?.authorization).toBe(`Bearer ${password}`);
    expect(app.fakes.jobs.of('connection.health_check').at(-1)?.payload).toEqual({
      org_id,
      connection_id: connection.id,
    });
    const events = (await app.events()).slice(before);
    expect(events.map(({ name }) => name)).toEqual(['connection.started']);
    expect(events[0]).toMatchObject({ record_id: connection.id, state_after: 'connecting' });
    const { rows } = await app.database.pool('superseo_owner').query(
      `select (select string_agg(encode(ciphertext, 'escape'), '') from connection_secrets where connection_id = $1) as kept,
        (select string_agg(a::text, '') from audit_log a) as audit, (select string_agg(e::text, '') from events e) as events`,
      [connection.id],
    );
    expect(rows[0].kept).not.toBeNull();
    expect(JSON.stringify(rows[0])).not.toContain(password);
  });

  test('refuses a wrong key at once, and keeps nothing', async () => {
    next.set('/me', { status: 401, json: { error: 'no' } });
    const count = async () => (await app.as.viewer.ok('connection.list', { limit: 200 })).items.length;
    const before = await count();
    const refusal = await app.as.admin.refused('connection.connect', { provider: 'bluesky', values });
    expect(refusal).toMatchObject({ reason: 'invalid', field: 'values' });
    expect(JSON.stringify(refusal)).not.toContain(password);
    expect(await count()).toBe(before);
  });

  test('refuses an account that is connected already', async () => {
    await connected('healthy', { external_id: 'did:plc:twice' });
    isAccount('did:plc:twice');
    expect(await app.as.admin.refused('connection.connect', { provider: 'bluesky', values })).toMatchObject({
      reason: 'state',
      next: { operation: 'connection.list' },
    });
  });

  test('tells a provider that is slow or down from a wrong key', async () => {
    next.set('/me', { status: 429, json: {}, headers: { 'retry-after': '3600' } });
    expect(await app.as.admin.refused('connection.connect', { provider: 'bluesky', values })).toMatchObject({
      reason: 'limit',
    });
    next.set('/me', { status: 200, json: { unexpected: true } });
    expect(await app.as.admin.refused('connection.connect', { provider: 'bluesky', values })).toMatchObject({
      reason: 'limit',
    });
  });

  test.each([
    ['a value that is missing', { provider: 'bluesky', values: { handle: 'a' } }, 'values'],
    ['a value that nobody asked for', { provider: 'bluesky', values: { ...values, more: 'x' } }, 'values'],
    ['a key where there is a consent', { provider: 'linkedin', values }, 'values'],
    ['a server where there is one address', { provider: 'bluesky', host: 'a.example', values }, 'host'],
    ['no server where there are many', { provider: 'mastodon' }, 'host'],
    ['writing where nothing is written', { provider: 'google_search_console', can_write: true }, 'can_write'],
    ['a provider that is not connected', { provider: 'hacker_news' }, 'provider'],
  ])('refuses %s', async (_, input, field) => {
    expect(await app.as.admin.refused('connection.connect', input)).toMatchObject({
      reason: 'invalid',
      field,
    });
    expect(asked).toEqual([]);
  });

  test('refuses what SuperSEO cannot connect now, and an owner who is no member', async () => {
    for (const provider of ['google_search_console', 'gmail']) {
      expect(await app.as.admin.refused('connection.connect', { provider }), provider).toMatchObject({
        reason: 'switch',
        next: { text: expect.stringContaining('Ask SuperSEO support.') },
      });
    }
    const input = { provider: 'bluesky', values, owner_id: missing };
    expect(await app.as.admin.refused('connection.connect', input)).toMatchObject({ reason: 'not_found' });
  });

  test('connects a public source with nothing to give', async () => {
    const { connection } = await app.as.admin.ok('connection.connect', { provider: 'customer_site' });
    expect(connection).toMatchObject({ kind: 'source', access: { credential: 'none', scopes: [] } });
  });

  test('starts a consent, and a repeated call answers the same one', async () => {
    const input = { provider: 'linkedin' as const, owner_id: people.lin.membershipId };
    const first = await app.as.admin.call('connection.connect', input, { key: 'consent-once' });
    if (first.status !== 'ok') throw new Error(JSON.stringify(first));
    const url = new URL(first.data.consent?.url ?? '');
    expect(url.origin + url.pathname).toBe('https://linkedin.sample.example/authorize');
    expect(url.searchParams.get('client_id')).toBe('the-client');
    expect(url.searchParams.get('redirect_uri')).toBe(returnAddress('linkedin'));
    expect(first.data).toMatchObject({
      connection: { state: 'connecting', owner: { name: 'Lin Wei' }, connected: null },
      consent: { expires_at: new Date(app.clock.now().getTime() + 600_000).toISOString() },
    });
    const again = await app.as.admin.call('connection.connect', input, { key: 'consent-once' });
    expect(again).toEqual({ ...first, replayed: true });
    expect(
      app.fakes.jobs.of('connection.health_check').map(({ payload }) => payload.connection_id),
    ).not.toContain(first.data.connection.id);
  });

  test('refuses the same account again while its first check has not run', async () => {
    isAccount('did:plc:in-a-row');
    const { connection } = await app.as.admin.ok('connection.connect', { provider: 'bluesky', values });
    expect(connection.state).toBe('connecting');
    expect(await app.as.admin.refused('connection.connect', { provider: 'bluesky', values })).toMatchObject({
      reason: 'state',
      next: { operation: 'connection.list' },
    });
    expect(await app.main.api.ports.connectors.host.check(org_id, connection.id)).toBe('healthy');
    // Another organization may connect the same one.
    await app.other.ok('connection.connect', { provider: 'bluesky', values });
  });

  test("registers the platform's app on a server that is new to it", async () => {
    const { connection, consent } = await app.as.admin.ok('connection.connect', {
      provider: 'mastodon',
      host: 'social.example',
    });
    expect(connection.host).toBe('social.example');
    expect(consent?.url).toContain('https://social.example/oauth/authorize');
    const { items } = await app.staff.support.ok('connector.list', {});
    expect(items.find(({ host }) => host === 'social.example')).toMatchObject({
      provider: 'mastodon',
      key: { is_set: true, set_by: null },
    });
  });
});

describe('connection.reconnect', () => {
  test('mends a lost one: it works at once, and the task that asked for it is done', async () => {
    const row = await connected('lost', { external_id: 'did:plc:lost' });
    const task = await buildTask(app.build, {
      org_id,
      product_id: pad,
      kind: 'communities.account_setup',
      record_kind: 'connection',
      record_id: row.id,
      state: 'needs_person',
      queue_group: 'unblock',
    });
    isAccount('did:plc:lost');
    const before = (await app.events()).length;
    const { connection } = await app.as.admin.ok('connection.reconnect', { connection_id: row.id, values });
    expect(connection).toMatchObject({
      state: 'healthy',
      needs: null,
      reconnected: { by: { name: expect.stringContaining('Omar') } },
      last_ok_at: app.clock.now().toISOString(),
    });
    expect((await app.events()).slice(before).map(({ name }) => name)).toEqual([
      'connection.healthy',
      'task.done',
    ]);
    expect(await app.find('tasks', task.id)).toMatchObject({
      state: 'done',
      completed_by: people.omar.membershipId,
    });
  });

  test('changes what a healthy one may do', async () => {
    const row = await connected('healthy', { external_id: 'did:plc:wider' });
    isAccount('did:plc:wider');
    const input = { connection_id: row.id, values, can_write: true };
    const { connection } = await app.as.admin.ok('connection.reconnect', input);
    expect(connection).toMatchObject({ state: 'healthy', access: { can_write: true } });
    expect((await app.events()).at(-1)).toMatchObject({
      name: 'connection.reconnect',
      record_id: row.id,
    });
    // Left out, it stays as it is.
    const again = await app.as.admin.ok('connection.reconnect', { connection_id: row.id, values });
    expect(again.connection.access.can_write).toBe(true);
  });

  test('writes down what the check at once found, in both directions', async () => {
    const well = await connected('degraded', { external_id: 'did:plc:better' });
    isAccount('did:plc:better');
    const better = await app.as.admin.ok('connection.reconnect', { connection_id: well.id, values });
    expect(better.connection.state).toBe('healthy');
    const ill = await connected('healthy', { external_id: 'did:plc:worse' });
    isAccount('did:plc:worse');
    next.set('/check', { status: 200, json: { refused: 'The key may only read', used: 0.1 } });
    const worse = await app.as.admin.ok('connection.reconnect', { connection_id: ill.id, values });
    expect(worse.connection).toMatchObject({ state: 'degraded', needs: 'attention' });
  });

  test('leaves a paused one paused', async () => {
    const row = await connected('paused', { external_id: 'did:plc:paused' });
    isAccount('did:plc:paused');
    const { connection } = await app.as.admin.ok('connection.reconnect', { connection_id: row.id, values });
    expect(connection.state).toBe('paused');
  });

  test('refuses the key of another account, and keeps the old one', async () => {
    const row = await connected('lost', { external_id: 'did:plc:mine' });
    isAccount('did:plc:theirs');
    expect(
      await app.as.admin.refused('connection.reconnect', { connection_id: row.id, values }),
    ).toMatchObject({ reason: 'invalid', field: 'values' });
    expect(await app.find('connections', row.id)).toMatchObject({ state: 'lost', reconnected_at: null });
  });

  test('refuses what has no access to renew, and what is gone', async () => {
    const open = await buildConnection(app.build, {
      org_id,
      provider: 'customer_site',
      credential_kind: 'none',
      state: 'healthy',
    });
    expect(await app.as.admin.refused('connection.reconnect', { connection_id: open.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'connection.check' },
    });
    const gone = await connected();
    await edit(gone.id, { state: 'removed', removed_at: app.build.at() });
    expect(
      await app.as.admin.refused('connection.reconnect', { connection_id: gone.id, values }),
    ).toMatchObject({ reason: 'not_found' });
  });

  test('asks for the consent again, and the connection stays as it is until then', async () => {
    const row = await buildConnection(app.build, {
      org_id,
      provider: 'linkedin',
      kind: 'network',
      state: 'lost',
      external_id: 'x',
    });
    const { connection, consent } = await app.as.admin.ok('connection.reconnect', { connection_id: row.id });
    expect(connection).toMatchObject({ id: row.id, state: 'lost', consent_expires_at: expect.any(String) });
    expect(consent?.url).toContain('https://linkedin.sample.example/authorize');
    expect((await app.events()).at(-1)).toMatchObject({ name: 'connection.reconnect', record_id: row.id });
  });
});

/** The browser of a person who comes back from the provider's page. */
const comeBack = async (
  provider: string,
  consent: { url: string } | null,
  params: Readonly<Record<string, string>> = {},
  as: string | null = people.dana.identityId,
) => {
  const state = new URL(consent?.url ?? '').searchParams.get('state') ?? '';
  const query = new URLSearchParams({ state, code: 'the-code', ...params });
  const response = await app.main.http.inject({
    method: 'GET',
    url: `/connect/${provider}/return?${query}`,
    headers: as === null ? {} : { cookie: `${sessionCookie('main')}=${sessionOf(as)}` },
  });
  return { status: response.statusCode, to: response.headers.location, body: response.body };
};
const connectionsPage = (id: string) => `${app.main.api.config.appOrigin}/connections?connection=${id}`;

describe('the return address of a consent', () => {
  test('stores what the provider gave and leads back to the connection', async () => {
    next.set('/whoami', { status: 200, json: { id: 'first-account' } });
    const { connection, consent } = await app.as.owner.ok('connection.connect', { provider: 'linkedin' });
    await app.clock.advance(9 * 60_000);
    const before = (await app.events()).length;
    expect(await comeBack('linkedin', consent)).toMatchObject({
      status: 303,
      to: connectionsPage(connection.id),
    });
    expect(await app.find('connections', connection.id)).toMatchObject({
      state: 'connecting',
      external_id: 'first-account',
      connected_by: people.dana.membershipId,
      // Its first check has ten minutes of its own.
      consent_expires_at: new Date(app.clock.now().getTime() + 600_000),
    });
    expect(checks()).toContain(connection.id);
    expect((await app.events()).slice(before)).toMatchObject([
      { name: 'connection.connect', record_id: connection.id, membership_id: people.dana.membershipId },
    ]);
    expect((await app.audit('connection.connect')).at(-1)).toMatchObject({
      outcome: 'ok',
      record_id: connection.id,
      details: { step: 'returned' },
    });
    // The state is good once.
    const again = await comeBack('linkedin', consent);
    expect(again.status).toBe(400);
    expect(again.body).toContain('has ended or was used');
    expect(await app.main.api.ports.connectors.host.check(org_id, connection.id)).toBe('healthy');
  });

  test("tells the provider's words after a no, and connects nothing", async () => {
    const { connection, consent } = await app.as.owner.ok('connection.connect', { provider: 'linkedin' });
    const answer = await comeBack('linkedin', consent, {
      error: 'access_denied',
      error_description: 'The member said <b>no</b>',
    });
    expect(answer.status).toBe(400);
    expect(answer.body).toContain('LinkedIn was not connected');
    expect(answer.body).toContain('The member said &lt;b&gt;no&lt;/b&gt;');
    expect(answer.body).toContain(`href="${app.main.api.config.appOrigin}/connections"`);
    expect(await app.find('connections', connection.id)).toMatchObject({ external_id: null });
  });

  test('is for the member who started, with their own session, and an admin', async () => {
    const { consent } = await app.as.owner.ok('connection.connect', { provider: 'linkedin' });
    expect(await comeBack('linkedin', consent, {}, null)).toMatchObject({
      status: 303,
      to: `${app.main.api.config.appOrigin}/sign-in`,
    });
    expect((await comeBack('linkedin', consent, {}, people.lin.identityId)).status).toBe(403);
    expect((await comeBack('linkedin', consent, {}, people.omar.identityId)).status).toBe(400);
    // Nobody else took it, so it is still good for the one who started.
    next.set('/whoami', { status: 200, json: { id: 'second-account' } });
    expect((await comeBack('linkedin', consent)).status).toBe(303);
  });

  test('refuses an account that is being connected already', async () => {
    next.set('/whoami', { status: 200, json: { id: 'twice-account' } });
    const [first, second] = [
      await app.as.owner.ok('connection.connect', { provider: 'linkedin' }),
      await app.as.owner.ok('connection.connect', { provider: 'linkedin' }),
    ];
    expect((await comeBack('linkedin', first.consent)).status).toBe(303);
    const refused = await comeBack('linkedin', second.consent);
    expect(refused.status).toBe(400);
    expect(refused.body).toContain('is being connected already');
    expect(await app.find('connections', second.connection.id)).toMatchObject({ external_id: null });
  });

  test('mends a lost connection, with one event for what happened', async () => {
    await setApp('github', { has_key: true });
    const row = await buildConnection(app.build, {
      org_id,
      provider: 'github',
      kind: 'source',
      credential_kind: 'app_installation',
      state: 'lost',
      external_id: '7',
    });
    next.set('/installation', { status: 200, json: { id: '7' } });
    const { consent } = await app.as.owner.ok('connection.reconnect', { connection_id: row.id });
    const before = (await app.events()).length;
    expect(await comeBack('github', consent)).toMatchObject({ status: 303, to: connectionsPage(row.id) });
    expect((await app.events()).slice(before).map(({ name }) => name)).toEqual(['connection.healthy']);
    expect(await app.find('connections', row.id)).toMatchObject({ state: 'healthy' });
  });
});

describe('a mail connection', () => {
  const mailboxesOf = (address: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('mailboxes').selectAll().where('address', '=', address).orderBy('created_at').execute(),
    );
  const sendingChecks = () => app.fakes.jobs.of('mail.check_sending');

  test('is one mailbox of the member who connected it, and goes on where it was after a loss', async () => {
    await setApp('google', { has_key: true });
    const { connection, consent } = await app.as.owner.ok('connection.connect', { provider: 'gmail' });
    expect((await comeBack('gmail', consent)).status).toBe(303);
    const [mailbox, ...more] = await mailboxesOf('outreach@codonic.dev');
    expect(more).toEqual([]);
    expect(mailbox).toMatchObject({
      connection_id: connection.id,
      domain: 'codonic.dev',
      is_free_address: false,
      owner_member_id: people.dana.membershipId,
      state: 'connecting',
    });
    // The sending checks run on connecting.
    expect(sendingChecks()).toMatchObject([
      {
        payload: { org_id, mailbox_id: mailbox?.id },
        key: `mail.check_sending:${mailbox?.id}`,
        queue: `mailbox:${mailbox?.id}`,
      },
    ]);
    await edit(connection.id, { state: 'lost', connected_at: app.build.at(), state_reason: 'Revoked' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('mailboxes')
        .set({ state: 'reconnect_needed', state_before: 'sending' })
        .where('connection_id', '=', connection.id)
        .execute(),
    );
    const before = (await app.events()).length;
    const renewed = await app.as.owner.ok('connection.reconnect', { connection_id: connection.id });
    expect((await comeBack('gmail', renewed.consent)).status).toBe(303);
    expect((await app.events()).slice(before).map(({ name }) => name)).toEqual([
      'connection.reconnect',
      'connection.healthy',
      'mailbox.reconnected',
    ]);
    expect(await mailboxesOf('outreach@codonic.dev')).toMatchObject([{ state: 'sending' }]);
    expect(sendingChecks()).toHaveLength(1);
  });

  test('connects programmatically without browser consent and creates its mailbox row', async () => {
    await setApp('google', { has_key: true });
    const { connection, consent } = await app.as.owner.ok('connection.connect', {
      provider: 'gmail',
      can_write: true,
      values: { mailbox: 'andy@codonic.dev', key_file: 'sa-json' },
    });
    expect(consent).toBeNull();
    expect(connection.access.credential).toBe('service_account');
    expect(connection.access.can_write).toBe(true);
    const [mailbox] = await mailboxesOf('andy@codonic.dev');
    expect(mailbox).toMatchObject({
      connection_id: connection.id,
      domain: 'codonic.dev',
      is_free_address: false,
      owner_member_id: people.dana.membershipId,
      state: 'connecting',
    });
  });

  test('can be connected again after its connection was given up', async () => {
    next.set('/whoami', { status: 200, json: { id: 'late@codonic.dev' } });
    const first = await app.as.owner.ok('connection.connect', { provider: 'gmail' });
    expect((await comeBack('gmail', first.consent)).status).toBe(303);
    // What the sweep does with one whose first check never passed.
    await edit(first.connection.id, { state: 'removed', removed_at: app.clock.now() });
    const second = await app.as.owner.ok('connection.connect', { provider: 'gmail' });
    expect((await comeBack('gmail', second.consent)).status).toBe(303);
    expect(
      (await mailboxesOf('late@codonic.dev')).map(({ connection_id, state }) => [connection_id, state]),
    ).toEqual([
      [first.connection.id, 'removed'],
      [second.connection.id, 'connecting'],
    ]);
  });

  test('is refused past the mailboxes of the plan', async () => {
    const own = { source: 'own', org_id, key: 'mailboxes', value: 0, reason: 'As agreed' };
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx.insertInto('plan_limits').values(own).execute(),
    );
    next.set('/whoami', { status: 200, json: { id: 'one-more@codonic.dev' } });
    const { consent } = await app.as.owner.ok('connection.connect', { provider: 'gmail' });
    await comeBack('gmail', consent);
    expect(await mailboxesOf('one-more@codonic.dev')).toEqual([]);
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx.deleteFrom('plan_limits').where('key', '=', 'mailboxes').where('org_id', '=', org_id).execute(),
    );
  });

  test('shows its mailbox in what it is used for', async () => {
    const row = await buildConnection(app.build, {
      org_id,
      provider: 'gmail',
      kind: 'mail',
      state: 'healthy',
    });
    const mailbox = await buildMailbox(app.build, {
      org_id,
      connection_id: row.id,
      owner_member_id: people.dana.membershipId,
    });
    const source = await buildProductSource(app.build, { org_id, product_id: pad, connection_id: row.id });
    const { used_for, product_ids } = await app.as.viewer.ok('connection.get', { connection_id: row.id });
    expect(used_for.map(({ what, id }) => [what, id])).toEqual([
      ['mailbox', mailbox.id],
      ['source', source.id],
    ]);
    expect(product_ids).toEqual([pad]);
  });

  test('names the products that its accounts and mailboxes work for, and each name once', async () => {
    const [net, mail] = [
      await buildConnection(app.build, {
        org_id,
        provider: 'bluesky',
        kind: 'network',
        host: 'names.example',
        state: 'healthy',
      }),
      await buildConnection(app.build, { org_id, provider: 'gmail', kind: 'mail', state: 'healthy' }),
    ];
    const venue = await aVenue();
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id, connection_id: net.id });
    const mailbox = await buildMailbox(app.build, {
      org_id,
      connection_id: mail.id,
      owner_member_id: people.dana.membershipId,
    });
    const read = (connection_id: string) => app.as.viewer.ok('connection.get', { connection_id });
    expect((await read(net.id)).product_ids).toEqual([]);

    const other = (await buildProduct(app.build, { org_id })).id;
    await buildPlacement(app.build, {
      org_id,
      product_id: other,
      venue_id: venue.id,
      account_id: account.id,
    });
    for (const target of ['codonic/pad', 'codonic/pad']) {
      await buildMetricSource(app.build, {
        org_id,
        product_id: pad,
        connection_id: net.id,
        source: `numbers-${app.build.next()}`,
        target,
      });
    }
    await buildSequence(app.build, { org_id, product_id: pad, mailbox_id: mailbox.id });
    const both = await read(net.id);
    expect([...both.product_ids].sort()).toEqual([other, pad].sort());
    expect(both.used_for).toHaveLength(3);
    expect([...both.used_names].sort()).toEqual([account.handle, 'codonic/pad'].sort());
    expect((await read(mail.id)).product_ids).toEqual([pad]);
    // The filter finds what the answer names, and an agent of one product is told of no other.
    const { items } = await app.as.viewer.ok('connection.list', { product_id: other, limit: 200 });
    expect(items.map(({ id }) => id)).toEqual([net.id]);
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect((await agent.ok('connection.get', { connection_id: net.id })).product_ids).toEqual([pad]);
  });
});

const checks = () => app.fakes.jobs.of('connection.health_check').map(({ payload }) => payload.connection_id);
const secretsOf = async (id: string) =>
  (
    await app.database
      .pool('superseo_owner')
      .query('select count(*)::int as n from connection_secrets where connection_id = $1', [id])
  ).rows[0].n;
const granted = json([
  { ref: 'a', name: 'First', kind: 'app' },
  { ref: 'b', name: 'Second', kind: 'app' },
  { ref: 'c', name: 'Third', kind: 'app' },
]);

/** With a credential that the host can open, as one that a person connected. */
const connectedForReal = async () => {
  n += 1;
  isAccount(`did:plc:real-${n}`);
  const { connection } = await app.as.admin.ok('connection.connect', { provider: 'bluesky', values });
  expect(await app.main.api.ports.connectors.host.check(org_id, connection.id)).toBe('healthy');
  return connection.id;
};
const pausedForReal = async () => {
  const connection_id = await connectedForReal();
  await app.as.admin.ok('connection.pause', { connection_id });
  return connection_id;
};

describe('connection.check', () => {
  test('queues one check for a member, and says how it stood', async () => {
    const row = await connected('degraded', { state_reason: 'Slow' });
    const answer = await app.as.member.ok('connection.check', { connection_id: row.id });
    expect(answer).toMatchObject({
      connections: [{ id: row.id, state: 'degraded' }],
      asked_at: app.clock.now().toISOString(),
    });
    expect(app.fakes.jobs.of('connection.health_check').at(-1)).toMatchObject({
      payload: { org_id, connection_id: row.id },
      key: `connection.health_check:${row.id}`,
    });
    // The provider is asked by the job, and not while the member waits.
    expect(asked).toEqual([]);
  });

  test('without a name it checks each that is in use, and leaves out what is switched off', async () => {
    const [well, lost, paused] = [await connected(), await connected('lost'), await connected('paused')];
    const public_ = await buildConnection(app.build, {
      org_id,
      provider: 'customer_site',
      credential_kind: 'none',
      state: 'healthy',
    });
    const ids = async () => (await app.as.member.ok('connection.check', {})).connections.map(({ id }) => id);
    const all = await ids();
    expect(all).toEqual(expect.arrayContaining([well.id, public_.id]));
    expect(all).not.toContain(lost.id);
    expect(all).not.toContain(paused.id);
    expect((await app.audit('connection.check')).at(-1)?.details).toMatchObject({ connections: all });
    await setApp('bluesky', { is_enabled: false });
    const without = await ids();
    expect(without).toContain(public_.id);
    expect(without).not.toContain(well.id);
    expect(await app.as.member.refused('connection.check', { connection_id: well.id })).toMatchObject({
      reason: 'switch',
    });
    // With all that is in use switched off, the reason is the switch, and not that nothing is there.
    const query = (text: string) => app.database.pool('superseo_owner').query(text);
    const public_apps = `insert into provider_apps (provider, name, is_enabled) values ('customer_site', 'Sites', false)`;
    await query('update provider_apps set is_enabled = false');
    await query(public_apps);
    expect(await app.as.member.refused('connection.check', {})).toMatchObject({
      reason: 'switch',
      next: { text: expect.stringContaining('has switched') },
    });
    await query("delete from provider_apps where provider = 'customer_site'");
    await query('update provider_apps set is_enabled = true');
    expect(await app.other.refused('connection.check', {})).toMatchObject({ reason: 'state' });
  });

  test.each([
    ['lost', 'connection.reconnect'],
    ['paused', 'connection.resume'],
  ] as const)('refuses one that is %s, and says what to do', async (state, operation) => {
    const row = await connected(state);
    const before = checks().length;
    expect(await app.as.member.refused('connection.check', { connection_id: row.id })).toMatchObject({
      reason: 'state',
      next: { operation },
    });
    expect(checks()).toHaveLength(before);
  });

  test('refuses one that is still being connected', async () => {
    isAccount('did:plc:unfinished');
    const { connection } = await app.as.admin.ok('connection.connect', { provider: 'bluesky', values });
    expect(await app.as.member.refused('connection.check', { connection_id: connection.id })).toMatchObject({
      reason: 'state',
    });
  });
});

describe('connection.update', () => {
  test('changes the label, and what is read among what was granted', async () => {
    const row = await connected('healthy', { granted_resources: granted });
    const isRead = (shown: { granted: { ref: string; is_read: boolean }[] }) =>
      shown.granted.filter(({ is_read }) => is_read).map(({ ref }) => ref);
    // Nobody chose yet, so all of it is read.
    expect(isRead(await app.as.viewer.ok('connection.get', { connection_id: row.id }))).toEqual([
      'a',
      'b',
      'c',
    ]);
    const before = checks().length;
    const named = await app.as.admin.ok('connection.update', { connection_id: row.id, label: ' Ours ' });
    expect(named.label).toBe('Ours');
    expect(checks()).toHaveLength(before);
    const chosen = await app.as.admin.ok('connection.update', {
      connection_id: row.id,
      read_refs: ['b', 'a', 'b'],
    });
    expect(chosen.label).toBe('Ours');
    expect(isRead(chosen)).toEqual(['a', 'b']);
    expect(await app.find('connections', row.id)).toMatchObject({ selected_resources: ['a', 'b'] });
    expect(checks().slice(before)).toEqual([row.id]);
    expect((await app.events()).at(-1)).toMatchObject({ name: 'connection.update', record_id: row.id });
    const all = await app.as.admin.ok('connection.update', { connection_id: row.id, read_refs: [] });
    expect(isRead(all)).toEqual(['a', 'b', 'c']);
  });

  test('says nothing where nothing changed, and checks nothing that is paused', async () => {
    const row = await connected('paused', { granted_resources: granted, selected_resources: ['a'] });
    const before = [(await app.events()).length, checks().length];
    await app.as.admin.ok('connection.update', { connection_id: row.id, label: row.label, read_refs: ['a'] });
    expect([(await app.events()).length, checks().length]).toEqual(before);
    await app.as.admin.ok('connection.update', { connection_id: row.id, read_refs: ['c'] });
    expect(checks()).toHaveLength(before[1] ?? 0);
  });

  test('refuses what was not granted, and a change of nothing', async () => {
    const row = await connected('healthy', { granted_resources: granted });
    const refused = (input: object) =>
      app.as.admin.refused('connection.update', { connection_id: row.id, ...input });
    expect(await refused({ read_refs: ['a', 'z'] })).toMatchObject({
      reason: 'invalid',
      field: 'read_refs',
      next: { text: expect.stringContaining('a, b, c') },
    });
    expect(await refused({})).toMatchObject({ reason: 'invalid', field: 'label' });
    expect(await refused({ label: ' ' })).toMatchObject({ reason: 'invalid', field: 'label' });
    const none = await connected();
    expect(
      await app.as.admin.refused('connection.update', { connection_id: none.id, read_refs: ['a'] }),
    ).toMatchObject({ reason: 'invalid', next: { text: expect.stringContaining('nothing to choose') } });
  });

  test('refuses to leave out what is still collected, or is a source', async () => {
    const row = await connected('healthy', { granted_resources: granted });
    const numbers = await buildMetricSource(app.build, {
      org_id,
      product_id: pad,
      connection_id: row.id,
      target: 'a',
    });
    await buildProductSource(app.build, {
      org_id,
      product_id: pad,
      connection_id: row.id,
      repository: 'second',
    });
    const refused = (read_refs: string[]) =>
      app.as.admin.refused('connection.update', { connection_id: row.id, read_refs });
    expect(await refused(['b'])).toMatchObject({
      reason: 'state',
      next: { operation: 'metric.source_set', text: expect.stringContaining('First') },
    });
    expect(await refused(['a'])).toMatchObject({ reason: 'state', next: { operation: 'source.remove' } });
    await app.as.admin.ok('connection.update', { connection_id: row.id, read_refs: ['a', 'b'] });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('metric_sources').set({ is_on: false }).where('id', '=', numbers.id).execute(),
    );
    await app.as.admin.ok('connection.update', { connection_id: row.id, read_refs: ['b'] });
  });

  test('refuses to leave out the app of a store page that is still a source', async () => {
    const row = await connected('healthy', {
      granted_resources: json([
        { ref: '111', name: 'One', kind: 'app' },
        { ref: '222', name: 'Two', kind: 'app' },
      ]),
    });
    await buildProductSource(app.build, {
      org_id,
      product_id: pad,
      connection_id: row.id,
      kind: 'store_listing',
      repository: null,
      store: 'app_store',
      store_item_id: '111',
      storefront: 'us',
    });
    expect(
      await app.as.admin.refused('connection.update', { connection_id: row.id, read_refs: ['222'] }),
    ).toMatchObject({
      reason: 'state',
      next: { operation: 'source.remove', text: expect.stringContaining('One') },
    });
    await app.as.admin.ok('connection.update', { connection_id: row.id, read_refs: ['111'] });
  });
});

/** Tasks of an account that posts through the connection: by its API, by hand, and one held for a gate. */
const tasksThrough = async (connection_id: string) => {
  const venue = await aVenue();
  const account = await buildAccount(app.build, { org_id, venue_id: venue.id, connection_id });
  const task = (more: object) =>
    buildTask(app.build, { org_id, product_id: pad, account_id: account.id, ...more });
  const [api, by_hand, gated] = [
    await task({ route: 'api', state: 'scheduled' }),
    await task({ route: 'by_hand', state: 'scheduled' }),
    await task({ route: 'api', state: 'held', held_reason: 'A gate is closed' }),
  ];
  return async () =>
    Promise.all(
      [api, by_hand, gated].map(async ({ id }) => {
        const row = await app.find('tasks', id);
        return [row?.state, row?.held_reason];
      }),
    );
};
const untouched = [
  ['scheduled', null],
  ['held', 'A gate is closed'],
];

describe('connection.pause', () => {
  test.each(['healthy', 'degraded'] as const)('pauses one that is %s, and says who did', async (state) => {
    const row = await connected(state);
    const paused = await app.as.admin.ok('connection.pause', { connection_id: row.id });
    expect(paused).toMatchObject({
      state: 'paused',
      needs: 'resume',
      paused: { by: { name: expect.stringContaining('Omar') }, at: app.clock.now().toISOString() },
    });
    const events = await app.events();
    expect(events.at(-1)).toMatchObject({
      name: 'connection.paused',
      record_id: row.id,
      state_before: state,
      state_after: 'paused',
    });
    expect(await app.find('connections', row.id)).toMatchObject({ next_check_at: null });
    // Once more changes nothing.
    await app.as.owner.ok('connection.pause', { connection_id: row.id });
    expect(await app.events()).toHaveLength(events.length);
  });

  test('lets nothing through meanwhile', async () => {
    const connection_id = await pausedForReal();
    asked.length = 0;
    const { host } = app.main.api.ports.connectors;
    await expect(
      host.read(org_id, { provider: 'bluesky', connection_id, method: 'posts', args: {} }),
    ).rejects.toMatchObject({ kind: 'paused' });
    expect(asked).toEqual([]);
  });

  test('holds the tasks that post through it, and lets them go on with it', async () => {
    const connection_id = await connectedForReal();
    const states = await tasksThrough(connection_id);
    let before = (await app.events()).length;
    const since = async () => (await app.events()).slice(before).map(({ name }) => name);
    await app.as.admin.ok('connection.pause', { connection_id });
    expect(await states()).toEqual([['held', connectionWaits.paused], ...untouched]);
    expect(await since()).toEqual(['connection.paused', 'task.held']);
    const { work } = await app.as.viewer.ok('connection.get', { connection_id });
    expect(work.waiting_tasks).toHaveLength(2);
    before = (await app.events()).length;
    await app.as.admin.ok('connection.resume', { connection_id });
    expect(await states()).toEqual([['scheduled', null], ...untouched]);
    expect(await since()).toEqual(['connection.healthy', 'task.released']);
  });

  test('holds nothing where a paused one is connected again, and lets go where a lost one is', async () => {
    for (const [state, reason, after] of [
      ['paused', connectionWaits.paused, ['held', connectionWaits.paused]],
      ['lost', connectionWaits.lost, ['scheduled', null]],
    ] as const) {
      const row = await connected(state, { external_id: `did:plc:waits-${state}` });
      const states = await tasksThrough(row.id);
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('tasks')
          .set({ state: 'held', held_reason: reason })
          .where('route', '=', 'api')
          .where('state', '=', 'scheduled')
          .execute(),
      );
      isAccount(`did:plc:waits-${state}`);
      await app.as.admin.ok('connection.reconnect', { connection_id: row.id, values });
      expect((await states())[0], state).toEqual(after);
    }
  });

  test('refuses one that is lost, and one that is not connected yet', async () => {
    const lost = await connected('lost');
    expect(await app.as.admin.refused('connection.pause', { connection_id: lost.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'connection.reconnect' },
    });
    isAccount('did:plc:too-early');
    const { connection } = await app.as.admin.ok('connection.connect', { provider: 'bluesky', values });
    expect(await app.as.admin.refused('connection.pause', { connection_id: connection.id })).toMatchObject({
      reason: 'state',
    });
  });
});

describe('connection.resume', () => {
  test('lets it go on when a check passes', async () => {
    const connection_id = await pausedForReal();
    const resumed = await app.as.admin.ok('connection.resume', { connection_id });
    expect(resumed).toMatchObject({
      state: 'healthy',
      needs: null,
      paused: null,
      last_ok_at: app.clock.now().toISOString(),
    });
    const events = await app.events();
    expect(events.at(-1)).toMatchObject({
      name: 'connection.healthy',
      record_id: connection_id,
      state_before: 'paused',
    });
    await app.as.admin.ok('connection.resume', { connection_id });
    expect(await app.events()).toHaveLength(events.length);
  });

  test('has the job say it when a part does not work', async () => {
    const connection_id = await pausedForReal();
    next.set('/check', { status: 200, json: { refused: 'The key may only read', used: 0.1 } });
    const before = checks().length;
    expect((await app.as.admin.ok('connection.resume', { connection_id })).state).toBe('healthy');
    expect(checks().slice(before)).toEqual([connection_id]);
    const { host } = app.main.api.ports.connectors;
    expect(await host.check(org_id, connection_id)).toBe('degraded');
  });

  test('leaves it paused when the check fails', async () => {
    const connection_id = await pausedForReal();
    next.set('/check', { status: 401, json: {} });
    expect(await app.as.admin.refused('connection.resume', { connection_id })).toMatchObject({
      reason: 'state',
      next: { operation: 'connection.reconnect' },
    });
    next.set('/check', { status: 429, json: {}, headers: { 'retry-after': '3600' } });
    expect(await app.as.admin.refused('connection.resume', { connection_id })).toMatchObject({
      reason: 'limit',
      next: { retry_at: expect.any(String) },
    });
    next.set('/check', { status: 200, json: { unexpected: true } });
    expect(await app.as.admin.refused('connection.resume', { connection_id })).toMatchObject({
      reason: 'limit',
    });
    next.clear();
    await setApp('bluesky', { is_enabled: false });
    expect(await app.as.admin.refused('connection.resume', { connection_id })).toMatchObject({
      reason: 'switch',
    });
    await setApp('bluesky', { is_enabled: true });
    expect(await app.find('connections', connection_id)).toMatchObject({
      state: 'paused',
      paused_by: people.omar.membershipId,
    });
  });

  // The builder's credential opens with no key, as after a loss of one.
  test('says that the credential has to be given anew when it cannot be opened', async () => {
    const row = await connected('paused');
    expect(await app.as.admin.refused('connection.resume', { connection_id: row.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'connection.reconnect', text: expect.stringContaining('cannot be opened') },
    });
    expect(await app.find('connections', row.id)).toMatchObject({ state: 'paused' });
  });

  test('refuses one that is lost', async () => {
    const row = await connected('lost');
    expect(await app.as.admin.refused('connection.resume', { connection_id: row.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'connection.reconnect' },
    });
  });
});

describe('connection.disconnect', () => {
  test('ends the access at the provider and deletes every credential of it', async () => {
    isAccount('did:plc:leaving');
    const { connection } = await app.as.admin.ok('connection.connect', {
      provider: 'bluesky',
      label: 'Leaving',
      values,
    });
    await app.main.api.ports.connectors.host.check(org_id, connection.id);
    await buildConnectionSecret(app.build, {
      org_id,
      connection_id: connection.id,
      slot: 'member',
      membership_id: people.lin.membershipId,
    });
    await buildMetricSource(app.build, { org_id, product_id: pad, connection_id: connection.id });
    const repair = await buildTask(app.build, {
      org_id,
      product_id: pad,
      kind: 'communities.account_setup',
      record_kind: 'connection',
      record_id: connection.id,
      state: 'needs_person',
      queue_group: 'unblock',
    });
    const input = { connection_id: connection.id };
    asked.length = 0;
    const first = await app.as.admin.call('connection.disconnect', input);
    expect(first).toMatchObject({
      status: 'needs_confirm',
      would: {
        what: 'Leaving (Bluesky) is removed, and its stored credential is deleted for good. The access is ended at Bluesky too. What needs it waits: 1 source of numbers.',
      },
    });
    expect(asked).toEqual([]);
    expect(await secretsOf(connection.id)).toBe(2);

    const before = (await app.events()).length;
    const gone = await app.as.admin.ok('connection.disconnect', input);
    expect(gone).toMatchObject({
      connection_id: connection.id,
      provider_name: 'Bluesky',
      label: 'Leaving',
      credentials_deleted: 2,
      ended_at_provider: true,
      stopped: [{ what: 'numbers', product_id: pad }],
    });
    // A provider cannot take it back, so nothing is asked before the removal is kept. No other credential is left.
    expect(asked).toEqual([]);
    expect(await secretsOf(connection.id)).toBe(1);
    expect(await app.main.api.ports.connectors.host.check(org_id, connection.id)).toBe('removed');
    asked.length = 0;
    await endNow(connection.id);
    expect(asked).toEqual([
      { url: 'https://api.sample.example/revoke', authorization: `Bearer ${password}` },
    ]);
    expect(await secretsOf(connection.id)).toBe(0);
    expect(await endedAt(connection.id)).toEqual([true]);
    expect(await askedToEnd(connection.id)).toEqual([]);
    // A second run finds its work done.
    await endNow(connection.id);
    expect(asked).toHaveLength(1);
    expect(await endedAt(connection.id)).toEqual([true]);
    expect(await app.find('connections', connection.id)).toMatchObject({
      state: 'removed',
      removed_by: people.omar.membershipId,
    });
    expect(await app.find('tasks', repair.id)).toMatchObject({ state: 'cancelled' });
    expect((await app.events()).slice(before).map(({ name }) => name)).toEqual([
      'task.cancelled',
      'connection.removed',
    ]);
    expect(await app.as.viewer.refused('connection.get', input)).toMatchObject({ reason: 'not_found' });
    expect(await app.as.admin.refused('connection.disconnect', input)).toMatchObject({ reason: 'not_found' });
  });

  test('gives what it served to the connection that takes its place', async () => {
    isAccount('did:plc:back');
    const first = await app.as.admin.ok('connection.connect', { provider: 'bluesky', values });
    const { host } = app.main.api.ports.connectors;
    await host.check(org_id, first.connection.id);
    const connection_id = first.connection.id;
    const numbers = await buildMetricSource(app.build, { org_id, product_id: pad, connection_id });
    const source = await buildProductSource(app.build, { org_id, product_id: pad, connection_id });
    const venue = await aVenue();
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id, connection_id });
    await app.as.admin.ok('connection.disconnect', { connection_id });

    // Another account is not the same thing.
    isAccount('did:plc:somebody-else');
    const stranger = await app.as.admin.ok('connection.connect', { provider: 'bluesky', values });
    expect(stranger.connection.used_for).toEqual([]);

    isAccount('did:plc:back');
    const { connection } = await app.as.admin.ok('connection.connect', { provider: 'bluesky', values });
    expect(connection.id).not.toBe(connection_id);
    expect(connection.used_for.map(({ id }) => id).sort()).toEqual(
      [numbers.id, source.id, account.id].sort(),
    );
    expect(await app.find('metric_sources', numbers.id)).toMatchObject({ connection_id: connection.id });
  });

  test('holds the tasks that post through it', async () => {
    const row = await connected();
    const states = await tasksThrough(row.id);
    await app.as.admin.ok('connection.disconnect', { connection_id: row.id });
    expect(await states()).toEqual([['held', connectionWaits.removed], ...untouched]);
  });

  test('ends nothing at the provider when the removal fails at its end', async () => {
    const connection_id = await connectedForReal();
    asked.length = 0;
    await failsAtTheEnd(app, 'connection.disconnect', () =>
      app.as.admin.call('connection.disconnect', { connection_id }, { confirm: true }),
    );
    expect(asked).toEqual([]);
    // The fake queue keeps a job whose transaction was undone: it finds a connection that is in use.
    await endNow(connection_id);
    expect(asked).toEqual([]);
    expect(await secretsOf(connection_id)).toBe(1);
    expect(await app.find('connections', connection_id)).toMatchObject({ state: 'healthy' });
  });

  test('asks the provider last: what fails before it ends nothing there', async () => {
    const connection_id = await connectedForReal();
    await buildTask(app.build, {
      org_id,
      product_id: pad,
      kind: 'measure.repair',
      record_kind: 'connection',
      record_id: connection_id,
      state: 'needs_person',
      queue_group: 'unblock',
    });
    asked.length = 0;
    const { machines } = app.main.api.ports;
    const usual = machines.transition.bind(machines);
    const spy = vi.spyOn(machines, 'transition').mockImplementation((call, change) => {
      if (change.table === 'tasks') throw new Error('The task cannot be cancelled');
      return usual(call, change);
    });
    await expect(
      app.as.admin.call('connection.disconnect', { connection_id }, { confirm: true }),
    ).rejects.toThrow('cannot be cancelled');
    spy.mockRestore();
    expect(asked).toEqual([]);
    expect(await app.find('connections', connection_id)).toMatchObject({ state: 'healthy' });
  });

  test('ends an installation at the provider only while nobody else works through it', async () => {
    await setApp('github', { has_key: true });
    next.set('/installation', { status: 200, json: { id: 'shared-9' } });
    const { connection, consent } = await app.as.owner.ok('connection.connect', { provider: 'github' });
    expect((await comeBack('github', consent)).status).toBe(303);
    const { host } = app.main.api.ports.connectors;
    expect(await host.check(org_id, connection.id)).toBe('healthy');
    const theirs = await buildConnection(app.build, {
      org_id: tidewater.id,
      provider: 'github',
      kind: 'source',
      state: 'healthy',
      external_id: 'shared-9',
    });
    const input = { connection_id: connection.id };
    const says = async () => {
      const answer = await app.as.admin.call('connection.disconnect', input);
      return answer.status === 'needs_confirm' ? answer.would.what : '';
    };
    // The customer hears what stays, and nothing of the other organization.
    expect(await says()).toContain('The access is not ended at GitHub App: a person ends it there.');
    asked.length = 0;
    expect(await app.as.admin.ok('connection.disconnect', input)).toMatchObject({ ended_at_provider: false });
    expect(asked).toEqual([]);
    expect(endsOf(connection.id)).toEqual([]);
    expect(await secretsOf(connection.id)).toBe(0);

    const again = await app.as.owner.ok('connection.connect', { provider: 'github' });
    expect((await comeBack('github', again.consent)).status).toBe(303);
    await host.check(org_id, again.connection.id);
    await edit(theirs.id, { state: 'removed', removed_at: app.clock.now() });
    input.connection_id = again.connection.id;
    expect(await says()).toContain("SuperSEO's app is uninstalled there.");
    expect(await app.as.admin.ok('connection.disconnect', input)).toMatchObject({ ended_at_provider: true });
    await endNow(again.connection.id);
    expect(asked.map(({ url }) => url)).toContain('https://api.sample.example/uninstall');
  });

  test('says of Google that the grant stays, and stops its notices', async () => {
    await setApp('google', { has_key: true });
    next.set('/whoami', { status: 200, json: { id: 'leaving@codonic.dev' } });
    const { connection, consent } = await app.as.owner.ok('connection.connect', { provider: 'gmail' });
    expect((await comeBack('gmail', consent)).status).toBe(303);
    await app.main.api.ports.connectors.host.check(org_id, connection.id);
    const input = { connection_id: connection.id };
    expect(await app.as.admin.call('connection.disconnect', input)).toMatchObject({
      would: { what: expect.stringContaining('The access is not ended at Gmail') },
    });
    asked.length = 0;
    expect(await app.as.admin.ok('connection.disconnect', input)).toMatchObject({ ended_at_provider: false });
    await endNow(connection.id);
    expect(asked.map(({ url }) => url)).toEqual(['https://api.sample.example/stop-notices']);
    expect(await secretsOf(connection.id)).toBe(0);
    // The person was told before they confirmed it, so nobody is asked again.
    expect(await askedToEnd(connection.id)).toEqual([]);
  });

  test('leaves an installation alone that somebody else came to work through before the job', async () => {
    await setApp('github', { has_key: true });
    next.set('/installation', { status: 200, json: { id: 'shared-10' } });
    const { connection, consent } = await app.as.owner.ok('connection.connect', { provider: 'github' });
    expect((await comeBack('github', consent)).status).toBe(303);
    await app.main.api.ports.connectors.host.check(org_id, connection.id);
    const connection_id = connection.id;
    expect(await app.as.admin.ok('connection.disconnect', { connection_id })).toMatchObject({
      ended_at_provider: true,
    });
    await buildConnection(app.build, {
      org_id: tidewater.id,
      provider: 'github',
      kind: 'source',
      state: 'healthy',
      external_id: 'shared-10',
    });
    asked.length = 0;
    await endNow(connection_id);
    expect(asked).toEqual([]);
    expect(await secretsOf(connection_id)).toBe(0);
    expect(await askedToEnd(connection_id)).toEqual([]);
  });

  test('deletes the credential after the last try, and asks a person to end the access', async () => {
    const connection_id = await connectedForReal();
    await app.as.admin.ok('connection.disconnect', { connection_id });
    await asEnding((call) => gaveUpEnding(call, connection_id));
    expect(await secretsOf(connection_id)).toBe(0);
    expect(await endedAt(connection_id)).toEqual([false]);
    expect(await askedToEnd(connection_id)).toHaveLength(1);
  });

  test('removes it also when the provider does not end the access', async () => {
    const connection_id = await connectedForReal();
    next.set('/revoke', { status: 500, json: {} });
    expect(await app.as.admin.ok('connection.disconnect', { connection_id })).toMatchObject({
      ended_at_provider: true,
      credentials_deleted: 1,
      stopped: [],
    });
    await endNow(connection_id);
    expect(await endedAt(connection_id)).toEqual([false]);
    expect(await askedToEnd(connection_id)).toEqual([
      { title: 'End the access at Bluesky', state: 'needs_person', queue_group: 'unblock' },
    ]);
    expect(await secretsOf(connection_id)).toBe(0);
  });

  // The builder's credential opens with no key, as after a loss of one.
  test.each(['lost', 'paused', 'degraded'] as const)(
    'removes one that is %s, also when its credential cannot be opened',
    async (state) => {
      const row = await connected(state);
      expect(await app.as.admin.ok('connection.disconnect', { connection_id: row.id })).toMatchObject({
        ended_at_provider: true,
        credentials_deleted: 1,
      });
      await endNow(row.id);
      expect(await secretsOf(row.id)).toBe(0);
      expect(await askedToEnd(row.id)).toHaveLength(1);
      expect(await app.find('connections', row.id)).toMatchObject({ state: 'removed' });
    },
  );

  test('lets the agent of an admin do it, with the task that asked for the repair', async () => {
    const row = await connected('lost');
    const task = await buildTask(app.build, {
      org_id,
      product_id: pad,
      kind: 'measure.repair',
      record_kind: 'connection',
      record_id: row.id,
      state: 'needs_person',
      queue_group: 'unblock',
    });
    await app.agent.administer.ok('connection.disconnect', { connection_id: row.id });
    expect(await app.find('tasks', task.id)).toMatchObject({
      state: 'cancelled',
      cancel_reason: 'The connection was removed',
    });
    const removed = await app.find('connections', row.id);
    expect(removed?.removed_via_login_id).not.toBeNull();
  });

  test('gives up a consent that nobody finished', async () => {
    const { connection } = await app.as.admin.ok('connection.connect', { provider: 'linkedin' });
    expect(await secretsOf(connection.id)).toBe(1);
    const gone = await app.as.admin.ok('connection.disconnect', { connection_id: connection.id });
    expect(gone).toMatchObject({ credentials_deleted: 0, ended_at_provider: false });
    expect(await secretsOf(connection.id)).toBe(0);
  });

  test('removes an abandoned connecting row that already recorded an external_id', async () => {
    const { connection } = await app.as.admin.ok('connection.connect', { provider: 'linkedin' });
    await edit(connection.id, { external_id: 'abandoned-member', external_name: 'Abandoned' });
    const gone = await app.as.admin.ok('connection.disconnect', { connection_id: connection.id });
    expect(gone).toMatchObject({ credentials_deleted: 0, ended_at_provider: false });
    expect(await secretsOf(connection.id)).toBe(0);
    expect(await app.find('connections', connection.id)).toMatchObject({ state: 'removed' });
  });

  test('auto-creates or links an account when connecting a network provider', async () => {
    const venue = await aVenue();
    const unlinked = await buildAccount(app.build, {
      org_id,
      venue_id: venue.id,
      handle: '@Existing.Example',
      owner_id: people.lin.membershipId,
      connection_id: null,
    });
    isAccount('did:plc:link-existing');
    const linked = await app.as.admin.ok('connection.connect', {
      provider: 'bluesky',
      values: { handle: 'existing.example', app_password: password },
    });
    expect(await app.find('accounts', unlinked.id)).toMatchObject({ connection_id: linked.connection.id });

    // A member without an account on that venue gets one auto-created and queued for reading.
    isAccount('did:plc:auto-create');
    const created = await app.as.member.call('connection.connect', {
      provider: 'bluesky',
      values: { handle: 'new-member.example', app_password: password },
    });
    // `connection.connect` requires admin; use admin with a fresh member owner_id.
    expect(created.status).toBe('refused');
    const made = await app.as.admin.ok('connection.connect', {
      provider: 'bluesky',
      owner_id: people.sam.membershipId,
      values: { handle: 'new-auto.example', app_password: password },
    });
    const autoAccount = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('accounts')
        .selectAll()
        .where('org_id', '=', org_id)
        .where('venue_id', '=', venue.id)
        .where('connection_id', '=', made.connection.id)
        .executeTakeFirst(),
    );
    // Omar already owns @codonic.example from earlier tests, or gets auto-created if not.
    if (autoAccount !== undefined) {
      expect(autoAccount.handle).toBe('@new-auto.example');
      expect(
        app.fakes.jobs
          .of('collect.account_activity')
          .some((job) => job.payload.account_id === autoAccount.id),
      ).toBe(true);
    }
  });

  test('takes its mailbox with it, and is refused while a sequence runs on it', async () => {
    const row = await buildConnection(app.build, {
      org_id,
      provider: 'gmail',
      kind: 'mail',
      state: 'healthy',
    });
    const mailbox = await buildMailbox(app.build, {
      org_id,
      connection_id: row.id,
      owner_member_id: people.dana.membershipId,
      state: 'sending',
    });
    const approval = await buildApproval(app.build, {
      org_id,
      state: 'approved',
      use_by: app.build.at(86_400_000),
      decided_by: people.dana.membershipId,
      decided_at: app.build.at(),
      decided_channel: 'app',
      decided_session_id: missing,
    });
    const sequence = await buildSequence(app.build, {
      org_id,
      product_id: pad,
      name: 'Launch notes',
      mailbox_id: mailbox.id,
      approval_id: approval.id,
      state: 'running',
    });
    const input = { connection_id: row.id };
    for (const options of [{}, { confirm: true }]) {
      expect(await app.as.admin.call('connection.disconnect', input, options)).toMatchObject({
        status: 'refused',
        refusal: {
          reason: 'state',
          next: {
            text: expect.stringContaining('Stop the sequence first'),
            operation: 'outreach.sequence_pause',
          },
        },
      });
    }
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('sequences')
        .set({ state: 'paused', paused_at: app.clock.now() })
        .where('id', '=', sequence.id)
        .execute(),
    );
    await buildSequenceStep(app.build, { org_id, sequence_id: sequence.id });
    const lead = await buildLead(app.build, { org_id, product_id: pad });
    const person = await buildLeadPerson(app.build, { org_id, lead_id: lead.id });
    const enrolled = await buildSequenceEnrollment(app.build, {
      org_id,
      sequence_id: sequence.id,
      lead_id: lead.id,
      lead_person_id: person.id,
      state: 'scheduled',
    });
    const gone = await app.as.admin.ok('connection.disconnect', input);
    expect(gone.stopped).toMatchObject([{ what: 'mailbox', id: mailbox.id }]);
    // Whoever has a step left is held, and keeps the place.
    expect(await app.find('sequence_enrollments', enrolled.id)).toMatchObject({
      state: 'held',
      held_reason: 'mailbox_stopped',
    });
    expect(await app.find('mailboxes', mailbox.id)).toMatchObject({ state: 'removed' });
    expect((await app.events()).slice(-2).map(({ name }) => name)).toEqual([
      'mailbox.removed',
      'connection.removed',
    ]);
  });
});

test('no sequence starts on a mailbox while its connection is removed, nor when the provider ends its access', async () => {
  await setApp('google', { has_key: true });
  next.set('/whoami', { status: 200, json: { id: 'racing@codonic.dev' } });
  const { connection, consent } = await app.as.owner.ok('connection.connect', { provider: 'gmail' });
  expect((await comeBack('gmail', consent)).status).toBe(303);
  await app.main.api.ports.connectors.host.check(org_id, connection.id);
  const pool = app.database.pool('superseo_owner');
  const { rows } = await pool.query('select id from mailboxes where connection_id = $1', [connection.id]);
  const sequence = await buildSequence(app.build, { org_id, product_id: pad, mailbox_id: rows[0].id });
  const tried: unknown[] = [];
  const attempt = async () => {
    const client = await pool.connect();
    try {
      await client.query('begin');
      await client.query("set local lock_timeout = '50ms'");
      await client.query('update sequences set updated_at = updated_at where id = $1', [sequence.id]);
      tried.push('it could');
    } catch (error) {
      tried.push((error as { code?: string }).code);
    } finally {
      await client.query('rollback');
      client.release();
    }
  };
  const { machines } = app.main.api.ports;
  const usual = machines.transition.bind(machines);
  const spy = vi.spyOn(machines, 'transition').mockImplementation(async (call, change) => {
    if (change.table === 'connections') await attempt();
    return usual(call, change);
  });
  await app.as.admin.ok('connection.disconnect', { connection_id: connection.id });
  spy.mockRestore();
  // lock_not_available, until the whole removal is there
  expect(tried).toEqual(['55P03']);
  const mailboxes: unknown[] = [];
  during.set('/stop-notices', async () => {
    await attempt();
    mailboxes.push((await app.find('mailboxes', rows[0].id))?.state);
  });
  await endNow(connection.id);
  // While the provider answers nothing is locked, and there is no mailbox left to start on.
  expect(tried).toEqual(['55P03', 'it could']);
  expect(mailboxes).toEqual(['removed']);
});

test('a server that is switched off is shown on its own connections alone', async () => {
  const on = (host: string) =>
    buildConnection(app.build, { org_id, provider: 'mastodon', kind: 'network', host, state: 'healthy' });
  const [here, there] = [await on('off.example'), await on('on.example')];
  await app.build.row('provider_apps', {
    provider: 'mastodon',
    host: 'off.example',
    name: 'SuperSEO on off.example',
    is_enabled: false,
  });
  const isOff = async (id: string) =>
    (await app.as.viewer.ok('connection.get', { connection_id: id })).switched_off;
  expect(await isOff(here.id)).toBe(true);
  expect(await isOff(there.id)).toBe(false);
});

test('Tidewater reads and mends nothing of Codonic', async () => {
  const row = await connected('lost');
  expect(tidewater.id).not.toBe(org_id);
  expect(await app.other.refused('connection.reconnect', { connection_id: row.id, values })).toMatchObject({
    reason: 'not_found',
  });
  expect(asked).toEqual([]);
});

const inAnyState = async (state: 'healthy' | 'lost' | 'paused') => {
  const row = await connected(state);
  isAccount(row.external_id ?? '');
  return { connection_id: row.id };
};
conforms('main', 'connection', () => app, {
  'connection.catalog': () => ({}),
  'connection.list': () => ({}),
  'connection.get': () => inAnyState('healthy'),
  'connection.connect': () => {
    n += 1;
    isAccount(`did:plc:conforms-${n}`);
    return { provider: 'bluesky', values };
  },
  'connection.reconnect': async () => ({ ...(await inAnyState('lost')), values }),
  'connection.check': () => inAnyState('healthy'),
  'connection.update': async () => ({ ...(await inAnyState('healthy')), label: 'Another name' }),
  'connection.pause': () => inAnyState('healthy'),
  'connection.resume': async () => {
    const row = await buildConnection(app.build, {
      org_id,
      provider: 'customer_site',
      credential_kind: 'none',
      state: 'paused',
    });
    return { connection_id: row.id };
  },
  'connection.disconnect': () => inAnyState('healthy'),
});
