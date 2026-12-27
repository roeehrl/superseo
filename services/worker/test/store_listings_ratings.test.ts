/** `collect.store_ratings`: the rating in each territory. Chapter 11 section 4.3, chapter 15 section 7.4. */
import { ConnectorError } from '@superseo/connectors';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { hour } from './approved_sends/world.ts';
import { applePage } from './store_listings/pages.ts';
import { createWorld, type World } from './store_listings/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const kind = 'collect.store_ratings';
let world: World;
let app: World['app'];
beforeAll(async () => {
  world = await createWorld();
  ({ app } = world);
});
afterAll(() => world.close());
beforeEach(() => world.reset());
const today = () => app.clock.now().toISOString().slice(0, 10);
const track = (of: { product_id: string; store: string }, country: string) =>
  app.as.member.ok('store.keyword_save', {
    product_id: of.product_id,
    store: of.store as 'app_store',
    action: 'add',
    text: 'drawing',
    country,
  });

test('Apple is asked for the storefront and the countries whose terms are tracked', async () => {
  const of = await world.listing('app_store');
  await track(of, 'de');
  const calls = world.script('app_store_connect', {
    ratings: {
      ratings: [
        { territory: 'US', is_listed: true, rating: 4.5, count: 10 },
        { territory: 'DE', is_listed: true, rating: null, count: 0 },
      ],
    },
  });
  expect(await world.run(kind, of.payload)).toMatchObject([{ outcome: 'done' }]);
  expect(calls).toMatchObject([{ args: { app_id: of.item_id, territories: ['US', 'DE'] } }]);
  // Nobody rated it in Germany, and that is no zero.
  expect(await world.ratings(of.product_id)).toEqual([['US', today(), 4.5]]);
  const { items } = await app.as.viewer.ok('metric.query', {
    product_id: of.product_id,
    metrics: ['store.rating'],
  });
  expect(items).toMatchObject([{ value: 4.5 }]);

  // A second run of the day says it once, and a new figure takes the place of the first.
  await world.run(kind, of.payload);
  expect(await world.ratings(of.product_id)).toHaveLength(1);
  world.script('app_store_connect', { ratings: { ratings: [{ territory: 'US', rating: 4.6 }] } });
  await world.run(kind, of.payload);
  expect(await world.ratings(of.product_id)).toEqual([['US', today(), 4.6]]);
});

test('without a connection the public page of each country says it', async () => {
  const of = await world.listing('app_store', { connected: false });
  await track(of, 'de');
  world.serve(`https://apps.apple.com/us/app/id${of.item_id}`, applePage({ rating: 4.1 }));
  world.serve(`https://apps.apple.com/de/app/id${of.item_id}`, 'Not here', 404);
  expect(await world.run(kind, of.payload)).toMatchObject([{ outcome: 'done' }]);
  expect(await world.ratings(of.product_id)).toEqual([['US', today(), 4.1]]);
  const none = await world.listing('app_store', { connected: false });
  world.serve(`https://apps.apple.com/us/app/id${none.item_id}`, 'Not here', 404);
  expect(await world.run(kind, none.payload)).toMatchObject([{ outcome: 'failed' }]);
});

test('Google Play has a file for each month, of which the new one may not be there yet', async () => {
  const of = await world.listing('google_play');
  const calls = world.script('google_play', {
    ratings: ({ month }: { month: string }) => {
      if (month === '2027-01') throw new ConnectorError('not_found', 'No file', { provider: 'google_play' });
      return {
        rows: [
          { date: '2026-12-30', value: 'DE', daily_average: 5, total_average: 4.2 },
          { date: '2026-12-30', value: 'US', daily_average: null, total_average: 4.4 },
          { date: '2026-12-31', value: 'FR', daily_average: null, total_average: null },
        ],
      };
    },
  });
  expect(await world.run(kind, of.payload)).toMatchObject([{ outcome: 'done' }]);
  expect(calls.map(({ args }) => (args as { month: string }).month)).toEqual(['2026-12', '2027-01']);
  expect(await world.ratings(of.product_id)).toEqual([
    ['DE', '2026-12-30', 4.2],
    ['US', '2026-12-30', 4.4],
  ]);
});

test('an extension has one rating for the whole world', async () => {
  const of = await world.listing('chrome_web_store');
  world.script('chrome_web_store', {
    rating_summary: { rating: 3.5, ratings: 57, with_text: 4, by_stars: {} },
  });
  await world.run(kind, of.payload);
  expect(await world.ratings(of.product_id)).toEqual([['', today(), 3.5]]);
  const unrated = await world.listing('chrome_web_store');
  world.script('chrome_web_store', {
    rating_summary: { rating: null, ratings: 0, with_text: 0, by_stars: {} },
  });
  await world.run(kind, unrated.payload);
  expect(await world.ratings(unrated.product_id)).toEqual([]);
});

test('nothing is estimated where no connection reads it, and each failure has its own end', async () => {
  const none = await world.listing('google_play', { connected: false });
  expect(await world.run(kind, none.payload)).toMatchObject([{ outcome: 'done' }]);
  expect(await world.ratings(none.product_id)).toEqual([]);
  const of = await world.listing('app_store');
  const retry_at = new Date(app.clock.now().getTime() + hour);
  for (const [error, facts, outcome] of [
    ['unavailable', {}, 'tried_again'],
    ['rate_limited', { retry_at }, 'waits'],
    ['connection_lost', {}, 'failed'],
  ] as const) {
    await world.reset();
    world.script('app_store_connect', {
      ratings: new ConnectorError(error, 'No', { provider: 'app_store_connect', ...facts }),
    });
    expect(await world.run(kind, of.payload)).toMatchObject([{ outcome }]);
  }
});
