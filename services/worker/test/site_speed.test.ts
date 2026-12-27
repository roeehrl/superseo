/** `collect.crux` and `collect.pagespeed`: chapter 09 sections 4 and 5.1, chapter 15 section 7.2. */
import { readRaw } from '@superseo/connectors';
import { buildSearchRow, buildSitePage } from '@superseo/testing/builders/search_answers';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { type Answers, createWorld, day, googleKey, minute, org_id, type World } from './site/world.ts';

let world: World;
beforeAll(async () => {
  world = await createWorld();
  await world.googleApp();
}, 60_000);
beforeEach(() => world.reset());
afterAll(() => world?.close());

const runsOf = (id: string) =>
  world.inOrg(
    sql<{ state: string; error: string | null; rows_read: number; raw_file_key: string | null }>`
      select state, error, rows_read::integer, raw_file_key from collector_runs
      where metric_source_id = ${id} order by created_at`,
  );
const page = (product_id: string, url: string, values: object = {}) =>
  buildSitePage(world.app.build, { org_id, product_id, url, ...values });

const dateOf = (date: string) => {
  const [year, month, of] = date.split('-').map(Number);
  return { year, month, day: of };
};
const period = (last: string) => ({
  firstDate: dateOf(new Date(Date.parse(last) - 27 * day).toISOString().slice(0, 10)),
  lastDate: dateOf(last),
});
const names = {
  lcp: 'largest_contentful_paint',
  inp: 'interaction_to_next_paint',
  cls: 'cumulative_layout_shift',
} as const;
type Vitals = Partial<Record<keyof typeof names, unknown>>;
const record = (last: string, vitals: Vitals) => ({
  record: {
    metrics: Object.fromEntries(
      Object.entries(vitals).map(([name, p75]) => [
        names[name as keyof typeof names],
        { histogram: [{ density: 0.8 }, { density: 0.1 }, { density: 0.1 }], percentiles: { p75 } },
      ]),
    ),
    collectionPeriod: period(last),
  },
});
const history = (lasts: readonly string[], vitals: Partial<Record<keyof typeof names, unknown[]>>) => ({
  record: {
    metrics: Object.fromEntries(
      Object.entries(vitals).map(([name, p75s]) => [
        names[name as keyof typeof names],
        {
          histogramTimeseries: [0, 1, 2].map(() => ({ densities: p75s.map(() => 0.3) })),
          percentilesTimeseries: { p75s },
        },
      ]),
    ),
    collectionPeriods: lasts.map(period),
  },
});
const noData = {
  status: 404,
  json: { error: { code: 404, message: 'chrome ux report data not found', status: 'NOT_FOUND' } },
};
const refusal = (code: number, status: string, message: string) => ({
  status: code,
  json: { error: { code, message, status, errors: [{ message, domain: 'global', reason: status }] } },
});

describe('collect.crux', () => {
  const kind = 'collect.crux';
  const crux = (product_id: string, target: string, values: object = {}) =>
    world.source(product_id, 'crux', 'crux', target, values);
  const run = (id: string) => world.drive(world.run(kind, { org_id, metric_source_id: id }));

  test('from the request of a person to the values: the site and its pages, on both devices, with their history', async () => {
    const site = await world.site();
    const guide = site.at('/guides/one');
    await page(site.product_id, guide);
    await page(site.product_id, 'https://not-this-site.example/');
    await page(site.product_id, site.at('/old'), { state: 'retired' });
    const { id } = await crux(site.product_id, `${site.origin}/`);
    world.answer(({ url, body }) => {
      if (body.formFactor === 'DESKTOP' || body.url !== undefined) return noData;
      return url.pathname.endsWith(':queryHistoryRecord')
        ? {
            json: history(['2027-01-03', '2027-01-10'], {
              lcp: [2600, 2100],
              inp: [null, 180],
              cls: ['NaN', '0.05'],
            }),
          }
        : { json: record('2027-01-10', { lcp: 2000, cls: '0.04' }) };
    });
    await world.app.as.admin.ok('metric.collect', { metric_source_id: id });
    expect(world.app.fakes.jobs.of(kind).at(-1)?.payload).toMatchObject({ metric_source_id: id });
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);

    const phone = { site: site.origin, device: 'phone' };
    const values = await world.values(site.product_id, 'site.speed_field');
    const at = (dimensions: object) =>
      values.filter((one) =>
        Object.entries(dimensions).every(([key, value]) => one.dimensions[key] === value),
      );
    expect(at({ ...phone, measure: 'lcp' })).toMatchObject([
      { day: '2027-01-03', value: '2600', source: 'crux' },
      { day: '2027-01-10', value: '2000' },
    ]);
    // A period without a value is left out, and the reading of now says that Google withholds it.
    expect(at({ ...phone, measure: 'inp' })).toMatchObject([
      { day: '2027-01-10', value: null, withheld: true },
    ]);
    expect(at({ ...phone, measure: 'cls' })).toMatchObject([{ day: '2027-01-10', value: '0.04' }]);
    // Too few visitors: withheld, and no zero.
    for (const of of [
      { site: site.origin, device: 'desktop' },
      { page: guide, device: 'phone' },
    ]) {
      const missing = at(of);
      expect(missing.map(({ dimensions }) => dimensions.measure).sort()).toEqual(['cls', 'inp', 'lcp']);
      for (const one of missing)
        expect(one).toMatchObject({ day: '2027-01-12', value: null, withheld: true });
    }
    const asked = new Set(world.asked.map(({ body }) => body.origin ?? body.url));
    expect(asked).toEqual(new Set([site.origin, guide]));

    const [made] = await runsOf(id);
    expect(made).toMatchObject({ state: 'ok', error: null });
    const raw = await readRaw(world.app.main.api.ports.files, String(made?.raw_file_key));
    expect(raw).toHaveLength(world.asked.length);
    expect(JSON.stringify(raw)).not.toContain(googleKey);

    // A second run says nothing new, and does not ask for the history again.
    world.asked.length = 0;
    await run(id);
    expect(world.asked.every(({ url }) => url.pathname.endsWith(':queryRecord'))).toBe(true);
    expect(await world.values(site.product_id, 'site.speed_field')).toEqual(values);
    const [count] = await world.inOrg(
      sql<{ n: number }>`select count(*)::integer as n from metric_snapshots
        where product_id = ${site.product_id}`,
    );
    expect(count?.n).toBe(values.length);
  });

  test('a run that comes late reads the history again, and so does a page that is new', async () => {
    const site = await world.site();
    const { id } = await crux(site.product_id, site.origin, {
      state: 'ok',
      last_ok_at: new Date('2026-12-20T00:00:00Z'),
    });
    world.answer(() => noData);
    await run(id);
    const histories = () =>
      world.asked.filter(({ url }) => url.pathname.endsWith(':queryHistoryRecord')).map(({ body }) => body);
    expect(histories()).toHaveLength(2);
    expect(histories()[0]).toMatchObject({ origin: site.origin, collectionPeriodCount: 40 });
    await page(site.product_id, site.at('/new'));
    world.asked.length = 0;
    await run(id);
    expect(histories().map(({ url }) => url)).toEqual([site.at('/new'), site.at('/new')]);
  });

  test('the home page and one page of each template go first, then the pages with the most clicks', async () => {
    const site = await world.site();
    const urls = ['/blog/a', '/blog/b', '/blog/c'].map(site.at);
    for (const url of urls) await page(site.product_id, url, { kind: 'guide' });
    await page(site.product_id, site.at('/'), { kind: 'home' });
    await buildSearchRow(world.app.build, {
      org_id,
      product_id: site.product_id,
      page: urls[2] ?? '',
      query: null,
      clicks: 9,
    });
    // With no target it is every site of the product.
    const { id } = await crux(site.product_id, '');
    world.answer(() => noData);
    await run(id);
    const order = [...new Set(world.asked.map(({ body }) => body.origin ?? body.url))];
    expect(order).toEqual([site.origin, site.at('/'), urls[0], urls[2], urls[1]]);
  });

  test('the minute of the quota is waited for inside the run', async () => {
    const site = await world.site();
    const { id } = await crux(site.product_id, site.origin);
    let calls = 0;
    world.answer(() => {
      calls += 1;
      return calls === 1
        ? { ...refusal(429, 'RESOURCE_EXHAUSTED', 'Quota exceeded'), headers: { 'retry-after': '40' } }
        : noData;
    });
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    expect(await runsOf(id)).toMatchObject([{ state: 'ok' }]);
  });

  test('a refused key ends the tries, and an answer of another form keeps its raw file', async () => {
    const site = await world.site();
    const { id } = await crux(site.product_id, site.origin);
    world.answer(() => ({ json: { record: { odd: true } } }));
    expect(await run(id)).toMatchObject([{ outcome: 'tried_again' }]);
    const [odd] = await runsOf(id);
    expect(odd).toMatchObject({ state: 'failed', error: expect.stringContaining('not as expected') });
    expect(odd?.raw_file_key).not.toBeNull();
    await world.reset();
    world.answer(() => refusal(403, 'PERMISSION_DENIED', 'The key is not valid for this API'));
    expect(await run(id)).toMatchObject([{ outcome: 'failed' }]);
    expect((await runsOf(id)).at(-1)).toMatchObject({ state: 'failed' });
    expect(await world.values(site.product_id, 'site.speed_field')).toEqual([]);
  });

  test('a product with no site says so', async () => {
    const site = await world.site();
    await world.app.as.admin.ok('source.remove', { source_id: site.source_id });
    const { id } = await crux(site.product_id, '');
    expect(await run(id)).toMatchObject([{ outcome: 'failed' }]);
    expect(await runsOf(id)).toMatchObject([{ error: 'The product has no site to measure' }]);
  });
});

describe('collect.pagespeed', () => {
  const kind = 'collect.pagespeed';
  const lab = (product_id: string, target: string) =>
    world.source(product_id, 'pagespeed', 'pagespeed_insights', target);
  const run = (id: string) => world.drive(world.run(kind, { org_id, metric_source_id: id }));
  const audit = (numericValue?: number) => (numericValue === undefined ? {} : { numericValue });
  const measured = (url: string, lcp?: number, more: object = {}) => ({
    json: {
      lighthouseResult: {
        requestedUrl: url,
        fetchTime: '2027-01-12T09:00:05.000Z',
        lighthouseVersion: '13.0.0',
        categories: { performance: { score: 0.87 } },
        audits: {
          'largest-contentful-paint': audit(lcp),
          'cumulative-layout-shift': audit(0.0425),
          'total-blocking-time': audit(130.5),
          'first-contentful-paint': audit(1100.2),
          'speed-index': audit(2049.6),
        },
        ...more,
      },
    },
  });
  const urlOf = (asked: Parameters<Answers>[0]) => asked.url.searchParams.get('url') ?? '';

  test('one page of each template, on a phone, and the same page the next time', async () => {
    const site = await world.site();
    const post = site.at('/blog/a');
    await page(site.product_id, post, { kind: 'guide' });
    await page(site.product_id, site.at('/blog/b'), { kind: 'guide' });
    await page(site.product_id, site.at('/'), { kind: 'home' });
    const { id } = await lab(site.product_id, site.origin);
    world.answer((asked) => measured(urlOf(asked), urlOf(asked) === post ? 2310.4 : undefined));
    await world.app.as.admin.ok('metric.collect', { metric_source_id: id });
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked.map(urlOf).sort()).toEqual([site.at('/'), post]);
    expect(world.asked[0]?.url.searchParams.get('strategy')).toBe('mobile');
    const values = await world.values(site.product_id, 'site.speed_lab');
    const of = (url: string) =>
      Object.fromEntries(
        values.filter((one) => one.dimensions.page === url).map((one) => [one.dimensions.measure, one.value]),
      );
    expect(of(post)).toEqual({
      lcp: '2310',
      cls: '0.043',
      tbt: '131',
      fcp: '1100',
      speed_index: '2050',
      score: '0.87',
    });
    // What Lighthouse could not take is missing.
    expect(of(site.at('/'))).not.toHaveProperty('lcp');
    expect(values[0]).toMatchObject({
      day: '2027-01-12',
      source: 'pagespeed',
      dimensions: { device: 'phone', template: expect.any(String) },
    });
    world.asked.length = 0;
    await run(id);
    expect(world.asked.map(urlOf).sort()).toEqual([site.at('/'), post]);
    expect(await world.values(site.product_id, 'site.speed_lab')).toEqual(values);
  });

  test('before the first crawl the home page is measured', async () => {
    const site = await world.site();
    const { id } = await lab(site.product_id, '');
    world.answer((asked) => measured(urlOf(asked), 900));
    await run(id);
    expect(world.asked.map(urlOf)).toEqual([site.at('/')]);
  });

  test('a page that cannot be measured keeps no other from it, and alone it fails the run', async () => {
    const site = await world.site();
    const broken = site.at('/tools/calc');
    await page(site.product_id, broken, { kind: 'tool' });
    const { id } = await lab(site.product_id, site.origin);
    const fault = (url: string) =>
      measured(url, undefined, { runtimeError: { code: 'NO_FCP', message: 'The page did not paint' } });
    world.answer((asked) => fault(urlOf(asked)));
    expect(await run(id)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await runsOf(id)).toMatchObject([
      { state: 'failed', error: expect.stringContaining('The page did not paint') },
    ]);
    await world.reset();
    await page(site.product_id, site.at('/'), { kind: 'home' });
    world.answer((asked) => (urlOf(asked) === broken ? fault(broken) : measured(urlOf(asked), 900)));
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    const values = await world.values(site.product_id, 'site.speed_lab');
    expect(new Set(values.map(({ dimensions }) => dimensions.page))).toEqual(new Set([site.at('/')]));
  });

  test('a limit that Google names is waited for without using up a try', async () => {
    const site = await world.site();
    const { id } = await lab(site.product_id, site.origin);
    world.answer(() => ({
      ...refusal(429, 'RESOURCE_EXHAUSTED', 'Quota exceeded'),
      headers: { 'retry-after': '1800' },
    }));
    const [end] = await run(id);
    expect(end).toMatchObject({ outcome: 'waits' });
    expect(end?.next?.getTime()).toBeGreaterThan(world.app.clock.now().getTime() + 25 * minute);
    expect(await runsOf(id)).toMatchObject([{ state: 'queued' }]);
  });
});
