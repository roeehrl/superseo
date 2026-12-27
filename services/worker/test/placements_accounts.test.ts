import { people } from '@superseo/api/testing';
import { buildProductSource } from '@superseo/testing/builders/product';
import { buildAccount } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import * as x from '../../../packages/connectors/test/x.recordings.ts';
import { isPromotional, placeOf } from '../src/placements_jobs/ours.ts';
import { joinedOn } from '../src/placements_jobs/profile.ts';
import { webPage } from '../src/testing.ts';
import { findTargets } from './placements/targets.ts';
import { answerWith, createWorld, day, hit, hour, minute, org_id, type World } from './placements/world.ts';

let world: World;
let onX: { id: string; venue_id: string; connection_id: string };
beforeAll(async () => {
  world = await createWorld();
  await buildProductSource(world.app.build, {
    org_id,
    product_id: world.pad.id,
    kind: 'site',
    url: 'https://www.pad.example/',
  });
  const venue = await world.venue('x', { name: 'X' });
  const connection_id = await world.connect({
    provider: 'x',
    credential: {
      client_id: 'the-client',
      client_secret: 'the-client-secret',
      access_token: 'made-up-access-token',
      refresh_token: 'made-up-refresh-token',
      owns_app: false,
    },
    values: {
      external_id: x.me,
      external_name: '@codonic_pad',
      scopes: ['tweet.read', 'users.read', 'tweet.write', 'offline.access'],
    },
  });
  const account = await buildAccount(world.app.build, {
    org_id,
    venue_id: venue.id,
    handle: '@codonic_pad',
    is_brand_account: true,
    connection_id,
  });
  onX = { id: account.id, venue_id: venue.id, connection_id };
});
afterAll(() => world.close());
beforeEach(async () => {
  await world.reset();
  await world.query(sql`delete from metric_snapshots where org_id = ${org_id}`);
  await world.query(sql`update connections set state = 'healthy', first_refused_at = null, last_error = null,
    state_reason = null where id = ${onX.connection_id}`);
});

const read = (account_id: string) => world.run('collect.account_activity', { account_id });
const account = (id: string) => world.find('accounts', id);
const user = (karma: number, created = '2024-03-01T00:00:00Z') =>
  world.put('hacker-news.firebaseio.com/v0/user/maker_one.json', {
    id: 'maker_one',
    created: Date.parse(created) / 1000,
    karma,
  });
const posted = (...hits: unknown[]) =>
  world.put('hn.algolia.com/api/v1/search_by_date', { hits, page: 0, nbPages: 1 });

describe('the activity of an account', () => {
  test('is read from the public profile: its age, its score, its posts and the share that promotes', async () => {
    const { app } = world;
    user(512);
    posted(
      hit('1', world.ago(day), 'I made Pad for this'),
      hit('2', world.ago(2 * day), 'See https://pad.example/docs for how'),
      hit('3', world.ago(3 * day), 'My launchpad is notpad.example'),
      hit('4', world.ago(4 * day), 'I agree with you'),
    );
    await app.as.member.ok('account.standing_check', { account_id: world.maker.id });
    const asked = app.fakes.jobs.of('collect.account_activity').at(-1);
    expect(asked?.payload).toMatchObject({ account_id: world.maker.id });
    expect(await read(world.maker.id)).toMatchObject([{ outcome: 'done' }]);
    const found = await account(world.maker.id);
    expect(found).toMatchObject({
      karma: 512,
      standing: 'good',
      promotional_share: '0.500',
      activity_read_at: world.now(),
      recent_activity: { days: 30, posts: 4, promotional: 2, last_post_at: world.ago(day).toISOString() },
    });
    const born = await world.query(sql`
      select created_on::text as day from accounts where id = ${world.maker.id}`);
    expect(born).toEqual([{ day: '2024-03-01' }]);

    await read(world.maker.id);
    expect(await account(world.maker.id)).toMatchObject({ standing: 'good', promotional_share: '0.500' });
    expect(await world.tasksAbout('account', world.maker.id)).toEqual([]);
  });

  test('says that an account under 30 days is new', async () => {
    user(3, '2027-01-01T00:00:00Z');
    posted();
    await read(world.maker.id);
    expect(await account(world.maker.id)).toMatchObject({
      standing: 'new',
      standing_reason: 'It is under 30 days old',
      promotional_share: '0.000',
    });
  });

  test('drops the standing when the score falls, holds its tasks and asks a person once', async () => {
    await world.query(sql`update accounts set karma = 100 where id = ${world.maker.id}`);
    const waits = await world.task({ venue_id: world.hn.id });
    user(60);
    posted();
    await read(world.maker.id);
    expect(await account(world.maker.id)).toMatchObject({
      karma: 60,
      standing: 'limited',
      standing_reason: 'The score of the account fell from 100 to 60.',
      recent_activity: { warned_at: world.now().toISOString() },
    });
    expect(await world.find('tasks', waits.id)).toMatchObject({ state: 'held' });
    await read(world.maker.id);
    // It stays limited until a person says that all is well.
    expect(await account(world.maker.id)).toMatchObject({ standing: 'limited' });
    expect(await world.tasksAbout('account', world.maker.id)).toMatchObject([{ state: 'needs_person' }]);
  });

  test('is unknown where the network shows nothing, and keeps what a person decided', async () => {
    const venue = await world.venue('linkedin', { name: 'LinkedIn' });
    const closed = await buildAccount(world.app.build, {
      org_id,
      venue_id: venue.id,
      owner_id: people.lin.membershipId,
      handle: 'lin',
      standing: 'good',
      promotional_share: '0.100',
      recent_activity: { days: 30, posts: 10, promotional: 1, cleared_at: '2027-01-02T09:00:00.000Z' },
    });
    await read(closed.id);
    expect(await account(closed.id)).toMatchObject({
      standing: 'unknown',
      promotional_share: null,
      recent_activity: { cleared_at: '2027-01-02T09:00:00.000Z' },
      activity_read_at: world.now(),
    });
    expect((await account(closed.id)).recent_activity).not.toHaveProperty('posts');
  });

  test('has no share when only a part of its posts could be read', async () => {
    user(512);
    world.put('hn.algolia.com/api/v1/search_by_date', (url: URL) =>
      answerWith({
        hits: [hit(String(Math.random()).slice(2, 9), world.ago(day), 'I made Pad')],
        page: Number(url.searchParams.get('page') ?? 0),
        nbPages: 9_999,
      }),
    );
    await read(world.maker.id);
    expect(await account(world.maker.id)).toMatchObject({ promotional_share: null, standing: 'good' });
  });

  test('is read again after a fault, and is unknown after the last try', async () => {
    await world.query(sql`update accounts set promotional_share = 0.1 where id = ${world.maker.id}`);
    world.put('hacker-news.firebaseio.com/v0/user/maker_one.json', () => answerWith({}, 503));
    expect(await read(world.maker.id)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await account(world.maker.id)).toMatchObject({ promotional_share: '0.100' });
    for (let look = 0; look < 6; look += 1) {
      await world.app.clock.advance(13 * hour);
      await world.moving(world.worker.work());
    }
    expect(await account(world.maker.id)).toMatchObject({ promotional_share: null, standing: 'unknown' });
  });

  test('is read each day for every account, with a connection or without', async () => {
    const ids = await findTargets(world, 'accounts');
    expect(ids).toContain(world.maker.id);
    expect(ids).toContain(onX.id);
  });
});

describe('the public profile of an account that no API shows', () => {
  const url = 'https://www.reddit.com/user/pad_maker/';
  let id: string;
  beforeAll(async () => {
    const venue = await world.venue('reddit', { name: 'Reddit', hosts: ['reddit.com'] });
    const made = await buildAccount(world.app.build, { org_id, venue_id: venue.id, handle: 'u/pad_maker' });
    ({ id } = made);
  });
  const thing = (kind: 't1' | 't3', n: number, at: Date, words: string) => `
    <div class="thing id-${kind}_${n}" data-fullname="${kind}_${n}" data-author="pad_maker"
      data-permalink="/r/notes/comments/${n}/" data-timestamp="${at.getTime()}">
      ${kind === 't3' ? `<a class="title" href="/r/notes/comments/${n}/">${words}</a>` : `<div class="usertext-body"><div class="md"><p>${words}</p></div></div>`}
    </div>`;
  const profile = (things: string, next: string | null = null) => `<html><body>
    <div class="titlebox"><h1>pad_maker</h1><span class="karma">1,204</span> post karma
    <span class="karma comment-karma">96</span> comment karma
    <span class="age">redditor for <time datetime="2024-02-03T10:00:00+00:00">2 years</time></span></div>
    <div id="siteTable">${things}</div>
    ${next === null ? '' : `<span class="next-button"><a href="${next}" rel="nofollow next">next</a></span>`}
    </body></html>`;

  test('gives its age, its score, its posts and its share', async () => {
    const next = `${url}?count=25&after=t1_2`;
    world.browser.serve(
      url,
      webPage(
        url,
        profile(
          thing('t1', 1, world.ago(day), 'I made Pad for this') +
            thing('t3', 2, world.ago(3 * day), 'How do you keep notes?'),
          next,
        ),
      ),
    );
    world.browser.serve(
      next,
      webPage(
        next,
        profile(
          thing('t1', 3, world.ago(9 * day), 'I agree with that') +
            thing('t1', 4, world.ago(20 * day), 'Paper is fine too') +
            thing('t1', 5, world.ago(40 * day), 'Pad again'),
          `${url}?count=50&after=t1_5`,
        ),
      ),
    );
    expect(await world.runOnPages('collect.account_activity', { account_id: id })).toMatchObject([
      { outcome: 'done' },
    ]);
    expect(await account(id)).toMatchObject({
      karma: 1300,
      standing: 'good',
      promotional_share: '0.250',
      recent_activity: { days: 30, posts: 4, promotional: 1, last_post_at: world.ago(day).toISOString() },
    });
    const born = await world.query(sql`select created_on::text as day from accounts where id = ${id}`);
    expect(born).toEqual([{ day: '2024-02-03' }]);
  });

  test('gives no share when it loads the rest of its list by itself', async () => {
    const post = `<shreddit-post id="t3_9" author="pad_maker" post-title="I made Pad" permalink="/r/a/comments/9/"
      created-timestamp="${world.ago(day).toISOString()}"></shreddit-post>`;
    world.browser.serve(
      url,
      webPage(
        url,
        `<html><body><h1>pad_maker</h1><p>Cake day February 3, 2024</p>${post}
        <faceplate-partial src="/more"></faceplate-partial></body></html>`,
      ),
    );
    await world.runOnPages('collect.account_activity', { account_id: id });
    expect(await account(id)).toMatchObject({
      standing: 'good',
      promotional_share: null,
      recent_activity: { last_post_at: world.ago(day).toISOString() },
    });
  });

  test('is unknown behind a sign-in', async () => {
    world.browser.serve(url, webPage(url, 'Log in', { status: 401 }));
    await world.runOnPages('collect.account_activity', { account_id: id });
    expect(await account(id)).toMatchObject({ standing: 'unknown', promotional_share: null, karma: null });
  });

  test.each([
    ['Joined March 2009', '2009-03-31'],
    ['Cake day January 3, 2020', '2020-01-03'],
    ['Member since 3 Jan 2020', '2020-01-03'],
    ['Joined on Feb 29, 2024', '2024-02-29'],
    ['Joined a club of makers', null],
  ])('%s', (text, day) => {
    expect(joinedOn(`dana\n${text}\nmore`)).toBe(day);
  });
});

describe('what counts as ours', () => {
  const shared = new Set([
    'play.google.com',
    'marketplace.visualstudio.com',
    'hub.docker.com',
    'short.example',
  ]);
  const places = (...addresses: string[]) =>
    new Set(addresses.flatMap((address) => placeOf(address, shared) ?? []));
  const carries = (text: string, ...addresses: string[]) =>
    isPromotional({ title: '', text, links: [] }, { names: [], places: places(...addresses), shared });
  const play = 'https://play.google.com/store/apps/details?id=example.pad';
  const code = 'https://marketplace.visualstudio.com/items?itemName=codonic.pad';

  test.each([
    ['the same app', `See ${play}&hl=en.`, play, true],
    [
      'another app',
      'Try https://play.google.com/store/apps/details?id=org.other.game it is fun',
      play,
      false,
    ],
    ['an app whose id begins the same', `${play}book`, play, false],
    ['another extension', 'https://marketplace.visualstudio.com/items?itemName=other.x', code, false],
    ['the same extension', `(${code})`, code, true],
    ['another image', 'hub.docker.com/r/codonic/padlock', 'https://hub.docker.com/r/codonic/pad', false],
    [
      'a page of the image',
      'hub.docker.com/r/codonic/pad/tags',
      'https://hub.docker.com/r/codonic/pad',
      true,
    ],
    ['another package', 'https://crates.io/crates/serde', 'https://crates.io/crates/pad', false],
    ['an issue of the repository', 'github.com/codonic/pad/issues/3', 'https://github.com/codonic/pad', true],
    ['another repository', 'github.com/codonic/padlock', 'https://github.com/codonic/pad', false],
    ['a name under the site', 'docs.pad.example/start', 'https://www.pad.example/', true],
    ['a site that ends the same', 'notpad.example/start', 'https://pad.example/', false],
    ['the short link of somebody else', 'https://short.example/zz9', 'https://short.example/ab1', false],
    ['the front page of a store', 'https://play.google.com/', play, false],
  ])('%s', (_what, text, address, answer) => {
    expect(carries(text, address)).toBe(answer);
  });

  test('takes the shared hosts from the places of the rulebook', async () => {
    await world.venue('docker_hub', { name: 'Docker Hub', hosts: ['hub.docker.com'] });
    await world.query(sql`update venues set hosts = '{hub.docker.com}' where network = 'docker_hub'`);
    const source = await buildProductSource(world.app.build, {
      org_id,
      product_id: world.pad.id,
      kind: 'documents',
      url: 'https://hub.docker.com/r/codonic/pad',
    });
    user(512);
    posted(
      hit('1', world.ago(day), 'I use https://hub.docker.com/r/library/postgres'),
      hit('2', world.ago(day), 'Pull hub.docker.com/r/codonic/pad'),
    );
    await read(world.maker.id);
    expect(await account(world.maker.id)).toMatchObject({
      recent_activity: { posts: 2, promotional: 1 },
    });
    await world.query(sql`delete from product_sources where id = ${source.id}`);
  });
});

describe('the numbers of a post on X', () => {
  const post = (values: object = {}) =>
    world.post({
      venue_id: onX.venue_id,
      account_id: onX.id,
      route: 'api',
      url: `https://x.com/codonic_pad/status/${x.ids.own}`,
      provider_ref: x.ids.own,
      state: 'live',
      verified_by: 'api',
      live_verified_at: world.now(),
      ...values,
    });
  const numbers = (placement_id: string) => world.run('collect.post_numbers', { placement_id });
  const tweets = `api.x.com/2/users/${x.me}/tweets`;

  test('are written once a day, and a day that has them is not paid for again', async () => {
    const { id } = await post();
    world.put(tweets, { data: [x.ownPost], meta: x.meta(1) });
    expect(await numbers(id)).toMatchObject([{ outcome: 'done' }]);
    const today = world.now().toISOString().slice(0, 10);
    expect(await world.numbers('placement.reactions', id)).toEqual([
      { kind: 'comments', value: 1, day: today },
      { kind: 'likes', value: 14, day: today },
      { kind: 'quotes', value: 1, day: today },
      { kind: 'reposts', value: 2, day: today },
      { kind: 'views', value: 903, day: today },
    ]);
    const paid = world.asked.length;
    await numbers(id);
    expect(world.asked).toHaveLength(paid);
    expect(await world.numbers('placement.reactions', id)).toHaveLength(5);
    expect(await findTargets(world, 'ownPosts')).toEqual([id]);
  });

  test('of a post that is gone are no zero, and the live check looks', async () => {
    const { id } = await post();
    world.put(tweets, { meta: x.meta(0) });
    const gone = x.problem('resource-not-found', 'Not Found Error', 'Could not find tweet', 200);
    world.put('api.x.com/2/tweets', { errors: [gone] });
    await world.worker.add('collect.post_numbers', { org_id, placement_id: id });
    const ends = await world.moving(world.worker.work());
    expect(ends.map(({ kind }) => kind)).toEqual(['collect.post_numbers', 'placement.check_live']);
    expect(await world.numbers('placement.reactions', id)).toEqual([]);
    expect(await world.find('placements', id)).toMatchObject({ state: 'live', missed_checks: 1 });
  });

  test('stop when the key is refused, and the second look says that the connection is lost', async () => {
    const { id } = await post();
    const { connection_id } = onX;
    world.put(tweets, () => answerWith({ title: 'Unauthorized' }, 401));
    world.put('api.x.com/2/usage/credits', () => answerWith({ title: 'Unauthorized' }, 401));
    world.put('api.x.com/2/oauth2/token', () => answerWith({ error: 'invalid_request' }, 400));
    expect(await numbers(id)).toMatchObject([{ outcome: 'failed' }]);
    expect(await world.numbers('placement.reactions', id)).toEqual([]);
    expect(await world.find('connections', connection_id)).toMatchObject({
      state: 'healthy',
      first_refused_at: world.now(),
      next_check_at: new Date(world.now().getTime() + 5 * minute),
    });
    await world.app.clock.advance(6 * minute);
    await world.run('connection.health_check', { connection_id });
    expect(await world.find('connections', connection_id)).toMatchObject({ state: 'lost' });
    // A lost connection is not asked again.
    const paid = world.asked.length;
    await numbers(id);
    expect(world.asked).toHaveLength(paid);
  });

  test('wait for the moment that X names, and use up no try', async () => {
    const { id } = await post();
    world.put(tweets, () =>
      answerWith({ title: 'Too Many Requests' }, 429, {
        'x-rate-limit-reset': String(world.now().getTime() / 1000 + 600),
      }),
    );
    expect(await numbers(id)).toMatchObject([{ outcome: 'waits' }]);
  });

  test('of an account that nobody reads, or of another network, are no work', async () => {
    const other = await world.post({ state: 'live', verified_by: 'api', live_verified_at: world.now() });
    expect(await numbers(other.id)).toMatchObject([{ outcome: 'done' }]);
    const loose = await post({ account_id: null });
    expect(await numbers(loose.id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked).toEqual([]);
  });
});

describe('a post on X that only its account shows', () => {
  test('is unread, and never removed, while strangers cannot open the page', async () => {
    const { id } = await world.post({
      venue_id: onX.venue_id,
      account_id: onX.id,
      route: 'api',
      url: `https://x.com/codonic_pad/status/${x.ids.own}`,
      provider_ref: x.ids.own,
    });
    world.put('api.x.com/2/tweets', { data: [x.ownPost] });
    await world.worker.add('placement.check_live', { org_id, placement_id: id });
    await world.moving(world.browser.workThrough(world.worker));
    const row = await world.find('placements', id);
    expect(row).toMatchObject({ state: 'recorded', missed_checks: 0, checks: [{ found: false, by: 'api' }] });
    expect((row.checks as { note: string }[])[0]?.note).toContain(
      'whether others see it could not be checked',
    );
  });
});
