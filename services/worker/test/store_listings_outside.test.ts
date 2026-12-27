/** The jobs of the listings with the real host and the real adapters, over what the stores answer. Chapter 11 section 4.3. */
import { buildProductSource } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { app as android, extension, googleError } from './report_numbers/google.ts';
import {
  type Answers,
  createWorld,
  hour,
  org_id,
  playCredential,
  token,
  type World,
} from './report_numbers/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const publisher = 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
let world: World;
beforeAll(async () => {
  world = await createWorld();
});
beforeEach(() => world.reset());
afterAll(() => world.close());

let made = 0;
async function listing(store: 'chrome_web_store' | 'google_play') {
  made += 1;
  const isPlay = store === 'google_play';
  const target = isPlay ? android : extension;
  const { product_id, connection_id } = await world.source({
    source: isPlay ? 'play_reports' : 'chrome_web_store',
    target,
    provider: store,
    credential: isPlay ? playCredential(null) : { access_token: 'marker-1', refresh_token: 'marker-2' },
    connection: isPlay
      ? { external_id: `account-${made}` }
      : { host: `${publisher.slice(0, -2)}${made}0/${extension}`, external_id: extension },
    // Its numbers are no matter of these tests.
    values: { is_on: false },
  });
  const source = await buildProductSource(world.app.build, {
    org_id,
    product_id,
    kind: 'store_listing',
    store,
    store_item_id: target,
    storefront: 'us',
    connection_id,
  });
  const run = async (kind: 'collect.store_reviews' | 'collect.store_ratings' | 'collect.store_listing') => {
    await world.worker.add(kind, { org_id, product_source_id: source.id }, { key: `${kind}:${source.id}` });
    return world.work(kind);
  };
  return { product_id, connection_id, source_id: source.id, run };
}
const find = async (table: 'store_reviews' | 'store_listings', product_id: string) =>
  world.app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom(table).selectAll().where('product_id', '=', product_id).execute(),
  );

const chrome: Answers = ({ url }) => {
  if (url.pathname.endsWith(':fetchReviews'))
    return {
      json: {
        reviews: [
          { name: 'reviews/r1', rating: 2, comment: '', createTime: '2027-01-11T10:00:00.123456789Z' },
          { name: 'reviews/r2', rating: 5, createTime: '2026-12-11T10:00:00Z' },
        ],
      },
    };
  if (url.pathname.endsWith('/ratingSummary'))
    return {
      json: {
        name: 'x',
        rating: 3.5,
        ratingCount: '57',
        nonEmptyReviewCount: '4',
        oneStarRatingCount: '1',
        twoStarRatingCount: '1',
        threeStarRatingCount: '1',
        fourStarRatingCount: '1',
        fiveStarRatingCount: '53',
      },
    };
  return undefined;
};

test('an extension gives its reviews and its rating', async () => {
  const of = await listing('chrome_web_store');
  world.answer(chrome);
  expect(await of.run('collect.store_reviews')).toMatchObject([{ outcome: 'done' }]);
  expect(await of.run('collect.store_ratings')).toMatchObject([{ outcome: 'done' }]);
  const rows = await find('store_reviews', of.product_id);
  expect(rows.sort((a, b) => a.stars - b.stars)).toMatchObject([
    { external_review_id: 'r1', store: 'chrome_web_store', stars: 2, body: '', kind: null },
    { external_review_id: 'r2', store: 'chrome_web_store', stars: 5 },
  ]);
  expect(await world.on(of.product_id, 'store.rating', '2027-01-12')).toEqual({
    total: 3.5,
  });
  // The raw answers are kept.
  expect(await world.everyFile()).toContain('reviews/r1');
});

test('Google Play gives its listing in every language', async () => {
  const of = await listing('google_play');
  world.answer(({ method, url }) => {
    if (url.pathname.endsWith('/token')) return { json: token };
    if (method === 'DELETE') return { json: {} };
    if (url.pathname.endsWith('/edits')) return { json: { id: '12', expiryTimeSeconds: '1799748000' } };
    if (url.pathname.endsWith('/details')) return { json: { defaultLanguage: 'en-US' } };
    if (url.pathname.endsWith('/listings'))
      return {
        json: {
          listings: [
            {
              language: 'en-US',
              title: 'Shape Pad',
              shortDescription: 'Draw',
              fullDescription: 'A plain editor',
            },
            {
              language: 'de-DE',
              title: 'Formblock',
              shortDescription: 'Zeichnen',
              fullDescription: 'Ein Editor',
            },
          ],
        },
      };
    if (url.pathname.endsWith('/icon'))
      return { json: { images: [{ id: '1', url: 'https://i.example/1', sha256: 'a1' }] } };
    return url.pathname.includes('/listings/') ? { json: {} } : undefined;
  });
  expect(await of.run('collect.store_listing')).toMatchObject([{ outcome: 'done' }]);
  const rows = await find('store_listings', of.product_id);
  expect(rows.map(({ locale }) => locale).sort()).toEqual(['de-DE', 'en-US']);
  expect(rows.find(({ locale }) => locale === 'en-US')?.fields).toEqual({
    name: 'Shape Pad',
    short_description: 'Draw',
    full_description: 'A plain editor',
    icon: [{ sha256: 'a1', url: 'https://i.example/1' }],
  });
});

test('a refused key ends the run and says so on the connection, and the second time it is lost', async () => {
  const of = await listing('chrome_web_store');
  world.answer(({ url }) =>
    url.host === 'oauth2.googleapis.com'
      ? { json: token }
      : {
          status: 401,
          json: googleError(401, 'Request had invalid authentication credentials.', 'UNAUTHENTICATED').json,
        },
  );
  expect(await of.run('collect.store_reviews')).toMatchObject([{ outcome: 'failed' }]);
  await world.app.clock.advance(24 * hour);
  await of.run('collect.store_reviews');
  expect(await world.connection(of.connection_id)).toBe('lost');
  expect(await find('store_reviews', of.product_id)).toEqual([]);
});

test('a store that is busy is waited for, one that is away is tried again, and nonsense is kept and refused', async () => {
  const of = await listing('chrome_web_store');
  world.answer(() => ({ status: 429, json: {}, headers: { 'retry-after': '600' } }));
  expect(await of.run('collect.store_ratings')).toMatchObject([{ outcome: 'waits' }]);
  await world.reset();
  const away = await listing('chrome_web_store');
  world.answer(() => ({ status: 503, json: {} }));
  expect((await away.run('collect.store_ratings')).at(-1)).toMatchObject({
    outcome: expect.stringMatching(/tried_again|waits/),
  });
  await world.reset();
  const odd = await listing('chrome_web_store');
  world.answer(() => ({ json: { name: 'x', rating: 'very good' } }));
  expect(await odd.run('collect.store_ratings')).toMatchObject([{ outcome: 'tried_again' }]);
  expect(await world.everyFile()).toContain('very good');
  expect(await world.values(odd.product_id, 'store.rating')).toEqual([]);
});
