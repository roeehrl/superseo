import { codonic, createTestApp, people, staff, type TestApp, tidewater } from '@superseo/api/testing';
import type { CheckDay, QuotaUse } from '@superseo/api-contract/ops/admin/connector';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildMailbox } from '@superseo/testing/builders/outreach';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { conforms } from '../../conforms.ts';

vi.mock('@superseo/connectors', async (original) => {
  const { sampleConnectors } = await import('../main/connection/providers.ts');
  return { ...(await original<object>()), loadConnectors: async () => sampleConnectors };
});

let app: TestApp;
const ids = new Map<string, string>();
const idOf = (provider: string): string => {
  const id = ids.get(provider);
  if (id === undefined) throw new Error(`There is no connector ${provider}`);
  return id;
};
const query = (text: string, values: unknown[] = []) =>
  app.database.pool('superseo_owner').query(text, values);
const missing = '00000000-0000-4000-8000-000000000001';
const client = { client_id: 'the-client', client_secret: 'a-very-secret-text' };
/** The GitHub App has two more parts. */
const gitHubApp = (private_key: string) => ({ ...client, slug: 'the-app', private_key });

beforeAll(async () => {
  app = await createTestApp();
  const { rows } = await query("select id, provider from provider_apps where host = ''");
  for (const { id, provider } of rows) ids.set(provider, id);
});
afterAll(() => app.close());

const jobs = () => app.fakes.jobs.of('connector.health_check');
const listed = async (provider: string) => {
  const { items } = await app.staff.support.ok('connector.list', { limit: 200 });
  const found = items.find((one) => one.provider === provider && one.host === null);
  if (found === undefined) throw new Error(`${provider} is not listed`);
  return found;
};

describe('connector.list', () => {
  test('has each app of the platform, with a key or not, and what customers reach through it', async () => {
    expect(await listed('google')).toMatchObject({
      name: 'Google OAuth client',
      serves: [{ provider: 'gmail', name: 'Gmail' }],
      state: 'unknown',
      is_enabled: true,
      switched: null,
      key: { is_set: false, set_at: null, age_days: null, replace_by: null, is_due: false },
      quotas: [],
    });
  });

  test('has the providers where each customer brings their own access apart', async () => {
    const { items, without_credential } = await app.staff.support.ok('connector.list', {});
    expect(without_credential.map(({ provider }) => provider).sort()).toEqual([
      'app_store_connect',
      'bing_webmaster',
      'bluesky',
      'dev_to',
      'google_play',
      'hacker_news',
      'package_registries',
    ]);
    expect(without_credential.find(({ provider }) => provider === 'bluesky')).toMatchObject({
      how: 'An app password for each account. No app to register.',
      limits: ['5,000 points an hour', 'Limits are per account'],
    });
    expect(items.map(({ provider }) => provider)).not.toContain('bluesky');
  });

  test('has a row for the app of every adapter, so that its key can be set', async () => {
    const real = await vi.importActual<typeof import('@superseo/connectors')>('@superseo/connectors');
    const apps = (await real.loadConnectors()).flatMap(({ app: name }) => (name === undefined ? [] : [name]));
    expect(apps.length).toBeGreaterThan(0);
    expect([...new Set(apps)].filter((name) => !ids.has(name))).toEqual([]);
    expect(await listed('threads')).toMatchObject({ key: { is_set: false } });
  });

  test('comes in pages, by the provider and its servers', async () => {
    for (const host of ['b.example', 'a.example', 'c.example']) {
      await app.build.row('provider_apps', { provider: 'mastodon', host, name: `SuperSEO on ${host}` });
    }
    const list = (input: object) => app.staff.support.ok('connector.list', input);
    const all = await list({ limit: 200 });
    expect(all.next_cursor).toBeNull();
    expect(all.items.filter(({ provider }) => provider === 'mastodon').map(({ host }) => host)).toEqual([
      null,
      'a.example',
      'b.example',
      'c.example',
    ]);
    const paged: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ limit: 3, ...(cursor === undefined ? {} : { cursor }) });
      expect(page.items.length).toBeLessThanOrEqual(3);
      expect(page.without_credential).toHaveLength(7);
      paged.push(...page.items.map(({ id }) => id));
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    expect(paged).toEqual(all.items.map(({ id }) => id));
    expect(await app.staff.support.refused('connector.list', { cursor: 'x' })).toMatchObject({
      field: 'cursor',
    });
  });

  test('has the dated changes ahead, the nearest first, and flags those inside the warning time', async () => {
    const { dated_changes } = await app.staff.support.ok('connector.list', {});
    expect(dated_changes.map(({ key, days_left, is_near }) => [key, days_left, is_near])).toEqual([
      ['cws_privacy_policy', 0, true],
      ['reddit_unregistered_apps', 0, true],
      ['play_memory_visibility', 34, true],
      ['reddit_api_closes', 48, true],
      ['mcp_next_revision', 77, true],
      ['appstore_iphone_duo', 79, true],
      ['cws_v1_acknowledge', 84, true],
      ['cws_v1_shut_down', 169, false],
    ]);
  });

  test('flags a quota near its end and names who uses most of it, inside the scope of who asks', async () => {
    const use: QuotaUse[] = [
      {
        name: 'YouTube',
        used: 8_500,
        limit: 10_000,
        unit: 'units today',
        resets_at: '2027-01-13T08:00:00.000Z',
        top: [
          { org_id: codonic.id, used: 5_000 },
          { org_id: tidewater.id, used: 3_500 },
        ],
      },
      {
        name: 'Gmail',
        used: 15,
        limit: 250,
        unit: 'units a second',
        resets_at: null,
        top: [{ org_id: codonic.id, used: 15 }],
      },
      { name: 'Calls', used: 2, limit: null, unit: 'today', resets_at: null, top: [] },
    ];
    await query('select app.record_provider_app_quota($1, $2::jsonb)', [idOf('google'), JSON.stringify(use)]);
    const { quotas, quota_read_at } = await listed('google');
    expect(quota_read_at).not.toBeNull();
    expect(quotas).toMatchObject([
      {
        name: 'YouTube',
        used_percent: 85,
        is_near_end: true,
        most_used_by: [
          { org_id: codonic.id, org_name: 'Codonic', used: 5_000 },
          { org_id: tidewater.id, org_name: 'Tidewater', used: 3_500 },
        ],
      },
      { name: 'Gmail', used_percent: 6, is_near_end: false, most_used_by: [] },
      { name: 'Calls', used_percent: null, is_near_end: false },
    ]);
    const scoped = await app.staff.scoped.ok('connector.get', { connector_id: idOf('google') });
    const scope = await query('select scope_org_ids from platform_staff where identity_id = $1', [
      staff.scoped.identityId,
    ]);
    const mayBeSeen: string[] = scope.rows[0].scope_org_ids;
    expect(scoped.quotas[0]?.most_used_by.map(({ org_id }) => org_id)).toEqual(
      [codonic.id, tidewater.id].filter((id) => mayBeSeen.includes(id)),
    );
  });
});

describe('connector.get', () => {
  test('counts what is connected through the app, and never opens it', async () => {
    const row = await buildConnection(app.build, {
      org_id: codonic.id,
      provider: 'gmail',
      kind: 'mail',
      state: 'healthy',
      granted_resources: JSON.stringify([
        { ref: '1', name: 'One' },
        { ref: '2', name: 'Two' },
      ]),
    });
    await buildMailbox(app.build, {
      org_id: codonic.id,
      connection_id: row.id,
      owner_member_id: people.dana.membershipId,
    });
    await buildConnection(app.build, {
      org_id: tidewater.id,
      provider: 'gmail',
      kind: 'mail',
      state: 'lost',
    });
    await buildConnection(app.build, { org_id: tidewater.id, provider: 'gmail', kind: 'mail' });
    const shown = await app.staff.support.ok('connector.get', { connector_id: idOf('google') });
    expect(shown.connected).toEqual({ organizations: 2, connections: 2, mailboxes: 1, resources: 2 });
    expect(shown.used_for.scopes).toEqual(expect.arrayContaining(['gmail.send', 'webmasters.readonly']));
    expect((await app.staff.support.ok('connector.get', { connector_id: idOf('github') })).connected).toEqual(
      {
        organizations: 0,
        connections: 0,
        mailboxes: 0,
        resources: 0,
      },
    );
  });

  test('has the checks of seven days, and what the provider said as text from outside', async () => {
    const checks: CheckDay[] = [
      { day: '2027-01-02', checks: 144, failures: [{ at: '2027-01-02T01:00:00.000Z', what: 'Too old' }] },
      {
        day: '2027-01-08',
        checks: 144,
        failures: [{ at: '2027-01-08T10:20:00.000Z', what: 'Bad secret 42' }],
      },
      { day: '2027-01-12', checks: 55, failures: [] },
    ];
    await query("select app.record_provider_app_check($1, 'failing', 'Down for user 7', 212, $2::jsonb)", [
      idOf('linkedin'),
      JSON.stringify(checks),
    ]);
    const answer = await app.staff.support.call('connector.get', { connector_id: idOf('linkedin') });
    if (answer.status !== 'ok') throw new Error('It was refused');
    expect(answer.data).toMatchObject({
      state: 'failing',
      last_check_ms: 212,
      checks: [
        { day: '2027-01-12', checks: 55, failed: 0, failed_at: [] },
        { day: '2027-01-08', checks: 144, failed: 1, failed_at: ['2027-01-08T10:20:00.000Z'] },
      ],
    });
    expect(JSON.stringify(answer.data)).not.toMatch(/secret 42|user 7/);
    expect(answer.outside?.map(({ text }) => text)).toEqual(['Down for user 7', 'Bad secret 42']);
  });

  test('has the shares of the quota, the dated changes of its provider, and who switched it off', async () => {
    await query('update provider_apps set quota_shares = $2::jsonb where id = $1', [
      idOf('reddit'),
      JSON.stringify({ [codonic.id]: 25 }),
    ]);
    await query(
      `update provider_apps set is_enabled = false, switched_at = $2, switched_by = $3, switched_reason = 'It closes'
       where id = $1`,
      [idOf('reddit'), app.clock.now(), staff.owner.identityId],
    );
    expect(await app.staff.support.ok('connector.get', { connector_id: idOf('reddit') })).toMatchObject({
      state: 'off',
      is_enabled: false,
      switched: { by: staff.owner.email, reason: 'It closes' },
      quota_shares: [{ org_id: codonic.id, org_name: 'Codonic', percent: 25 }],
      dated_changes: [{ key: 'reddit_unregistered_apps' }, { key: 'reddit_api_closes' }],
    });
  });

  test('refuses one that is not there', async () => {
    expect(await app.staff.support.refused('connector.get', { connector_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('connector.key_set', () => {
  test('takes a key and never shows it, queues its check, and keeps the old one for a day', async () => {
    const before = jobs().length;
    const first = await app.staff.owner.ok('connector.key_set', {
      connector_id: idOf('github'),
      credential: gitHubApp('the-first-key'),
    });
    expect(first.key).toMatchObject({
      is_set: true,
      set_by: staff.owner.email,
      age_days: 0,
      replace_by: '2028-01-12T09:00:00.000Z',
      is_due: false,
      previous_until: null,
    });
    expect(jobs().slice(before)).toMatchObject([
      {
        payload: { connector_id: idOf('github') },
        key: `connector.health_check:${idOf('github')}`,
      },
    ]);
    const answer = await app.staff.owner.call('connector.key_set', {
      connector_id: idOf('github'),
      credential: gitHubApp('the-second-key'),
    });
    expect(answer).toMatchObject({
      status: 'ok',
      data: { key: { previous_until: '2027-01-13T09:00:00.000Z' } },
    });
    const { rows } = await query(
      `select (select string_agg(a::text, '') from audit_log a) as audit, (select string_agg(e::text, '') from events e) as events,
        (select string_agg(p::text, '') from provider_apps p) as apps`,
    );
    expect(JSON.stringify([rows, answer])).not.toMatch(/the-(?:first|second)-key/);
    expect((await app.events(null)).at(-1)).toMatchObject({
      name: 'connector.key_set',
      record_kind: 'connector',
      record_id: idOf('github'),
    });
    // The connectors of the main server open it.
    const opened = await app.main.api.database.transaction(
      { app: 'app', kind: 'job', orgId: codonic.id } as never,
      (trx) =>
        app.main.api.ports.secrets.openPlatformApp({ trx, orgId: codonic.id, clock: app.clock } as never, {
          provider: 'github',
        }),
    );
    expect(opened).toMatchObject({
      credential: JSON.stringify(gitHubApp('the-second-key')),
      previous: JSON.stringify(gitHubApp('the-first-key')),
    });
  });

  test('takes an OAuth client by its named parts, and no other way', async () => {
    const connector_id = idOf('google');
    for (const credential of ['one text', { client_id: 'a' }]) {
      expect(await app.staff.owner.refused('connector.key_set', { connector_id, credential })).toMatchObject({
        reason: 'invalid',
        field: 'credential',
      });
    }
    const set = await app.staff.owner.ok('connector.key_set', {
      connector_id,
      credential: { ...client, api_key: 'beside-it' },
    });
    expect(set.key.is_set).toBe(true);
    expect(set.key.takes).toEqual({
      text: null,
      parts: [
        { name: 'client_id', required: true },
        { name: 'client_secret', required: true },
        { name: 'api_key', required: false },
        { name: 'push_topic', required: false },
        { name: 'push_audience', required: false },
        { name: 'push_account', required: false },
      ],
    });
  });

  test.each([
    ['github', 'one text', 'slug, private_key'],
    ['github', client, 'slug, private_key'],
    ['github', { ...gitHubApp('a-key'), slugg: 'x' }, 'no other'],
    ['threads', 'one text', 'client_id, client_secret'],
    ['linkedin', { client_id: 'a' }, 'client_secret'],
    ['store_rank_vendor', 'no-colon', 'login:password'],
    ['stack_exchange', { key: 'x' }, 'api_key'],
  ])(
    'refuses for %s what no adapter could sign in with, and keeps the old one',
    async (key, credential, says) => {
      const before = (await app.find('provider_apps', idOf(key)))?.set_at;
      const input = { connector_id: idOf(key), credential };
      const refusal = await app.staff.owner.refused('connector.key_set', input);
      expect(refusal).toMatchObject({
        reason: 'invalid',
        field: 'credential',
        next: { text: expect.stringContaining(says) },
      });
      expect(JSON.stringify(refusal)).not.toMatch(/a-key|a-very-secret|no-colon|one text/);
      expect((await app.find('provider_apps', idOf(key)))?.set_at).toEqual(before);
    },
  );

  test.each([
    ['stack_exchange', 'one-key'],
    ['stack_exchange', { api_key: 'one-key' }],
    ['store_rank_vendor', 'login:pass:word'],
    ['store_rank_vendor', { login: 'a', password: 'b' }],
    ['threads', client],
  ])('takes for %s one text or its parts, as its adapter reads it', async (key, credential) => {
    const set = await app.staff.owner.ok('connector.key_set', { connector_id: idOf(key), credential });
    expect(set.key.is_set).toBe(true);
    await query(
      `update provider_apps set ciphertext = null, wrapped_key = null, master_key_id = null, set_at = null,
         previous_ciphertext = null, previous_wrapped_key = null, previous_master_key_id = null, previous_until = null
       where id = $1`,
      [idOf(key)],
    );
  });

  test('is due after a year', async () => {
    await query("update provider_apps set set_at = $2::timestamptz - interval '1 year' where id = $1", [
      idOf('google'),
      app.clock.now(),
    ]);
    expect((await listed('google')).key).toMatchObject({ age_days: 365, is_due: true });
  });

  test('refuses where the platform holds nothing, and what is not there', async () => {
    const credential = 'x';
    expect(
      await app.staff.owner.refused('connector.key_set', { connector_id: idOf('bluesky'), credential }),
    ).toMatchObject({ reason: 'invalid', field: 'connector_id' });
    expect(
      await app.staff.owner.refused('connector.key_set', { connector_id: idOf('web_search'), credential }),
    ).toMatchObject({ reason: 'invalid', next: { text: expect.stringContaining('needs no key') } });
    expect(
      await app.staff.owner.refused('connector.key_set', { connector_id: missing, credential }),
    ).toMatchObject({ reason: 'not_found' });
  });

  test('takes the key of one that is switched off, and checks nothing', async () => {
    const before = jobs().length;
    const set = await app.staff.owner.ok('connector.key_set', {
      connector_id: idOf('reddit'),
      credential: 'x-1',
    });
    expect(set).toMatchObject({ state: 'off', key: { is_set: true } });
    expect(jobs()).toHaveLength(before);
  });

  test('requires webhook_secret for nimerpay and queues billing.catalogue', async () => {
    const connector_id = idOf('nimerpay');
    expect(
      await app.staff.owner.refused('connector.key_set', {
        connector_id,
        credential: { api_key: 'np_test_only' },
      }),
    ).toMatchObject({ reason: 'invalid', field: 'credential' });
    const before = app.fakes.jobs.of('billing.catalogue').length;
    const set = await app.staff.owner.ok('connector.key_set', {
      connector_id,
      credential: { api_key: 'np_test_only', webhook_secret: 'whsec_test' },
    });
    expect(set.key.is_set).toBe(true);
    expect(app.fakes.jobs.of('billing.catalogue').slice(before)).toMatchObject([
      { payload: {}, key: 'billing.catalogue' },
    ]);
    await query(
      `update provider_apps set ciphertext = null, wrapped_key = null, master_key_id = null, set_at = null,
         previous_ciphertext = null, previous_wrapped_key = null, previous_master_key_id = null, previous_until = null
       where id = $1`,
      [connector_id],
    );
  });

  test('allows optional webhook_secret for github and more_scopes for linkedin', async () => {
    const githubSet = await app.staff.owner.ok('connector.key_set', {
      connector_id: idOf('github'),
      credential: { ...gitHubApp('the-third-key'), webhook_secret: 'whsec_github_test' },
    });
    expect(githubSet.key.is_set).toBe(true);
    expect(githubSet.key.takes.parts).toContainEqual({ name: 'webhook_secret', required: false });

    const linkedinId = idOf('linkedin');
    const linkedinSet = await app.staff.owner.ok('connector.key_set', {
      connector_id: linkedinId,
      credential: { ...client, more_scopes: 'r_organization_social' },
    });
    expect(linkedinSet.key.is_set).toBe(true);
    expect(linkedinSet.key.takes.parts).toContainEqual({ name: 'more_scopes', required: false });
    await query(
      `update provider_apps set ciphertext = null, wrapped_key = null, master_key_id = null, set_at = null,
         previous_ciphertext = null, previous_wrapped_key = null, previous_master_key_id = null, previous_until = null
       where id = $1`,
      [linkedinId],
    );
  });
});

describe('connector.check', () => {
  test('queues one check, and says what it stood at', async () => {
    const before = jobs().length;
    const answer = await app.staff.scoped.ok('connector.check', { connector_id: idOf('github') });
    expect(answer).toMatchObject({
      connectors: [{ id: idOf('github') }],
      asked_at: app.clock.now().toISOString(),
    });
    expect(
      jobs()
        .slice(before)
        .map(({ payload }) => payload),
    ).toEqual([{ connector_id: idOf('github') }]);
  });

  test('without a name it checks each that is on, and has a key or needs none', async () => {
    const before = jobs().length;
    const { connectors, asked } = await app.staff.scoped.ok('connector.check', {});
    expect(asked).toBe(3);
    expect(connectors.map(({ provider }) => provider)).toEqual(['github', 'google', 'web_search']);
    expect(connectors[2]?.key).toMatchObject({ is_set: false, takes: { text: null, parts: [] } });
    expect(jobs()).toHaveLength(before + 3);
    const [audit] = (await app.audit('connector.check')).slice(-1);
    expect(audit?.details).toMatchObject({
      connectors: [idOf('github'), idOf('google'), idOf('web_search')],
    });
  });

  test('refuses one that is off, has no key, or needs none', async () => {
    const refused = (provider: string) =>
      app.staff.scoped.refused('connector.check', { connector_id: idOf(provider) });
    expect(await refused('reddit')).toMatchObject({
      reason: 'state',
      next: { operation: 'connector.enable' },
    });
    expect(await refused('x')).toMatchObject({ reason: 'state', next: { operation: 'connector.key_set' } });
    expect(await refused('bluesky')).toMatchObject({ reason: 'invalid', field: 'connector_id' });
  });

  test('checks every one, and shows no more than fifty of them', async () => {
    await query(
      `insert into provider_apps (provider, host, name, ciphertext, wrapped_key, master_key_id, set_at)
       select 'mastodon', 'n' || n || '.many.example', 'SuperSEO', a.ciphertext, a.wrapped_key, a.master_key_id, a.set_at
       from generate_series(1, 60) n, provider_apps a where a.id = $1`,
      [idOf('github')],
    );
    const before = jobs().length;
    const { connectors, asked } = await app.staff.scoped.ok('connector.check', {});
    expect(asked).toBe(63);
    expect(connectors).toHaveLength(50);
    expect(jobs()).toHaveLength(before + 63);
    await query("delete from provider_apps where host like '%.many.example'");
  });

  test('refuses to check all when no key is held', async () => {
    const held = await query('update provider_apps set is_enabled = false where is_enabled returning id');
    expect(await app.staff.scoped.refused('connector.check', {})).toMatchObject({ reason: 'state' });
    await query('update provider_apps set is_enabled = true where id = any ($1)', [
      held.rows.map(({ id }) => id),
    ]);
  });
});

describe('connector.quota_set', () => {
  const set = (shares: { org_id: string; percent: number }[], provider = 'google') =>
    app.staff.admin.ok('connector.quota_set', { connector_id: idOf(provider), shares });

  test('sets all the shares anew, and says what they were', async () => {
    const both = await set([
      { org_id: codonic.id, percent: 60 },
      { org_id: tidewater.id, percent: 40 },
    ]);
    expect(both.quota_shares).toEqual(
      expect.arrayContaining([
        { org_id: codonic.id, org_name: 'Codonic', percent: 60 },
        { org_id: tidewater.id, org_name: 'Tidewater', percent: 40 },
      ]),
    );
    expect((await set([{ org_id: codonic.id, percent: 25 }])).quota_shares).toEqual([
      { org_id: codonic.id, org_name: 'Codonic', percent: 25 },
    ]);
    expect((await app.audit('connector.quota_set')).at(-1)?.details).toMatchObject({
      before: { [codonic.id]: 60, [tidewater.id]: 40 },
      after: { [codonic.id]: 25 },
    });
    // The connectors of the main server hold the organization to it.
    const opened = await app.main.api.database.transaction(
      { app: 'app', kind: 'job', orgId: codonic.id } as never,
      (trx) =>
        app.main.api.ports.secrets.openPlatformApp({ trx, orgId: codonic.id, clock: app.clock } as never, {
          provider: 'google',
        }),
    );
    expect(opened).toMatchObject({ quota_shares: { [codonic.id]: 25 } });
    const events = (await app.events(null)).length;
    await set([{ org_id: codonic.id, percent: 25 }]);
    expect(await app.events(null)).toHaveLength(events);
    expect((await set([])).quota_shares).toEqual([]);
  });

  test('is in the own log of each organization whose share changed, and of no other', async () => {
    const connector_id = idOf('linkedin');
    const logged = async () =>
      (
        await query(
          `select org_id, operation, record_id, identity_id, person_name from access_log
           where kind = 'admin_operation' and record_id = $1 order by at, id`,
          [connector_id],
        )
      ).rows;
    const rowOf = (org_id: string) => ({
      org_id,
      operation: 'connector.quota_set',
      record_id: connector_id,
      identity_id: staff.admin.identityId,
      person_name: expect.any(String),
    });
    const both = [
      { org_id: codonic.id, percent: 30 },
      { org_id: tidewater.id, percent: 20 },
    ];
    await set(both, 'linkedin');
    const first = await logged();
    expect(first).toHaveLength(2);
    expect(first).toEqual(expect.arrayContaining([rowOf(codonic.id), rowOf(tidewater.id)]));
    // Tidewater's share ends, and Codonic's stays as it is.
    app.clock.advance(1000);
    await set(both.slice(0, 1), 'linkedin');
    expect((await logged()).slice(2)).toEqual([rowOf(tidewater.id)]);
    await set(both.slice(0, 1), 'linkedin');
    expect(await logged()).toHaveLength(3);
  });

  test('refuses more than the whole, two shares of one, a stranger, and an app that is not there', async () => {
    const refused = (shares: { org_id: string; percent: number }[], provider = 'google') =>
      app.staff.admin.refused('connector.quota_set', { connector_id: idOf(provider), shares });
    const mine = { org_id: codonic.id, percent: 60 };
    expect(await refused([mine, { org_id: tidewater.id, percent: 41 }])).toMatchObject({
      reason: 'invalid',
      field: 'shares',
    });
    expect(await refused([mine, { ...mine, percent: 1 }])).toMatchObject({ reason: 'invalid' });
    expect(await refused([{ org_id: codonic.id, percent: 0 }])).toMatchObject({ reason: 'invalid' });
    expect(await refused([{ org_id: missing, percent: 5 }])).toMatchObject({ reason: 'not_found' });
    expect(await refused([mine], 'bluesky')).toMatchObject({ reason: 'invalid', field: 'connector_id' });
  });
});

describe('connector.disable and connector.enable', () => {
  const connector_id = () => idOf('google');
  const reason = 'Their API is down';

  test('stop all use of one, and let it go on', async () => {
    const input = { connector_id: connector_id(), reason };
    const first = await app.staff.admin.call('connector.disable', input);
    expect(first).toMatchObject({
      status: 'needs_confirm',
      would: { what: expect.stringContaining('2 connections of 2 organizations, with 1 mailbox') },
    });
    expect((await listed('google')).is_enabled).toBe(true);
    expect(await app.staff.admin.ok('connector.disable', input)).toMatchObject({
      state: 'off',
      is_enabled: false,
      switched: { by: staff.admin.email, reason },
    });
    expect((await app.audit('connector.disable')).at(-1)).toMatchObject({ outcome: 'ok', reason });
    // Every connection that goes through the app stops, and says why.
    const { items } = await app.as.viewer.ok('connection.list', { provider: 'gmail' });
    expect(items.map(({ switched_off }) => switched_off)).toEqual([true]);
    const opened = await app.main.api.database.transaction(
      { app: 'app', kind: 'job', orgId: codonic.id } as never,
      (trx) =>
        app.main.api.ports.secrets.openPlatformApp({ trx, orgId: codonic.id, clock: app.clock } as never, {
          provider: 'google',
        }),
    );
    expect(opened).toMatchObject({ is_enabled: false });

    const events = (await app.events(null)).length;
    const again = await app.staff.admin.call('connector.disable', { ...input, reason: 'Once more' });
    expect(again).toMatchObject({ would: { what: expect.stringContaining('It is so already.') } });
    await app.staff.admin.ok('connector.disable', { ...input, reason: 'Once more' });
    expect(await app.events(null)).toHaveLength(events);
    expect((await listed('google')).switched?.reason).toBe(reason);

    const before = jobs().length;
    const back = await app.staff.admin.call('connector.enable', input);
    expect(back).toMatchObject({ would: { what: expect.stringContaining('is used again') } });
    expect(await app.staff.admin.ok('connector.enable', { ...input, reason: 'It is back' })).toMatchObject({
      is_enabled: true,
      switched: { reason: 'It is back' },
    });
    expect(
      jobs()
        .slice(before)
        .map(({ payload }) => payload),
    ).toEqual([{ connector_id: connector_id() }]);
    await app.staff.admin.ok('connector.enable', { ...input, reason: 'It is back' });
    expect(jobs()).toHaveLength(before + 1);
    const open = await app.as.viewer.ok('connection.list', { provider: 'gmail' });
    expect(open.items.map(({ switched_off }) => switched_off)).toEqual([false]);
  });

  test('switch one with no credential of ours, and check nothing', async () => {
    const before = jobs().length;
    const input = { connector_id: idOf('bluesky'), reason };
    await app.staff.admin.ok('connector.disable', input);
    const { without_credential } = await app.staff.support.ok('connector.list', {});
    expect(without_credential.find(({ provider }) => provider === 'bluesky')?.is_enabled).toBe(false);
    await app.staff.admin.ok('connector.enable', input);
    expect(jobs()).toHaveLength(before);
  });

  test('enabling a disabled configured nimerpay connector queues billing.catalogue', async () => {
    const nimerpayId = idOf('nimerpay');
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('provider_apps')
        .set({
          ciphertext: Buffer.from('x'),
          wrapped_key: Buffer.from('y'),
          master_key_id: 'k1',
          set_at: app.clock.now(),
          is_enabled: false,
        })
        .where('id', '=', nimerpayId)
        .execute(),
    );
    const beforeCat = app.fakes.jobs.of('billing.catalogue').length;
    await app.staff.admin.ok('connector.enable', { connector_id: nimerpayId, reason });
    expect(app.fakes.jobs.of('billing.catalogue')).toHaveLength(beforeCat + 1);
  });

  test('refuse one that is not there, and no reason', async () => {
    for (const name of ['connector.disable', 'connector.enable'] as const) {
      expect(await app.staff.admin.refused(name, { connector_id: missing, reason })).toMatchObject({
        reason: 'not_found',
      });
      expect(
        await app.staff.admin.refused(name, { connector_id: connector_id(), reason: ' ' }),
      ).toMatchObject({ reason: 'invalid', field: 'reason' });
    }
  });
});

const switched = async (isOn: boolean) => {
  await query('update provider_apps set is_enabled = $2 where id = $1', [idOf('product_hunt'), isOn]);
  return { connector_id: idOf('product_hunt'), reason: 'For the test' };
};
let percent = 0;
conforms('admin', 'connector', () => app, {
  'connector.list': () => ({}),
  'connector.get': () => ({ connector_id: idOf('google') }),
  'connector.key_set': () => ({ connector_id: idOf('github'), credential: gitHubApp('another-key') }),
  'connector.check': () => ({ connector_id: idOf('github') }),
  'connector.quota_set': () => {
    percent += 1;
    return { connector_id: idOf('google'), shares: [{ org_id: codonic.id, percent }] };
  },
  'connector.disable': () => switched(true),
  'connector.enable': () => switched(false),
});
