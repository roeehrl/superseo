import { codonic, people, tidewater } from '@superseo/api/testing';
import { buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildKnowledgeItem, buildKnowledgeSource } from '@superseo/testing/builders/knowledge_agents';
import { buildProduct } from '@superseo/testing/builders/product';
import {
  buildOrgVenueOverride,
  buildProductVenue,
  buildVenue,
  buildVenueRequest,
  buildVenueVerification,
} from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createWorld, day, minute, stored, type World } from './research/world.ts';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 });

const kind = 'research.verify';
let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world.close());
beforeEach(() => world.reset());

const ago = (days: number) => new Date(world.app.clock.now().getTime() - days * day);
const rulesText =
  'The rules of this forum. Two links in a post are allowed. Be kind to each other. New members wait thirty days.';

/** A standing approval as a person gave it. */
const given = {
  state: 'active',
  given_at: new Date('2027-01-03T09:00:00Z'),
  starts_at: new Date('2027-01-03T09:00:00Z'),
  given_by: people.omar.membershipId,
  examples: stored(['a', 'b', 'c']),
} as const;

async function entry(values: Parameters<typeof buildVenue>[1] = {}) {
  const site = world.site();
  site.serve('/rules', rulesText);
  const venue = await buildVenue(world.app.build, {
    url: site.at('/rules'),
    verify_state: 'due',
    due_at: ago(1),
    last_verified_at: ago(91),
    post_route: 'api',
    links_max: 2,
    rules: stored([{ text: 'Be kind to each other.', source_url: site.at('/rules') }]),
    ...values,
  });
  return { site, venue };
}
const tied = async (venue_id: string, org_id: string = codonic.id) => {
  const { id: product_id } = await buildProduct(world.app.build, { org_id });
  await buildProductVenue(world.app.build, { org_id, product_id, venue_id });
  return product_id;
};
const says = (values: object = {}) =>
  world.reports({
    has_rules: true,
    entry: {},
    is_stricter: false,
    quotes: [],
    why: 'Read on the rules page.',
    ...values,
  });
const check = async (venue_id: string, more: object = {}) => {
  world.rounds({ is_done: true });
  await world.worker.add(kind, { venue_id, ...more });
  return world.drive(world.worker.work());
};
const checksOf = (id: string) =>
  world.rows(
    sql<{
      id: string;
      result: string;
      trigger: string;
      diff: { before: object; after: Record<string, unknown> } | null;
      applied_at: Date | null;
      applied_provisionally: boolean;
      finished_at: Date | null;
      pages_read: { url: string; read_at: string; capture_key: string }[];
    }>`select * from venue_verifications where venue_id = ${id} order by created_at, result desc`,
  );
const venueOf = (id: string) => world.app.find('venues', id);

describe('research.verify of a rulebook entry', () => {
  test('one that stands as it was is verified, its pages are kept and a report is answered', async () => {
    const { site, venue } = await entry();
    await tied(venue.id);
    const asked = await buildVenueRequest(world.app.build, {
      org_id: codonic.id,
      kind: 'report',
      venue_id: venue.id,
      detail: 'I think one link is the limit now',
    });
    says();
    expect((await check(venue.id))[0]).toMatchObject({ kind, outcome: 'done' });
    expect(await venueOf(venue.id)).toMatchObject({
      verify_state: 'verified',
      last_verified_at: world.app.clock.now(),
      due_at: null,
      verify_every_days: 90,
      version: venue.version,
      links_max: 2,
    });
    const [row] = await checksOf(venue.id);
    expect(row).toMatchObject({
      result: 'no_change',
      trigger: 'report',
      diff: null,
      applied_at: null,
      pages_read: [{ url: site.at('/rules'), capture_key: expect.stringContaining('platform/rulebook/') }],
    });
    const kept = world.app.fakes.files.kept.get(row?.pages_read[0]?.capture_key ?? '');
    expect(kept?.body.toString()).toContain('Two links in a post are allowed.');
    const events = await world.events(venue.id);
    expect(events).toContainEqual({ name: 'venue.verified', org_id: null });
    expect(events).toContainEqual({ name: 'venue.verified', org_id: codonic.id });
    expect(events.map(({ org_id }) => org_id)).not.toContain(tidewater.id);
    expect(await world.app.find('venue_requests', asked.id)).toMatchObject({ state: 'answered' });
    // The report is text from outside, and stands as such in the question.
    expect(world.told('researcher.search')[0]).toContain('I think one link is the limit now');
  });

  test('a stricter rule holds at once as provisional, and reaches the organizations', async () => {
    const { site, venue } = await entry();
    const product_id = await tied(venue.id);
    const standing = await buildStandingApproval(world.app.build, {
      org_id: codonic.id,
      product_id,
      venue_id: venue.id,
      ...given,
    });
    const override = await buildOrgVenueOverride(world.app.build, {
      org_id: codonic.id,
      venue_id: venue.id,
      post_route: 'by_hand',
      route_set_at: ago(20),
      created_at: ago(20),
    });
    site.serve('/rules', 'The rules of this forum. One link in a post is allowed, no more.');
    says({
      entry: { links_max: 1 },
      quotes: [{ field: 'links_max', url: site.at('/rules'), quote: 'One link in a post is allowed' }],
    });
    const ends = await check(venue.id);
    expect(ends.filter(({ kind: of }) => of === 'venue.apply_change').length).toBeGreaterThanOrEqual(3);
    expect(await venueOf(venue.id)).toMatchObject({
      links_max: 1,
      version: venue.version + 1,
      provisional_since: world.app.clock.now(),
      verify_state: 'due',
    });
    expect(await checksOf(venue.id)).toMatchObject([
      {
        result: 'tightened',
        trigger: 'schedule',
        diff: { before: { links_max: 2 }, after: { links_max: 1 } },
        applied_provisionally: true,
        applied_at: world.app.clock.now(),
        finished_at: world.app.clock.now(),
      },
    ]);
    expect(await world.events(venue.id)).toContainEqual({ name: 'venue.provisional', org_id: codonic.id });
    expect(await world.app.find('standing_approvals', standing.id)).toMatchObject({ state: 'paused' });
    expect(await world.events(standing.id)).toContainEqual({ name: 'standing.paused', org_id: codonic.id });
    expect(await world.app.find('org_venue_overrides', override.id)).toMatchObject({
      review_asked_at: world.app.clock.now(),
    });
    // A person of the platform finds it in the queue and accepts it.
    const [row] = await checksOf(venue.id);
    await world.app.staff.admin.ok('venue.change_approve', { change_id: row?.id ?? '' });
    await world.handOver('venue.apply_change');
    await world.drive(world.worker.work());
    expect(await venueOf(venue.id)).toMatchObject({
      links_max: 1,
      verify_state: 'verified',
      provisional_since: null,
    });
  });

  test('a looser rule waits for a person, also where it came with a stricter one', async () => {
    const { site, venue } = await entry({
      pacing: stored({ account_per_day: 2, account_per_week: 4 }),
      self_promotion: 'limited',
    });
    const text = 'One post a day. Ten posts a week. Self promotion is welcome here.';
    site.serve('/rules', text);
    const url = site.at('/rules');
    says({
      entry: { pacing: { account_per_day: 1, account_per_week: 10 }, self_promotion: 'welcome' },
      quotes: [
        { field: 'pacing', url, quote: 'One post a day. Ten posts a week.' },
        { field: 'self_promotion', url, quote: 'Self promotion is welcome here.' },
      ],
    });
    await check(venue.id);
    expect(await venueOf(venue.id)).toMatchObject({
      pacing: { account_per_day: 1, account_per_week: 4 },
      self_promotion: 'limited',
    });
    const rows = await checksOf(venue.id);
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual(
      expect.objectContaining({
        result: 'tightened',
        applied_provisionally: true,
        diff: {
          before: { pacing: { account_per_day: 2, account_per_week: 4 } },
          after: { pacing: { account_per_day: 1, account_per_week: 4 } },
        },
      }),
    );
    expect(rows).toContainEqual(
      expect.objectContaining({
        result: 'loosened',
        applied_provisionally: false,
        applied_at: null,
        diff: expect.objectContaining({
          after: { pacing: { account_per_day: 1, account_per_week: 10 }, self_promotion: 'welcome' },
        }),
      }),
    );
  });

  test('a looser rule alone changes no entry, and waits once', async () => {
    const { site, venue } = await entry();
    site.serve('/rules', 'Five links in a post are allowed.');
    const answer = {
      entry: { links_max: 5 },
      quotes: [{ field: 'links_max', url: site.at('/rules'), quote: 'Five links in a post are allowed.' }],
    };
    says(answer);
    await check(venue.id);
    await check(venue.id);
    expect(await venueOf(venue.id)).toMatchObject({
      links_max: 2,
      verify_state: 'due',
      version: venue.version,
    });
    expect(await checksOf(venue.id)).toMatchObject([{ result: 'loosened', applied_at: null }]);
    expect(await world.events(venue.id)).toEqual([]);
  });

  test('a new rule in words is stricter when the reading says so', async () => {
    const { site, venue } = await entry();
    site.serve('/rules', 'Be kind to each other. Links to stores are removed.');
    const url = site.at('/rules');
    says({
      entry: {
        rules: [
          { text: 'Be kind to each other.', source_url: url },
          { text: 'Links to stores are removed.', source_url: url },
          { text: 'A rule that stands nowhere', source_url: url },
        ],
      },
      is_stricter: true,
      quotes: [{ field: 'rules', url, quote: 'Links to stores are removed.' }],
    });
    await check(venue.id);
    expect((await venueOf(venue.id))?.rules).toEqual([
      { text: 'Be kind to each other.', source_url: url },
      { text: 'Links to stores are removed.', source_url: url },
    ]);
    expect(await checksOf(venue.id)).toMatchObject([{ result: 'tightened', applied_provisionally: true }]);
  });

  test('a change without words in a page is asked for once more, and then nothing is verified by it', async () => {
    const { site, venue } = await entry();
    says({
      entry: { links_max: 0 },
      quotes: [{ field: 'links_max', url: site.at('/rules'), quote: 'No links at all' }],
    });
    await check(venue.id);
    expect(world.asked('researcher.report')).toHaveLength(2);
    expect(world.told('researcher.report')[1]).toContain('links_max');
    expect(await venueOf(venue.id)).toMatchObject({ links_max: 2, verify_state: 'due' });
    expect(await checksOf(venue.id)).toMatchObject([{ result: 'pending', diff: null }]);
    expect(await world.events(venue.id)).toEqual([]);
  });

  test('pages that ask for a sign-in or are gone leave the entry unverified', async () => {
    const { site, venue } = await entry();
    await tied(venue.id);
    site.gone('/rules');
    expect(await check(venue.id)).toMatchObject([{ outcome: 'done' }]);
    expect(await venueOf(venue.id)).toMatchObject({ verify_state: 'unverified', links_max: 2 });
    expect(await checksOf(venue.id)).toMatchObject([{ result: 'could_not_read', pages_read: [] }]);
    expect(await world.events(venue.id)).toContainEqual({ name: 'venue.unverified', org_id: codonic.id });
    // Already so: the next check says it on its row alone.
    const before = (await world.events(venue.id)).length;
    await check(venue.id);
    expect(await world.events(venue.id)).toHaveLength(before);
  });

  test('a site that does not answer is tried again, and is unverified after the last try', async () => {
    const { site, venue } = await entry();
    site.down('/rules');
    expect(await check(venue.id)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await venueOf(venue.id)).toMatchObject({ verify_state: 'due' });
    expect(await checksOf(venue.id)).toEqual([]);
    for (let turn = 0; turn < 6; turn += 1) {
      await world.app.clock.advance(125 * minute);
      await world.drive(world.worker.work());
    }
    expect(await venueOf(venue.id)).toMatchObject({ verify_state: 'unverified' });
    expect(await checksOf(venue.id)).toMatchObject([{ result: 'could_not_read' }]);
  });

  test('a second try of a check that was written changes nothing', async () => {
    const { venue } = await entry();
    says();
    world.rounds({ is_done: true });
    await world.worker.add(kind, { venue_id: venue.id });
    const [first] = await world.drive(world.worker.work());
    await world.again(first?.job_id);
    await world.worker.add(kind, { venue_id: venue.id });
    const reports = world.asked('researcher.report').length;
    expect(await world.drive(world.worker.work())).toMatchObject([
      { job_id: first?.job_id, outcome: 'done' },
    ]);
    expect(await checksOf(venue.id)).toHaveLength(1);
    expect(world.asked('researcher.report')).toHaveLength(reports);
  });

  test('is read every 30 days where a person posts by hand, and where a dated change is ahead', async () => {
    const hand = await entry({ post_route: 'by_hand' });
    const ahead = await entry({ name: 'Quarry Board' });
    const own = await entry({ verify_every_days: 14, post_route: 'by_hand' });
    await buildKnowledgeItem(world.app.build, {
      kind: 'dated_change',
      title: 'Quarry Board closes its API',
      effective_on: '2027-03-01',
    });
    says();
    for (const { venue } of [hand, ahead, own]) await check(venue.id);
    expect(await venueOf(hand.venue.id)).toMatchObject({ verify_every_days: 30 });
    expect(await venueOf(ahead.venue.id)).toMatchObject({ verify_every_days: 30 });
    expect(await venueOf(own.venue.id)).toMatchObject({ verify_every_days: 14 });
  });

  test('an admin asks for it, and the way ends at the entry', async () => {
    const { venue } = await entry({ verify_state: 'verified', due_at: null });
    says();
    world.rounds({ is_done: true });
    await world.app.staff.admin.ok('venue.verify', { venue_id: venue.id });
    await world.handOver(kind);
    expect(await world.drive(world.worker.work())).toMatchObject([{ kind, outcome: 'done' }]);
    expect(await venueOf(venue.id)).toMatchObject({
      verify_state: 'verified',
      last_verified_at: world.app.clock.now(),
    });
  });
});

describe('venue.apply_change', () => {
  test('queues one job for each organization, and a second run pauses nothing again', async () => {
    const { venue } = await entry();
    const product_id = await tied(venue.id);
    const standing = await buildStandingApproval(world.app.build, {
      org_id: codonic.id,
      product_id,
      venue_id: venue.id,
      ...given,
    });
    const change = await buildVenueVerification(world.app.build, {
      venue_id: venue.id,
      trigger: 'schedule',
      result: 'tightened',
      diff: stored({ before: { links_max: 2 }, after: { links_max: 1 } }),
      applied_provisionally: true,
      applied_at: world.app.clock.now(),
    });
    const payload = { venue_verification_id: change.id, stage: 'applied' };
    for (let turn = 0; turn < 2; turn += 1) {
      await world.worker.add('venue.apply_change', payload);
      const ends = (await world.worker.work()).filter((end) => end.kind === 'venue.apply_change');
      expect(ends.map(({ outcome }) => outcome)).toEqual(ends.map(() => 'done'));
      expect(ends.length).toBeGreaterThanOrEqual(3);
    }
    expect(await world.app.find('standing_approvals', standing.id)).toMatchObject({ state: 'paused' });
    expect((await world.events(standing.id)).filter(({ name }) => name === 'standing.paused')).toHaveLength(
      1,
    );
  });

  test('a change that does not hold reaches nobody', async () => {
    const { venue } = await entry();
    const product_id = await tied(venue.id);
    const standing = await buildStandingApproval(world.app.build, {
      org_id: codonic.id,
      product_id,
      venue_id: venue.id,
      ...given,
    });
    const change = await buildVenueVerification(world.app.build, {
      venue_id: venue.id,
      trigger: 'schedule',
      result: 'loosened',
      diff: stored({ before: { links_max: 2 }, after: { links_max: 5 } }),
    });
    await world.worker.add('venue.apply_change', { venue_verification_id: change.id, stage: 'decided' });
    await world.worker.work();
    expect(await world.app.find('standing_approvals', standing.id)).toMatchObject({ state: 'active' });
  });
});

test('the day of a dated change sends its place to review', async () => {
  const { site, venue } = await entry({ name: 'Harbor Lounge', verify_state: 'verified', due_at: null });
  const item = await buildKnowledgeItem(world.app.build, {
    kind: 'dated_change',
    title: 'Harbor Lounge ends link posts',
    effective_on: '2027-01-12',
  });
  await buildKnowledgeSource(world.app.build, { item_id: item.id, url: site.at('/news') });
  site.serve('/news', 'Link posts have ended today.');
  world.rounds({ is_done: true });
  world.reports(
    {
      outcome: 'cannot_tell',
      new_date: null,
      new_words: {
        title: null,
        summary: null,
        statement: null,
        works_when: null,
        fails_when: null,
        mechanism: null,
        effective_on: null,
        confidence: null,
      },
      quotes: [],
      why: '',
    },
    { has_rules: true, entry: {}, is_stricter: false, quotes: [], why: '' },
  );
  await world.worker.add('research.watch', { knowledge_item_id: item.id });
  await world.drive(world.worker.work());
  expect(await checksOf(venue.id)).toMatchObject([{ trigger: 'dated_change', result: 'no_change' }]);
});
