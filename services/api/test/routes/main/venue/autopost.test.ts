import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { type JsonValue, json } from '@superseo/db';
import { buildBrowserProfile } from '@superseo/testing/builders/connections_browser';
import { buildApproval, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildAccount, buildOrgVenueOverride, buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

let app: TestApp;
const stored = (value: JsonValue) => json(value) as never;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const day = 86_400_000;
const ago = (days: number) => new Date(app.clock.now().getTime() - days * day);
let next = 0;
/** One of the four places. The network has one entry, so each test takes a community of it. */
const place = async (network: string, values: Parameters<typeof buildVenue>[1] = {}) => {
  next += 1;
  return buildVenue(app.build, {
    network,
    community: `c-${next}`,
    name: `Place of ${network} ${next}`,
    verify_state: 'verified',
    last_verified_at: ago(10),
    text_tier: 'brief_only',
    ...values,
  });
};
const sites = new Map<string, Promise<{ id: string }>>();
const site = (network: string) => {
  const held =
    sites.get(network) ?? buildVenue(app.build, { network, name: network, verify_state: 'verified' });
  sites.set(network, held);
  return held;
};
const account = async (network: string, values: object = {}) =>
  buildAccount(app.build, { org_id, venue_id: (await site(network)).id, ...values });
const overrideOf = (venue_id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .selectFrom('org_venue_overrides')
      .selectAll()
      .where('org_id', '=', org_id)
      .where('venue_id', '=', venue_id)
      .executeTakeFirst(),
  );
const words = async (input: { venue_id: string; account_id: string; is_on: boolean }): Promise<string> => {
  const answer = await app.as.admin.call('venue.autopost_set', input, { confirm: false });
  if (answer.status !== 'needs_confirm') throw new Error(`It did not ask: ${JSON.stringify(answer)}`);
  return JSON.stringify(answer);
};

describe('venue.autopost_set', () => {
  test('says what the place forbids and what the account risks before it goes on', async () => {
    const venue = await place('reddit', {
      automation_rule: 'No bots.',
      automation_rule_read_on: '2027-01-02',
      account_risk: 'The account can be banned.',
      self_promotion: 'banned',
      pacing: stored({ account_per_day: 4, account_per_week: 8 }),
    });
    const { id: account_id } = await account('reddit', { handle: 'u/omar' });
    const asked = { venue_id: venue.id, account_id, is_on: true };
    const said = await words(asked);
    for (const part of [
      'as u/omar',
      'No bots.',
      'read on 2027-01-02',
      'The account can be banned.',
      'never more than one post a day: at most 1 a day, and 4 in 7 days, and 1 in 28 days in this place',
      'still waits for a yes',
      'bans self-promotion',
      'not signed in yet',
    ])
      expect(said).toContain(part);
    // Nothing changed with the question.
    expect(await overrideOf(venue.id)).toBeUndefined();
    await buildBrowserProfile(app.build, { org_id, account_id, state: 'ready' });
    expect(await words(asked)).not.toContain('not signed in');
    const unread = await place('reddit');
    expect(await words({ ...asked, venue_id: unread.id })).toContain('was not read yet');
    expect(await words({ ...asked, is_on: false })).toContain('stops posting');
  });

  test('turns it on for one account, once, and has the drafts checked again', async () => {
    const venue = await place('hacker_news');
    const mine = await account('hacker_news');
    const other = await account('hacker_news');
    const asked = { venue_id: venue.id, account_id: mine.id, is_on: true };
    expect(await app.as.admin.ok('venue.autopost_set', asked)).toMatchObject({
      venue: { id: venue.id },
      account: { id: mine.id },
      is_on: true,
      post_route: 'browser',
      reply_route: 'browser',
      text_tier: 'draft_ok',
      standing_paused: [],
      requests_withdrawn: 0,
    });
    expect((await overrideOf(venue.id))?.autopost).toEqual({
      [mine.id]: { by: people.omar.membershipId, at: app.clock.now().toISOString() },
    });
    expect(app.fakes.jobs.of('runway.compute').length).toBeGreaterThan(0);
    expect(await app.as.viewer.ok('venue.get', { venue_id: venue.id })).toMatchObject({
      posts_as: [{ account: { id: mine.id } }],
    });
    const jobs = app.fakes.jobs.of('runway.compute').length;
    app.clock.advance(1000);
    await app.as.admin.ok('venue.autopost_set', asked);
    expect(app.fakes.jobs.of('runway.compute')).toHaveLength(jobs);
    await app.as.admin.ok('venue.autopost_set', { ...asked, account_id: other.id });
    expect(Object.keys((await overrideOf(venue.id))?.autopost as object).sort()).toEqual(
      [mine.id, other.id].sort(),
    );
    await app.as.admin.ok('venue.autopost_set', { ...asked, is_on: false });
    expect(Object.keys((await overrideOf(venue.id))?.autopost as object)).toEqual([other.id]);
  });

  test('on X it is for replies alone', async () => {
    const venue = await place('x', { post_route: 'api', reply_route: 'by_hand' });
    expect(
      await app.as.admin.ok('venue.autopost_set', {
        venue_id: venue.id,
        account_id: (await account('x')).id,
        is_on: true,
      }),
    ).toMatchObject({ post_route: 'api', reply_route: 'browser' });
  });

  test('off withdraws what waits, and pauses the standing approval of the account', async () => {
    const venue = await place('product_hunt', { text_tier: 'assisted_draft' });
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const mine = await account('product_hunt');
    const other = await account('product_hunt');
    const since = { by: people.omar.membershipId, at: ago(3).toISOString() };
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: venue.id,
      autopost: stored({ [mine.id]: since, [other.id]: since }),
    });
    const waits = (account_id: string, values: object = {}) =>
      buildApproval(app.build, {
        org_id,
        product_id,
        venue_id: venue.id,
        account_id,
        route: 'browser',
        ...values,
      });
    const mineWaits = await waits(mine.id);
    const otherWaits = await waits(other.id);
    const byApi = await waits(mine.id, { route: 'api' });
    const standing = (account_id: string) =>
      buildStandingApproval(app.build, {
        org_id,
        product_id,
        venue_id: venue.id,
        account_id,
        kind: 'browser_post',
        state: 'active',
        given_at: ago(2),
        starts_at: ago(2),
        given_by: people.omar.membershipId,
        examples: stored(['a', 'b', 'c']),
      });
    const mineStands = await standing(mine.id);
    const otherStands = await standing(other.id);
    const answer = await app.as.admin.ok('venue.autopost_set', {
      venue_id: venue.id,
      account_id: mine.id,
      is_on: false,
    });
    expect(answer).toMatchObject({
      is_on: false,
      post_route: 'by_hand',
      reply_route: 'by_hand',
      text_tier: 'assisted_draft',
      standing_paused: [mineStands.id],
      requests_withdrawn: 1,
    });
    expect(await app.find('approvals', mineWaits.id)).toMatchObject({ state: 'cancelled' });
    for (const { id } of [otherWaits, byApi])
      expect(await app.find('approvals', id)).toMatchObject({ state: 'pending' });
    expect(await app.find('standing_approvals', mineStands.id)).toMatchObject({ state: 'paused' });
    expect(await app.find('standing_approvals', otherStands.id)).toMatchObject({ state: 'active' });
  });

  test('of a whole site holds in each of its communities, until one has a switch of its own', async () => {
    const whole = await site('hacker_news');
    const [one, two, three] = [
      await place('hacker_news'),
      await place('hacker_news'),
      await place('hacker_news'),
    ];
    const mine = await account('hacker_news');
    const set = (venue_id: string, is_on: boolean) =>
      app.as.admin.ok('venue.autopost_set', { venue_id, account_id: mine.id, is_on });
    const ours = async (venue_id: string) => {
      const { posts_as, autopost } = await app.as.viewer.ok('venue.get', { venue_id });
      return {
        posts: posts_as.find((each) => each.account.id === mine.id)?.is_of_network ?? null,
        shown: autopost?.accounts.find((each) => each.account.id === mine.id),
      };
    };
    expect(await words({ venue_id: whole.id, account_id: mine.id, is_on: true })).toContain(
      'each of its communities',
    );
    await set(whole.id, true);
    expect(await ours(one.id)).toMatchObject({ posts: true, shown: { is_on: true, is_of_network: true } });
    expect(await set(one.id, false)).toMatchObject({ is_on: false, post_route: 'by_hand' });
    expect(await ours(one.id)).toMatchObject({ posts: null, shown: { is_on: false, is_of_network: false } });
    expect(await ours(two.id)).toMatchObject({ posts: true });
    // The one that has its own switch keeps it when the site's is turned off.
    await set(three.id, true);
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const waits = (venue_id: string) =>
      buildApproval(app.build, { org_id, product_id, venue_id, account_id: mine.id, route: 'browser' });
    const [inTwo, inThree] = [await waits(two.id), await waits(three.id)];
    expect(await set(whole.id, false)).toMatchObject({ is_on: false, requests_withdrawn: 1 });
    expect(await app.find('approvals', inTwo.id)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('approvals', inThree.id)).toMatchObject({ state: 'pending' });
    expect(await ours(two.id)).toMatchObject({ posts: null });
    expect(await ours(three.id)).toMatchObject({
      posts: false,
      shown: { is_on: true, is_of_network: false },
    });
    // The "off" of a community outlives the next "on" of the site.
    await set(whole.id, true);
    expect(await ours(one.id)).toMatchObject({ posts: null });
    await set(whole.id, false);
  });

  test('leaves what waits where the organization set the route to Browser itself', async () => {
    const venue = await place('reddit');
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const mine = await account('reddit');
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: venue.id,
      post_route: 'browser',
      autopost: stored({ [mine.id]: { by: people.omar.membershipId, at: ago(1).toISOString() } }),
    });
    const waits = await buildApproval(app.build, {
      org_id,
      product_id,
      venue_id: venue.id,
      account_id: mine.id,
      route: 'browser',
    });
    expect(
      await app.as.admin.ok('venue.autopost_set', { venue_id: venue.id, account_id: mine.id, is_on: false }),
    ).toMatchObject({ requests_withdrawn: 0, post_route: 'browser' });
    expect(await app.find('approvals', waits.id)).toMatchObject({ state: 'pending' });
  });

  test('refuses a place without the switch, and an account that is not there', async () => {
    const venue = await place('reddit');
    const refused = async (input: object) =>
      app.as.admin.refused('venue.autopost_set', {
        venue_id: venue.id,
        account_id: (await account('reddit')).id,
        is_on: true,
        ...input,
      });
    expect(await refused({ venue_id: (await place('linkedin')).id })).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('none of them') },
    });
    expect(await refused({ account_id: (await account('x')).id })).toMatchObject({
      reason: 'invalid',
      field: 'account_id',
    });
    expect(await refused({ account_id: missing })).toMatchObject({ reason: 'not_found' });
    const gone = await account('reddit', { removed_at: ago(1) });
    expect(await refused({ account_id: gone.id })).toMatchObject({ reason: 'state' });
    expect(
      await app.as.admin.ok('venue.autopost_set', { venue_id: venue.id, account_id: gone.id, is_on: false }),
    ).toMatchObject({ is_on: false });
  });
});
