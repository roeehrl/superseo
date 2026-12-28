/** Google's search numbers, from the request of a person to what the screens read. Chapter 09 sections 3, 4 and 7. */
import { readRaw } from '@superseo/connectors';
import { json } from '@superseo/db';
import {
  buildAudit,
  buildAuditFinding,
  buildQueryGroup,
  buildSearchQuery,
  buildSitePage,
} from '@superseo/testing/builders/search_answers';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import {
  indexed,
  site,
  sitemapEntry,
} from '../../../packages/connectors/test/google_search_console.recordings.ts';
import { patternOf } from '../src/search_numbers_jobs/branded.ts';
import { type SiteNumbers, searchConsole } from './search_numbers/google.ts';
import { createWorld, day, googleError, org_id, type World } from './search_numbers/world.ts';

let world: World;
beforeAll(async () => {
  world = await createWorld();
}, 60_000);
beforeEach(() => world.reset());
afterAll(() => world?.close());

const credential = { access_token: 'marker-access-1', refresh_token: 'marker-refresh-1' };
const google = (source: string, more: object = {}) =>
  world.source({ source, provider: 'google_search_console', credential, target: site, ...more });

const guide = 'https://codonic.dev/guide';
const home = 'https://codonic.dev/';
const numbers: SiteNumbers = {
  'web overall': {
    '2026-12-20': { total: [2, 100, 9], rows: { query: [[['round corners'], 1, 60, 9]] } },
    '2027-01-08': {
      total: [10, 400, 8.5],
      branded: [4, 6],
      rows: {
        query: [
          [['shape pad'], 4, 40, 1.2],
          [['round corners'], 3, 200, 9],
        ],
        page: [
          [[guide], 7, 300, 8],
          [[home], 4, 120, 3],
        ],
        country: [[['usa'], 10, 400, 8.5]],
        device: [
          [['MOBILE'], 6, 250, 9],
          [['DESKTOP'], 4, 150, 7.7],
        ],
        'query,page': [[['round corners', guide], 3, 200, 9]],
        'query,page,country,device': [[['round corners', guide, 'usa', 'MOBILE'], 2, 150, 9]],
      },
    },
    '2027-01-10': {
      total: [5, 90, 7],
      branded: [null, 5],
      rows: { query: [[['round corners'], 2, 50, 9]], page: [[[guide], 5, 90, 7]] },
    },
  },
  'web generativeAi': {
    '2027-01-08': { total: [undefined, 70], rows: { page: [[[guide], undefined, 70]] } },
  },
  'image overall': {
    '2027-01-08': { total: [1, 30, 20], rows: { page: [[[guide], 1, 30, 20]] } },
  },
};
const rowsOf = (product_id: string, date: string) =>
  world.inOrg(sql<Record<string, unknown>>`
    select search_type, scope, query, page, country, device, clicks::integer, impressions::integer,
      position::float, data_state, collector_run_id, source
    from search_rows where product_id = ${product_id} and date = ${date}::date
    order by search_type desc, scope desc, num_nonnulls(query, page, country, device), query, page, device`);

describe('collect.search_console', () => {
  const kind = 'collect.search_console';

  test('from the request to the screens: totals, the split, the AI features and the rows', async () => {
    const { app } = world;
    const { id, product_id } = await google('search_console');
    world.answer(searchConsole(numbers));
    const run = await app.as.admin.ok('metric.collect', { metric_source_id: id });
    expect(app.fakes.jobs.of(kind).at(-1)).toMatchObject({ payload: { metric_source_id: id, org_id } });
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);

    const [made, ...more] = await world.runs(id);
    expect(more).toEqual([]);
    expect(made).toMatchObject({
      id: run.id,
      state: 'ok',
      covered_from: '2026-12-20',
      covered_to: '2027-01-10',
      error: null,
    });
    const raw = await readRaw(app.main.api.ports.files, String(made?.raw_file_key));
    expect(raw?.length).toBe(world.asked.length);
    expect(JSON.stringify(raw)).not.toContain('marker-access-1');
    // The first run asks for all that Google holds.
    expect(world.asked[0]?.body).toMatchObject({ startDate: '2025-09-12', endDate: '2027-01-12' });

    const zone = { time_zone: 'America/Los_Angeles', source: 'search_console', dimensions: {} };
    expect(await world.values(product_id, 'search.clicks')).toMatchObject([
      { day: '2026-12-20', value: '2', provisional: false, ...zone },
      { day: '2027-01-08', value: '10', provisional: false },
      { day: '2027-01-10', value: '5', provisional: true },
    ]);
    expect((await world.values(product_id, 'search.position')).map(({ value }) => value)).toEqual([
      '9',
      '8.5',
      '7',
    ]);
    // Google left out the branded part of the last day: it is missing, and not zero.
    expect(await world.values(product_id, 'search.clicks_branded')).toMatchObject([
      { day: '2027-01-08', value: '4' },
    ]);
    expect(await world.values(product_id, 'search.clicks_unbranded')).toMatchObject([
      { day: '2027-01-08', value: '6' },
      { day: '2027-01-10', value: '5' },
    ]);
    expect(await world.values(product_id, 'search.ai_impressions')).toMatchObject([{ value: '70' }]);
    // Google gave no clicks for the AI features, so there is no number of them.
    expect(await world.values(product_id, 'search.ai_clicks')).toEqual([]);

    const rows = await rowsOf(product_id, '2027-01-08');
    expect(rows.filter((row) => row.search_type === 'web' && row.scope === 'overall')).toMatchObject([
      { query: null, page: null, country: null, device: null, clicks: 10, impressions: 400 },
      { query: 'round corners', page: null, clicks: 3, data_state: 'final', source: 'search_console' },
      { query: 'shape pad', page: null, clicks: 4, position: 1.2, collector_run_id: run.id },
      { page: home, query: null, clicks: 4 },
      { page: guide, query: null, clicks: 7 },
      { device: 'desktop', page: null, clicks: 4 },
      { device: 'mobile', clicks: 6 },
      { country: 'usa', page: null, clicks: 10 },
      { query: 'round corners', page: guide, country: null, device: null, clicks: 3 },
      { query: 'round corners', page: guide, country: 'usa', device: 'mobile', clicks: 2 },
    ]);
    expect(rows.filter(({ search_type }) => search_type === 'image')).toMatchObject([
      { page: null, clicks: 1, impressions: 30 },
      { page: guide, clicks: 1 },
    ]);
    expect(rows.filter(({ scope }) => scope === 'generative_ai')).toMatchObject([
      { page: null, impressions: 70, position: null },
      { page: guide, impressions: 70 },
    ]);
    expect(
      await world.inOrg(
        sql`select text, origin from search_queries where product_id = ${product_id} order by text`,
      ),
    ).toEqual([
      { text: 'round corners', origin: 'search_console' },
      { text: 'shape pad', origin: 'search_console' },
    ]);

    // What a person reads: the total is Google's, and what it does not show is told as such.
    const { items } = await app.as.viewer.ok('metric.query', { product_id, metrics: ['search.clicks'] });
    expect(items).toMatchObject([{ value: 17 }]);
    expect(await app.find('metric_sources', id)).toMatchObject({ state: 'ok', last_ok_at: app.clock.now() });
  });

  test('a second run reads the last five days again, and the same answer writes nothing', async () => {
    const { id, product_id } = await google('search_console');
    world.answer(searchConsole(numbers));
    await world.collect(kind, id);
    const before = await Promise.all([
      world.count('metric_snapshots', product_id),
      world.count('search_rows', product_id),
    ]);
    world.answer(searchConsole(numbers));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked[0]?.body).toMatchObject({ startDate: '2027-01-08', endDate: '2027-01-12' });
    expect(
      await Promise.all([
        world.count('metric_snapshots', product_id),
        world.count('search_rows', product_id),
      ]),
    ).toEqual(before);
  });

  test('a day that Google revised is changed, a row it dropped is gone, and the day becomes final', async () => {
    const { id, product_id } = await google('search_console');
    world.answer(searchConsole(numbers));
    await world.collect(kind, id);
    const revised: SiteNumbers = {
      'web overall': {
        '2027-01-10': { total: [7, 95, 7], rows: { query: [[['snap to grid'], 3, 55, 6]] } },
      },
    };
    world.answer(searchConsole(revised, { open: '2027-01-11' }));
    await world.collect(kind, id);
    expect((await world.values(product_id, 'search.clicks')).at(-1)).toMatchObject({
      day: '2027-01-10',
      value: '7',
      provisional: false,
    });
    expect(await rowsOf(product_id, '2027-01-10')).toMatchObject([
      { query: null, clicks: 7, data_state: 'final' },
      { query: 'snap to grid', clicks: 3 },
    ]);
    // The day before was not in the answer, and stays as it was read.
    expect(await rowsOf(product_id, '2027-01-08')).not.toHaveLength(0);
  });

  test('a first run that broke off goes on where it was, and asks for no kept day again', async () => {
    const { id, product_id } = await google('search_console');
    const whole = searchConsole(numbers);
    world.answer((asked) =>
      asked.body.startDate === '2026-12-20' ? googleError(503, 'UNAVAILABLE', 'Try later') : whole(asked),
    );
    // The adapter tries again by itself first, on the clock of the test.
    const ends = await world.drive(world.collect(kind, id));
    expect(ends.at(-1)).toMatchObject({ outcome: expect.stringMatching(/tried_again|waits/) });
    expect(await world.values(product_id, 'search.clicks')).toEqual([]);
    expect(await rowsOf(product_id, '2027-01-08')).not.toHaveLength(0);

    world.answer(whole);
    await world.reset();
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    const single = world.asked.filter(
      ({ body }) => body.type === 'web' && body.scope === 'overall' && body.startDate === body.endDate,
    );
    expect(single.some(({ body }) => body.startDate === '2026-12-20')).toBe(true);
    expect(single.some(({ body }) => body.startDate === '2027-01-08')).toBe(false);
    expect(await world.values(product_id, 'search.clicks')).toHaveLength(3);
  });

  test('without a split of Google’s own, the names of the product and the branded groups make it', async () => {
    const { app } = world;
    const { id, product_id } = await google('search_console');
    const group = await buildQueryGroup(app.build, { org_id, product_id, intent: 'brand', branded: true });
    await buildSearchQuery(app.build, { org_id, product_id, group_id: group.id, text: 'round corners' });
    const rows = {
      query: [
        [['Shape-Pad download'], 4, 40, 1],
        [['round corners'], 3, 30, 5],
        [['shapepadding'], 2, 20, 9],
      ],
    } as const;
    const few: SiteNumbers = { 'web overall': { '2027-01-08': { total: [12, 100, 5], rows } } };
    world.answer(searchConsole(few, { hasSplit: false }));
    await world.collect(kind, id);
    expect(await world.values(product_id, 'search.clicks_branded')).toMatchObject([{ value: '7' }]);
    expect(await world.values(product_id, 'search.clicks_unbranded')).toMatchObject([{ value: '2' }]);
    expect((await app.find('metric_sources', id))?.settings).toMatchObject({ branded_by: 'names' });

    // Once Google gives its own, the series says that it broke, and does not go back.
    world.answer(searchConsole(numbers));
    await world.collect(kind, id);
    const marks = () =>
      world.inOrg(sql`select subject, starts_on::text, kind from annotations
        where product_id = ${product_id} order by subject`);
    expect(await marks()).toEqual([
      { subject: 'search.clicks_branded', starts_on: '2027-01-08', kind: 'source_break' },
      { subject: 'search.clicks_unbranded', starts_on: '2027-01-08', kind: 'source_break' },
    ]);
    world.answer(searchConsole(few, { hasSplit: false }));
    await world.collect(kind, id);
    expect((await world.values(product_id, 'search.clicks_branded'))[0]).toMatchObject({ value: '4' });
    expect(await marks()).toHaveLength(2);
  });

  test('a history across 10 September 2025 carries the break', async () => {
    const { id, product_id } = await google('search_console', {
      values: { last_ok_at: new Date('2025-09-05T12:00:00Z') },
    });
    world.answer(
      searchConsole({
        'web overall': { '2025-09-06': { total: [1, 9, 30] }, '2025-09-12': { total: [1, 4, 9] } },
      }),
    );
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(
      await world.inOrg(sql`select subject, starts_on::text from annotations
        where product_id = ${product_id} order by subject`),
    ).toEqual([
      { subject: 'search.impressions', starts_on: '2025-09-10' },
      { subject: 'search.position', starts_on: '2025-09-10' },
    ]);
  });

  test('a report that Google refuses is left out, and the others are read', async () => {
    const { id, product_id } = await google('search_console');
    const whole = searchConsole(numbers);
    world.answer((asked) =>
      asked.body.scope === 'generativeAi'
        ? googleError(400, 'INVALID_ARGUMENT', 'Invalid value for scope', 'invalidParameter')
        : whole(asked),
    );
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.values(product_id, 'search.clicks')).toHaveLength(3);
    expect(await world.values(product_id, 'search.ai_impressions')).toEqual([]);
  });

  test('a refusal ends the tries, and an answer of another form keeps its raw file', async () => {
    const { app } = world;
    const { id } = await google('search_console');
    world.answer(() => googleError(403, 'PERMISSION_DENIED', 'User does not have sufficient permission'));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
    expect(await world.runs(id)).toMatchObject([{ state: 'failed', raw_file_key: expect.any(String) }]);
    expect(await app.find('metric_sources', id)).toMatchObject({ state: 'late' });

    await world.reset();
    world.answer(() => ({ json: { rows: [{ keys: ['2027-01-08'], impressions: 'many' }] } }));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'tried_again' }]);
    expect((await world.runs(id)).at(-1)).toMatchObject({
      state: 'failed',
      raw_file_key: expect.any(String),
    });
  });

  test('a source that is off and a product that is archived are not read', async () => {
    const { id, product_id } = await google('search_console', { values: { is_on: false } });
    world.answer(() => undefined);
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    await world.inOrg(sql`update metric_sources set is_on = true where id = ${id}`);
    await world.inOrg(sql`update products set state = 'archived' where id = ${product_id}`);
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked).toEqual([]);
    expect(await world.runs(id)).toEqual([]);
  });

  test('after an outage longer than the re-read window, days open at the last good run are re-read', async () => {
    const { app } = world;
    const { id, product_id } = await google('search_console');
    world.answer(searchConsole(numbers));
    await world.collect(kind, id);
    app.clock.advance(10 * day);
    const revised: SiteNumbers = {
      'web overall': {
        '2027-01-10': { total: [9, 120, 6] },
        '2027-01-11': { total: [6, 80, 7] },
      },
    };
    world.answer(searchConsole(revised, { open: '2027-01-21' }));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked[0]?.body).toMatchObject({ startDate: '2027-01-08', endDate: '2027-01-22' });
    const clicks = await world.values(product_id, 'search.clicks');
    expect(clicks.find((row) => row.day === '2027-01-10')).toMatchObject({
      value: '9',
      provisional: false,
    });
    expect(clicks.find((row) => row.day === '2027-01-11')).toMatchObject({
      value: '6',
      provisional: false,
    });
  });

  test('a name is found as a whole, in any writing', () => {
    expect(patternOf(['Shape Pad', 'shape_pad'])).toBe(
      '(^|[^[:alnum:]])(shape[^[:alnum:]]*pad)([^[:alnum:]]|$)',
    );
    expect(patternOf(['!!'])).toBeNull();
  });
});

describe('collect.search_console_inspection', () => {
  const kind = 'collect.search_console_inspection';
  // The quota is the site's, over all the products that have pages there.
  beforeEach(() => world.inOrg(sql`delete from site_pages where org_id = ${org_id}`));
  const inspected = (url: string, state = 'Submitted and indexed', verdict = 'PASS') => {
    const { inspectionResult } = indexed(url);
    const { indexStatusResult } = inspectionResult;
    return {
      inspectionResult: {
        ...inspectionResult,
        indexStatusResult: { ...indexStatusResult, coverageState: state, verdict },
      },
    };
  };
  const urls = () => world.asked.map(({ body }) => String(body.inspectionUrl));
  const pageOf = (product_id: string, url: string, values: object = {}) =>
    buildSitePage(world.app.build, { org_id, product_id, url, ...values });
  const old = new Date('2026-10-01T00:00:00Z');
  const checked = new Date('2027-01-08T12:00:00Z');
  const quiet = { created_at: old, index_checked_at: checked, index_state: 'Submitted and indexed' };

  test('new and changed pages and those with an open finding are read, in this order', async () => {
    const { app } = world;
    const { id, product_id } = await google('search_console_inspection', {
      values: { last_ok_at: new Date('2027-01-11T12:00:00Z') },
    });
    const finding = await pageOf(product_id, 'https://codonic.dev/finding', quiet);
    const audit = await buildAudit(app.build, { org_id, product_id });
    await buildAuditFinding(app.build, { org_id, product_id, audit_id: audit.id, page_id: finding.id });
    await pageOf(product_id, 'https://codonic.dev/quiet', quiet);
    await pageOf(product_id, 'https://codonic.dev/changed', {
      ...quiet,
      content_changed_at: new Date('2027-01-11T00:00:00Z'),
    });
    await pageOf(product_id, 'https://codonic.dev/waits', {
      ...quiet,
      created_at: new Date('2027-01-05T00:00:00Z'),
      index_state: 'Crawled - currently not indexed',
    });
    const fresh = await pageOf(product_id, 'https://docs.codonic.dev/new');
    await pageOf(product_id, 'https://codonic.dev/gone', { state: 'retired' });
    await pageOf(product_id, 'https://elsewhere.example/new');
    world.answer(({ body }) => {
      const url = String(body.inspectionUrl);
      return {
        json: url.endsWith('/waits')
          ? inspected(url, 'Discovered - currently not indexed', 'NEUTRAL')
          : inspected(url),
      };
    });
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(urls()).toEqual([
      'https://docs.codonic.dev/new',
      'https://codonic.dev/changed',
      'https://codonic.dev/waits',
      'https://codonic.dev/finding',
    ]);
    expect(await app.find('site_pages', fresh.id)).toMatchObject({
      index_state: 'Submitted and indexed',
      google_canonical_url: 'https://docs.codonic.dev/new',
      last_crawled_at: new Date('2027-01-10T04:12:55Z'),
      index_checked_at: app.clock.now(),
      state: 'new',
    });
    expect(await world.values(product_id, 'search.indexed')).toMatchObject([
      {
        day: '2027-01-12',
        value: '1',
        dimensions: { page: 'https://codonic.dev/changed' },
        source: 'search_console',
      },
      { value: '1', dimensions: { page: 'https://codonic.dev/finding' } },
      { value: '0', dimensions: { page: 'https://codonic.dev/waits' } },
      { value: '1', dimensions: { page: 'https://docs.codonic.dev/new' } },
    ]);
    // Again on the same day: each page was read today.
    world.answer(() => undefined);
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked).toEqual([]);
  });

  test('a site has 2,000 a day, and the rest goes on when the day ends in California', async () => {
    const { app } = world;
    const { id, product_id } = await google('search_console_inspection', {
      values: { next_run_at: new Date('2027-01-12T09:00:00Z') },
    });
    await world.inOrg(sql`
      insert into site_pages (org_id, product_id, url, index_state, index_checked_at, created_at)
      select ${org_id}, ${product_id}, 'https://codonic.dev/read/' || n, 'Submitted and indexed',
        '2027-01-12T08:30:00Z', '2026-10-01T00:00:00Z' from generate_series(1, 1998) n`);
    for (const n of [1, 2, 3]) {
      await pageOf(product_id, `https://codonic.dev/new/${n}`, {
        created_at: new Date(`2027-01-0${n}T00:00:00Z`),
      });
    }
    world.answer(({ body }) => ({ json: inspected(String(body.inspectionUrl)) }));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(urls()).toEqual(['https://codonic.dev/new/3', 'https://codonic.dev/new/2']);
    const goesOn = (await app.find('metric_sources', id))?.next_run_at as Date;
    expect(goesOn.getTime()).toBeLessThanOrEqual(new Date('2027-01-13T08:00:00Z').getTime());

    app.clock.set('2027-01-13T08:00:01Z');
    world.answer(({ body }) => ({ json: inspected(String(body.inspectionUrl)) }));
    await world.collect(kind, id);
    expect(urls()).toEqual(['https://codonic.dev/new/1']);
  });

  test('when Google stops halfway, what was read is kept and the run goes on', async () => {
    const { app } = world;
    const { id, product_id } = await google('search_console_inspection');
    for (const n of [1, 2]) {
      await pageOf(product_id, `https://codonic.dev/half/${n}`, {
        created_at: new Date(`2027-01-0${n}T00:00:00Z`),
      });
    }
    const spent = googleError(
      429,
      'RESOURCE_EXHAUSTED',
      'Quota exceeded for sitesDailyInspection',
      'quotaExceeded',
    );
    world.answer(({ body }) => {
      const url = String(body.inspectionUrl);
      return url.endsWith('/2') ? { json: inspected(url) } : spent;
    });
    const ends = await world.collect(kind, id);
    expect(ends).toMatchObject([{ outcome: 'done' }]);
    expect(await world.values(product_id, 'search.indexed')).toHaveLength(1);
    const next = (await app.find('metric_sources', id))?.next_run_at as Date;
    expect(next.getTime()).toBeLessThanOrEqual(new Date('2027-01-13T08:00:00Z').getTime());

    // With nothing read at all the run waits, and no try is used up.
    world.answer(() => spent);
    expect(await world.collect(kind, id)).toMatchObject([
      { outcome: 'waits', next: new Date('2027-01-13T08:00:00Z') },
    ]);
    expect((await world.runs(id)).at(-1)).toMatchObject({ state: 'queued' });
  });

  test('an address that Google refuses by itself does not hold up the others', async () => {
    const { app } = world;
    const { id, product_id } = await google('search_console_inspection');
    const bad = await pageOf(product_id, 'https://codonic.dev/bad', { created_at: checked });
    await pageOf(product_id, 'https://codonic.dev/good', { created_at: old });
    world.answer(({ body }) => {
      const url = String(body.inspectionUrl);
      return url.endsWith('/bad')
        ? googleError(400, 'INVALID_ARGUMENT', 'Request contains an invalid argument', 'badRequest')
        : { json: inspected(url) };
    });
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(await app.find('site_pages', bad.id)).toMatchObject({ index_state: null, index_checked_at: null });
    expect(await world.values(product_id, 'search.indexed')).toMatchObject([
      { dimensions: { page: 'https://codonic.dev/good' } },
    ]);
  });
});

describe('collect.search_console_inspection, an address that is refused', () => {
  const kind = 'collect.search_console_inspection';
  beforeEach(() => world.inOrg(sql`delete from site_pages where org_id = ${org_id}`));
  const urls = () => world.asked.map(({ body }) => String(body.inspectionUrl));
  const refusal = googleError(400, 'INVALID_ARGUMENT', 'Request contains an invalid argument', 'badRequest');

  test('a changed page that Google refused has no reading of today, stays due, and goes last', async () => {
    const { app } = world;
    const { id, product_id } = await google('search_console_inspection', {
      values: { last_ok_at: new Date('2027-01-11T12:00:00Z') },
    });
    const checked = new Date('2027-01-08T12:00:00Z');
    const changed = await buildSitePage(app.build, {
      org_id,
      product_id,
      url: 'https://codonic.dev/changed',
      index_state: 'Submitted and indexed',
      index_checked_at: checked,
      created_at: new Date('2026-10-01T00:00:00Z'),
      content_changed_at: new Date('2027-01-11T00:00:00Z'),
    });
    world.answer(() => refusal);
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.values(product_id, 'search.indexed')).toEqual([]);
    expect(await app.find('site_pages', changed.id)).toMatchObject({ index_checked_at: checked });
    // Once a day is enough.
    world.answer(() => undefined);
    await world.collect(kind, id);
    expect(world.asked).toEqual([]);

    app.clock.set('2027-01-13T09:00:00Z');
    await buildSitePage(app.build, { org_id, product_id, url: 'https://codonic.dev/zz-new' });
    world.answer(({ body }) => ({ json: indexed(String(body.inspectionUrl)) }));
    await world.collect(kind, id);
    expect(urls()).toEqual(['https://codonic.dev/zz-new', 'https://codonic.dev/changed']);
    expect(await world.values(product_id, 'search.indexed')).toMatchObject([
      { day: '2027-01-13', dimensions: { page: 'https://codonic.dev/changed' } },
      { day: '2027-01-13' },
    ]);
    expect((await app.find('metric_sources', id))?.settings).toMatchObject({ refused: [] });
  });

  test('a refusal has cost one of the 2,000 of the day', async () => {
    const { id, product_id } = await google('search_console_inspection', {
      values: { settings: json({ refused: [{ url: 'https://codonic.dev/bad', day: '2027-01-12' }] }) },
    });
    await world.inOrg(sql`
      insert into site_pages (org_id, product_id, url, index_state, index_checked_at, created_at)
      select ${org_id}, ${product_id}, 'https://codonic.dev/read/' || n, 'Submitted and indexed',
        '2027-01-12T08:30:00Z', '2026-10-01T00:00:00Z' from generate_series(1, 1999) n`);
    await buildSitePage(world.app.build, { org_id, product_id, url: 'https://codonic.dev/new' });
    world.answer(() => undefined);
    await world.collect(kind, id);
    expect(world.asked).toEqual([]);
  });
});

describe('collect.search_console, another property', () => {
  const kind = 'collect.search_console';
  const former: SiteNumbers = {
    'web overall': {
      '2026-11-01': { total: [9, 90, 5], branded: [1, 8] },
      '2026-12-20': {
        total: [2, 100, 9],
        branded: [1, 1],
        rows: { query: [[['of the former'], 2, 100, 9]] },
      },
      '2026-12-22': { total: [3, 100, 9], rows: { query: [[['of the former'], 3, 100, 9]] } },
    },
  };
  const next: SiteNumbers = {
    'web overall': {
      '2026-12-20': { total: [400, 4_000, 3], rows: { query: [[['of the new one'], 400, 4_000, 3]] } },
      '2027-01-10': { total: [500, 5_000, 3] },
    },
  };

  test('its whole history is read, the former numbers among it are taken back, and a mark is set', async () => {
    const { app } = world;
    const { id, product_id, connection_id } = await google('search_console');
    world.answer(searchConsole(former));
    await world.collect(kind, id);

    app.clock.set('2027-01-12T10:00:00Z');
    const other = 'sc-domain:other.example';
    await world.inOrg(sql`update connections set selected_resources = array[${other}],
      granted_resources = ${json([{ ref: other, name: other, kind: 'site' }])} where id = ${connection_id}`);
    await app.as.admin.ok('metric.source_set', { metric_source_id: id, target: other });
    const whole = searchConsole(next, { hasSplit: false });
    // The first run of it breaks off. The next one is still the first.
    world.answer((asked) =>
      asked.body.startDate === '2026-12-20' ? { json: { rows: [{ keys: 7 }] } } : whole(asked),
    );
    await world.collect(kind, id);
    await world.reset();
    app.clock.set('2027-01-12T11:00:00Z');
    world.answer(whole);
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked[0]?.body).toMatchObject({ startDate: '2025-09-12', endDate: '2027-01-12' });

    expect(await world.values(product_id, 'search.clicks')).toMatchObject([
      { day: '2026-11-01', value: '9' },
      { day: '2026-12-20', value: '400' },
      { day: '2026-12-22', value: null, withheld: true },
      { day: '2027-01-10', value: '500' },
    ]);
    const queries = await rowsOf(product_id, '2026-12-20');
    expect(queries.map(({ query }) => query)).toEqual([null, 'of the new one']);
    expect(await rowsOf(product_id, '2026-12-22')).toEqual([]);
    expect(await rowsOf(product_id, '2026-11-01')).toHaveLength(1);
    expect(
      await world.inOrg(sql`select kind, subject, starts_on::text from annotations
        where product_id = ${product_id} and subject = 'search_console'`),
    ).toEqual([{ kind: 'source_break', subject: 'search_console', starts_on: '2026-12-20' }]);
    // The former property had a split of Google's. This one is split by the names.
    expect((await app.find('metric_sources', id))?.settings).toMatchObject({ branded_by: 'names' });

    world.answer(whole);
    await world.collect(kind, id);
    expect(world.asked[0]?.body).toMatchObject({ startDate: '2027-01-08' });
  });
});

describe('collect.search_console_sitemaps', () => {
  const kind = 'collect.search_console_sitemaps';

  test('the last reading, the errors and the addresses of each sitemap, those with errors first', async () => {
    const { app } = world;
    const { id } = await google('search_console_sitemaps', { values: { settings: json({ mine: 1 }) } });
    const index = 'https://codonic.dev/sitemap.xml';
    const [a, b] = ['https://codonic.dev/a.xml', 'https://codonic.dev/b.xml'];
    world.answer(({ url }) => ({
      json: {
        sitemap: url.searchParams.has('sitemapIndex')
          ? [
              sitemapEntry(a),
              sitemapEntry(b, {
                errors: '3',
                warnings: '1',
                contents: [
                  { type: 'web', submitted: '8' },
                  { type: 'image', submitted: '90' },
                ],
              }),
            ]
          : [sitemapEntry(index, { isSitemapsIndex: true, contents: [] })],
      },
    }));
    for (const _ of ['once', 'again']) {
      expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
      expect((await app.find('metric_sources', id))?.settings).toMatchObject({
        mine: 1,
        sitemaps: {
          count: 3,
          errors: 3,
          warnings: 1,
          addresses: 50,
          items: [
            { url: b, errors: 3, warnings: 1, addresses: 8, index_url: index },
            { url: a, errors: 0, addresses: 42, last_downloaded_at: '2027-01-11T02:30:12.512Z' },
            { url: index, is_index: true, addresses: null },
          ],
        },
      });
    }
    expect((await world.runs(id)).at(-1)).toMatchObject({ state: 'ok', raw_file_key: expect.any(String) });
  });

  test('a site with none, and a provider that is down', async () => {
    const { app } = world;
    const { id } = await google('search_console_sitemaps');
    world.answer(() => ({ json: {} }));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect((await app.find('metric_sources', id))?.settings).toMatchObject({
      sitemaps: { count: 0, items: [] },
    });
    app.clock.set(new Date(app.clock.now().getTime() + day));
    world.answer(() => googleError(401, 'UNAUTHENTICATED', 'Invalid Credentials', 'authError'));
    const ends = await world.collect(kind, id);
    expect(ends).toHaveLength(1);
    expect(ends[0]?.outcome).not.toBe('done');
  });
});
