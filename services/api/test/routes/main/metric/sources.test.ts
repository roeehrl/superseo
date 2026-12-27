/** The sources of numbers and their runs: `metric.source_list`, `source_set`, `runs`, `collect`, `collect_paid`. */
import { createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { collectors } from '@superseo/api-contract/manifest/collectors';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildMetricSource } from '@superseo/testing/builders/measurement';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildAccount, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { agentWith } from '../source/world.ts';
import { oldProduct, org_id, run, searchConsole } from './world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const list = (product_id: string, more: object = {}) =>
  app.as.viewer.ok('metric.source_list', { product_id, ...more });
const invalid = { reason: 'invalid' };
const state = { reason: 'state' };
const notFound = { reason: 'not_found' };

describe('metric.source_list', () => {
  test('says how each source stands, what it needs and what is not connected', async () => {
    const product = await oldProduct(app);
    const { source } = await searchConsole(app, product.id, {
      state: 'late',
      state_reason: 'The provider answered 503',
      last_ok_at: new Date('2027-01-11T05:00:00Z'),
      next_run_at: new Date('2027-01-13T05:00:00Z'),
      expires_after_days: 480,
    });
    const last = await run(app, source, { state: 'failed', error: 'The provider answered 503' });
    const paused = await buildConnection(app.build, {
      org_id,
      provider: 'bing_webmaster',
      state: 'paused',
    });
    const make = (name: string, more: object = {}) =>
      buildMetricSource(app.build, { org_id, product_id: product.id, source: name, ...more });
    const waits = await make('bing_webmaster', { connection_id: paused.id });
    const lost = await make('pagespeed');
    const off = await make('crux', { is_on: false, next_run_at: null });
    const risk = await make('store_ratings', { state: 'at_risk' });
    const answer = await app.as.viewer.call('metric.source_list', { product_id: product.id });
    expect(answer).toMatchObject({
      status: 'ok',
      outside: expect.arrayContaining([
        expect.objectContaining({ from: 'metric_source', text: 'The provider answered 503' }),
      ]),
    });
    const { items, counts, not_connected } = await list(product.id);
    const byId = new Map(items.map((item) => [item.id, item]));
    expect(byId.get(source.id)).toMatchObject({
      source_name: 'Google Search Console',
      route: 'api',
      state: 'late',
      standing: 'late',
      schedule: { every: 'day' },
      connection: { state: 'healthy' },
      last_run: { id: last.id, state: 'failed' },
      next_run_at: '2027-01-13T05:00:00.000Z',
      // 480 days after the last good run, the first day falls out of what the source still has.
      days_lost_from: '2028-05-05',
    });
    expect(byId.get(waits.id)).toMatchObject({ standing: 'waits', needs: 'resume_connection' });
    expect(byId.get(off.id)).toMatchObject({ standing: 'off', needs: 'turn_on', next_run_at: null });
    expect(byId.get(risk.id)).toMatchObject({ standing: 'at_risk', needs: 'repair' });
    expect(byId.get(lost.id)?.standing).toBeDefined();
    expect(counts.late + counts.waits + counts.off + counts.at_risk + counts.healthy).toBe(5);
    expect(counts.not_connected).toBe(not_connected.length);
    expect(not_connected.map((one) => one.source)).not.toContain('search_console');
    expect(not_connected.find((one) => one.source === 'analytics')).toMatchObject({
      closes: 'Connect Google Analytics, then turn it on for this product',
      metrics: expect.arrayContaining(['site.sessions']),
    });
  });

  test('names the stores that a product is in, and only a repository has clones', async () => {
    const app_ = await buildProduct(app.build, { org_id, type: 'store_app' });
    await buildProductSource(app.build, {
      org_id,
      product_id: app_.id,
      store: 'google_play',
      kind: 'store_listing',
    });
    const names = (await list(app_.id)).not_connected.map(({ source }) => source);
    expect(names).toContain('play_reports');
    expect(names).not.toContain('appstore_reports');
    expect(names).not.toContain('github_traffic');
    const library = await buildProduct(app.build, { org_id, type: 'open_source' });
    const open = (await list(library.id)).not_connected.map(({ source }) => source);
    expect(open).toContain('github_traffic');
    expect(open).not.toContain('play_reports');
  });

  test('names what nobody turns on, and a number on a screen, with what brings each', async () => {
    // An organization of its own keeps the connections of the other tests out of it.
    const product = await buildProduct(app.build, { org_id: tidewater.id, type: 'store_app' });
    const gaps = async () => {
      const { not_connected } = await app.other.ok('metric.source_list', { product_id: product.id });
      return new Map(not_connected.map((gap) => [gap.source, gap]));
    };
    const connect = (provider: string) =>
      buildConnection(app.build, { org_id: tidewater.id, provider, state: 'healthy' });
    const listing = (store: string) =>
      buildProductSource(app.build, {
        org_id: tidewater.id,
        product_id: product.id,
        store,
        kind: 'store_listing',
      });
    const first = await gaps();
    expect(first.get('store_reviews')).toMatchObject({
      metrics: ['store.reviews'],
      providers: ['app_store_connect', 'google_play'],
      closes: expect.stringMatching(/^Connect .+, and add its listing in App Store and Google Play to/),
    });
    // Apple's ratings are read from its public listing.
    expect(first.get('store_ratings')).toMatchObject({ providers: ['google_play'] });
    expect(first.get('console_screen')).toMatchObject({
      metrics: [
        'search.ai_groups',
        'bing.ai_citations',
        'play.install_clicks',
        'play.listing_ctr',
        'play.benchmarks',
      ],
      closes: expect.stringMatching(/^Add an account that is signed in at /),
    });
    expect(first.has('github_activity')).toBe(false);

    await listing('app_store');
    expect((await gaps()).get('store_ratings')).toBeUndefined();
    expect((await gaps()).get('console_screen')?.metrics).toEqual(['search.ai_groups', 'bing.ai_citations']);
    expect((await gaps()).get('store_reviews')).toMatchObject({ providers: ['app_store_connect'] });
    await connect('app_store_connect');
    expect((await gaps()).get('store_reviews')).toBeUndefined();

    const library = await buildProduct(app.build, { org_id: tidewater.id, type: 'open_source' });
    const activity = async () =>
      (await app.other.ok('metric.source_list', { product_id: library.id })).not_connected.find(
        ({ source }) => source === 'github_activity',
      );
    expect(await activity()).toMatchObject({
      providers: ['github'],
      closes: 'Connect GitHub App, and add its repository to its sources',
    });
    await connect('github');
    expect(await activity()).toMatchObject({ closes: 'Add its repository to its sources' });
    await buildProductSource(app.build, {
      org_id: tidewater.id,
      product_id: library.id,
      kind: 'repository',
      repository: 'tidewater/pad',
    });
    expect(await activity()).toBeUndefined();
  });

  test('leaves no scheduled number out that is neither collected nor named as a gap', async () => {
    const named = new Set<string>();
    for (const type of ['store_app', 'browser_extension', 'open_source'] as const) {
      const { id } = await buildProduct(app.build, { org_id: tidewater.id, type });
      const { not_connected } = await app.other.ok('metric.source_list', { product_id: id });
      for (const { metrics } of not_connected) for (const metric of metrics) named.add(metric);
    }
    const scheduled = collectors
      .filter(({ key }) => key.startsWith('collect.') && key !== 'collect.post_numbers')
      .flatMap(({ stores }) => stores.metrics as readonly string[]);
    expect(scheduled.filter((metric) => !named.has(metric))).toEqual([]);
  });

  test('filters by state and by whether it is on, in pages, for one product of an agent', async () => {
    const [mine, other] = [await oldProduct(app), await oldProduct(app)];
    const make = (product_id: string, name: string, more: object = {}) =>
      buildMetricSource(app.build, { org_id, product_id, source: name, ...more });
    const a = await make(mine.id, 'crux');
    const b = await make(mine.id, 'pagespeed', { state: 'late', is_on: false });
    await make(other.id, 'crux');
    const ids = async (more: object) => (await list(mine.id, more)).items.map(({ id }) => id);
    expect(await ids({ states: ['late'] })).toEqual([b.id]);
    expect(await ids({ is_on: true })).toEqual([a.id]);
    const first = await list(mine.id, { limit: 1 });
    const second = await list(mine.id, { limit: 1, cursor: first.next_cursor });
    expect([...first.items, ...second.items].map(({ id }) => id).toSorted()).toEqual([a.id, b.id].toSorted());
    expect(second.next_cursor).toBeNull();
    const agent = await agentWith(app, mine.id, 'metric.source_list');
    const seen = await agent.ok('metric.source_list', {});
    expect(new Set(seen.items.map(({ product_id }) => product_id))).toEqual(new Set([mine.id]));
  });
});

describe('metric.source_set', () => {
  test('makes a source with the only connection that works, reads it at once and wakes the runway', async () => {
    const product = await oldProduct(app);
    const connection = await buildConnection(app.build, {
      org_id,
      provider: 'bing_webmaster',
      state: 'healthy',
      selected_resources: ['https://pad.dev/', 'https://tape.dev/'],
    });
    const input = { product_id: product.id, source: 'bing_webmaster' };
    await expect(app.as.admin.refused('metric.source_set', input)).resolves.toMatchObject(invalid);
    await expect(
      app.as.admin.refused('metric.source_set', { ...input, target: 'https://else.dev/' }),
    ).resolves.toMatchObject(invalid);
    app.fakes.jobs.of('runway.compute').length = 0;
    const made = await app.as.admin.ok('metric.source_set', { ...input, target: 'https://pad.dev/' });
    expect(made).toMatchObject({
      is_on: true,
      state: 'ok',
      standing: 'healthy',
      target: 'https://pad.dev/',
      connection: { id: connection.id },
      next_run_at: app.clock.now().toISOString(),
    });
    expect(await app.find('metric_sources', made.id)).toMatchObject({ org_id, is_paid: false });
    expect((await app.audit('metric.source_set')).at(-1)).toMatchObject({ outcome: 'ok' });

    // The same words again change nothing. Another time does, and leaves the place in the queue to the schedule.
    const again = await app.as.admin.call('metric.source_set', { metric_source_id: made.id, is_on: true });
    expect(again).toMatchObject({ status: 'ok', data: { id: made.id } });
    const moved = await app.as.admin.ok('metric.source_set', {
      metric_source_id: made.id,
      schedule: { every: 'week', at: '06:15', weekday: 5 },
    });
    // Friday 15 January at 06:15 in Berlin.
    expect(moved).toMatchObject({
      schedule: { every: 'week', at: '06:15', weekday: 5 },
      next_run_at: '2027-01-15T05:15:00.000Z',
    });
    const off = await app.as.admin.ok('metric.source_set', { metric_source_id: made.id, is_on: false });
    expect(off).toMatchObject({ is_on: false, standing: 'off', next_run_at: null });
  });

  test('refuses a source that no collector reads, one that is not connected, and a connection of another kind', async () => {
    const product = await oldProduct(app);
    const set = (more: object) =>
      app.as.admin.refused('metric.source_set', { product_id: product.id, ...more });
    await expect(set({ source: 'tea_leaves' })).resolves.toMatchObject(invalid);
    await expect(set({})).resolves.toMatchObject(invalid);
    await expect(set({ source: 'analytics' })).resolves.toMatchObject(state);
    await expect(set({ source: 'keyword_data' })).resolves.toMatchObject(state);
    const broken = await buildConnection(app.build, { org_id, provider: 'google_analytics', state: 'lost' });
    await expect(set({ source: 'analytics', connection_id: broken.id })).resolves.toMatchObject(state);
    const github = await buildConnection(app.build, { org_id, state: 'healthy' });
    await expect(set({ source: 'analytics', connection_id: github.id })).resolves.toMatchObject(invalid);
    await expect(set({ source: 'analytics', connection_id: product.id })).resolves.toMatchObject(notFound);
    await expect(set({ source: 'crux', schedule: { every: 'day', weekday: 2 } })).resolves.toMatchObject(
      invalid,
    );
    for (let n = 0; n < 2; n++) {
      await buildConnection(app.build, { org_id, provider: 'google_analytics', state: 'healthy' });
    }
    await expect(set({ source: 'analytics' })).resolves.toMatchObject(invalid);
    const archived = await oldProduct(app, { state: 'archived' });
    await expect(
      app.as.admin.refused('metric.source_set', { product_id: archived.id, source: 'crux' }),
    ).resolves.toMatchObject(state);
  });

  test('keeps the kind and the product of a source, and two sources never read the same thing', async () => {
    const product = await oldProduct(app);
    const other = await oldProduct(app);
    const make = (target: string) =>
      buildMetricSource(app.build, { org_id, product_id: product.id, source: 'crux', target });
    const [a, b] = [await make('https://a.dev'), await make('https://b.dev')];
    const set = (more: object) =>
      app.as.admin.refused('metric.source_set', { metric_source_id: a.id, ...more });
    await expect(set({ source: 'pagespeed' })).resolves.toMatchObject(invalid);
    await expect(set({ product_id: other.id })).resolves.toMatchObject(notFound);
    await expect(set({ target: b.target })).resolves.toMatchObject(invalid);
    await expect(set({ account_id: other.id })).resolves.toMatchObject(invalid);
    await expect(
      app.as.admin.refused('metric.source_set', { product_id: product.id, source: 'crux' }),
    ).resolves.toMatchObject(invalid);
    const moved = await app.as.admin.ok('metric.source_set', {
      metric_source_id: a.id,
      target: 'https://c.dev',
    });
    expect(moved).toMatchObject({ target: 'https://c.dev', next_run_at: app.clock.now().toISOString() });
  });

  test('a number of a screen names the account that is signed in there', async () => {
    const product = await oldProduct(app);
    const account = await buildAccount(app.build, { org_id, venue_id: (await buildVenue(app.build)).id });
    const input = { product_id: product.id, source: 'console_screen', target: 'play listing' };
    await expect(app.as.admin.refused('metric.source_set', input)).resolves.toMatchObject(invalid);
    await expect(
      app.as.admin.refused('metric.source_set', { ...input, account_id: product.id }),
    ).resolves.toMatchObject(notFound);
    const made = await app.as.admin.ok('metric.source_set', { ...input, account_id: account.id });
    expect(made).toMatchObject({ route: 'browser', schedule: { every: 'week' } });
    const asked = await app.as.member.ok('metric.collect', { metric_source_id: made.id });
    expect(asked).toMatchObject({ state: 'queued', metric_source_id: made.id });
    expect(app.fakes.jobs.of('collect.console_screen').at(-1)).toMatchObject({
      queue: `account:${account.id}`,
      payload: { metric_source_id: made.id, account_id: account.id },
    });
  });
});

describe('metric.collect', () => {
  test('queues one run of the collector and refuses a second while it waits', async () => {
    const product = await oldProduct(app);
    const { source } = await searchConsole(app, product.id);
    const asked = await app.as.member.ok('metric.collect', { metric_source_id: source.id });
    expect(asked).toMatchObject({
      state: 'queued',
      source: 'search_console',
      requested_by: { name: people.lin.name },
      rows_read: 0,
    });
    expect(app.fakes.jobs.of('collect.search_console').at(-1)).toMatchObject({
      key: `collect.search_console:${source.id}`,
      payload: { metric_source_id: source.id },
    });
    await expect(
      app.as.member.refused('metric.collect', { metric_source_id: source.id }),
    ).resolves.toMatchObject(state);
  });

  test('refuses a source that is off, paid, or has no connection that works', async () => {
    const product = await oldProduct(app);
    const make = (more: object) => buildMetricSource(app.build, { org_id, product_id: product.id, ...more });
    const refused = async (more: object) =>
      app.as.member.refused('metric.collect', { metric_source_id: (await make(more)).id });
    await expect(refused({ is_on: false })).resolves.toMatchObject(state);
    await expect(refused({})).resolves.toMatchObject(state);
    await expect(
      refused({
        source: 'keyword_data',
        is_paid: true,
        paid_confirmed_at: app.clock.now(),
        paid_confirmed_by: people.dana.membershipId,
      }),
    ).resolves.toMatchObject(state);
    for (const now of ['paused', 'lost']) {
      const connection = await buildConnection(app.build, {
        org_id,
        provider: 'google_search_console',
        state: now,
      });
      await expect(refused({ connection_id: connection.id })).resolves.toMatchObject(state);
    }
    await expect(refused({ source: 'console_screen' })).resolves.toMatchObject(state);
  });

  test('of another product is not there for an agent of one', async () => {
    const [mine, other] = [await oldProduct(app), await oldProduct(app)];
    const { source } = await searchConsole(app, other.id);
    const agent = await agentWith(app, mine.id, 'metric.collect');
    await expect(agent.refused('metric.collect', { metric_source_id: source.id })).resolves.toMatchObject({
      reason: 'scope',
    });
  });
});

describe('metric.runs', () => {
  test('gives the runs with what they read and why one failed, in pages and by filter', async () => {
    const product = await oldProduct(app);
    const { source } = await searchConsole(app, product.id);
    const old = await run(app, source, {
      state: 'ok',
      created_at: new Date('2027-01-05T04:00:00Z'),
      covered_from: '2027-01-01',
      covered_to: '2027-01-04',
      rows_read: 312,
    });
    const failed = await run(app, source, { state: 'failed', error: 'Quota exceeded' });
    const ids = async (more: object) =>
      (await app.as.viewer.ok('metric.runs', { product_id: product.id, ...more })).items.map(({ id }) => id);
    expect(await ids({})).toEqual([failed.id, old.id]);
    expect(await ids({ states: ['ok'] })).toEqual([old.id]);
    expect(await ids({ metric_source_id: source.id, to: '2027-01-05' })).toEqual([old.id]);
    expect(await ids({ from: '2027-01-06' })).toEqual([failed.id]);
    expect(await ids({ source: 'crux' })).toEqual([]);
    const first = await app.as.viewer.ok('metric.runs', { product_id: product.id, limit: 1 });
    expect(await ids({ limit: 1, cursor: first.next_cursor })).toEqual([old.id]);
    const answer = await app.as.viewer.call('metric.runs', { product_id: product.id });
    expect(answer).toMatchObject({
      data: { items: [{ state: 'failed' }, { rows_read: 312, covered_to: '2027-01-04' }] },
      outside: [expect.objectContaining({ text: 'Quota exceeded' })],
    });
    await expect(
      app.as.viewer.refused('metric.runs', { metric_source_id: product.id }),
    ).resolves.toMatchObject(notFound);
  });
});

describe('metric.collect_paid', () => {
  /** The provider has no budget of its own: nothing is read before a person set one. */
  const connected = (values: object = {}) =>
    buildConnection(app.build, { org_id, provider: 'keyword_data', state: 'healthy', ...values });
  const allow = (connection_id: string) =>
    app.as.owner.ok('budget.set', {
      subject: 'connection',
      subject_id: connection_id,
      period: 'month',
      amount_micros: 5_000_000,
    });

  test('says the cost first, then keeps the request and queues the job', async () => {
    const product = await oldProduct(app);
    const connection = await connected();
    await allow(connection.id);
    const input = {
      product_id: product.id,
      connection_id: connection.id,
      kind: 'volumes' as const,
      queries: ['Drum Plugin', 'drum plugin', 'sample pack'],
      country: 'de',
    };
    const asked = await app.as.member.call('metric.collect_paid', input, { confirm: false });
    expect(asked).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(asked)).toContain('the volumes of 2 queries');
    const done = await app.as.member.ok('metric.collect_paid', input);
    expect(done).toMatchObject({ queries: 2, run: { state: 'queued', source: 'keyword_data' } });
    expect(done.cost_micros).toBeGreaterThan(0);
    const row = await app.find('metric_sources', done.run.metric_source_id);
    expect(row).toMatchObject({
      is_paid: true,
      next_run_at: null,
      settings: {
        request: { kind: 'volumes', queries: ['drum plugin', 'sample pack'], country: 'de', language: null },
      },
    });
    expect(app.fakes.jobs.of('collect.keyword_data').at(-1)).toMatchObject({
      payload: { metric_source_id: row?.id },
    });
    // One at a time: the request of the first is not read yet.
    await expect(app.as.member.refused('metric.collect_paid', input)).resolves.toMatchObject(state);
  });

  test('refuses a connection of another provider, one that does not work, too much, and a spent budget', async () => {
    const product = await oldProduct(app);
    const asked = { product_id: product.id, kind: 'related' as const, queries: ['drum plugin'] };
    const refused = (more: { connection_id: string; queries?: string[] }) =>
      app.as.member.refused('metric.collect_paid', { ...asked, ...more });
    const github = await buildConnection(app.build, { org_id, state: 'healthy' });
    await expect(refused({ connection_id: github.id })).resolves.toMatchObject(invalid);
    await expect(refused({ connection_id: product.id })).resolves.toMatchObject(notFound);
    const broken = await connected({ state: 'lost' });
    await expect(refused({ connection_id: broken.id })).resolves.toMatchObject(state);
    const working = await connected();
    await allow(working.id);
    const many = Array.from({ length: 21 }, (_, n) => `query ${n}`);
    await expect(refused({ connection_id: working.id, queries: many })).resolves.toMatchObject(invalid);
    const long = 'a b c d e f g h i j k';
    await expect(refused({ connection_id: working.id, queries: [long] })).resolves.toMatchObject(invalid);
    const poor = await connected();
    await expect(refused({ connection_id: poor.id })).resolves.toMatchObject({ reason: 'budget' });
  });
});
