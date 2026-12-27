import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { type JsonValue, json } from '@superseo/db';
import { buildBrowserProfile, buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildPlacement } from '@superseo/testing/builders/draft';
import { buildProduct } from '@superseo/testing/builders/product';
import {
  buildAccount,
  buildListeningQuery,
  buildProductVenue,
  buildVenue,
} from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

let app: TestApp;
/** The builders take what the database gives back, and an array has to be written as text. */
const stored = (value: JsonValue) => json(value) as never;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';

beforeAll(async () => {
  app = await createTestApp({ fake: ['connectors'] });
});
afterAll(() => app.close());

const place = (values: Parameters<typeof buildVenue>[1] = {}) =>
  buildVenue(app.build, { verify_state: 'verified', listen_route: 'api', ...values });
const product = (values: object = {}) => buildProduct(app.build, { org_id, ...values });
const pair = async (values: Parameters<typeof buildVenue>[1] = {}) => ({
  product_id: (await product()).id,
  venue_id: (await place(values)).id,
});
const queriesOf = (venue_id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('listening_queries')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('venue_id', '=', venue_id)
      .orderBy('query')
      .execute(),
  );

describe('venue.product_set', () => {
  test('makes a tie that is watching, and changes only what is named', async () => {
    const both = await pair();
    const account = await buildAccount(app.build, { org_id, venue_id: both.venue_id, handle: 'dana' });
    const made = await app.as.member.ok('venue.product_set', {
      ...both,
      account_id: account.id,
      fit: 0.85,
      fit_reason: 'Our users ask there',
    });
    expect(made).toMatchObject({
      product_id: both.product_id,
      venue: { id: both.venue_id },
      state: 'watching',
      state_reason: null,
      fit: 0.85,
      fit_reason: 'Our users ask there',
      account: { id: account.id, handle: 'dana' },
      posts_this_week: 0,
      set_by: { name: 'Lin Wei' },
    });
    // Monday was the 11th, at midnight in Berlin.
    for (const [at, is_promotional] of [
      ['2027-01-10T23:30:00Z', true],
      ['2027-01-10T22:30:00Z', true],
      ['2027-01-11T10:00:00Z', false],
    ] as const) {
      await buildPlacement(app.build, { org_id, ...both, is_promotional, posted_at: new Date(at) });
    }
    const active = await app.as.admin.ok('venue.product_set', { ...both, state: 'active' });
    expect(active).toMatchObject({
      id: made.id,
      state: 'active',
      fit: 0.85,
      account: { id: account.id },
      posts_this_week: 1,
      set_by: { name: 'Omar Haddad' },
    });
    const none = await app.as.member.ok('venue.product_set', { ...both, account_id: null });
    expect(none).toMatchObject({ state: 'active', account: null });
    const calls = (await app.audit('venue.product_set')).length;
    await app.as.member.ok('venue.product_set', { ...both, state: 'active' });
    expect((await app.find('product_venues', made.id))?.set_by).toBe(people.lin.membershipId);
    expect((await app.audit('venue.product_set')).length).toBeGreaterThanOrEqual(calls);
  });

  const listingsOf = (venue_id: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('venue_listings')
        .select(['id', 'kind', 'state', 'product_id'])
        .where('org_id', '=', org_id)
        .where('venue_id', '=', venue_id)
        .execute(),
    );
  const readingsOf = (id: string | undefined) =>
    app.fakes.jobs.of('collect.venue_listing').filter(({ payload }) => payload.venue_listing_id === id);

  test.each([
    ['directory', { network: 'saashub', directory_kind: 'software_directory' }],
    ['review_site', { network: 'g2', directory_kind: 'review_site' }],
    [
      'assistant_directory',
      { network: 'claude_connectors_directory', directory_kind: 'assistant_directory' },
    ],
    ['registry', { network: 'npm' }],
    ['registry', { network: 'github', community: 'Homebrew/homebrew-core' }],
    ['curated_list', { network: 'github', community: 'jaywcjlove/awesome-mac' }],
  ])('a %s that fits has a row, and what it shows is read once', async (kind, values) => {
    const both = await pair({
      community: null,
      listen_route: 'none',
      url: 'https://place.example',
      ...values,
    });
    await app.as.member.ok('venue.product_set', both);
    const [row, ...more] = await listingsOf(both.venue_id);
    expect(row).toMatchObject({ kind, state: 'absent', product_id: both.product_id });
    expect(more).toEqual([]);
    await app.as.member.ok('venue.product_set', { ...both, state: 'active' });
    expect(await listingsOf(both.venue_id)).toHaveLength(1);
    expect(readingsOf(row?.id)).toHaveLength(1);
  });

  test('a place of conversations has no such row, and neither has one that is closed', async () => {
    const talk = await pair();
    await app.as.member.ok('venue.product_set', talk);
    expect(await listingsOf(talk.venue_id)).toEqual([]);
    const closed = await pair({ network: 'betalist', community: null, directory_kind: 'startup_directory' });
    await app.as.member.ok('venue.product_set', { ...closed, state: 'closed', state_reason: 'No Mac apps' });
    expect(await listingsOf(closed.venue_id)).toEqual([]);
  });

  test('closes with a reason, stops listening there, and opens again', async () => {
    const both = await pair();
    await buildListeningQuery(app.build, { org_id, ...both, next_poll_at: app.clock.now() });
    const refused = (input: object) => app.as.member.refused('venue.product_set', { ...both, ...input });
    expect(await refused({ state: 'closed' })).toMatchObject({ reason: 'invalid', field: 'state_reason' });
    expect(await refused({ state: 'active', state_reason: 'Because' })).toMatchObject({
      field: 'state_reason',
    });
    // Closed at once, with no tie before.
    const closed = await app.as.member.ok('venue.product_set', {
      ...both,
      state: 'closed',
      state_reason: 'It bans our kind',
    });
    expect(closed).toMatchObject({ state: 'closed', state_reason: 'It bans our kind', next_listen_at: null });
    expect(await queriesOf(both.venue_id)).toMatchObject([{ state: 'paused', next_poll_at: null }]);
    const paused = await app.as.member.ok('venue.product_set', { ...both, state: 'paused' });
    expect(paused).toMatchObject({ id: closed.id, state: 'paused', state_reason: null });
    const why = { ...both, state_reason: 'Until the launch' };
    expect((await app.as.member.ok('venue.product_set', why)).state_reason).toBe('Until the launch');
  });

  test('refuses what does not fit together', async () => {
    const both = await pair();
    const refused = (input: object) => app.as.member.refused('venue.product_set', { ...both, ...input });
    expect(await refused({ venue_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ product_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ account_id: missing })).toMatchObject({ reason: 'not_found' });
    const elsewhere = await buildAccount(app.build, { org_id, venue_id: (await place()).id });
    expect(await refused({ account_id: elsewhere.id })).toMatchObject({
      reason: 'invalid',
      field: 'account_id',
    });
    const gone = await buildAccount(app.build, {
      org_id,
      venue_id: both.venue_id,
      removed_at: app.clock.now(),
    });
    expect(await refused({ account_id: gone.id })).toMatchObject({ reason: 'state' });
    const old = await product({ state: 'archived' });
    expect(await refused({ product_id: old.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'product.restore' },
    });
  });
});

describe('venue.listen_set', () => {
  test('is the whole of what is listened for, and keeps the health of what stays', async () => {
    const both = await pair({ network: 'bluesky', name: 'Bluesky' });
    const set = await app.as.member.ok('venue.listen_set', {
      ...both,
      queries: [{ query: 'cookie banner' }, { query: 'Zustimmung', language: 'de', state: 'paused' }],
    });
    expect(set).toMatchObject({
      tie: { state: 'watching' },
      queries: [
        { query: 'Zustimmung', language: 'de', state: 'paused', health: 'paused', next_poll_at: null },
        {
          query: 'cookie banner',
          language: 'en',
          health: 'waiting',
          next_poll_at: app.clock.now().toISOString(),
          set_by: { name: 'Lin Wei' },
        },
      ],
    });
    const kept = set.queries.find(({ query }) => query === 'cookie banner');
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('listening_queries')
        .set({ last_polled_at: app.clock.now(), last_ok_at: app.clock.now(), poll_cursor: 'at-7' })
        .where('id', '=', kept?.id ?? '')
        .execute(),
    );
    const next = await app.as.member.ok('venue.listen_set', {
      ...both,
      queries: [{ query: 'cookie banner' }, { query: 'consent popup' }],
    });
    expect(next.queries.map(({ query, health }) => [query, health]).sort()).toEqual([
      ['consent popup', 'waiting'],
      ['cookie banner', 'healthy'],
    ]);
    expect(await app.find('listening_queries', kept?.id ?? '')).toMatchObject({ poll_cursor: 'at-7' });
    expect(await app.as.viewer.ok('venue.listen_get', both)).toEqual(next);

    const paused = await app.as.member.ok('venue.listen_set', {
      ...both,
      queries: [{ query: 'cookie banner', state: 'paused' }],
    });
    expect(paused.queries).toMatchObject([{ id: kept?.id, health: 'paused', next_poll_at: null }]);
    const none = await app.as.member.ok('venue.listen_set', { ...both, queries: [] });
    expect(none).toMatchObject({ queries: [], tie: { state: 'watching' } });
    await app.as.member.ok('venue.listen_set', { ...both, queries: [] });
  });

  test('refuses where nobody listens, a closed place, and the same words twice', async () => {
    const queries = [{ query: 'cookie banner' }];
    const refused = (input: { product_id: string; venue_id: string }, more: object = {}) =>
      app.as.member.refused('venue.listen_set', { ...input, queries, ...more });
    for (const listen_route of ['none', 'by_hand']) {
      expect(await refused(await pair({ listen_route }))).toMatchObject({
        reason: 'state',
        next: { operation: 'venue.opportunity_add' },
      });
    }
    const closed = await pair();
    await buildProductVenue(app.build, { org_id, ...closed, state: 'closed' });
    expect(await refused(closed)).toMatchObject({
      reason: 'state',
      next: { operation: 'venue.product_set' },
    });
    expect(await refused(await pair(), { queries: [...queries, ...queries] })).toMatchObject({
      reason: 'invalid',
      field: 'queries',
    });
  });
});

describe('venue.listen_get', () => {
  test('shows an agent of one product nothing of another', async () => {
    const both = await pair();
    const agent = app.platformAgent('supervisor', { productId: (await product()).id });
    expect(await agent.refused('venue.listen_get', both)).toMatchObject({ reason: 'scope' });
    const own = app.platformAgent('supervisor', { productId: both.product_id });
    expect((await own.ok('venue.listen_get', both)).product_id).toBe(both.product_id);
  });

  test('tells the health of the source and of each query, and what a source said as text from outside', async () => {
    const both = await pair({ network: 'mastodon', name: 'Mastodon' });
    const empty = await app.as.viewer.ok('venue.listen_get', both);
    expect(empty).toMatchObject({
      tie: null,
      queries: [],
      sources: [{ provider: 'mastodon', state: 'needs_connection', connection_id: null }],
      paid_reads: null,
    });
    const lost = await buildConnection(app.build, {
      org_id,
      provider: 'mastodon',
      host: 'one.example',
      state: 'lost',
      state_reason: 'The token was revoked',
    });
    const failing = await buildListeningQuery(app.build, {
      org_id,
      ...both,
      last_polled_at: app.clock.now(),
      last_error: 'The server said: no',
    });
    const answer = await app.as.viewer.call('venue.listen_get', both);
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        queries: [{ id: failing.id, health: 'failing' }],
        sources: [{ state: 'lost', connection_id: lost.id }],
      },
    });
    const { outside, ...rest } = answer as { outside: { source: string; text: string }[] };
    expect(outside.map(({ source, text }) => [source, text])).toEqual([
      [`listening_query:${failing.id}`, 'The server said: no'],
      [`connection:${lost.id}`, 'The token was revoked'],
    ]);
    expect(JSON.stringify(rest)).not.toContain('The token was revoked');
    await buildConnection(app.build, {
      org_id,
      provider: 'mastodon',
      host: 'two.example',
      state: 'healthy',
    });
    // It answers, and no query of the place is read through it.
    expect((await app.as.viewer.ok('venue.listen_get', both)).sources).toMatchObject([{ state: 'degraded' }]);
  });

  test('reads Reddit in the session of a member, and says what is missing for that', async () => {
    const both = await pair({ network: 'reddit', name: 'Reddit', listen_route: 'browser' });
    const sources = async () => (await app.as.viewer.ok('venue.listen_get', both)).sources;
    const monitor = { provider: 'reddit', kind: 'signed_in_page', connection_id: null };
    // An alert service that is not connected is not what is missing.
    expect(await sources()).toMatchObject([{ ...monitor, state: 'needs_account', account: null }]);
    expect(await sources()).toHaveLength(1);
    const ours = await buildAccount(app.build, { org_id, venue_id: both.venue_id, handle: 'u/dana' });
    const theirs = { ...monitor, account: { id: ours.id, handle: 'u/dana' } };
    expect(await sources()).toMatchObject([{ ...theirs, state: 'needs_sign_in' }]);
    const profile = await buildBrowserProfile(app.build, { org_id, account_id: ours.id, state: 'ready' });
    expect(await sources()).toMatchObject([{ ...theirs, state: 'healthy' }]);
    const set = (table: 'accounts' | 'browser_profiles', id: string, values: object) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable(table)
          .set(values as never)
          .where('id', '=', id)
          .execute(),
      );
    await set('browser_profiles', profile.id, { state: 'needs_sign_in' });
    expect(await sources()).toMatchObject([{ ...theirs, state: 'needs_sign_in' }]);
    await set('accounts', ours.id, { paused_at: app.clock.now() });
    expect(await sources()).toMatchObject([{ ...theirs, state: 'paused' }]);
    // Alerts add to it where they are connected.
    const alerts = await buildConnection(app.build, {
      org_id,
      provider: 'reddit_alert_service',
      state: 'healthy',
    });
    expect(await sources()).toMatchObject([
      { ...theirs, state: 'paused' },
      { provider: 'reddit_alert_service', kind: 'search', state: 'healthy', connection_id: alerts.id },
    ]);
  });

  test('finds what a place without a search has on the open web, and nothing by hand', async () => {
    const forum = await pair({ listen_route: 'browser' });
    expect((await app.as.viewer.ok('venue.listen_get', forum)).sources).toMatchObject([
      { provider: 'web_search', kind: 'search', state: 'healthy', connection_id: null, account: null },
    ]);
    const chat = await pair({ listen_route: 'by_hand' });
    expect((await app.as.viewer.ok('venue.listen_get', chat)).sources).toEqual([]);
  });

  test('a public source is not well when every query of it fails', async () => {
    const both = await pair({ network: 'hacker_news', name: 'Hacker News' });
    const state = async () => (await app.as.viewer.ok('venue.listen_get', both)).sources[0]?.state;
    const polled = { org_id, ...both, last_polled_at: app.clock.now() };
    await buildListeningQuery(app.build, { ...polled, last_error: 'No answer' });
    expect(await state()).toBe('degraded');
    await buildListeningQuery(app.build, { ...polled, last_ok_at: app.clock.now() });
    expect(await state()).toBe('healthy');
  });

  test('says what the paid reads of this month cost, and what is left of the budget', async () => {
    const both = await pair({ network: 'x', name: 'X' });
    const before = await app.as.viewer.ok('venue.listen_get', both);
    expect(before.paid_reads).toMatchObject({ month: '2027-01', reads: 0, budget_micros: null });
    const connection = await buildConnection(app.build, {
      org_id,
      provider: 'x',
      state: 'healthy',
      quota: stored({ paid: { month: '2027-01', spent_micros: 2_500_000 } }),
    });
    await buildListeningQuery(app.build, {
      org_id,
      ...both,
      reads_month: '2027-01-01',
      reads_used: 40,
      cost_micros: 200_000,
    });
    // Of the month before.
    await buildListeningQuery(app.build, {
      org_id,
      ...both,
      reads_month: '2026-12-01',
      reads_used: 900,
      cost_micros: 4_500_000,
    });
    const paid = async () => (await app.as.viewer.ok('venue.listen_get', both)).paid_reads;
    expect(await paid()).toEqual({
      month: '2027-01',
      reads: 40,
      cost_micros: 200_000,
      connection_spent_micros: 2_500_000,
      budget_micros: 10_000_000,
      left_micros: 7_500_000,
      is_spent: false,
      starts_again_at: '2027-02-01T00:00:00.000Z',
    });
    await app.build.row('budgets', {
      org_id,
      subject: 'connection',
      connection_id: connection.id,
      period: 'month',
      amount_micros: 2_000_000,
    });
    expect(await paid()).toMatchObject({ budget_micros: 2_000_000, left_micros: 0, is_spent: true });
  });
});
