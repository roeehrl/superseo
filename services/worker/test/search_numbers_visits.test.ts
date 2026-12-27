/** Visits and key events from Google Analytics, from the request to the numbers. Chapter 15 sections 4.2, 7.2 and 9. */
import { buildLink, buildPlacement } from '@superseo/testing/builders/draft';
import { buildProductSource } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { property } from '../../../packages/connectors/test/google_analytics.recordings.ts';
import { analytics, type Visit } from './search_numbers/analytics.ts';
import { createWorld, googleError, org_id, type World } from './search_numbers/world.ts';

let world: World;
beforeAll(async () => {
  world = await createWorld();
}, 60_000);
beforeEach(async () => {
  await world.reset();
  await world.inOrg(sql`delete from links where org_id = ${org_id}`);
  await world.inOrg(sql`delete from metric_sources where org_id = ${org_id} and source = 'analytics'`);
});
afterAll(() => world?.close());

const kind = 'collect.analytics';
const credential = { access_token: 'marker-access-2', refresh_token: 'marker-refresh-2' };
const source = (more: object = {}) =>
  world.source({ source: 'analytics', provider: 'google_analytics', credential, target: property, ...more });
const rangesOf = (dimension: string) =>
  world.asked.flatMap(({ body }) => {
    const dimensions = body.dimensions as { name: string }[] | undefined;
    const [range] = (body.dateRanges ?? []) as { startDate: string; endDate: string }[];
    return dimensions?.some(({ name }) => name === dimension) && range !== undefined
      ? [`${range.startDate} ${range.endDate}`]
      : [];
  });

const visits: readonly Visit[] = [
  { date: '2026-11-20', channel: 'Direct', sessions: 9 },
  { date: '2027-01-05', channel: 'Organic Search', source: 'google', sessions: 6 },
  { date: '2027-01-05', channel: 'AI Assistant', source: 'chatgpt.com', sessions: 2 },
  { date: '2027-01-05', channel: 'Organic Social', source: 'reddit', tag: 'pad-a1b2c', sessions: 3 },
  { date: '2027-01-05', channel: 'Organic Social', source: 'reddit', tag: 'pad-later', sessions: 1 },
  { date: '2027-01-05', channel: 'Organic Social', source: 'reddit', tag: 'of-nobody', sessions: 1 },
  { date: '2027-01-05', channel: 'Organic Search', source: 'google', event: 'sign_up', key_events: 2 },
  { date: '2027-01-11', channel: 'Direct', sessions: 4 },
];
/** A post that is live with its link, and a link whose post nobody recorded yet. */
async function links(product_id: string) {
  const { build } = world.app;
  const venue = await buildVenue(build);
  const placement = await buildPlacement(build, { org_id, product_id, venue_id: venue.id });
  await buildLink(build, { org_id, product_id, tag: 'pad-a1b2c', placement_id: placement.id });
  const waits = await buildLink(build, { org_id, product_id, tag: 'pad-later' });
  return { placement_id: placement.id, venue_id: venue.id, link_id: waits.id };
}

describe('collect.analytics', () => {
  test('from the request to the numbers, in the days of the property', async () => {
    const { app } = world;
    const { id, product_id } = await source();
    const { placement_id } = await links(product_id);
    world.answer(analytics(visits));
    const run = await app.as.admin.ok('metric.collect', { metric_source_id: id });
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.runs(id)).toMatchObject([
      { id: run.id, state: 'ok', covered_from: '2026-11-20', covered_to: '2027-01-11' },
    ]);
    // All that the property has, a month at a time from the newest.
    expect(rangesOf('sessionSource')).toEqual(['2026-12-13 2027-01-12', '2026-11-20 2026-12-12']);

    const sessions = await world.values(product_id, 'site.sessions');
    const zone = { time_zone: 'Asia/Jerusalem', source: 'analytics' };
    expect(sessions.filter(({ dimensions }) => Object.keys(dimensions).length === 0)).toMatchObject([
      { day: '2026-11-20', value: '9', provisional: false, ...zone },
      { day: '2027-01-05', value: '13', provisional: false },
      { day: '2027-01-11', value: '4', provisional: true },
    ]);
    expect(sessions.filter(({ dimensions }) => 'tag' in dimensions)).toHaveLength(7);
    expect(sessions).toContainEqual(
      expect.objectContaining({
        value: '3',
        dimensions: { channel: 'Organic Social', source: 'reddit', tag: 'pad-a1b2c' },
      }),
    );
    expect(await world.values(product_id, 'site.sessions_ai')).toMatchObject([
      { day: '2026-11-20', value: '0' },
      { day: '2027-01-05', value: '2', dimensions: { source: 'chatgpt.com' } },
      { day: '2027-01-05', value: '2', dimensions: {} },
      { day: '2027-01-11', value: '0' },
    ]);
    const events = await world.values(product_id, 'site.key_events');
    expect(events.filter(({ value }) => value === '2')).toMatchObject([
      { dimensions: { channel: 'Organic Search', event: 'sign_up', source: 'google' }, provisional: true },
      { dimensions: {}, provisional: true },
    ]);
    // The tag that is no link of the product is nobody's.
    expect(await world.values(product_id, 'placement.visits')).toMatchObject([
      { value: '3', dimensions: { placement: placement_id } },
      { value: '1', dimensions: { tag: 'pad-later' } },
    ]);
    const { items } = await app.as.viewer.ok('metric.query', { product_id, metrics: ['site.sessions'] });
    expect(items).toMatchObject([{ value: 17 }]);
    expect((await app.find('metric_sources', id))?.settings).toEqual({
      time_zone: 'Asia/Jerusalem',
      unread: null,
    });
  });

  test('the last 14 days again: the same writes nothing, and credit that moved is counted once', async () => {
    const { id, product_id } = await source();
    world.answer(analytics(visits));
    await world.collect(kind, id);
    const before = await world.count('metric_snapshots', product_id);
    world.answer(analytics(visits));
    await world.collect(kind, id);
    expect(rangesOf('sessionSource')).toEqual(['2026-12-30 2027-01-12']);
    expect(await world.count('metric_snapshots', product_id)).toBe(before);

    const moved = visits.map((visit) =>
      visit.event === undefined
        ? visit
        : { ...visit, channel: 'Organic Social', source: 'reddit', tag: 'pad-a1b2c' },
    );
    world.answer(analytics(moved));
    await world.collect(kind, id);
    const split = (await world.values(product_id, 'site.key_events')).filter(
      ({ dimensions }) => 'event' in dimensions,
    );
    expect(split.map(({ value, dimensions }) => [value, dimensions.source])).toEqual([
      ['0', 'google'],
      ['2', 'reddit'],
    ]);

    // Where Google held small rows back, a row that is gone may be one of them.
    world.answer(analytics(visits, { metadata: { subjectToThresholding: true } }));
    await world.collect(kind, id);
    expect(
      (await world.values(product_id, 'site.key_events')).filter(
        ({ dimensions }) => dimensions.source === 'reddit',
      ),
    ).toMatchObject([{ value: null, withheld: true }]);
  });

  test('a day that was kept by its tag stays there once the post is recorded', async () => {
    const { app } = world;
    const { id, product_id } = await source();
    const { link_id, venue_id } = await links(product_id);
    world.answer(analytics(visits));
    await world.collect(kind, id);
    const placement = await buildPlacement(app.build, { org_id, product_id, venue_id });
    await world.inOrg(sql`update links set placement_id = ${placement.id} where id = ${link_id}`);
    world.answer(
      analytics([
        ...visits,
        { date: '2027-01-05', source: 'reddit', tag: 'pad-later', sessions: 1 },
        { date: '2027-01-11', source: 'reddit', tag: 'PAD-LATER', sessions: 5 },
      ]),
    );
    await world.collect(kind, id);
    const own = (await world.values(product_id, 'placement.visits')).filter(
      ({ dimensions }) => dimensions.tag === 'pad-later' || dimensions.placement === placement.id,
    );
    expect(own).toMatchObject([
      { day: '2027-01-05', value: '2', dimensions: { tag: 'pad-later' } },
      { day: '2027-01-11', value: '5', dimensions: { placement: placement.id } },
    ]);
  });

  test('days that Google holds back are missing, and not zero', async () => {
    const { id, product_id } = await source();
    const truncated = {
      dataTruncationReasons: [
        { dataTruncationType: 'DATA_TRUNCATION_TYPE_PROPERTY', dataTruncationDate: '2027-01-06' },
      ],
    };
    world.answer(analytics(visits, { metadata: truncated }));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    const days = (await world.values(product_id, 'site.sessions')).map(({ day }) => day);
    expect(new Set(days)).toEqual(new Set(['2027-01-11']));
  });

  test('a quota that is spent halfway keeps what was read, and the rest is read later', async () => {
    const { app } = world;
    const { id, product_id } = await source();
    const whole = analytics(visits);
    const spent = googleError(429, 'RESOURCE_EXHAUSTED', 'Exhausted property tokens per hour');
    world.answer((asked) => {
      const [range] = (asked.body.dateRanges ?? []) as { startDate: string }[];
      const isHistory = range?.startDate === '2026-11-20';
      return isHistory && JSON.stringify(asked.body.dimensions).includes('sessionSource')
        ? spent
        : whole(asked);
    });
    expect(await world.drive(world.collect(kind, id))).toMatchObject([{ outcome: 'done' }]);
    const half = await app.find('metric_sources', id);
    expect(half?.settings).toMatchObject({ unread: { from: '2026-11-20', to: '2026-12-12' } });
    expect(Number(half?.next_run_at)).toBeLessThanOrEqual(app.clock.now().getTime() + 86_400_000);
    expect((await world.values(product_id, 'site.sessions'))[0]).toMatchObject({ day: '2027-01-05' });

    world.answer(whole);
    await world.reset();
    await world.collect(kind, id);
    expect(rangesOf('sessionSource')).toEqual(['2026-12-30 2027-01-12', '2026-11-20 2026-12-12']);
    expect((await world.values(product_id, 'site.sessions'))[0]).toMatchObject({ day: '2026-11-20' });
    expect((await app.find('metric_sources', id))?.settings).toMatchObject({ unread: null });

    // Spent before anything was read: the run waits, and uses up no try.
    world.answer((asked) => (asked.url.pathname.endsWith(':runReport') ? spent : whole(asked)));
    expect(await world.drive(world.collect(kind, id))).toMatchObject([{ outcome: 'waits' }]);
    expect((await world.runs(id)).at(-1)).toMatchObject({ state: 'queued' });
  });

  test('days with more rows than Google gives are asked for in halves, and one day alone has its total', async () => {
    const { id, product_id } = await source();
    const whole = analytics(visits);
    world.answer((asked) => {
      const answer = whole(asked);
      const [range] = (asked.body.dateRanges ?? []) as { startDate: string; endDate: string }[];
      const isBusy = range !== undefined && range.startDate <= '2027-01-05' && range.endDate >= '2027-01-05';
      return isBusy && JSON.stringify(asked.body.dimensions).includes('sessionSource')
        ? { json: { ...(answer?.json as object), rowCount: 9_000_000 } }
        : answer;
    });
    expect(await world.drive(world.collect(kind, id))).toMatchObject([{ outcome: 'done' }]);
    expect(rangesOf('sessionSource')).toContain('2027-01-05 2027-01-05');
    const sessions = await world.values(product_id, 'site.sessions');
    expect(sessions.filter(({ day }) => day === '2027-01-05')).toMatchObject([
      { value: '13', dimensions: {} },
    ]);
    expect(sessions.filter(({ day }) => day === '2027-01-11')).toHaveLength(2);
    // Whether an assistant sent anybody that day is not known.
    expect((await world.values(product_id, 'site.sessions_ai')).map(({ day }) => day)).not.toContain(
      '2027-01-05',
    );
  });

  test('two products that share a property have each the visits to its own site', async () => {
    const { app } = world;
    const one = await source();
    const two = await source({ name: 'Hopsesh' });
    await buildProductSource(app.build, {
      org_id,
      product_id: two.product_id,
      kind: 'site',
      url: 'https://www.hopsesh.example/',
    });
    world.answer(
      analytics([
        { date: '2027-01-08', host: 'www.hopsesh.example', sessions: 5 },
        { date: '2027-01-08', host: 'codonic.dev', sessions: 8 },
      ]),
    );
    await world.collect(kind, two.id);
    expect(await world.values(two.product_id, 'site.sessions')).toMatchObject([
      { value: '5' },
      { value: '5' },
    ]);
    expect(await world.values(one.product_id, 'site.sessions')).toEqual([]);
  });

  test('a property with no visits, and one that the account may not open', async () => {
    const { app } = world;
    const { id, product_id } = await source();
    world.answer(analytics([]));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.count('metric_snapshots', product_id)).toBe(0);
    world.answer(() => googleError(403, 'PERMISSION_DENIED', 'User does not have sufficient permissions'));
    expect(await world.collect(kind, id)).toMatchObject([{ outcome: 'failed' }]);
    expect(await app.find('metric_sources', id)).toMatchObject({ state: 'late' });
  });
});
