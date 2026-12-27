/** The hits of crawlers and fetchers in the logs of a CDN. Chapter 10 section 4.4, chapter 15 section 7.2. */
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { cdn, type Hit, zone } from './report_numbers/cdn.ts';
import { createWorld, day, hour, org_id, type World } from './report_numbers/world.ts';

const kind = 'collect.site_logs';
const metric = 'site.ai_fetches';
let world: World;

beforeAll(async () => {
  world = await createWorld();
});
beforeEach(async () => {
  await world.reset();
});
afterAll(async () => {
  await world.close();
});

const make = () =>
  world.source({
    source: 'site_logs',
    target: zone,
    resource: 'shop.example',
    provider: 'cdn_logs',
    credential: { api_token: 'made-up-cloudflare-token-7f2a' },
    connection: { can_write: false },
    values: { expires_after_days: 31 },
  });
const person = '100.64.0.1';
const hits: Hit[] = [
  { at: '2027-01-11T08:00:00Z', who: 'ChatGPT-User', ip: '192.0.2.33', count: 3 },
  { at: '2027-01-11T09:00:00Z', who: 'ChatGPT-User', ip: person, count: 70 },
  { at: '2027-01-11T10:00:00Z', who: 'ClaudeBot', ip: '198.51.100.7', count: 5 },
  { at: '2027-01-12T07:00:00Z', who: 'Googlebot', ip: '192.0.2.97', count: 4 },
];

it('counts the hits of verified agents alone, and keeps the address of nobody', async () => {
  const { id, product_id } = await make();
  world.answer(cdn(hits));
  expect(await world.asPerson(kind, id)).toMatchObject([{ outcome: 'done' }]);
  expect(await world.on(product_id, metric, '2027-01-11')).toEqual({
    total: 8,
    'kind=user_fetch': 3,
    'kind=training': 5,
    'engine=openai': 3,
    'engine=anthropic': 5,
    'agent=ChatGPT-User': 3,
    'agent=ClaudeBot': 5,
  });
  // A day that was read and has no hit is zero. The logs are asked for as far as they go.
  expect(await world.on(product_id, metric, '2027-01-05')).toEqual({ total: 0 });
  const totals = (await world.values(product_id, metric)).filter(({ by }) => by === '');
  expect(totals).toHaveLength(31);
  expect(totals.at(-1)).toMatchObject({ day: '2027-01-12', value: 4, provisional: true });
  expect(totals.at(-2)).toMatchObject({ provisional: false });

  const [run] = await world.runs(id);
  expect(run).toMatchObject({ state: 'ok', covered_to: '2027-01-12' });
  const raw = await world.raw(String(run?.raw_file_key));
  expect(raw).not.toHaveLength(0);
  const kept = JSON.stringify([await world.values(product_id, metric), await world.settings(id)]);
  const everything = kept + world.everyFile();
  expect(everything).toContain('ChatGPT-User');
  for (const { ip } of hits) expect(everything).not.toContain(ip);

  const { items } = await world.app.as.viewer.ok('metric.query', { metrics: [metric], product_id });
  // The time that people are shown ends with the last day that is over.
  expect(items[0]).toMatchObject({ value: 8 });
});

it('reads yesterday again, and what is over is final', async () => {
  const { id, product_id } = await make();
  world.answer(cdn(hits));
  await world.collect(kind, id);
  const before = await world.count('metric_snapshots', product_id);
  await world.collect(kind, id);
  expect(await world.count('metric_snapshots', product_id)).toBe(before);

  await world.app.clock.advance(day);
  world.answer(cdn([...hits, { at: '2027-01-12T20:00:00Z', who: 'Googlebot', ip: '192.0.2.97', count: 6 }]));
  await world.collect(kind, id);
  const asked = world.asked.flatMap(({ body }) => {
    const { filter } = (body.variables ?? {}) as { filter?: { datetime_geq: string } };
    return filter === undefined ? [] : [filter.datetime_geq.slice(0, 10)];
  });
  expect([...new Set(asked)].sort()).toEqual(['2027-01-12', '2027-01-13']);
  const totals = (await world.values(product_id, metric)).filter(({ by }) => by === '').slice(-2);
  expect(totals).toMatchObject([
    { day: '2027-01-12', value: 10, provisional: false },
    { day: '2027-01-13', value: 0, provisional: true },
  ]);
});

it('leaves out the day of which the CDN gave a part, and no other', async () => {
  const { id, product_id } = await make();
  // More than a page in one minute.
  const flood = [1, 2, 3, 4].map(
    (second): Hit => ({ at: `2027-01-10T08:00:0${second}Z`, who: 'ClaudeBot', ip: '198.51.100.7', count: 1 }),
  );
  world.answer(cdn([...hits, ...flood], 2));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
  expect(await world.on(product_id, metric, '2027-01-10')).toEqual({});
  expect(await world.on(product_id, metric, '2027-01-11')).toMatchObject({ total: 8 });
  expect(await world.on(product_id, metric, '2027-01-09')).toEqual({ total: 0 });
});

it('counts the hosts of the product, where a zone holds the sites of several', async () => {
  const { id, product_id } = await make();
  await world.inOrg(
    sql`insert into product_sources (org_id, product_id, kind, url)
      values (${org_id}, ${product_id}, 'site', 'https://docs.shop.example/')`,
  );
  const at = '2027-01-11T08:00:00Z';
  world.answer(
    cdn([
      { at, who: 'ClaudeBot', ip: '198.51.100.7', count: 5, host: 'docs.shop.example' },
      { at, who: 'ClaudeBot', ip: '198.51.100.7', count: 50, host: 'other.shop.example' },
    ]),
  );
  await world.collect(kind, id);
  expect(await world.on(product_id, metric, '2027-01-11')).toMatchObject({ total: 5 });
});

it('ends a connection that is refused, waits for a limit, and tries a fault again', async () => {
  const { id, connection_id, product_id } = await make();
  world.answer(() => ({ status: 429, headers: { 'retry-after': '3600' }, json: {} }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'waits' }]);
  await world.app.clock.advance(2 * hour);
  await world.clear();
  world.answer(() => ({ status: 503, json: {} }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'tried_again' }]);
  await world.clear();
  world.answer(() => ({
    status: 401,
    json: { data: null, errors: [{ message: 'Authentication error', extensions: { code: 'authn' } }] },
  }));
  await world.isRefused(kind, id, connection_id);
  expect(await world.count('metric_snapshots', product_id)).toBe(0);
});
