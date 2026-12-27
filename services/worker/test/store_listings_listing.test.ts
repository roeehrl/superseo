/** `collect.store_listing`: the listing as the store shows it, and whose a change of it is. Chapter 11 sections 3, 4.3, 5.1, 12. */
import { ConnectorError } from '@superseo/connectors';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { readPublicPage, readRating } from '../src/store_listings_jobs/public-page.ts';
import { hour, org_id } from './approved_sends/world.ts';
import { applePage, chromePage, playPage } from './store_listings/pages.ts';
import { createWorld, type World } from './store_listings/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const kind = 'collect.store_listing';
const day = 24 * hour;
let world: World;
let app: World['app'];
beforeAll(async () => {
  world = await createWorld();
  ({ app } = world);
});
afterAll(() => world.close());
beforeEach(() => world.reset());

const apple = (texts: object, more: { locale?: string; media?: object[] } = {}) => ({
  locale: more.locale ?? 'en-US',
  name: 'Shape Pad',
  subtitle: 'Draw anywhere',
  privacy_policy_url: null,
  description: 'A plain editor',
  keywords: 'pen,draw',
  promotional_text: null,
  whats_new: null,
  marketing_url: null,
  support_url: null,
  localization_id: 'l1',
  media: more.media ?? [],
  ...texts,
});
const onApple = (locales: object[], next: { state: string; locales: object[] } | null = null) => ({
  listing: { live: { state: 'READY_FOR_SALE', locales }, next, media_refused: false },
});
const onPlay = (fields: object, images: object = {}) => ({
  listing: {
    default_locale: 'en-US',
    listings: [
      {
        locale: 'en-US',
        fields: {
          name: 'Shape Pad',
          short_description: 'Draw',
          full_description: 'A plain editor',
          video_url: '',
          ...fields,
        },
        images,
      },
    ],
  },
});
const eventsOf = async (id: unknown) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);

describe('a reading', () => {
  test('keeps each language and field of the App Store, and a second one alike only says when', async () => {
    const of = await world.listing('app_store');
    const media = [
      { type: 'APP_SCREENSHOT', file_name: 'one.png', url: 'https://a.example/1', width: 10, height: 20 },
    ];
    const locales = [apple({}, { media }), apple({ name: 'Formblock' }, { locale: 'de-DE' })];
    const calls = world.script('app_store_connect', onApple(locales));
    expect(await world.run(kind, of.payload)).toMatchObject([{ outcome: 'done' }]);
    expect(calls).toMatchObject([{ method: 'listing', args: { app_id: of.item_id } }]);
    const rows = await world.rows('store_listings', of.product_id);
    expect(rows).toHaveLength(2);
    expect(rows.find(({ locale }) => locale === 'en-US')).toMatchObject({
      product_source_id: of.source_id,
      store: 'app_store',
      read_via: 'api',
      read_at: app.clock.now(),
      fields: {
        name: 'Shape Pad',
        subtitle: 'Draw anywhere',
        keywords: 'pen,draw',
        description: 'A plain editor',
        screenshots: [{ name: 'one.png', url: 'https://a.example/1', width: 10, height: 20 }],
      },
    });
    expect(await world.source(of.source_id)).toMatchObject({
      read_state: 'read',
      last_read_at: app.clock.now(),
    });
    // The first reading is no change that anybody made.
    expect(await world.rows('annotations', of.product_id)).toEqual([]);

    const first = app.clock.now();
    app.clock.advance(day);
    await world.run(kind, of.payload);
    const again = await world.rows('store_listings', of.product_id);
    expect(again).toHaveLength(2);
    expect(again[0]).toMatchObject({ read_at: first, last_checked_at: app.clock.now() });
  });

  test('of a change outside the platform is a new row and a mark on the numbers', async () => {
    const of = await world.listing('google_play');
    const images = { icon: [{ sha256: 'a1', url: 'https://i.example/1' }] };
    world.script('google_play', onPlay({}, images));
    await world.run(kind, of.payload);
    app.clock.advance(day);
    // Google gives a picture another address each time. It is the same picture.
    world.script('google_play', onPlay({}, { icon: [{ sha256: 'a1', url: 'https://i.example/2' }] }));
    await world.run(kind, of.payload);
    expect(await world.rows('store_listings', of.product_id)).toHaveLength(1);

    app.clock.advance(day);
    world.script('google_play', onPlay({ short_description: 'Draw with a pen' }, images));
    await world.run(kind, of.payload);
    await world.run(kind, of.payload);
    expect(await world.rows('store_listings', of.product_id)).toHaveLength(2);
    expect(await world.rows('annotations', of.product_id)).toMatchObject([
      {
        kind: 'listing_changed_outside',
        subject: 'google_play/en-US',
        note: 'The short description changed outside the platform',
        source: kind,
      },
    ]);
  });

  test('disturbs an experiment that runs on the listing', async () => {
    const of = await world.listing('google_play');
    world.script('google_play', onPlay({}));
    await world.run(kind, of.payload);
    await world.stores.stored('running', {}, of);
    app.clock.advance(day);
    world.script('google_play', onPlay({ name: 'Shape Pad 2' }));
    await world.run(kind, of.payload);
    const marks = await world.rows('annotations', of.product_id);
    expect(marks.map((mark) => mark.kind).sort()).toEqual([
      'experiment_disturbed',
      'listing_changed_outside',
    ]);
    expect(marks.find((mark) => mark.kind === 'experiment_disturbed')?.note).toContain(
      'its result is not used',
    );
  });

  test('says which language came or went', async () => {
    const of = await world.listing('app_store');
    world.script('app_store_connect', onApple([apple({}), apple({}, { locale: 'de-DE' })]));
    await world.run(kind, of.payload);
    app.clock.advance(day);
    world.script('app_store_connect', onApple([apple({}), apple({}, { locale: 'fr-FR' })]));
    await world.run(kind, of.payload);
    app.clock.advance(day);
    await world.run(kind, of.payload);
    expect((await world.rows('annotations', of.product_id)).map(({ note }) => note).sort()).toEqual([
      'The language de-DE is no longer in the listing',
      'The language fr-FR was added to the listing outside the platform',
    ]);
  });

  test('reads the public page where nothing is connected, and of an extension always', async () => {
    const play = await world.listing('google_play', { connected: false, storefront: 'de' });
    world.serve(`https://play.google.com/store/apps/details?id=${play.item_id}&gl=de&hl=en`, playPage());
    expect(await world.run(kind, play.payload)).toMatchObject([{ outcome: 'done' }]);
    const extension = await world.listing('chrome_web_store');
    world.serve(`https://chromewebstore.google.com/detail/${extension.item_id}?hl=en`, chromePage());
    expect(await world.run(kind, extension.payload)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.rows('store_listings', play.product_id)).toMatchObject([
      {
        read_via: 'public_page',
        locale: 'en',
        fields: { short_description: 'Draw & write', full_description: 'One\nTwo' },
      },
    ]);
    expect(await world.rows('store_listings', extension.product_id)).toMatchObject([
      { read_via: 'public_page', fields: { name: 'Shape Pad', summary: 'Draw on a page' } },
    ]);
  });

  test('is asked for by a person and shown to them', async () => {
    const of = await world.listing('app_store');
    world.script('app_store_connect', onApple([apple({})]));
    const about = { product_id: of.product_id, store: 'app_store' } as const;
    await app.as.member.ok('store.listing_refresh', about);
    const job = app.fakes.jobs.of(kind).at(-1);
    expect(job?.payload).toMatchObject({ org_id, product_source_id: of.source_id });
    await world.run(kind, job?.payload as Record<string, unknown>);
    expect(JSON.stringify(await app.as.viewer.ok('store.listing_get', about))).toContain('Draw anywhere');
  });
});

describe('a change that we made', () => {
  test('is read every hour until the store shows it, and is live then', async () => {
    const of = await world.listing('google_play');
    world.script('google_play', onPlay({}));
    await world.run(kind, of.payload);
    app.clock.advance(hour);
    const { id } = await world.typedIn(of, 'en-US', { description: 'A better  editor' });
    await world.emitted('placement.recorded', { kind: 'placement', id }, of.product_id);
    const [waits] = await world.worker.queued(kind);
    expect(waits).toMatchObject({
      key: `${kind}:${of.source_id}:until_live`,
      run_at: new Date(app.clock.now().getTime() + hour),
    });

    app.clock.advance(hour);
    await world.worker.work();
    expect(await app.find('placements', id)).toMatchObject({ state: 'recorded' });
    expect(await world.worker.queued(kind)).toHaveLength(1);

    app.clock.advance(hour);
    world.script('google_play', onPlay({ full_description: 'A better editor' }));
    await world.worker.work();
    expect(await app.find('placements', id)).toMatchObject({
      state: 'live',
      verified_by: 'api',
      live_verified_at: app.clock.now(),
    });
    expect(await eventsOf(id)).toContain('placement.live');
    expect(await world.worker.queued(kind)).toEqual([]);
    expect(await world.rows('annotations', of.product_id)).toMatchObject([
      {
        kind: 'listing_live',
        subject: 'google_play/en-US',
        note: 'Our change of full description is live in Google Play',
      },
    ]);
  });

  test('that Apple rejected comes back as a task, and is not live', async () => {
    const of = await world.listing('app_store');
    world.script('app_store_connect', onApple([apple({})]));
    await world.run(kind, of.payload);
    app.clock.advance(hour);
    const { id } = await world.typedIn(of, 'en-US', { subtitle: 'The best editor' });
    const next = { state: 'METADATA_REJECTED', locales: [apple({ subtitle: 'The best editor' })] };
    world.script('app_store_connect', onApple([apple({})], next));
    await world.run(kind, of.payload);
    await world.run(kind, of.payload);
    expect(await app.find('placements', id)).toMatchObject({ state: 'not_found' });
    const tasks = await world.stores.tasksOf(id);
    expect(tasks).toMatchObject([
      { kind: 'stores.listing_change', state: 'needs_person', queue_group: 'unblock' },
    ]);
    expect(tasks[0]?.reason).toContain('Apple rejected the text');

    // The corrected version goes out with the same words after all.
    world.script('app_store_connect', onApple([apple({ subtitle: 'The best editor' })]));
    await world.run(kind, of.payload);
    expect(await app.find('placements', id)).toMatchObject({ state: 'live' });
  });
});

describe('a store that does not answer', () => {
  test.each([
    ['credential_refused', {}, 'failed'],
    ['rate_limited', { retry_at: new Date(Date.UTC(2027, 5, 1)) }, 'failed'],
    ['unavailable', {}, 'tried_again'],
  ] as const)('with %s ends as %s', async (error, facts, outcome) => {
    const of = await world.listing('app_store');
    world.script('app_store_connect', {
      listing: new ConnectorError(error, 'Apple says no', { provider: 'app_store_connect', ...facts }),
    });
    expect(await world.run(kind, of.payload)).toMatchObject([{ outcome }]);
    expect(await world.rows('store_listings', of.product_id)).toEqual([]);
    const source = await world.source(of.source_id);
    if (outcome === 'failed')
      expect(source).toMatchObject({ read_state: 'failed', read_error: 'Apple says no' });
    else expect(source.read_error).toBeNull();
  });

  test('for a moment is waited for without using up a try', async () => {
    const of = await world.listing('app_store');
    const retry_at = new Date(app.clock.now().getTime() + hour);
    world.script('app_store_connect', {
      listing: new ConnectorError('rate_limited', 'Slowly', { provider: 'app_store_connect', retry_at }),
    });
    expect(await world.run(kind, of.payload)).toMatchObject([{ outcome: 'waits', next: retry_at }]);
  });

  test('in the form that is expected, or with no version, leaves the last reading', async () => {
    const of = await world.listing('app_store');
    world.script('app_store_connect', { listing: { something: 'else' } });
    expect(await world.run(kind, of.payload)).toMatchObject([{ outcome: 'tried_again' }]);
    await world.reset();
    world.script('app_store_connect', { listing: { live: null, next: null } });
    await world.run(kind, of.payload);
    expect((await world.source(of.source_id)).read_error).toBe(
      'The App Store shows no version of this app yet',
    );
    await world.reset();
    const gone = await world.listing('google_play', { connected: false });
    world.serve(`https://play.google.com/store/apps/details?id=${gone.item_id}&gl=us&hl=en`, 'Nothing', 404);
    expect(await world.run(kind, gone.payload)).toMatchObject([{ outcome: 'failed' }]);
    expect(await world.source(gone.source_id)).toMatchObject({
      read_state: 'failed',
      read_error: expect.any(String),
    });
  });

  test('is not asked for a listing that was removed or whose product is archived', async () => {
    const of = await world.listing('app_store');
    const calls = world.script('app_store_connect', onApple([apple({})]));
    await world.stores.archive(of.product_id);
    expect(await world.run(kind, of.payload)).toMatchObject([{ outcome: 'done' }]);
    expect(calls).toEqual([]);
  });
});

describe('a public page', () => {
  test('of the App Store has the text, the subtitle, the pictures and the rating', () => {
    expect(readPublicPage('app_store', applePage())).toEqual({
      locale: 'en-US',
      fields: {
        name: 'Shape Pad',
        subtitle: 'Draw & write',
        description: 'A plain editor',
        whats_new: 'Faster',
        screenshots: [{ url: 'https://a.example/1/20x10bb.jpg', width: 20, height: 10 }],
        previews: [{ url: 'https://a.example/v.m3u8' }],
      },
    });
    expect(readRating(applePage())).toBe(4.4);
    expect(readRating(applePage({ rating: null }))).toBeNull();
  });
  test('of the other two stores has each picture once and in full size', () => {
    expect(readPublicPage('google_play', playPage()).fields).toEqual({
      name: 'Shape Pad',
      short_description: 'Draw & write',
      full_description: 'One\nTwo',
      whats_new: 'Faster',
      icon: [{ url: 'https://p.example/icon' }],
      screenshots: [{ url: 'https://p.example/one' }, { url: 'https://p.example/two' }],
    });
    expect(readPublicPage('chrome_web_store', chromePage()).fields).toEqual({
      name: 'Shape Pad',
      summary: 'Draw on a page',
      description: 'Draw on a page\nWith any pen',
      screenshots: [{ url: 'https://c.example/one' }],
      previews: [{ url: 'https://www.youtube.com/embed/x?rel=0' }],
    });
  });
  test('that does not describe an app is no reading', () => {
    expect(() => readPublicPage('google_play', '<html><h1>Before you continue</h1></html>')).toThrow(
      'does not describe',
    );
    expect(() => readPublicPage('app_store', applePage({ description: '' }))).toThrow('shows no description');
  });
});
