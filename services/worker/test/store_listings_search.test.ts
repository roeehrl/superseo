/** `sample.store_search`: the place for a term, on a public page or from the vendor. Chapter 11 section 4.3, chapter 15. */
import { ConnectorError } from '@superseo/connectors';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { readSearch } from '../src/store_listings_jobs/search-page.ts';
import { placeOf } from '../src/store_listings_jobs/source.ts';
import type { ScriptedPage } from '../src/testing.ts';
import { hour, minute, org_id } from './approved_sends/world.ts';
import { createWorld, type Store, type World } from './store_listings/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const kind = 'sample.store_search';
const day = 24 * hour;
let world: World;
let app: World['app'];
beforeAll(async () => {
  world = await createWorld();
  ({ app } = world);
  await buildVenue(app.build, {
    network: 'google_play',
    name: 'Google Play',
    url: 'https://play.google.com/',
    hosts: ['play.google.com'],
  });
  await buildVenue(app.build, {
    network: 'chrome_web_store',
    name: 'Chrome Web Store',
    url: 'https://chromewebstore.google.com/',
    hosts: ['chromewebstore.google.com'],
  });
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  await world.query(sql`delete from samples`);
  await world.query(sql`delete from budgets where org_id = ${org_id}`);
});

/** A term that a person follows. */
async function followed(store: Store, more: { country?: string; connected?: boolean } = {}) {
  const of = await world.listing(store, { connected: more.connected ?? false });
  const text = `draw on a page ${app.build.next()}`;
  const term = await app.as.member.ok('store.keyword_save', {
    product_id: of.product_id,
    store,
    action: 'add',
    text,
    country: more.country ?? 'us',
    language: 'en-US',
  });
  return { ...of, id: term.id, text, payload: { org_id, tracked_query_id: term.id } };
}
const samples = (id: string) =>
  world.query(
    sql<
      Record<string, unknown>
    >`select * from samples where tracked_query_id = ${id} order by sampled_at, id`,
  );

describe('Google Play and the Chrome Web Store', () => {
  const link = (n: number, id: string) =>
    `  link e${n} "An app ${n}" -> https://play.google.com/store/apps/details?id=${id}`;
  const play = (...ids: string[]) =>
    [
      'document "Search"',
      '  link e1 "Google Play" -> https://play.google.com/store',
      ...ids.map((id, at) => link(at + 2, id)),
    ].join('\n');
  const read = async (payload: Record<string, unknown>, page: ScriptedPage) => {
    world.browser.answer(() => page);
    await world.worker.add(kind, payload, { key: kind });
    return (await world.browser.workThrough(world.worker)).filter((end) => end.kind === kind);
  };

  test('are read on their public page, and the place is that of the app itself', async () => {
    const of = await followed('google_play', { country: 'de' });
    const tree = play('com.first', 'com.first', of.item_id, 'com.third');
    const ends = await read(of.payload, { tree });
    expect(ends.map(({ outcome }) => outcome)).toEqual(['waits', 'done']);
    const url = new URL(world.browser.opened.at(-1) ?? '');
    expect([url.hostname, url.searchParams.get('q'), url.searchParams.get('gl')]).toEqual([
      'play.google.com',
      of.text,
      'DE',
    ]);
    const [sample] = await samples(of.id);
    expect(sample).toMatchObject({
      kind: 'store_rank',
      engine: 'google_play',
      state: 'ok',
      position: 2,
      in_top10: true,
      result_url: `https://play.google.com/store/apps/details?id=${of.item_id}`,
      confirmed: false,
      ai_overview_shown: null,
      setting: { depth: 3 },
      adapter_version: 'store-tree-1',
    });
    expect(await app.fakes.files.files.get(sample?.tree_key as string)).not.toBeNull();
    // The first place that is seen is taken again the next day, and is confirmed then.
    expect(await world.worker.queued(kind)).toMatchObject([
      { run_at: new Date(app.clock.now().getTime() + day) },
    ]);
    // A second run of the day buys no second session.
    const opened = world.browser.opened.length;
    await world.run(kind, of.payload, 'again');
    expect(world.browser.opened).toHaveLength(opened);
    app.clock.advance(day);
    await world.browser.workThrough(world.worker);
    expect((await samples(of.id)).at(-1)).toMatchObject({ position: 2, confirmed: true });
  });

  test('say of an app that is not among the results how far they were read', async () => {
    const of = await followed('chrome_web_store');
    const other = 'a'.repeat(32);
    const tree = `  link e4 "Another" -> https://chromewebstore.google.com/detail/another/${other}`;
    await read(of.payload, { tree });
    expect(await samples(of.id)).toMatchObject([
      {
        engine: 'chrome_web_store',
        state: 'ok',
        position: null,
        in_top10: false,
        result_url: null,
        setting: { depth: 1 },
      },
    ]);
  });

  test.each([
    ['challenged', { wall: 'captcha' }, 'waits'],
    ['interface_changed', { tree: '  heading e1 1 "Welcome"' }, 'waits'],
    ['setting_mismatch', { url: 'https://play.google.com/store/search?q=other&gl=US' }, 'done'],
  ] as const)('that give no reading are kept as %s', async (reason, page, outcome) => {
    const of = await followed('google_play');
    const ends = await read(of.payload, page);
    expect(ends.at(-1)).toMatchObject({ outcome });
    expect(await samples(of.id)).toMatchObject([{ state: 'failed', failed_reason: reason, position: null }]);
  });

  test('are given up for the day after the third try', async () => {
    const of = await followed('google_play');
    await read(of.payload, { wall: 'captcha' });
    for (let tries = 0; tries < 3; tries += 1) {
      app.clock.advance(4 * hour);
      await world.browser.workThrough(world.worker);
    }
    expect(await samples(of.id)).toHaveLength(3);
    expect(await world.worker.queued(kind)).toEqual([]);
  });

  test('wait while the browser is switched off', async () => {
    const of = await followed('google_play');
    await app.build.row('feature_switches', { key: 'kill.browser', is_on: true, reason: 'A test' } as never);
    const ends = await world.run(kind, of.payload);
    await world.query(sql`delete from feature_switches where key = 'kill.browser'`);
    expect(ends).toMatchObject([{ outcome: 'waits' }]);
    expect(await samples(of.id)).toEqual([]);
  });

  test('have no place under an advertisement', () => {
    const tree = [
      '  heading e1 2 "Sponsored"',
      link(2, 'com.ad'),
      '  heading e3 2 "Apps"',
      link(4, 'com.own'),
    ].join('\n');
    expect(readSearch('google_play', tree)?.map(({ item_id }) => item_id)).toEqual(['com.own']);
    expect(readSearch('google_play', 'We couldn\u2019t find anything for your search')).toEqual([]);
  });

  test('never picks a community venue row when looking up a store venue', async () => {
    await buildVenue(app.build, {
      network: 'edge_addons',
      community: 'in-app-event',
      name: 'Edge Add-ons Event',
      url: 'https://microsoftedge.microsoft.com/',
      hosts: ['microsoftedge.microsoft.com'],
    });
    const ctx = {
      inOrg: (_orgId: string, fn: (call: { trx: unknown }) => Promise<unknown>) =>
        app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) => fn({ trx })),
    } as never;
    expect(await placeOf(ctx, org_id, 'edge_addons')).toBeNull();
    const root = await buildVenue(app.build, {
      network: 'edge_addons',
      name: 'Edge Add-ons',
      url: 'https://microsoftedge.microsoft.com/',
      hosts: ['microsoftedge.microsoft.com'],
    });
    expect(await placeOf(ctx, org_id, 'edge_addons')).toBe(root.id);
  });
});

describe('the App Store', () => {
  const vendor = 'store_rank_vendor';
  const lists = {
    locations: [{ location_code: 2840, name: 'United States', country: 'us' }],
    languages: [{ language_code: 'en', name: 'English' }],
  };
  const ordered = { ...lists, start_reading: { task_id: 't-1', cost_micros: 1200 } };
  const ready = (item_id: string) => ({
    reading: {
      state: 'ready',
      read_at: app.clock.now().toISOString(),
      apps: [
        { position: 1, app_id: '1', name: 'Other', url: null },
        { position: 7, app_id: item_id, name: 'Shape Pad', url: 'https://apps.apple.com/us/app/id7' },
      ],
    },
  });
  const methods = (calls: readonly { method: string }[]) => calls.map(({ method }) => method);

  test('is read by the vendor: ordered once, waited for, and kept with its cost', async () => {
    const of = await followed('app_store');
    const calls = world.script(vendor, ordered);
    expect(await world.run(kind, of.payload)).toMatchObject([
      { outcome: 'waits', next: new Date(app.clock.now().getTime() + 15 * minute) },
    ]);
    const [order] = await samples(of.id);
    expect(order).toMatchObject({ state: 'planned', cost_micros: 1200, setting: { vendor_task_id: 't-1' } });
    expect(calls.at(-1)?.args).toMatchObject({
      keyword: of.text,
      location_code: 2840,
      language_code: 'en',
      depth: 100,
      reference: order?.id,
      most_micros: 1200,
    });
    // Nothing is shown of it while it waits.
    app.clock.advance(15 * minute);
    const waits = world.script(vendor, { reading: { state: 'waiting' } });
    expect(await world.worker.work()).toMatchObject([{ outcome: 'waits' }]);
    expect(waits).toMatchObject([{ method: 'reading', args: { task_id: 't-1', reference: order?.id } }]);

    app.clock.advance(15 * minute);
    world.script(vendor, ready(of.item_id));
    expect(await world.worker.work()).toMatchObject([{ outcome: 'done' }]);
    expect(await samples(of.id)).toMatchObject([
      {
        state: 'ok',
        position: 7,
        result_url: 'https://apps.apple.com/us/app/id7',
        approximate: true,
        cost_micros: 1200,
        setting: { depth: 100 },
      },
    ]);
    const shown = await app.as.viewer.ok('store.keyword_list', { product_id: of.product_id });
    expect(JSON.stringify(shown)).toContain('7');
    const again = world.script(vendor, {});
    await world.run(kind, of.payload, 'again');
    expect(again).toEqual([]);
  });

  test('finds an order whose answer was lost, and does not pay twice', async () => {
    const of = await followed('app_store');
    const unknown = new ConnectorError('timeout', 'No answer', { provider: vendor, happened: 'unknown' });
    world.script(vendor, { ...lists, start_reading: unknown });
    expect(await world.run(kind, of.payload)).toMatchObject([{ outcome: 'waits' }]);
    const [order] = await samples(of.id);
    expect(order).toMatchObject({ state: 'planned', cost_micros: 1200 });
    app.clock.advance(15 * minute);
    const calls = world.script(vendor, {
      find_reading: { state: 'found', task_id: 't-9', cost_micros: 1200 },
      ...ready(of.item_id),
    });
    expect(await world.worker.work()).toMatchObject([{ outcome: 'done' }]);
    expect(calls).toMatchObject([
      { method: 'find_reading', args: { reference: order?.id } },
      { method: 'reading', args: { task_id: 't-9' } },
    ]);
  });

  test('orders again what the vendor never took, and asks later when it cannot say', async () => {
    const of = await followed('app_store');
    const unknown = new ConnectorError('timeout', 'No answer', { provider: vendor, happened: 'unknown' });
    world.script(vendor, { ...lists, start_reading: unknown });
    await world.run(kind, of.payload);
    app.clock.advance(15 * minute);
    const ask_again_at = new Date(app.clock.now().getTime() + 5 * minute);
    world.script(vendor, { find_reading: { state: 'too_early', ask_again_at: ask_again_at.toISOString() } });
    expect(await world.worker.work()).toMatchObject([{ outcome: 'waits', next: ask_again_at }]);
    app.clock.advance(5 * minute);
    const calls = world.script(vendor, { find_reading: { state: 'not_ordered' }, ...ordered });
    expect(await world.worker.work()).toMatchObject([{ outcome: 'waits' }]);
    expect(methods(calls)).toEqual(['find_reading', 'locations', 'languages', 'start_reading']);
    expect(await samples(of.id)).toHaveLength(1);
  });

  test('reads "not connected" without the vendor, and nothing is made up', async () => {
    const of = await followed('app_store');
    world.script(vendor, {
      locations: new ConnectorError('not_connected', 'No account', { provider: vendor }),
    });
    expect(await world.run(kind, of.payload)).toMatchObject([{ outcome: 'done' }]);
    expect(await samples(of.id)).toEqual([]);
  });

  test('is not ordered where the budget has no room', async () => {
    const of = await followed('app_store');
    await app.build.row('budgets', {
      org_id,
      subject: 'product',
      product_id: of.product_id,
      period: 'month',
      amount_micros: 2_000,
    } as never);
    const calls = world.script(vendor, ordered);
    await world.run(kind, of.payload);
    expect(methods(calls)).toContain('start_reading');
    const second = await app.as.member.ok('store.keyword_save', {
      product_id: of.product_id,
      store: 'app_store',
      action: 'add',
      text: 'pen',
    });
    const more = world.script(vendor, ordered);
    expect(await world.run(kind, { org_id, tracked_query_id: second.id }, 'second')).toMatchObject([
      { outcome: 'done' },
    ]);
    // The term leaves its language open, and is asked in that of the listing.
    expect(methods(more)).toEqual(['locations', 'languages']);
    expect(await samples(second.id)).toEqual([]);
  });

  test('keeps a failed order with its reason and its cost', async () => {
    const of = await followed('app_store');
    world.script(vendor, ordered);
    await world.run(kind, of.payload);
    app.clock.advance(15 * minute);
    world.script(vendor, { reading: { state: 'failed', reason: 'The store did not answer' } });
    expect(await world.worker.work()).toMatchObject([{ outcome: 'waits' }]);
    expect(await samples(of.id)).toMatchObject([
      { state: 'failed', failed_reason: 'timeout', cost_micros: 1200 },
    ]);

    const elsewhere = await followed('app_store', { country: 'zz' });
    const calls = world.script(vendor, ordered);
    await world.run(kind, elsewhere.payload, 'elsewhere');
    expect(methods(calls)).not.toContain('start_reading');
    expect(await samples(elsewhere.id)).toMatchObject([
      { state: 'failed', failed_reason: 'setting_mismatch', cost_micros: 0 },
    ]);
  });

  test('gives an order up after a day', async () => {
    const of = await followed('app_store');
    world.script(vendor, ordered);
    await world.run(kind, of.payload);
    app.clock.advance(day);
    world.script(vendor, { reading: { state: 'waiting' } });
    await world.worker.work();
    expect((await samples(of.id)).map(({ state }) => state)).toEqual(['failed']);
  });
});
