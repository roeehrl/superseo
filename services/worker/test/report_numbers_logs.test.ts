/** The hits of crawlers and fetchers in the logs of a CDN. Chapter 10 section 4.4, chapter 15 section 7.2. */
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { cdn, type Hit, zone } from './report_numbers/cdn.ts';
import { createWorld, day, hour, type World } from './report_numbers/world.ts';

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
  await world.site(product_id, 'https://docs.shop.example/');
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

it('counts no hit of a zone as its own when the site of the product is elsewhere, or another product has the zone', async () => {
  const { id, product_id } = await make();
  const at = '2027-01-11T08:00:00Z';
  const others: Hit[] = [
    { at, who: 'ChatGPT-User', ip: '192.0.2.33', count: 50, host: 'other.shop.example' },
  ];
  await world.site(product_id, 'https://elsewhere.example/');
  world.answer(cdn(others));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
  expect(await world.runs(id)).toMatchObject([
    {
      state: 'failed',
      error: expect.stringContaining('No site of this product is in the zone shop.example'),
    },
  ]);
  expect(await world.count('metric_snapshots', product_id)).toBe(0);
  expect(world.asked).toEqual([]);

  // A product with no site at all, in a zone where another one reads and has its site.
  const second = await make();
  expect(await world.collect(kind, second.id)).toMatchObject([{ outcome: 'failed' }]);
  // The address is added, and the next run reads what is its own.
  await world.site(product_id, 'https://shop.example/start');
  world.answer(
    cdn([...others, { at, who: 'ClaudeBot', ip: '198.51.100.7', count: 5, host: 'www.shop.example' }]),
  );
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
  expect(await world.on(product_id, metric, '2027-01-11')).toMatchObject({ total: 5 });
});

it('counts no refused request as a fetch, and says that a crawler is shut out', async () => {
  const { id, product_id } = await make();
  const asks = (who: Hit['who'], ip: string, count: number, status: number): Hit => ({
    at: '2027-01-11T08:00:00Z',
    who,
    ip,
    count,
    status,
  });
  world.answer(
    cdn([
      asks('ChatGPT-User', '192.0.2.33', 50, 403),
      asks('Googlebot', '192.0.2.97', 6, 200),
      asks('Googlebot', '192.0.2.98', 2, 429),
      asks('ClaudeBot', '198.51.100.7', 9, 403),
    ]),
  );
  await world.collect(kind, id);
  expect(await world.on(product_id, metric, '2027-01-11')).toEqual({
    total: 6,
    'kind=search_index': 6,
    'engine=google': 6,
    'agent=Googlebot': 6,
  });
  expect(await world.settings(id)).toMatchObject({
    stopped: {
      to: '2027-01-12',
      agents: [
        { agent: 'ChatGPT-User', requests: 50, stopped: 50 },
        { agent: 'ClaudeBot', requests: 9, stopped: 9 },
        { agent: 'Googlebot', requests: 8, stopped: 2 },
      ],
    },
  });
  // Training is the owner's choice, and a limit now and then is no shut door.
  const [finding] = await world.findings(product_id);
  expect(finding).toMatchObject({
    check: 'crawlers_stopped',
    result: 'fail',
    state: 'open',
    address: 'https://shop.example/',
    what: expect.stringContaining('every request of ChatGPT-User (50) with'),
  });

  await world.app.clock.advance(day);
  const later = '2027-01-12T20:00:00Z';
  // Too few to say that the door is open again, or that it is shut.
  world.answer(cdn([{ at: later, who: 'ChatGPT-User', ip: '192.0.2.33', count: 2, status: 403 }]));
  await world.collect(kind, id);
  expect((await world.findings(product_id))[0]).toMatchObject({ result: 'fail', state: 'open' });
  await world.app.clock.advance(day);
  const open = '2027-01-13T20:00:00Z';
  world.answer(cdn([{ at: open, who: 'ChatGPT-User', ip: '192.0.2.33', count: 2 }]));
  await world.collect(kind, id);
  expect((await world.findings(product_id))[0]).toMatchObject({ result: 'pass', state: 'fixed' });
});

it('takes back the part of a day that never came whole, and marks the day as a gap', async () => {
  const { id, product_id } = await make();
  const morning: Hit = { at: '2027-01-12T08:00:00Z', who: 'Googlebot', ip: '192.0.2.97', count: 4 };
  world.answer(cdn([morning]));
  await world.collect(kind, id);
  expect(await world.on(product_id, metric, '2027-01-12')).toMatchObject({ total: 4 });

  await world.app.clock.advance(day);
  const flood = [1, 2, 3, 4].map(
    (second): Hit => ({ at: `2027-01-12T20:00:0${second}Z`, who: 'ClaudeBot', ip: '198.51.100.7', count: 1 }),
  );
  world.answer(cdn([morning, ...flood], 2));
  await world.collect(kind, id);
  await world.app.clock.advance(day);
  await world.collect(kind, id);
  const rows = (await world.values(product_id, metric)).filter((row) => row.day === '2027-01-12');
  expect(rows.length).toBeGreaterThan(1);
  for (const row of rows) expect(row).toMatchObject({ value: 'withheld', provisional: false });
  expect(await world.gaps(product_id)).toEqual([
    { subject: metric, starts_on: '2027-01-12', ends_on: '2027-01-12' },
  ]);
});
