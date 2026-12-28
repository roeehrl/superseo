/** The metrics and the standing of an extension. Chapter 11 section 4.3, chapter 15 sections 4.2 and 7.4. */
import { buildLink } from '@superseo/testing/builders/draft';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { chrome, extension, googleError } from './report_numbers/google.ts';
import { createWorld, day, org_id, type World } from './report_numbers/world.ts';

const kind = 'collect.chrome_web_store';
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

/** An extension is connected once. Each test has one of its own publisher. */
let made = 0;
const make = () => {
  made += 1;
  const publisher = `a1b2c3d4-e5f6-7890-abcd-ef123456789${made}`;
  return world.source({
    source: 'chrome_web_store',
    target: extension,
    provider: 'chrome_web_store',
    credential: { access_token: 'marker-access-1', refresh_token: 'marker-refresh-1' },
    connection: { host: `${publisher}/${extension}`, external_id: extension, can_write: false },
    values: { expires_after_days: 60 },
  });
};

const rows = {
  total: [
    ['2027-01-05', 'installs', 5],
    ['2027-01-05', 'page-views', 100],
    ['2027-01-05', 'uninstalls', 0],
    ['2027-01-05', 'users-7d', 40],
    ['2027-01-10', 'installs', 7],
    ['2027-01-10', 'users-7d', 44],
  ],
  'install-source': [['2027-01-10', 'installs', 7, 'direct']],
  'utm-source': [
    ['2027-01-10', 'installs', 4, 'reddit'],
    ['2027-01-10', 'installs', 3, ''],
  ],
} as const;

it('reads two months, each split by itself, and shows the last weekly users', async () => {
  const { id, product_id } = await make();
  world.answer(chrome({ rows, undivided: ['utm-campaign'] }));
  expect(await world.asPerson(kind, id)).toMatchObject([{ outcome: 'done' }]);
  expect(await world.on(product_id, 'cws.installs', '2027-01-10')).toEqual({
    total: 7,
    'install_source=direct': 7,
    'utm_source=reddit': 4,
  });
  expect(await world.on(product_id, 'cws.uninstalls', '2027-01-05')).toEqual({ total: 0 });
  const installs = (await world.values(product_id, 'cws.installs')).filter(({ by }) => by === '');
  expect(installs).toMatchObject([
    { day: '2027-01-05', provisional: false, time_zone: 'America/Los_Angeles' },
    { day: '2027-01-10', provisional: true },
  ]);
  const first = world.asked[0]?.url.searchParams;
  expect([first?.get('timeSpec.firstDate.month'), first?.get('timeSpec.firstDate.day')]).toEqual([
    '11',
    '14',
  ]);
  const { items } = await world.app.as.viewer.ok('metric.query', {
    metrics: ['cws.installs', 'cws.users'],
    product_id,
  });
  expect(items).toMatchObject([
    { metric: 'cws.installs', value: 12 },
    { metric: 'cws.users', value: 44 },
  ]);
  expect(await world.findings(product_id)).toMatchObject([{ check: 'store_standing', result: 'pass' }]);
});

it('reads five days again, and a tag that the store no longer names is zero', async () => {
  const { id, product_id } = await make();
  world.answer(chrome({ rows }));
  await world.collect(kind, id);
  const before = await world.count('metric_snapshots', product_id);
  await world.collect(kind, id);
  expect(await world.count('metric_snapshots', product_id)).toBe(before);

  // Nobody read for 10 days. What was open then is read again too.
  await world.app.clock.advance(10 * day);
  const moved = { ...rows, 'utm-source': [['2027-01-10', 'installs', 7, 'bluesky']] } as const;
  world.answer(chrome({ rows: moved }));
  await world.collect(kind, id);
  expect(world.asked[0]?.url.searchParams.get('timeSpec.firstDate.day')).toBe('8');
  expect(await world.on(product_id, 'cws.installs', '2027-01-10')).toMatchObject({
    'utm_source=reddit': 0,
    'utm_source=bluesky': 7,
  });
  const open = (await world.values(product_id, 'cws.installs')).filter(({ provisional }) => provisional);
  expect(open).toEqual([]);
});

it('gives the installs that a link of ours brought', async () => {
  const { id, product_id } = await make();
  const link = await buildLink(world.app.build, {
    org_id,
    product_id,
    form: 'store_token',
    store: 'chrome_web_store',
    tag: 'reddit',
  });
  world.answer(chrome({ rows }));
  await world.collect(kind, id);
  const { items } = await world.app.as.viewer.ok('link.stats', { product_id });
  expect(items.find((item) => item.link.id === link.id)).toMatchObject({ installs: { value: 4 } });
});

it('says when the store took the extension down, warned it, or refused a version', async () => {
  const { id, product_id } = await make();
  const cases = [
    [{ warned: true }, { result: 'warn', severity: 'serious' }],
    [
      { takenDown: true, warned: true },
      { result: 'fail', severity: 'serious' },
    ],
    [{ submittedItemRevisionStatus: { state: 'REJECTED' } }, { result: 'warn', severity: 'minor' }],
    [{}, { result: 'pass', state: 'fixed' }],
    [
      { publishedItemRevisionStatus: { state: 'PUBLISHED_TO_TESTERS' } },
      { result: 'could_not_check', state: 'fixed' },
    ],
  ] as const;
  for (const [status, expected] of cases) {
    world.answer(chrome({ rows, status }));
    await world.collect(kind, id);
    expect(await world.findings(product_id)).toMatchObject([expected]);
  }
});

it('gives up on a refused sign-in, and tries a fault again', async () => {
  const { id, connection_id } = await make();
  world.answer(() => ({ status: 503, json: {} }));
  expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'tried_again' }]);
  await world.clear();
  world.answer(({ url }) =>
    url.host === 'oauth2.googleapis.com'
      ? { status: 400, json: { error: 'invalid_grant', error_description: 'Token has been revoked.' } }
      : googleError(401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials'),
  );
  await world.isRefused(kind, id, connection_id);
  expect(world.alerts()).toContain('collector_missed_day');
});
