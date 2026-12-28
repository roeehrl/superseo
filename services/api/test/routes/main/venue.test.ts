import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import { type JsonValue, json } from '@superseo/db';
import { buildDraft, buildPlacement, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildVenueListing } from '@superseo/testing/builders/search_answers';
import {
  buildAccount,
  buildOpportunity,
  buildOrgVenueOverride,
  buildProductVenue,
  buildVenue,
  buildVenueRequest,
  buildVenueVerification,
} from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
/** The builders take what the database gives back, and an array has to be written as text. */
const stored = (value: JsonValue) => json(value) as never;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const day = 86_400_000;

beforeAll(async () => {
  app = await createTestApp({ fake: ['connectors'] });
  app.fakes.connectors.answer(() => ({ posts: [], next_until: null }));
});
afterAll(() => app.close());

const verified = { verify_state: 'verified', last_verified_at: new Date('2027-01-02T09:00:00Z') } as const;
/** A place with posts through an API, whose own rules are known. */
const openPlace = (values: Parameters<typeof buildVenue>[1] = {}) =>
  buildVenue(app.build, {
    ...verified,
    listen_route: 'api',
    post_route: 'api',
    reply_route: 'api',
    text_tier: 'draft_ok',
    ...values,
  });
const product = () => buildProduct(app.build, { org_id });
const ago = (days: number) => new Date(app.clock.now().getTime() - days * day);

const pair = async () => ({ product_id: (await product()).id, venue_id: (await openPlace()).id });

conforms(
  'main',
  'venue',
  () => app,
  {
    'venue.list': () => ({}),
    'venue.get': async () => ({ venue_id: (await openPlace()).id }),
    'venue.search': async () => ({
      venue_id: await hackerNews(),
      query: 'cookie banner',
    }),
    'venue.listen_set': async () => ({ ...(await pair()), queries: [{ query: 'cookie banner' }] }),
    'venue.listen_get': pair,
    'venue.product_set': async () => ({ ...(await pair()), state: 'active' }),
    'venue.report': async () => ({ venue_id: (await openPlace()).id, rule: 'No links in a first post.' }),
    'venue.request_add': () => ({ name: `Place asked for ${app.build.next()}` }),
    'venue.override_set': async () => ({ venue_id: (await openPlace()).id, text_tier: 'brief_only' }),
    'venue.autopost_set': async () => {
      const { id: venue_id } = await reddit();
      return { venue_id, account_id: (await buildAccount(app.build, { org_id, venue_id })).id, is_on: true };
    },
    'venue.opportunity_list': () => ({}),
    'venue.opportunity_get': async () => ({ opportunity_id: (await conversation()).id }),
    'venue.opportunity_add': async () => {
      await reddit();
      return {
        product_id: (await product()).id,
        url: `https://www.reddit.com/r/webdev/comments/t${app.build.next()}/a_thread/`,
      };
    },
    'venue.opportunity_queue': async () => ({ opportunity_id: (await conversation({ fit: '0.80' })).id }),
    'venue.opportunity_dismiss': async () => ({
      opportunity_id: (await conversation()).id,
      reason: 'not_a_fit',
    }),
    'venue.listing_list': () => ({}),
    'venue.listing_check': async () => ({
      listing_id: (
        await buildVenueListing(app.build, {
          org_id,
          ...(await pair()),
          url: 'https://list.example/fernlight',
        })
      ).id,
    }),
  },
  {
    shared: ['venue.get', 'venue.search', 'venue.report', 'venue.override_set'],
  },
);

const conversation = async (values: object = {}) =>
  buildOpportunity(app.build, { org_id, ...(await pair()), ...values });

let site: Promise<{ id: string }> | undefined;
function reddit() {
  site ??= openPlace({ network: 'reddit', name: 'Reddit', reply_route: 'by_hand' });
  return site;
}

let hn: string | undefined;
async function hackerNews(): Promise<string> {
  hn ??= (await openPlace({ network: 'hacker_news', name: 'Hacker News' })).id;
  return hn;
}

describe('venue.list', () => {
  test('answers what holds for the organization, beside what the entry says', async () => {
    const network = `net-${app.build.next()}`;
    const site = await openPlace({
      network,
      community: 'site',
      name: 'A site',
      pacing: stored({ account_per_week: 2 }),
      rules: stored(['No links', { text: 'Say who you are', source_url: 'https://a.example/rules' }]),
      account_gates: stored({ age_days: 30, karma: 'unknown' }),
      self_promotion: 'limited',
    });
    await buildVenue(app.build, {
      network,
      community: 'late',
      name: 'Not verified',
      post_route: 'api',
      reply_route: 'browser',
      text_tier: 'draft_ok',
      pacing: stored({ account_per_day: 5, community: { posts: 1, days: 30 } }),
    });
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: site.id,
      reply_route: 'by_hand',
      route_set_by: people.omar.membershipId,
      route_set_at: app.clock.now(),
      text_tier: 'assisted_draft',
      tightened_by: people.omar.membershipId,
      tightened_at: app.clock.now(),
    });
    const { items } = await app.as.viewer.ok('venue.list', { networks: [network] });
    expect(items.map(({ name }) => name).sort()).toEqual(['A site', 'Not verified']);
    const row = items.find(({ id }) => id === site.id);
    expect(row).toMatchObject({
      post_route: 'api',
      reply_route: 'by_hand',
      text_tier: 'assisted_draft',
      rulebook: { reply_route: 'api', text_tier: 'draft_ok' },
      self_promotion: 'limited',
      rules: [
        { text: 'No links', source_url: null },
        { text: 'Say who you are', source_url: 'https://a.example/rules' },
      ],
      account_gates: { age_days: 30, karma: 'unknown' },
      pacing: {
        account_per_day: 1,
        account_per_week: 2,
        minutes_after_last_post: 30,
        community: { posts: 1, days: 14, links: null },
        promotional_share: { percent: 20, is_under: false, days: 30 },
        brand_share_percent: 40,
        is_stated: true,
      },
      verification: {
        state: 'verified',
        last_verified_at: '2027-01-02T09:00:00.000Z',
        next_at: '2027-04-02T09:00:00.000Z',
        due_at: null,
      },
      override: {
        text_tier: 'assisted_draft',
        pacing: null,
        tightened: { by: { name: 'Omar Haddad' } },
        paused: null,
        routes: { reply_route: 'by_hand' },
        routes_set: { by: { name: 'Omar Haddad' } },
      },
      is_paused: false,
      posts_as_you: null,
      posts_as: [],
    });
    // Nobody verified it: by hand, not Draft ok, and none of its looser limits. It takes the network's override.
    expect(items.find(({ id }) => id !== site.id)).toMatchObject({
      post_route: 'by_hand',
      reply_route: 'by_hand',
      text_tier: 'assisted_draft',
      pacing: { account_per_day: 1, community: { posts: 1, days: 30 } },
      override: null,
      verification: { state: 'unverified', next_at: null },
    });
    // The other organization has none of this.
    const other = await app.other.ok('venue.list', { networks: [network] });
    expect(other.items.find(({ id }) => id === site.id)).toMatchObject({
      reply_route: 'api',
      text_tier: 'draft_ok',
      override: null,
    });
  });

  test('filters by the route in force, the words, the state, the override and what changed', async () => {
    const network = `net-${app.build.next()}`;
    const plain = await openPlace({ network, community: 'plain', name: '100% plain' });
    const routed = await openPlace({ network, community: 'routed', name: 'Routed' });
    const due = await openPlace({
      network,
      community: 'due',
      name: 'Due',
      verify_state: 'due',
      due_at: ago(1),
    });
    const change = (id: string, days: number, more: object = {}) =>
      buildVenueVerification(app.build, {
        venue_id: id,
        result: 'tightened',
        diff: stored({ before: { links_max: 2, tags: [] }, after: { links_max: 0, tags: [] } }),
        applied_provisionally: true,
        applied_at: ago(days),
        finished_at: ago(days),
        ...more,
      });
    const recent = await change(plain.id, 27);
    await change(routed.id, 29);
    await change(due.id, 2, { decision: 'rejected' });
    await buildOrgVenueOverride(app.build, { org_id, venue_id: routed.id, post_route: 'browser' });
    await buildOrgVenueOverride(app.build, { org_id, venue_id: plain.id });
    const names = async (input: object) =>
      (await app.as.viewer.ok('venue.list', { networks: [network], ...input })).items
        .map(({ name }) => name)
        .sort();
    expect(await names({ route: 'browser' })).toEqual(['Routed']);
    expect(await names({ route: 'api' })).toEqual(['100% plain', 'Due', 'Routed']);
    expect(await names({ q: '0% PL' })).toEqual(['100% plain']);
    expect(await names({ q: 'routed' })).toEqual(['Routed']);
    expect(await names({ verify_states: ['due'] })).toEqual(['Due']);
    expect(await names({ overridden: true })).toEqual(['Routed']);
    const { items } = await app.as.viewer.ok('venue.list', { networks: [network], changed: true });
    expect(items).toMatchObject([
      {
        id: plain.id,
        changes: [
          {
            id: recent.id,
            what: 'tightened',
            in_review: true,
            fields: [{ field: 'links_max', before: 2, after: 0 }],
          },
        ],
      },
    ]);
  });

  test('puts the places of a product first, goes on over pages, and shows an agent its own ties', async () => {
    const network = `net-${app.build.next()}`;
    const [mine, theirs] = [await product(), await product()];
    const places = [];
    for (const community of ['a', 'b', 'c']) {
      places.push(await openPlace({ network, community, name: community }));
      app.clock.advance(1000);
    }
    const [a, b] = places;
    await buildProductVenue(app.build, {
      org_id,
      product_id: mine.id,
      venue_id: a?.id ?? '',
      state: 'active',
      fit: '0.80',
      set_by: people.lin.membershipId,
    });
    await buildProductVenue(app.build, { org_id, product_id: theirs.id, venue_id: b?.id ?? '' });
    const read = async (input: object, caller: Pick<typeof app.as.viewer, 'ok'> = app.as.viewer) =>
      caller.ok('venue.list', { networks: [network], ...input });
    const first = await read({ product_id: mine.id, limit: 2 });
    expect(first.items.map(({ name }) => name)).toEqual(['a', 'c']);
    expect(first.items[0]?.ties).toMatchObject([
      { product_id: mine.id, state: 'active', fit: 0.8, set_by: { name: 'Lin Wei' } },
    ]);
    const second = await read({ product_id: mine.id, limit: 2, cursor: first.next_cursor ?? '' });
    expect(second.items.map(({ name }) => name)).toEqual(['b']);
    expect(second.items[0]?.ties).toEqual([]);
    expect(second.next_cursor).toBeNull();
    expect((await read({ product_id: mine.id, tied: true })).items.map(({ name }) => name)).toEqual(['a']);
    expect((await read({ tied: true })).items.map(({ name }) => name)).toEqual(['b', 'a']);
    expect((await read({ tie_states: ['watching'] })).items.map(({ name }) => name)).toEqual(['b']);
    const agent = app.platformAgent('planner', { productId: mine.id });
    const seen = await agent.ok('venue.list', { networks: [network], limit: 100 });
    expect(seen.items.map(({ name }) => name)).toEqual(['a', 'c', 'b']);
    expect(JSON.stringify(seen)).not.toContain(theirs.id);
    expect(await agent.refused('venue.list', { product_id: theirs.id })).toMatchObject({ reason: 'scope' });
    expect(await app.as.viewer.refused('venue.list', { cursor: 'bm90aGluZw' })).toMatchObject({
      reason: 'invalid',
      field: 'cursor',
    });
  });
});

describe('venue.get', () => {
  test('answers the entry, what is left of the pace, and the last check', async () => {
    const network = `net-${app.build.next()}`;
    const owner = await openPlace({ network, name: 'The network' });
    const place = await openPlace({
      network,
      community: 'makers',
      name: 'Makers',
      tier_reason: 'Its rules allow it',
      works_there: 'A story of one bug',
      gets_removed: 'A bare link',
      disclosure_maker: stored({ required: true, how: 'Say you made it' }),
      browser_rule: stored({}),
      observations: stored([
        { kind: 'removal', on: '2027-01-05' },
        { kind: 'removal', on: '2027-01-08' },
      ]),
      pacing: stored({ account_per_day: 2, account_per_week: 3, community: { posts: 2, days: 10 } }),
      links_max: 1,
    });
    const { id: product_id } = await product();
    const account = await buildAccount(app.build, {
      org_id,
      venue_id: owner.id,
      handle: 'dana',
      recent_activity: stored({ posts: 8, promotional: 1 }),
      activity_read_at: ago(3),
    });
    const placed = (days: number, more: object = {}) =>
      buildPlacement(app.build, {
        org_id,
        product_id,
        venue_id: place.id,
        account_id: account.id,
        is_promotional: true,
        posted_at: ago(days),
        ...more,
      });
    const older = await placed(5);
    await placed(2);
    // An answer in one's own thread and a post that promotes nothing take no room.
    await placed(1, { parent_placement_id: older.id });
    await placed(0.01, { is_promotional: false });
    const run_id = randomUUID();
    await buildVenueVerification(app.build, {
      venue_id: place.id,
      result: 'no_change',
      run_id,
      finished_at: ago(10),
    });
    await buildVenueVerification(app.build, { venue_id: place.id, result: 'pending' });

    const venue = await app.as.viewer.ok('venue.get', { venue_id: place.id });
    expect(venue).toMatchObject({
      tier_reason: 'Its rules allow it',
      works_there: 'A story of one bug',
      gets_removed: 'A bare link',
      disclosure_maker: { required: true, how: 'Say you made it' },
      disclosure_ai: null,
      browser_rule: { hosts: [], may_write: false },
      links_max: 1,
      unexplained_removals: { count: 2, last_on: '2027-01-08' },
      last_check: { run_id, result: 'no_change' },
      autopost: null,
      posts_as_you: null,
    });
    expect(venue.pace_left?.community).toEqual({
      most: 2,
      days: 10,
      used: 2,
      left: 0,
      free_at: new Date(older.posted_at.getTime() + 10 * day).toISOString(),
    });
    expect(venue.pace_left?.accounts).toMatchObject([
      {
        account: { handle: 'dana' },
        per_day: { most: 2, used: 0, left: 2, free_at: null },
        per_week: { most: 3, used: 2, left: 1 },
        posts_as_you: null,
        // Read three days ago with one of eight, and three more since, two of them promotional.
        share_percent: 27,
        share_percent_most: 20,
      },
    ]);
    const until = venue.pace_left?.accounts[0]?.gap_until ?? '';
    expect(Date.parse(until)).toBe(ago(0.01).getTime() + 30 * 60_000);
  });

  test('says of one of the four sites who the platform posts as, the risk, and half the pace', async () => {
    const site = await openPlace({
      network: 'product_hunt',
      name: 'Product Hunt',
      pacing: stored({ community: { posts: 1, days: 14 } }),
      post_route: 'by_hand',
      reply_route: 'by_hand',
      automation_rule: 'No automated posts.',
      automation_rule_read_on: '2027-01-02',
      account_risk: 'The account can be closed.',
    });
    const on = await buildAccount(app.build, { org_id, venue_id: site.id, handle: 'on' });
    app.clock.advance(1000);
    const off = await buildAccount(app.build, { org_id, venue_id: site.id, handle: 'off' });
    await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: site.id,
      autopost: stored({ [on.id]: { by: people.omar.membershipId, at: app.clock.now().toISOString() } }),
    });
    const { id: product_id } = await product();
    await buildPlacement(app.build, {
      org_id,
      product_id,
      venue_id: site.id,
      account_id: on.id,
      route: 'browser',
      posted_at: ago(0.5),
    });
    const venue = await app.as.viewer.ok('venue.get', { venue_id: site.id });
    expect(venue).toMatchObject({
      posts_as_you: true,
      posts_as: [{ account: { id: on.id }, set_by: { name: 'Omar Haddad' } }],
      // The switch is no route and no tier of the entry for everybody else.
      post_route: 'by_hand',
      override: null,
      autopost: {
        what: 'Posts and replies',
        accounts: [
          { account: { id: on.id }, is_on: true, set_by: { name: 'Omar Haddad' } },
          { account: { id: off.id }, is_on: false, set_by: null, set_at: null },
        ],
        automation_rule: 'No automated posts.',
        automation_rule_read_on: '2027-01-02',
        account_risk: 'The account can be closed.',
        pace: {
          account_per_day: 1,
          account_per_week: { posts: 1, days: 7 },
          community: { posts: 1, days: 28 },
        },
      },
    });
    const [first, second] = venue.pace_left?.accounts ?? [];
    expect(first?.posts_as_you).toMatchObject({
      most: 1,
      used: 1,
      left: 0,
      free_at: ago(-0.5).toISOString(),
    });
    expect(first?.per_week.most).toBe(1);
    expect(second).toMatchObject({ posts_as_you: null, per_week: { most: 3 } });
  });

  describe('what is left of the pace', () => {
    const left = async (venue_id: string) => {
      const { pace_left } = await app.as.viewer.ok('venue.get', { venue_id });
      if (pace_left === null) throw new Error('Nobody posts there');
      return pace_left;
    };
    /** Nothing it reads of an account limits it: the account was read an hour ago. */
    const readAccount = (venue_id: string, values: object = {}) =>
      buildAccount(app.build, {
        org_id,
        venue_id,
        activity_read_at: ago(0.05),
        recent_activity: stored({ posts: 40, promotional: 1 }),
        ...values,
      });

    test('a community has half of it for an account that the platform posts as, and all of it for others', async () => {
      const whole = { id: await hackerNews() };
      const mine = await readAccount(whole.id, { handle: 'mine' });
      app.clock.advance(1000);
      const other = await readAccount(whole.id, { handle: 'other' });
      const inside = await openPlace({ network: 'hacker_news', community: 'halved', name: 'Halved' });
      await buildOrgVenueOverride(app.build, {
        org_id,
        venue_id: inside.id,
        autopost: stored({ [mine.id]: { by: people.omar.membershipId, at: app.clock.now().toISOString() } }),
      });
      // One in 14 days is one in 28 for the first, and this one is 20 days old.
      await buildPlacement(app.build, {
        org_id,
        product_id: (await product()).id,
        venue_id: inside.id,
        account_id: other.id,
        posted_at: ago(20),
      });
      const { community, accounts } = await left(inside.id);
      expect(community).toMatchObject({ days: 14, used: 0, left: 1 });
      const of = (id: string) => accounts.find(({ account }) => account.id === id)?.community;
      expect(of(mine.id)).toMatchObject({ days: 28, used: 1, left: 0, free_at: ago(-8).toISOString() });
      expect(of(other.id)).toMatchObject({ days: 14, used: 0, left: 1 });
    });

    test('counts links apart where the place does, and one kind closes the other', async () => {
      const pacing = stored({ community: { posts: 1, days: 60, links: 3 } });
      const { id: product_id } = await product();
      const posted = async (venue_id: string, live_text: string, days: number) =>
        buildPlacement(app.build, { org_id, product_id, venue_id, live_text, posted_at: ago(days) });
      const links = await openPlace({ pacing });
      await posted(links.id, 'More at https://codonic.example/a', 10);
      await posted(links.id, 'More at www.codonic.example', 20);
      expect(await left(links.id)).toMatchObject({
        community: { most: 1, left: 0, free_at: ago(-50).toISOString() },
        community_links: { most: 3, used: 2, left: 1 },
      });
      const mention = await openPlace({ pacing });
      await posted(mention.id, 'We make one of these', 10);
      expect(await left(mention.id)).toMatchObject({
        community: { most: 1, used: 1, left: 0 },
        community_links: { most: 3, used: 0, left: 0, free_at: ago(-50).toISOString() },
      });
      expect((await left((await openPlace()).id)).community_links).toBeNull();
    });

    test('gives an account that cannot be read no more than the defaults', async () => {
      const venue = await openPlace({ pacing: stored({ account_per_day: 5, account_per_week: 20 }) });
      const unread = await buildAccount(app.build, { org_id, venue_id: venue.id });
      app.clock.advance(1000);
      const known = await readAccount(venue.id);
      const { accounts } = await left(venue.id);
      const of = (id: string) => accounts.find(({ account }) => account.id === id);
      expect(of(unread.id)).toMatchObject({ per_day: { most: 1 }, per_week: { most: 3 } });
      expect(of(known.id)).toMatchObject({ per_day: { most: 5 }, per_week: { most: 20 } });
    });
  });

  test('names the standing approvals that wait until a person has read the change', async () => {
    const place = await openPlace();
    const [mine, theirs] = [await product(), await product()];
    const paused = (product_id: string, more: object = {}) =>
      buildStandingApproval(app.build, {
        org_id,
        product_id,
        venue_id: place.id,
        state: 'paused',
        trip: 'rule_changed',
        paused_at: app.clock.now(),
        given_at: ago(1),
        starts_at: ago(1),
        given_by: people.omar.membershipId,
        examples: stored(['a', 'b', 'c']),
        ...more,
      });
    const own = await paused(mine.id);
    const other = await paused(theirs.id);
    await paused((await product()).id, {
      rule_read_at: app.clock.now(),
    });
    const venue = await app.as.viewer.ok('venue.get', { venue_id: place.id });
    expect([...venue.waiting_for_reading].sort()).toEqual([own.id, other.id].sort());
    const agent = app.platformAgent('supervisor', { productId: mine.id });
    expect((await agent.ok('venue.get', { venue_id: place.id })).waiting_for_reading).toEqual([own.id]);
  });

  test('has no pace of posts for mail, a store or the product’s own site', async () => {
    const mail = await openPlace({ network: 'email', name: 'Mail', pacing: stored({ messages_most: 4 }) });
    expect(await app.as.viewer.ok('venue.get', { venue_id: mail.id })).toMatchObject({
      pace_left: null,
      pacing: { account_per_day: null, community: null, messages_most: 4, listing_change: null },
    });
    const store = await openPlace({ network: 'chrome_web_store', name: 'Store' });
    expect(await app.as.viewer.ok('venue.get', { venue_id: store.id })).toMatchObject({
      pace_left: null,
      pacing: { listing_change: { changes: 1, days: 28 }, is_stated: false },
    });
    const site = await openPlace({ network: 'own_site', name: 'Own site' });
    expect((await app.as.viewer.ok('venue.get', { venue_id: site.id })).pacing).toMatchObject({
      open_pull_requests_most: 3,
    });
  });

  test('refuses a place that is not there', async () => {
    expect(await app.as.viewer.refused('venue.get', { venue_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('venue.report', () => {
  test('keeps the rule as read, makes the entry due and has it read again once', async () => {
    const place = await openPlace();
    const input = { venue_id: place.id, rule: 'Only on Fridays.', url: 'https://a.example/rules' };
    const answer = await app.as.member.ok('venue.report', input);
    expect(answer).toMatchObject({
      request: {
        kind: 'report',
        venue: { id: place.id },
        name: place.name,
        detail: 'Only on Fridays.',
        url: 'https://a.example/rules',
        state: 'asked',
        answer: null,
        asked: { by: { name: 'Lin Wei' } },
      },
      verify_state: 'due',
    });
    expect(await app.find('venues', place.id)).toMatchObject({
      verify_state: 'due',
      due_at: app.clock.now(),
    });
    expect((await app.events()).filter(({ name }) => name === 'venue.check_due').length).toBeGreaterThan(0);
    const queued = () =>
      app.fakes.jobs
        .of('research.verify')
        .filter(({ payload }) => (payload as { venue_id: string }).venue_id === place.id);
    expect(queued()[0]).toMatchObject({ key: `research.verify:${place.id}` });
    // It is due already, and a second report is still kept.
    await app.as.member.ok('venue.report', { ...input, rule: 'And never twice.' });
    expect((await app.find('venues', place.id))?.verify_state).toBe('due');
    expect(await app.as.member.refused('venue.report', { ...input, venue_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('leaves an entry that was never verified as it is', async () => {
    const place = await openPlace({ verify_state: 'unverified', last_verified_at: null });
    const answer = await app.as.member.ok('venue.report', { venue_id: place.id, rule: 'No links.' });
    expect(answer.verify_state).toBe('unverified');
  });
});

describe('what the organization asked for', () => {
  test('every member sees it, and what became of it', async () => {
    const place = await openPlace();
    const { id } = await app.as.member.ok('venue.request_add', { name: 'A place we want' });
    const { request } = await app.as.member.ok('venue.report', { venue_id: place.id, rule: 'No links.' });
    const seen = async () => (await app.as.viewer.ok('venue.list', {})).requests;
    expect((await seen()).find((one) => one.id === id)).toMatchObject({
      kind: 'add',
      name: 'A place we want',
      state: 'asked',
      asked: { by: { name: 'Lin Wei' } },
    });
    expect((await app.as.viewer.ok('venue.get', { venue_id: place.id })).reports).toMatchObject([
      { id: request.id, detail: 'No links.', state: 'asked' },
    ]);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('venue_requests')
        .set({ state: 'answered', answer: 'It is in the rulebook now.', answered_at: app.clock.now() })
        .where('id', 'in', [id, request.id])
        .execute(),
    );
    expect((await seen()).find((one) => one.id === id)).toMatchObject({
      state: 'answered',
      answer: 'It is in the rulebook now.',
    });
    expect((await app.as.viewer.ok('venue.get', { venue_id: place.id })).reports).toEqual([]);
    const others = await app.other.ok('venue.list', {});
    expect(others.requests.map((one) => one.id)).not.toContain(id);
    // On the first page alone.
    const first = await app.as.viewer.ok('venue.list', { limit: 1 });
    expect(first.requests.length).toBeGreaterThan(0);
    const next = await app.as.viewer.ok('venue.list', { limit: 1, cursor: first.next_cursor ?? '' });
    expect(next.requests).toEqual([]);
  });
});

describe('venue.request_add', () => {
  test('takes two places of one name for two, by their addresses', async () => {
    const ask = async (name: string, url?: string) =>
      (await app.as.member.ok('venue.request_add', { name, ...(url === undefined ? {} : { url }) })).id;
    const first = await ask('Founders', 'https://founders-a.example/');
    const second = await ask('Founders', 'https://founders-b.example/');
    expect(second).not.toBe(first);
    expect(await ask('founders', 'https://www.founders-b.example')).toBe(second);
    await openPlace({ name: 'Shipwrights', url: 'https://makers-a.example/' });
    await ask('Shipwrights', 'https://makers-b.example/');
    expect(await app.as.member.refused('venue.request_add', { name: 'Shipwrights' })).toMatchObject({
      reason: 'state',
    });
  });

  test('asks once, and answers the open request to who asks again', async () => {
    const asked = await app.as.member.ok('venue.request_add', {
      name: 'Tiny Forum',
      url: 'https://www.tiny.example/',
      detail: 'Many of our users',
    });
    expect(asked).toMatchObject({
      kind: 'add',
      venue: null,
      name: 'Tiny Forum',
      url: 'https://www.tiny.example/',
      detail: 'Many of our users',
      state: 'asked',
      asked: { by: { name: 'Lin Wei' } },
    });
    const again = await app.as.admin.ok('venue.request_add', {
      name: 'The tiny one',
      url: 'http://TINY.example',
    });
    expect(again.id).toBe(asked.id);
    expect((await app.as.member.ok('venue.request_add', { name: 'tiny forum' })).id).toBe(asked.id);
    // What another organization asked is its own.
    expect((await app.other.ok('venue.request_add', { name: 'Tiny Forum' })).id).not.toBe(asked.id);
    const answered = await buildVenueRequest(app.build, { org_id, name: 'Old Forum', state: 'answered' });
    expect((await app.as.member.ok('venue.request_add', { name: 'Old Forum' })).id).not.toBe(answered.id);
  });

  test('refuses a place that the rulebook has, by its name or its address', async () => {
    const place = await openPlace({ name: 'Known Place', url: 'https://known.example/c/one' });
    for (const input of [
      { name: 'known place' },
      { name: 'Something', url: 'https://www.known.example/c/one/' },
    ]) {
      const refusal = await app.as.member.refused('venue.request_add', input);
      expect(refusal).toMatchObject({ reason: 'state', next: { operation: 'venue.get' } });
      expect(JSON.stringify(refusal)).toContain(place.id);
    }
    expect(
      await app.as.member.refused('venue.request_add', { name: 'Odd', url: 'ftp://odd.example' }),
    ).toMatchObject({ reason: 'invalid' });
  });
});

describe('venue.override_set', () => {
  const runway = () => app.fakes.jobs.of('runway.compute').length;

  test('tightens the tier and the pace, checks waiting drafts again, and gives them back', async () => {
    const place = await openPlace();
    const { id: product_id } = await product();
    await buildDraft(app.build, { org_id, product_id, venue_id: place.id });
    await buildDraft(app.build, { org_id, product_id, venue_id: (await openPlace()).id });
    const before = runway();
    const set = await app.as.admin.ok('venue.override_set', {
      venue_id: place.id,
      text_tier: 'assisted_draft',
      pacing: { account_per_week: 1, community: { posts: 1, days: 30 }, minutes_after_last_post: 90 },
    });
    expect(set).toMatchObject({
      venue: { id: place.id },
      text_tier: 'assisted_draft',
      override: {
        text_tier: 'assisted_draft',
        pacing: { account_per_week: 1, community: { posts: 1, days: 30 }, minutes_after_last_post: 90 },
        tightened: { by: { name: 'Omar Haddad' }, at: app.clock.now().toISOString() },
        paused: null,
      },
      pacing: {
        account_per_day: 1,
        account_per_week: 1,
        minutes_after_last_post: 90,
        community: { posts: 1, days: 30 },
      },
      drafts_checked_again: 1,
    });
    expect(runway()).toBe(before + 1);
    const { id } = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('org_venue_overrides')
        .select('id')
        .where('venue_id', '=', place.id)
        .executeTakeFirstOrThrow(),
    );
    expect((await app.audit('venue.override_set')).at(-1)).toMatchObject({
      record_id: id,
      details: { text_tier: 'assisted_draft', limits: 3 },
    });

    // The same again changes nothing.
    await app.as.admin.ok('venue.override_set', { venue_id: place.id, text_tier: 'assisted_draft' });
    expect(runway()).toBe(before + 1);

    const back = await app.as.admin.ok('venue.override_set', {
      venue_id: place.id,
      text_tier: null,
      pacing: null,
    });
    expect(back).toMatchObject({ override: null, text_tier: 'draft_ok', pacing: { account_per_week: 3 } });
    expect(await app.find('org_venue_overrides', id)).toMatchObject({
      text_tier: null,
      pacing: null,
      tightened_by: null,
      tightened_at: null,
    });
  });

  test('pauses a place and opens it, and leaves the route and the switch alone', async () => {
    const place = await openPlace();
    const row = await buildOrgVenueOverride(app.build, {
      org_id,
      venue_id: place.id,
      post_route: 'by_hand',
      review_asked_at: app.clock.now(),
    });
    const paused = await app.as.admin.ok('venue.override_set', { venue_id: place.id, paused: true });
    expect(paused).toMatchObject({
      override: {
        paused: { by: { name: 'Omar Haddad' } },
        tightened: null,
        routes: { post_route: 'by_hand' },
        review_asked_at: null,
      },
      drafts_checked_again: 0,
    });
    expect((await app.as.viewer.ok('venue.get', { venue_id: place.id })).is_paused).toBe(true);
    const open = await app.as.admin.ok('venue.override_set', { venue_id: place.id, paused: false });
    expect(open.override).toMatchObject({ paused: null, routes: { post_route: 'by_hand' } });
    expect(await app.find('org_venue_overrides', row.id)).toMatchObject({ paused_at: null, paused_by: null });
  });

  test('a pause of a whole site holds in its communities, and says so', async () => {
    const network = `net-${app.build.next()}`;
    const whole = await openPlace({ network, name: 'The whole site' });
    const inside = await openPlace({ network, community: 'inside' });
    await app.as.admin.ok('venue.override_set', { venue_id: whole.id, paused: true });
    const stops = { is_paused: true, pause_of: { id: whole.id, name: 'The whole site' } };
    expect(await app.as.viewer.ok('venue.get', { venue_id: inside.id })).toMatchObject(stops);
    // To open the community alone opens nothing.
    expect(await app.as.admin.ok('venue.override_set', { venue_id: inside.id, paused: false })).toMatchObject(
      stops,
    );
    await app.as.admin.ok('venue.override_set', { venue_id: whole.id, paused: false });
    expect(await app.as.viewer.ok('venue.get', { venue_id: inside.id })).toMatchObject({
      is_paused: false,
      pause_of: null,
    });
  });

  test('refuses everything that is looser than what holds without it', async () => {
    const network = `net-${app.build.next()}`;
    const whole = await openPlace({ network });
    const place = await openPlace({ network, community: 'inside' });
    const refused = (input: object, venue_id = place.id) =>
      app.as.admin.refused('venue.override_set', { venue_id, ...input });
    for (const [field, value] of Object.entries({
      account_per_day: 2,
      account_per_week: 4,
      minutes_after_last_post: 29,
      community: { posts: 2, days: 27 },
      share_percent_most: 21,
      listing_change: { changes: 1, days: 90 },
      open_pull_requests_most: 1,
    })) {
      expect(await refused({ pacing: { [field]: value } }), field).toMatchObject({
        reason: 'invalid',
        field: `pacing.${field}`,
      });
    }
    // The network's own override is the line for a community of it.
    await app.as.admin.ok('venue.override_set', { venue_id: whole.id, text_tier: 'brief_only' });
    expect(await refused({ text_tier: 'assisted_draft' })).toMatchObject({
      reason: 'invalid',
      field: 'text_tier',
    });
    const strict = await openPlace({ text_tier: 'brief_only' });
    expect(await refused({ text_tier: 'draft_ok' }, strict.id)).toMatchObject({ field: 'text_tier' });
    const store = await openPlace({ network: 'app_store', name: 'App Store' });
    expect(await refused({ pacing: { listing_change: { changes: 1, days: 20 } } }, store.id)).toMatchObject({
      field: 'pacing.listing_change',
    });
    for (const pacing of [{ account_per_day: 1 }, { community: { posts: 1, days: 90 } }]) {
      expect(await refused({ pacing }, store.id)).toMatchObject({ reason: 'invalid' });
    }
    for (const pacing of [{ minutes_after_last_post: 60 }, { share_percent_most: 5 }]) {
      expect(await refused({ pacing }, store.id)).toMatchObject({ reason: 'invalid' });
    }
    expect(await refused({})).toMatchObject({ reason: 'invalid' });
    expect(await refused({ pacing: {} })).toMatchObject({ reason: 'invalid' });
    expect(await refused({ paused: true }, missing)).toMatchObject({ reason: 'not_found' });
  });

  test('is the organization’s own', async () => {
    const place = await openPlace();
    await app.as.admin.ok('venue.override_set', { venue_id: place.id, paused: true });
    expect((await app.other.ok('venue.get', { venue_id: place.id })).is_paused).toBe(false);
    expect(tidewater.id).not.toBe(org_id);
  });
});
