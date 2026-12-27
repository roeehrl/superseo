import { people } from '@superseo/api/testing';
import { buildProductSource } from '@superseo/testing/builders/product';
import { buildAccount } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import * as x from '../../../packages/connectors/test/x.recordings.ts';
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
