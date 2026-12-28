import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import {
  buildApproval,
  buildDraft,
  buildLink,
  buildPlacement,
  buildStandingApproval,
} from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import {
  buildLinkClick,
  buildMetricSnapshot,
  buildMetricSource,
} from '@superseo/testing/builders/measurement';
import { buildMailbox } from '@superseo/testing/builders/outreach';
import { buildCampaign, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import {
  buildAccount,
  buildOpportunity,
  buildOrgVenueOverride,
  buildVenue,
} from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { keepReplies } from '../../../src/domain/placements/index.ts';
import { placeFrom } from '../../../src/domain/release/place.ts';
import { heldOf } from '../../../src/domain/venues/override.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
let pad: string;
let other: string;
/** A place with no address of its own, for what is not about one. */
let forum: string;
const org_id = codonic.id;
const missing = '00000000-0000-4000-8000-000000000001';
const minute = 60_000;
const day = 86_400_000;
const ago = (ms: number) => new Date(app.clock.now().getTime() - ms);
let number = 0;
const address = () => {
  number += 1;
  return `https://forum.example/t/${number}`;
};

beforeAll(async () => {
  app = await createTestApp();
  pad = (await buildProduct(app.build, { org_id, key: 'pad', name: 'Codonic Pad' })).id;
  other = (await buildProduct(app.build, { org_id, key: 'other' })).id;
  forum = (await buildVenue(app.build, { name: 'Forum' })).id;
});
afterAll(() => app.close());

const captureFile = (values: object = {}) =>
  buildFile(app.build, {
    org_id,
    kind: 'capture',
    state: 'ready',
    size_bytes: 10,
    ready_at: app.build.at(),
    ...values,
  });
const placement = (values: object = {}) =>
  buildPlacement(app.build, { org_id, product_id: pad, venue_id: forum, ...values });
const campaignOf = async (product_id: string) => {
  const { id: audience_id } = await buildAudience(app.build, { org_id, product_id });
  return buildCampaign(app.build, { org_id, product_id, audience_id });
};
const waiting = (values: object = {}) =>
  buildTask(app.build, {
    org_id,
    product_id: pad,
    venue_id: forum,
    kind: 'communities.community_post',
    state: 'needs_person',
    queue_group: 'post_by_hand',
    ...values,
  });
const record = (values: Partial<MainInput<'placement.record'>> = {}) =>
  app.as.member.ok('placement.record', { url: address(), ...values });
const refused = (values: Partial<MainInput<'placement.record'>> = {}) =>
  app.as.member.refused('placement.record', { url: address(), ...values });
const here = () => ({ product_id: pad, venue_id: forum });
const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);

describe('placement.record', () => {
  test('closes everything that waited for the post', async () => {
    const network = await buildVenue(app.build, { network: 'talk', name: 'Talk', hosts: ['talk.example'] });
    const account = await buildAccount(app.build, {
      org_id,
      venue_id: network.id,
      owner_id: people.lin.membershipId,
    });
    const campaign = await campaignOf(pad);
    const conversation = await buildOpportunity(app.build, {
      org_id,
      product_id: pad,
      venue_id: network.id,
      state: 'queued',
    });
    const task = await waiting({
      venue_id: network.id,
      campaign_id: campaign.id,
      opportunity_id: conversation.id,
    });
    const { draft, version } = await buildDraft(app.build, {
      org_id,
      product_id: pad,
      venue_id: network.id,
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      await trx
        .updateTable('drafts')
        .set({ task_id: task.id, state: 'waiting_approval' })
        .where('id', '=', draft.id)
        .execute();
    });
    const approval = await buildApproval(app.build, {
      org_id,
      product_id: pad,
      task_id: task.id,
      draft_version_id: version.id,
    });
    const link = await buildLink(app.build, { org_id, product_id: pad, task_id: task.id });
    const made = await record({
      url: 'https://www.talk.example/item?id=7&utm_source=mail#c1',
      task_id: task.id,
      posted_at: ago(5 * minute).toISOString(),
    });
    expect(made).toMatchObject({
      url: 'https://www.talk.example/item?id=7#c1',
      state: 'recorded',
      route: 'by_hand',
      product: { id: pad },
      campaign: { id: campaign.id },
      task_id: task.id,
      opportunity_id: conversation.id,
      account: { id: account.id },
      posted_at: ago(5 * minute).toISOString(),
      posted_by: { id: people.lin.membershipId },
      released: { how: 'by_hand', approval_id: null, standing_approval: null },
      link_id: link.id,
      link: { id: link.id, tag: link.tag },
      is_promotional: true,
      over_pace: [],
      tasks_held: 0,
    });
    expect(made.next_check_at).not.toBeNull();
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'done' });
    expect(await app.find('drafts', draft.id)).toMatchObject({ state: 'sent' });
    expect(await app.find('approvals', approval.id)).toMatchObject({ state: 'cancelled' });
    expect(await app.find('opportunities', conversation.id)).toMatchObject({ state: 'answered' });
    expect(await app.find('links', link.id)).toMatchObject({ placement_id: made.id });
    expect(await app.find('placements', made.id)).toMatchObject({
      draft_version_id: version.id,
      recorded_by: people.lin.membershipId,
      replies_until: new Date(ago(5 * minute).getTime() + 14 * day),
    });
    expect(await eventsOf(made.id)).toEqual(['placement.recorded']);
    expect(await eventsOf(task.id)).toContain('task.done');
  });

  test('takes a post without a task, for a product and a place', async () => {
    expect(await record(here())).toMatchObject({
      task_id: null,
      account: null,
      link: null,
      posted_at: app.clock.now().toISOString(),
      released: { how: 'by_hand' },
    });
    expect(await refused({ venue_id: forum })).toMatchObject({ field: 'task_id' });
    expect(await refused({ product_id: pad })).toMatchObject({ field: 'venue_id' });
    expect(await refused({ ...here(), product_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ ...here(), venue_id: missing })).toMatchObject({ reason: 'not_found' });
  });

  test('refuses an address that cannot be the post, or is one already', async () => {
    const { id: venue_id } = await buildVenue(app.build, { name: 'Talk two', hosts: ['two.example'] });
    const asked = { product_id: pad, venue_id };
    expect(await refused({ ...asked, url: 'https://nottwo.example/1' })).toMatchObject({ field: 'url' });
    expect(await refused({ ...asked, url: 'https://me:secret@two.example/1' })).toMatchObject({
      field: 'url',
    });
    await record({ ...asked, url: 'https://two.example/1' });
    expect(await refused({ ...asked, url: 'https://two.example/1?utm_campaign=x' })).toMatchObject({
      reason: 'state',
    });
    expect(
      await refused({ ...here(), posted_at: new Date(app.clock.now().getTime() + day).toISOString() }),
    ).toMatchObject({ field: 'posted_at' });
  });

  test('a task that does not wait for a person is not closed', async () => {
    for (const state of ['scheduled', 'sending', 'done', 'skipped', 'not_posted'] as const) {
      const task = await buildTask(app.build, { org_id, product_id: pad, venue_id: forum, state });
      expect(await refused({ task_id: task.id }), state).toMatchObject({ reason: 'state' });
    }
    const task = await waiting();
    expect(await refused({ task_id: task.id, product_id: other })).toMatchObject({ field: 'product_id' });
    expect(await refused({ task_id: missing })).toMatchObject({ reason: 'not_found' });
  });

  test('knows whether the text promotes', async () => {
    const plain = await buildDraft(app.build, { org_id, product_id: pad, venue_id: forum, body: 'Hello.' });
    const named = await buildDraft(app.build, {
      org_id,
      product_id: pad,
      venue_id: forum,
      body: 'We make codonic pad.',
    });
    expect(await record({ draft_id: plain.draft.id })).toMatchObject({ is_promotional: false });
    expect(await record({ draft_id: named.draft.id })).toMatchObject({ is_promotional: true });
    expect(await refused({ draft_id: named.draft.id })).toMatchObject({ reason: 'state' });
    expect(await record({ ...here(), is_promotional: false })).toMatchObject({ is_promotional: false });
  });

  test('checks the account, the link and the post it answers', async () => {
    const elsewhere = await buildAccount(app.build, { org_id, venue_id: (await buildVenue(app.build)).id });
    expect(await refused({ ...here(), account_id: elsewhere.id })).toMatchObject({ field: 'account_id' });
    const gone = await buildAccount(app.build, { org_id, venue_id: forum, removed_at: app.clock.now() });
    expect(await refused({ ...here(), account_id: gone.id })).toMatchObject({ reason: 'state' });
    const link = (values: object) => buildLink(app.build, { org_id, product_id: pad, ...values });
    const used = await link({ placement_id: (await placement()).id });
    expect(await refused({ ...here(), link_id: used.id })).toMatchObject({ reason: 'state' });
    for (const wrong of [await link({ product_id: other }), await link({ form: 'store_token' })])
      expect(await refused({ ...here(), link_id: wrong.id })).toMatchObject({ field: 'link_id' });
    const far = await placement({ venue_id: (await buildVenue(app.build)).id });
    expect(await refused({ ...here(), parent_placement_id: far.id })).toMatchObject({
      field: 'parent_placement_id',
    });
    const parent = await placement();
    expect(await record({ ...here(), parent_placement_id: parent.id })).toMatchObject({
      parent_placement_id: parent.id,
    });
  });

  test('a post over the pace is recorded, marks the account and holds what comes next', async () => {
    const { id: venue_id } = await buildVenue(app.build);
    const account = await buildAccount(app.build, { org_id, venue_id });
    const next = await buildTask(app.build, {
      org_id,
      product_id: pad,
      venue_id,
      account_id: account.id,
      state: 'scheduled',
    });
    const asked = { product_id: pad, venue_id, account_id: account.id };
    await record({ ...asked, posted_at: ago(20 * minute).toISOString() });
    expect(await app.find('accounts', account.id)).toMatchObject({ over_pace_at: null });
    const over = await record(asked);
    expect(over.over_pace.map(({ limit }) => limit)).toEqual(['account_gap', 'account_day']);
    expect(over.tasks_held).toBe(1);
    expect(await app.find('accounts', account.id)).toMatchObject({ over_pace_at: app.clock.now() });
    expect(await app.find('tasks', next.id)).toMatchObject({
      state: 'held',
      held_reason: expect.stringContaining('pace'),
    });
    // An answer under one's own post goes over nothing.
    expect(await record({ ...asked, parent_placement_id: over.id })).toMatchObject({ over_pace: [] });
  });

  test('its looks begin when it is recorded, however old it is', async () => {
    for (const posted of [0, 1, 3, 30]) {
      const made = await record({ ...here(), posted_at: ago(posted * day).toISOString() });
      expect(made.next_check_at, `${posted} days`).toBe(ago(-10 * minute).toISOString());
    }
  });

  test('an address is one placement in every spelling', async () => {
    const { id: venue_id } = await buildVenue(app.build, { name: 'Talk three', hosts: ['three.example'] });
    const at = { product_id: pad, venue_id };
    const first = await record({ ...at, url: 'https://www.three.example/14/?utm_source=x#top' });
    expect(first.url).toBe('https://www.three.example/14/#top');
    for (const url of [
      'https://three.example/14',
      'http://three.example/14',
      'http://www.three.example/14/',
      'https://three.example/14#bottom',
    ])
      expect(await refused({ ...at, url }), url).toMatchObject({ reason: 'state' });
    // Another query is another page, and the number of a comment names a post of its own.
    for (const url of ['?p=2', '#comment-7', '#comment-8'].map((end) => `https://three.example/14${end}`))
      await record({ ...at, url });
    expect(await refused({ ...at, url: 'http://three.example/14/#comment-7' })).toMatchObject({
      reason: 'state',
    });
  });

  describe('over the pace', () => {
    const verified = (pacing: object, values: object = {}) =>
      buildVenue(app.build, { verify_state: 'verified', pacing: json(pacing as never) as never, ...values });
    const over = async (values: Partial<MainInput<'placement.record'>>) =>
      (await record(values)).over_pace.map(({ limit }) => limit);

    test('by the gap that the entry states, and the longer one of the organization', async () => {
      const { id: venue_id } = await verified({ minutes_after_last_post: 240 });
      const mine = async () => ({
        product_id: pad,
        venue_id,
        account_id: (await buildAccount(app.build, { org_id, venue_id })).id,
        is_promotional: false,
      });
      const one = await mine();
      expect(await over({ ...one, posted_at: ago(250 * minute).toISOString() })).toEqual([]);
      expect(await over({ ...one, posted_at: ago(5 * minute).toISOString() })).toEqual([]);
      expect(await over({ ...one, posted_at: ago(0).toISOString() })).toEqual(['account_gap']);
      const two = await mine();
      await over({ ...two, posted_at: ago(120 * minute).toISOString() });
      expect(await over(two)).toEqual(['account_gap']);
      await buildOrgVenueOverride(app.build, {
        org_id,
        venue_id,
        pacing: json({ minutes_after_last_post: 600 }) as never,
      });
      const three = await mine();
      await over({ ...three, posted_at: ago(300 * minute).toISOString() });
      expect(await over(three)).toEqual(['account_gap']);
    });

    test('does not cap a whole network without a written cap, while capping an uncapped community', async () => {
      const network = await verified({}, { network: 'uncapped_net', community: null });
      const community = await verified({}, { network: 'uncapped_net', community: 'c/uncapped' });
      expect(placeFrom(heldOf(network, null, null, null)).pacing.community).toBeNull();
      expect(placeFrom(heldOf(community, null, null, null)).pacing.community).toEqual({
        posts: 1,
        days: 14,
        links: null,
      });
      await record({ product_id: pad, venue_id: network.id, posted_at: ago(5 * day).toISOString() });
      expect(await over({ product_id: pad, venue_id: network.id })).toEqual([]);
      await record({ product_id: pad, venue_id: community.id, posted_at: ago(5 * day).toISOString() });
      expect((await record({ product_id: pad, venue_id: community.id })).over_pace).toMatchObject([
        { limit: 'community', says: '2 posts that promote in 14 days, and 1 is the most.' },
      ]);
    });

    test('by the cap of the community, also where no account is named', async () => {
      const { id: venue_id } = await verified(
        { community: { posts: 1, days: 60 } },
        { network: 'caps', community: 'c/pads' },
      );
      const at = { product_id: pad, venue_id };
      expect(await over({ ...at, posted_at: ago(5 * day).toISOString() })).toEqual([]);
      const second = await record(at);
      expect(second).toMatchObject({
        account: null,
        over_pace: [{ limit: 'community', says: '2 posts that promote in 60 days, and 1 is the most.' }],
        tasks_held: 0,
      });
      expect(await over({ ...at, is_promotional: false })).toEqual([]);
      // The organization's own cap holds beside that of the entry.
      const loose = await verified(
        { community: { posts: 5, days: 7 } },
        { network: 'caps', community: 'c/loose' },
      );
      await buildOrgVenueOverride(app.build, {
        org_id,
        venue_id: loose.id,
        pacing: json({ community: { posts: 1, days: 28 } }) as never,
      });
      await record({ product_id: pad, venue_id: loose.id, posted_at: ago(20 * day).toISOString() });
      expect(await over({ product_id: pad, venue_id: loose.id })).toEqual(['community']);
    });

    test('one mention or three links are counted apart', async () => {
      const saas = async (community: string) =>
        (await verified({ community: { posts: 1, days: 60, links: 3 } }, { network: 'caps', community })).id;
      const linked = async (venue_id: string, days: number) => ({
        product_id: pad,
        venue_id,
        link_id: (await buildLink(app.build, { org_id, product_id: pad })).id,
        posted_at: ago(days * day).toISOString(),
      });
      const one = await saas('c/links');
      for (const days of [40, 20, 10]) expect(await over(await linked(one, days))).toEqual([]);
      const fourth = await record(await linked(one, 1));
      expect(fourth.over_pace).toEqual([
        { limit: 'community', says: '4 links in 60 days, and 3 is the most.' },
      ]);
      const two = await saas('c/both');
      expect(await over({ product_id: pad, venue_id: two, posted_at: ago(9 * day).toISOString() })).toEqual(
        [],
      );
      expect((await record(await linked(two, 3))).over_pace).toMatchObject([
        { limit: 'community', says: expect.stringContaining('not both') },
      ]);
    });

    test('by the share of what promotes, and then its account is marked and its tasks wait', async () => {
      const { id: venue_id } = await verified({});
      const account = await buildAccount(app.build, {
        org_id,
        venue_id,
        activity_read_at: ago(day),
        recent_activity: json({ days: 30, posts: 10, promotional: 2 }) as never,
      });
      const next = await buildTask(app.build, {
        org_id,
        product_id: pad,
        venue_id,
        account_id: account.id,
        state: 'scheduled',
      });
      const at = { product_id: pad, venue_id, account_id: account.id };
      expect(await over({ ...at, is_promotional: false, posted_at: ago(60 * minute).toISOString() })).toEqual(
        [],
      );
      const made = await record(at);
      expect(made).toMatchObject({
        over_pace: [{ limit: 'share', says: '25% of its posts promote, and 20% is the most.' }],
        tasks_held: 1,
      });
      expect(await app.find('accounts', account.id)).toMatchObject({ over_pace_at: app.clock.now() });
      expect(await app.find('tasks', next.id)).toMatchObject({ state: 'held' });
    });
  });

  test('an entry on a curated list is a pull request, and its row says submitted', async () => {
    const { id: venue_id } = await buildVenue(app.build, { hosts: ['github.com'] });
    const task = await waiting({ venue_id, kind: 'oss.list_submission' });
    expect(await record({ task_id: task.id, url: 'https://github.com/some/list/pull/41' })).toMatchObject({
      pull_request: { number: 41, state: 'open' },
    });
    const listings = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('venue_listings').selectAll().where('venue_id', '=', venue_id).execute(),
    );
    expect(listings).toMatchObject([{ kind: 'curated_list', state: 'submitted', product_id: pad }]);
  });
});

describe('placement.verify', () => {
  const verify = (placement_id: string) => app.as.member.ok('placement.verify', { placement_id });
  const agent = () => app.platformAgent('supervisor', { productId: pad });
  const seen = (url: string) => ({
    url,
    passage: { quote: 'It is here', from: 'dana', source: url, read_at: app.clock.now().toISOString() },
  });

  test('a person says so, and then the listener sees it', async () => {
    const row = await placement();
    expect(await verify(row.id)).toMatchObject({
      state: 'live',
      verified_by: 'person',
      live_verified_at: app.clock.now().toISOString(),
    });
    expect(await eventsOf(row.id)).toEqual(['placement.live']);
    await verify(row.id);
    expect(await eventsOf(row.id)).toEqual(['placement.live']);
    expect(
      await agent().ok('placement.verify', { placement_id: row.id, evidence: seen(row.url) }),
    ).toMatchObject({ state: 'live', verified_by: 'listener' });
    const whole = await app.as.viewer.call('placement.get', { placement_id: row.id });
    expect(whole).toMatchObject({ status: 'ok', data: { evidence: { url: row.url } } });
    expect(JSON.stringify(whole)).toContain('It is here');
    expect(JSON.stringify((whole as { data: unknown }).data)).not.toContain('It is here');
  });

  test('keeps the replies that the Listener read there, each once, and has them sorted', async () => {
    const ours = await buildAccount(app.build, { org_id, venue_id: forum, handle: 'codonic' });
    const row = await placement({ account_id: ours.id, state: 'recorded' });
    const read_at = app.clock.now().toISOString();
    const long = 'Does it open a file of two gigabytes on a machine with little memory?';
    const said = (quote: string, author: string | null = 'ann') => ({
      quote,
      from: 'reply',
      source: row.url,
      read_at,
      author,
    });
    const verify_ = (replies: object[]) =>
      agent().ok('placement.verify', {
        placement_id: row.id,
        evidence: seen(row.url),
        replies: replies as never,
      });
    const list = async () =>
      app.as.viewer.call('placement.reply_list', { placement_id: row.id }).then((answer) => {
        if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
        return answer;
      });
    app.fakes.jobs.of('placement.read_replies');
    await verify_([said(long), said('Thanks!'), said('Thanks!', 'bo'), said('We made it.', '@Codonic')]);
    const first = await list();
    expect(first.data.items).toHaveLength(3);
    expect(first.data.items).toEqual(
      Array.from({ length: 3 }, () =>
        expect.objectContaining({ placement_id: row.id, kind: null, state: 'new', url: row.url }),
      ),
    );
    // Their words are text from outside, and are never in the data.
    expect(first.outside?.map(({ text }) => text).toSorted()).toEqual(
      ['Thanks!', 'Thanks!', long].toSorted(),
    );
    expect(JSON.stringify(first.data)).not.toContain('gigabytes');
    const [one] = first.data.items;
    expect(await eventsOf(one?.opportunity_id ?? '')).toEqual(['opportunity.found']);
    expect(app.fakes.jobs.of('placement.read_replies').at(-1)).toMatchObject({
      payload: { placement_id: row.id },
    });
    // A second look brings the same words, one of them in part, and a new one.
    await verify_([said(long.slice(0, 50)), said('Thanks!'), said('Where is the price list of it?', 'cy')]);
    expect((await list()).data.items).toHaveLength(4);
    expect(
      await app.as.member.refused('placement.verify', { placement_id: row.id, replies: [said('Hi')] }),
    ).toMatchObject({ field: 'replies' });
  });

  test('a reply that a network names later is the one that was read before', async () => {
    const row = await placement();
    const text = 'Does it open a file of two gigabytes on a machine with little memory?';
    const under = { ...row, product_id: pad, stale_after_hours: 48 };
    const seenReply = { key: null, url: null, author_handle: null, language: null, posted_at: null };
    const keep = (replies: Parameters<typeof keepReplies>[2]) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        keepReplies({ trx, orgId: org_id, now: app.clock.now() }, under, replies),
      );
    const [id] = await keep([{ ...seenReply, text }]);
    const named = { key: 'forum:reply:7', url: `${row.url}#7`, author_handle: 'ann', language: 'en' };
    expect(await keep([{ ...named, text: `${text} Asking for a friend.`, posted_at: ago(minute) }])).toEqual(
      [],
    );
    expect(await app.find('opportunities', id ?? '')).toMatchObject({
      conversation_key: 'forum:reply:7',
      url: `${row.url}#7`,
      author_handle: 'ann',
      extract: `${text} Asking for a friend.`,
    });
    // Two that the network tells apart are two, whatever they say.
    expect(await keep([{ ...named, key: 'forum:reply:8', text, posted_at: null }])).toHaveLength(1);
  });

  test('a sighting of a live post keeps its evidence, and ends the misses in a row', async () => {
    const live = (verified_by: string) =>
      placement({
        state: 'live',
        verified_by,
        live_verified_at: ago(3 * day),
        last_checked_at: ago(day),
        missed_checks: 1,
        first_missed_at: ago(day),
      });
    for (const verified_by of ['listener', 'person', 'api']) {
      const row = await live(verified_by);
      await agent().ok('placement.verify', { placement_id: row.id, evidence: seen(row.url) });
      expect(await app.find('placements', row.id), verified_by).toMatchObject({
        state: 'live',
        verified_by: verified_by === 'api' ? 'api' : 'listener',
        last_checked_at: app.clock.now(),
        missed_checks: 0,
        first_missed_at: null,
        evidence: { url: row.url, passage: { quote: 'It is here' } },
      });
    }
    // What a member adds is kept, and what the platform saw stays what it is known by.
    const row = await live('listener');
    const file = await captureFile();
    const capture = { url: row.url, capture_id: file.id };
    await app.as.member.ok('placement.verify', { placement_id: row.id, evidence: capture });
    expect(await app.find('placements', row.id)).toMatchObject({
      verified_by: 'listener',
      live_verified_at: ago(3 * day),
      capture: file.id,
      missed_checks: 0,
    });
    // A bare word ends the misses too, and is no look.
    const said = await live('listener');
    await verify(said.id);
    expect(await app.find('placements', said.id)).toMatchObject({
      missed_checks: 0,
      first_missed_at: null,
      last_checked_at: ago(day),
    });
  });

  test('evidence is of the same address in another spelling', async () => {
    const row = await placement({ url: 'https://forum.example/spelled/1' });
    const evidence = seen('http://www.forum.example/spelled/1/');
    expect(await agent().ok('placement.verify', { placement_id: row.id, evidence })).toMatchObject({
      state: 'live',
    });
  });

  test('the supervisor records what the run of a listener saw', async () => {
    const row = await placement();
    const run = await buildRun(app.build, { org_id, product_id: pad, agent_type: 'listener' });
    const evidence = seen(row.url);
    await agent().ok('placement.verify', { placement_id: row.id, run_id: run.id, evidence });
    expect(await app.as.viewer.ok('placement.get', { placement_id: row.id })).toMatchObject({
      verified_by: 'listener',
      evidence: { run_id: run.id },
    });
    const foreign = await buildRun(app.build, { org_id, product_id: other, agent_type: 'listener' });
    expect(
      await agent().refused('placement.verify', { placement_id: row.id, run_id: foreign.id, evidence }),
    ).toMatchObject({ reason: 'not_found' });
  });

  test('a capture is a file that is there, and that is of this product or of none', async () => {
    const row = await placement();
    const refusedWith = async (values: object) => {
      const file = await captureFile(values);
      const evidence = { url: row.url, capture_id: file.id };
      return app.as.member.refused('placement.verify', { placement_id: row.id, evidence });
    };
    expect(await refusedWith({ product_id: other })).toMatchObject({ reason: 'not_found' });
    expect(await refusedWith({ state: 'preparing' })).toMatchObject({
      reason: 'state',
      next: { operation: 'file.get' },
    });
    expect(await refusedWith({ kind: 'export' })).toMatchObject({
      reason: 'invalid',
      field: 'evidence.capture_id',
    });
    expect(await app.find('placements', row.id)).toMatchObject({ capture: null });
    const own = await captureFile({ product_id: pad });
    await app.as.member.ok('placement.verify', {
      placement_id: row.id,
      evidence: { url: row.url, capture_id: own.id },
    });
  });

  test('one that was not found is live again, with a capture', async () => {
    const row = await placement({ state: 'not_found' });
    const file = await captureFile();
    await app.as.member.ok('placement.verify', {
      placement_id: row.id,
      evidence: { url: row.url, capture_id: file.id },
    });
    expect(await app.as.viewer.ok('placement.get', { placement_id: row.id })).toMatchObject({
      state: 'live',
      capture_id: file.id,
      verified: { by: { id: people.lin.membershipId } },
    });
  });

  test('refuses what proves nothing, and states that a word does not change', async () => {
    const row = await placement();
    expect(await agent().refused('placement.verify', { placement_id: row.id })).toMatchObject({
      field: 'evidence',
    });
    const no = (values: object) =>
      app.as.member.refused('placement.verify', { placement_id: row.id, ...values });
    expect(await no({ evidence: { url: 'https://place.example/another' } })).toMatchObject({
      field: 'evidence',
    });
    expect(await no({ evidence: { url: row.url, capture_id: missing } })).toMatchObject({
      reason: 'not_found',
    });
    expect(await no({ run_id: missing })).toMatchObject({ field: 'run_id' });
    expect(
      await agent().refused('placement.verify', {
        placement_id: row.id,
        run_id: missing,
        evidence: seen(row.url),
      }),
    ).toMatchObject({ reason: 'not_found' });
    const removed = await placement({ state: 'removed', removed_at: app.clock.now() });
    const open = await placement({ route: 'pull_request' });
    for (const { id: placement_id } of [removed, open])
      expect(await app.as.member.refused('placement.verify', { placement_id })).toMatchObject({
        reason: 'state',
      });
    const foreign = await placement({ product_id: other });
    expect(
      await agent().refused('placement.verify', { placement_id: foreign.id, evidence: seen(foreign.url) }),
    ).toMatchObject({ reason: 'scope' });
  });
});

test('placement.check asks for a look in any state and changes none', async () => {
  for (const values of [{}, { state: 'removed', removed_at: app.clock.now() }]) {
    const row = await placement(values);
    expect(await app.as.member.ok('placement.check', { placement_id: row.id })).toMatchObject({
      placement_id: row.id,
      state: row.state,
      asked_at: app.clock.now().toISOString(),
      last_checked_at: null,
    });
    expect(app.fakes.jobs.of('placement.check_live').at(-1)).toMatchObject({
      payload: { org_id, placement_id: row.id },
      key: `placement.check_live:${row.id}`,
    });
  }
});

describe('placement.list', () => {
  test('adds up the whole filter on the first page', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const make = (values: object) => placement({ product_id, ...values });
    const live = { state: 'live', live_verified_at: app.clock.now(), verified_by: 'listener' };
    const short = await make({ ...live, posted_at: ago(minute) });
    const tagged = await make({ ...live, route: 'by_hand', posted_at: ago(2 * minute) });
    const bare = await make({ state: 'not_found', posted_at: ago(3 * minute) });
    const one = await buildLink(app.build, { org_id, product_id, form: 'short', placement_id: short.id });
    await buildLinkClick(app.build, { org_id, product_id, link_id: one.id, clicks: 9, clicks_automatic: 2 });
    await buildLinkClick(app.build, { org_id, product_id, link_id: one.id, clicks: 1 });
    const two = await buildLink(app.build, { org_id, product_id, placement_id: tagged.id });
    const reply = (values: object) =>
      buildOpportunity(app.build, {
        org_id,
        product_id,
        venue_id: forum,
        origin: 'reply',
        placement_id: tagged.id,
        ...values,
      });
    await reply({ reply_kind: 'question', author_handle: 'ann' });
    await reply({ reply_kind: 'question', author_handle: 'ann' });
    await reply({ reply_kind: 'question', author_handle: 'bob' });
    await reply({ reply_kind: 'moderator_note', author_handle: 'mod' });

    const list = (values: object = {}) => app.as.viewer.ok('placement.list', { product_id, ...values });
    const none = await list();
    expect(none.items.map(({ id }) => id)).toEqual([short.id, tagged.id, bare.id]);
    expect(none.items.map(({ clicks }) => clicks)).toEqual([
      { value: 8, counted_by: 'platform', why_none: null },
      { value: null, counted_by: null, why_none: 'not_connected' },
      { value: null, counted_by: null, why_none: 'no_link' },
    ]);
    const source = await buildMetricSource(app.build, {
      org_id,
      product_id,
      source: 'analytics',
      is_on: true,
    });
    const unread = await list();
    expect(unread.items[1]?.clicks).toEqual({ value: null, counted_by: null, why_none: 'not_read' });
    expect(unread.summary?.routes.find(({ route }) => route === 'by_hand')?.clicks).toBeNull();
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('metric_sources')
        .set({ last_ok_at: app.clock.now() })
        .where('id', '=', source.id)
        .execute(),
    );
    expect((await list()).items[1]?.clicks).toEqual({ value: 0, counted_by: 'analytics', why_none: null });
    const visits = (dimensions: Record<string, string>, value: number) =>
      buildMetricSnapshot(app.build, {
        org_id,
        product_id,
        metric_key: 'placement.visits',
        source: 'analytics',
        dimensions: json(dimensions) as never,
        value,
      });
    await visits({ placement: tagged.id }, 12);
    await visits({ tag: two.tag }, 3);
    const all = await list({ limit: 2 });
    expect(all.items[1]).toMatchObject({ clicks: { value: 15 }, conversations: 2 });
    expect(all.summary).toEqual({
      total: 3,
      recorded: 0,
      live: 2,
      not_found: 1,
      removed: 0,
      clicks: 23,
      conversations: 2,
      routes: [
        expect.objectContaining({ route: 'api', total: 2, live: 1, not_found: 1, clicks: 8 }),
        expect.objectContaining({ route: 'by_hand', total: 1, clicks: 15, conversations: 2 }),
      ],
    });
    const next = await list({ limit: 2, cursor: all.next_cursor });
    expect(next).toMatchObject({ items: [{ id: bare.id }], next_cursor: null, summary: null });
  });

  test('has every filter', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const venue = await buildVenue(app.build);
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id });
    const campaign = await campaignOf(product_id);
    const task = await buildTask(app.build, { org_id, product_id });
    const standing = await buildStandingApproval(app.build, { org_id, product_id, venue_id: venue.id });
    const covered = await buildApproval(app.build, {
      org_id,
      product_id,
      standing_approval_id: standing.id,
      kind: 'standing',
      state: 'used',
      leaves_at: app.clock.now(),
      waits_because: null,
      use_by: app.clock.now(),
      used_at: app.clock.now(),
      second_reader: 'agreed',
    });
    const asked = await buildApproval(app.build, { org_id, product_id });
    const make = async (values: object) => (await placement({ product_id, ...values })).id;
    const a = await make({ venue_id: venue.id, account_id: account.id, approval_id: covered.id });
    const b = await make({ campaign_id: campaign.id, approval_id: asked.id, posted_at: ago(3 * day) });
    const c = await make({ task_id: task.id, route: 'by_hand', posted_at: ago(6 * day) });
    const d = await make({ route: 'browser' });
    const e = await make({ route: 'pull_request' });
    const ids = async (values: object) =>
      (await app.as.viewer.ok('placement.list', { product_id, ...values })).items.map(({ id }) => id).sort();
    for (const [values, expected] of [
      [{}, [a, b, c, d, e]],
      [{ venue_id: venue.id }, [a]],
      [{ network: venue.network }, [a]],
      [{ account_id: account.id }, [a]],
      [{ campaign_id: campaign.id }, [b]],
      [{ task_id: task.id }, [c]],
      [{ route: 'browser' }, [d]],
      [{ states: ['live', 'removed'] }, []],
      [{ states: ['recorded'] }, [a, b, c, d, e]],
      [{ released: 'standing' }, [a]],
      [{ standing_approval_id: standing.id }, [a]],
      [{ released: 'item' }, [b]],
      [{ released: 'by_hand' }, [c]],
      [{ released: 'open_form' }, [d]],
      [{ released: 'pull_request' }, [e]],
      [{ posted_to: '2027-01-09' }, [b, c]],
      [{ posted_from: '2027-01-09', posted_to: '2027-01-09' }, [b]],
    ] as const)
      expect(await ids(values), JSON.stringify(values)).toEqual([...expected].sort());
    const { items } = await app.as.viewer.ok('placement.list', { product_id, released: 'standing' });
    expect(items[0]?.released).toEqual({
      how: 'standing',
      approval_id: covered.id,
      standing_approval: { id: standing.id, kind: 'post_api' },
    });
  });

  test('an agent of one product sees the placements of that one', async () => {
    const mine = await placement();
    const theirs = await placement({ product_id: other });
    const agent = app.platformAgent('analyst', { productId: pad });
    const ids = (await agent.ok('placement.list', { limit: 100 })).items.map(({ id }) => id);
    expect(ids).toContain(mine.id);
    expect(ids).not.toContain(theirs.id);
  });
});

test('placement.get shows the text, the checks, the replies and the history', async () => {
  const { draft, version } = await buildDraft(app.build, {
    org_id,
    product_id: pad,
    venue_id: forum,
    body: 'Our own words',
  });
  const row = await placement({
    draft_version_id: version.id,
    live_text: 'Words on the page',
    last_checked_at: app.clock.now(),
    checks: json([{ at: app.clock.now().toISOString(), found: true, by: 'listener', note: null }]) as never,
  });
  const link = await buildLink(app.build, { org_id, product_id: pad, placement_id: row.id });
  const reply = await buildOpportunity(app.build, {
    org_id,
    product_id: pad,
    venue_id: forum,
    origin: 'reply',
    reply_kind: 'question',
    placement_id: row.id,
    author_handle: 'ann',
    extract: 'How much is it?',
  });
  await app.as.member.ok('placement.verify', { placement_id: row.id });
  const answer = await app.as.viewer.call('placement.get', { placement_id: row.id });
  expect(answer).toMatchObject({
    status: 'ok',
    data: {
      text: { draft_id: draft.id, version_id: version.id, version: 1, body: 'Our own words' },
      has_live_text: true,
      checks: [{ found: true }],
      whole_link: { id: link.id, placement: { id: row.id } },
      replies: [{ opportunity_id: reply.id, kind: 'question', placement_id: row.id }],
      history: [
        { what: 'placement.live', from: 'recorded', to: 'live', by: { id: people.lin.membershipId } },
      ],
    },
  });
  const { data, ...beside } = answer as { data: unknown };
  for (const words of ['Words on the page', 'How much is it?']) {
    expect(JSON.stringify(data)).not.toContain(words);
    expect(JSON.stringify(beside)).toContain(words);
  }
});

describe('placement.removal_record', () => {
  test('the standing approval that it left under pauses, and the account waits for a person', async () => {
    const venue = await buildVenue(app.build, { name: 'Pads', verify_state: 'verified' });
    const account = await buildAccount(app.build, { org_id, venue_id: venue.id, handle: 'dana_pads' });
    const about = { org_id, product_id: pad, venue_id: venue.id, account_id: account.id };
    const standing = await buildStandingApproval(app.build, {
      ...about,
      state: 'active',
      given_by: people.dana.membershipId,
      given_at: app.clock.now(),
      starts_at: app.clock.now(),
      examples: json([{}, {}, {}]) as never,
    });
    const approval = await buildApproval(app.build, {
      org_id,
      product_id: pad,
      account_id: account.id,
      kind: 'standing',
      standing_approval_id: standing.id,
      state: 'used',
      used_at: ago(day),
      leaves_at: ago(day),
      use_by: ago(0),
      second_reader: 'agreed',
      waits_because: null,
      expires_at: null,
    });
    const row = await placement({
      venue_id: venue.id,
      account_id: account.id,
      approval_id: approval.id,
      route: 'api',
      state: 'live',
      verified_by: 'api',
      live_verified_at: ago(day),
    });
    const next = await buildTask(app.build, { ...about, state: 'scheduled' });
    const gone = await app.as.member.ok('placement.removal_record', {
      placement_id: row.id,
      by_whom: 'the moderators',
      reason: 'They call it an advertisement',
      rule: 'No self-promotion',
    });
    expect(gone).toMatchObject({
      state: 'removed',
      removed: {
        at: app.clock.now().toISOString(),
        by_whom: 'the moderators',
        reason: 'They call it an advertisement',
        rule: 'No self-promotion',
      },
      standing_approvals_paused: [standing.id],
      tasks_held: 1,
    });
    expect(await app.find('placements', row.id)).toMatchObject({
      removal_recorded_by: people.lin.membershipId,
      removal_recorded_via_login_id: null,
    });
    expect(await app.find('standing_approvals', standing.id)).toMatchObject({
      state: 'paused',
      trip: 'removed',
      trip_record_id: row.id,
    });
    expect(await app.find('tasks', next.id)).toMatchObject({
      state: 'held',
      held_reason: 'A post of its account was removed. A person decides whether the account goes on.',
    });
    expect(await app.as.viewer.ok('account.get', { account_id: account.id })).toMatchObject({
      stopped: { why: 'removal', placement_id: row.id },
    });
    const look = (await app.events()).findLast(({ name }) => name === 'task.created');
    expect(await app.find('tasks', String(look?.record_id))).toMatchObject({
      kind: 'communities.standing_check',
      state: 'needs_person',
      product_id: pad,
      record_id: account.id,
    });
    expect(app.fakes.jobs.of('research.verify').at(-1)).toMatchObject({ payload: { venue_id: venue.id } });
    expect(app.fakes.jobs.of('collect.account_activity').at(-1)).toMatchObject({
      payload: { account_id: account.id },
    });
    expect(await eventsOf(row.id)).toEqual(['placement.removed']);
    // A person lets the account go on, and the task is planned again.
    expect(await app.as.member.ok('account.resume', { account_id: account.id })).toMatchObject({
      stopped: null,
      tasks_released: 1,
    });
  });

  test('takes one with nothing known, and only one that was live', async () => {
    const live = await placement({ state: 'live', verified_by: 'person', live_verified_at: ago(day) });
    expect(await app.as.member.ok('placement.removal_record', { placement_id: live.id })).toMatchObject({
      removed: { by_whom: null, reason: null, rule: null },
      standing_approvals_paused: [],
      tasks_held: 0,
    });
    const refusal = async (id: string) =>
      (await app.as.member.refused('placement.removal_record', { placement_id: id })).next?.operation;
    expect(await refusal(live.id)).toBe('placement.check');
    expect(await refusal((await placement()).id)).toBe('placement.verify');
    expect(await refusal((await placement({ state: 'not_found' })).id)).toBe('placement.verify');
    const pull = await placement({ route: 'pull_request', pr_number: 7, pr_state: 'open' });
    expect(await refusal(pull.id)).toBe('placement.check');
    expect(await app.as.member.refused('placement.removal_record', { placement_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('placement.send_retry', () => {
  const sent = async (values: object = {}, task_values: object = {}) => {
    const account = await buildAccount(app.build, { org_id, venue_id: forum });
    const task = await waiting({
      account_id: account.id,
      queue_group: 'unblock',
      state_reason: undefined,
      title: 'The June post',
      ...task_values,
    });
    const approval = await buildApproval(app.build, {
      org_id,
      product_id: pad,
      task_id: task.id,
      account_id: account.id,
      venue_id: forum,
      route: 'api',
      state: 'approved',
      decided_by: people.dana.membershipId,
      decided_channel: 'app',
      decided_session_id: missing,
      decided_at: ago(minute),
      leaves_at: ago(minute),
      use_by: new Date(app.clock.now().getTime() + day),
      refused_at: ago(minute),
      refused_reason: 'Too many requests',
      ...values,
    });
    return { account, task, approval };
  };
  const refusal = (input: MainInput<'placement.send_retry'>) =>
    app.as.member.refused('placement.send_retry', input);

  test('sends the approved item again', async () => {
    const { account, task, approval } = await sent();
    const question = await app.as.member.call('placement.send_retry', { task_id: task.id });
    expect(question).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(question)).toContain('Too many requests');
    expect(await app.find('approvals', approval.id)).toMatchObject({ refused_reason: 'Too many requests' });
    expect(await app.as.member.ok('placement.send_retry', { task_id: task.id })).toEqual({
      approval_id: approval.id,
      task_id: task.id,
      state: 'sending',
      use_by: approval.use_by?.toISOString(),
    });
    expect(await app.find('approvals', approval.id)).toMatchObject({
      state: 'approved',
      refused_at: null,
      refused_reason: null,
      payload_hash: approval.payload_hash,
    });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'sending', queue_group: null });
    expect(await eventsOf(task.id)).toEqual(['task.sending']);
    expect(app.fakes.jobs.of('send.approved').at(-1)).toMatchObject({
      payload: { org_id, approval_id: approval.id },
      key: `send.approved:${approval.id}`,
      queue: `account:${account.id}`,
    });
    // It is on its way, so a second time there is nothing to try.
    expect(await refusal({ approval_id: approval.id })).toMatchObject({ reason: 'state' });
    expect(await refusal({ task_id: task.id })).toMatchObject({ reason: 'state' });
  });

  test('a payload that is not the approved one is never sent, and its approval is void', async () => {
    const { task, approval } = await sent({ payload_hash: 'a'.repeat(64) });
    const queued = app.fakes.jobs.of('send.approved').length;
    expect(
      JSON.stringify(await app.as.member.call('placement.send_retry', { approval_id: approval.id })),
    ).toContain('Sends nothing');
    expect(await app.as.member.ok('placement.send_retry', { approval_id: approval.id })).toMatchObject({
      state: 'void',
    });
    expect(await app.find('approvals', approval.id)).toMatchObject({ state: 'void' });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'needs_person' });
    expect(await eventsOf(approval.id)).toEqual(['approval.void']);
    expect(app.fakes.jobs.of('send.approved')).toHaveLength(queued);
  });

  test('refuses what cannot leave now, and says why', async () => {
    const one = await sent();
    expect(await refusal({})).toMatchObject({ reason: 'invalid' });
    expect(await refusal({ task_id: one.task.id, approval_id: one.approval.id })).toMatchObject({
      reason: 'invalid',
    });
    expect(await refusal({ task_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refusal({ approval_id: missing })).toMatchObject({ reason: 'not_found' });
    const cases: [object, object][] = [
      [{ use_by: ago(minute) }, { reason: 'expired' }],
      [{ refused_at: null, refused_reason: null }, { reason: 'state' }],
      [{ sending_since: ago(minute) }, { reason: 'state' }],
      [{ state: 'used', used_at: ago(minute), refused_at: null }, { reason: 'state' }],
      [{ record_kind: 'sequence', record_id: missing }, { reason: 'state' }],
    ];
    for (const [values, wanted] of cases) {
      const { approval } = await sent(values);
      expect(await refusal({ approval_id: approval.id }), JSON.stringify(values)).toMatchObject(wanted);
    }
    const closed = await sent({}, { state: 'done', queue_group: null });
    expect(await refusal({ approval_id: closed.approval.id })).toMatchObject({ reason: 'state' });
    await app.as.member.ok('account.pause', { account_id: one.account.id });
    expect(await refusal({ task_id: one.task.id })).toMatchObject({
      next: { operation: 'account.resume' },
    });
    const removed = await sent();
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('accounts')
        .set({ removed_at: app.clock.now() })
        .where('id', '=', removed.account.id)
        .execute(),
    );
    expect(await refusal({ task_id: removed.task.id })).toMatchObject({
      next: { operation: 'approval.cancel' },
    });
  });

  test('nothing goes out again from an account that is stopped or restricted', async () => {
    const stopped = await sent();
    await app.as.member.ok('account.standing_report', { account_id: stopped.account.id, saw: 'warning' });
    const again = { task_id: stopped.task.id };
    // The question is not asked either: it would offer what cannot be.
    expect(await app.as.member.call('placement.send_retry', again)).toMatchObject({
      status: 'refused',
      refusal: { next: { operation: 'account.resume' } },
    });
    await app.as.member.ok('account.resume', { account_id: stopped.account.id });
    expect(await app.as.member.ok('placement.send_retry', again)).toMatchObject({ state: 'sending' });

    const removed = await sent();
    const post = await placement({
      account_id: removed.account.id,
      state: 'live',
      verified_by: 'person',
      live_verified_at: ago(day),
    });
    await app.as.member.ok('placement.removal_record', { placement_id: post.id });
    expect(await refusal({ task_id: removed.task.id })).toMatchObject({
      next: { operation: 'account.resume', text: expect.stringContaining('was removed') },
    });

    const restricted = await sent();
    await app.as.member.ok('account.standing_report', {
      account_id: restricted.account.id,
      saw: 'restriction',
    });
    await app.as.member.ok('account.resume', { account_id: restricted.account.id });
    expect(await refusal({ task_id: restricted.task.id })).toMatchObject({
      next: { operation: 'account.standing_check', text: expect.stringContaining('restricts') },
    });
    // What promotes nothing still goes.
    const plain = await buildDraft(app.build, { org_id, product_id: pad, venue_id: forum, body: 'Hello.' });
    const quiet = await sent({ draft_version_id: plain.version.id, account_id: restricted.account.id });
    expect(await app.as.member.ok('placement.send_retry', { task_id: quiet.task.id })).toMatchObject({
      state: 'sending',
    });
  });

  test('an email goes again behind the others of its mailbox', async () => {
    const mailbox = await buildMailbox(app.build, {
      org_id,
      owner_member_id: people.dana.membershipId,
      connection_id: (await buildConnection(app.build, { org_id, provider: 'gmail' })).id,
      state: 'sending',
    });
    const { approval, task } = await sent(
      { account_id: null, mailbox_id: mailbox.id, venue_id: null, route: null },
      { account_id: null },
    );
    expect(
      JSON.stringify(await app.as.member.call('placement.send_retry', { approval_id: approval.id })),
    ).toContain(`from ${mailbox.address} again`);
    expect(await app.as.member.ok('placement.send_retry', { approval_id: approval.id })).toMatchObject({
      task_id: task.id,
      state: 'sending',
    });
    expect(app.fakes.jobs.of('send.approved').at(-1)).toMatchObject({
      payload: { org_id, approval_id: approval.id },
      queue: `mailbox:${mailbox.id}`,
    });
  });

  test('waits while a pause holds everything, and while its mailbox does not send', async () => {
    const { task } = await sent();
    const pause = (outbound_paused: boolean) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('org_settings')
          .set({ outbound_paused, outbound_paused_at: outbound_paused ? app.clock.now() : null })
          .where('org_id', '=', org_id)
          .execute(),
      );
    await pause(true);
    try {
      expect(await refusal({ task_id: task.id })).toMatchObject({ reason: 'switch' });
    } finally {
      await pause(false);
    }
    const { id: product_id } = await buildProduct(app.build, {
      org_id,
      paused: true,
      paused_at: ago(minute),
    });
    const held = await sent({ product_id }, { product_id });
    expect(await refusal({ task_id: held.task.id })).toMatchObject({
      reason: 'switch',
      next: { text: expect.stringContaining('paused') },
    });
    const mailbox = await buildMailbox(app.build, {
      org_id,
      owner_member_id: people.dana.membershipId,
      connection_id: (await buildConnection(app.build, { org_id, provider: 'gmail' })).id,
      state: 'paused',
    });
    const mail = await sent({ account_id: null, mailbox_id: mailbox.id }, { account_id: null });
    expect(await refusal({ task_id: mail.task.id })).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('not sending') },
    });
  });

  test('no agent of the platform sends again by itself', async () => {
    const { approval, task } = await sent();
    const agent = app.platformAgent('supervisor', { productId: pad });
    for (const input of [{ approval_id: approval.id }, { task_id: task.id }])
      expect(await agent.refused('placement.send_retry', input)).toMatchObject({ reason: 'never' });
  });
});

describe('placement.reply_list', () => {
  test('filters, pages, and keeps the words outside', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const mine = await placement({ product_id });
    const second = await placement({ product_id });
    const reply = (placement_id: string, minutes: number, values: object = {}) =>
      buildOpportunity(app.build, {
        org_id,
        product_id,
        venue_id: forum,
        origin: 'reply',
        placement_id,
        seen_at: ago(minutes * minute),
        ...values,
      });
    const a = await reply(mine.id, 3, {
      reply_kind: 'question',
      author_handle: 'ann',
      extract: 'How much is it?',
    });
    const b = await reply(mine.id, 2, { reply_kind: 'thanks' });
    const c = await reply(second.id, 1, { reply_kind: 'question', state: 'queued' });
    // A conversation that somebody else began is no reply.
    await buildOpportunity(app.build, { org_id, product_id, venue_id: forum });
    const ids = async (values: MainInput<'placement.reply_list'>) =>
      (await app.as.viewer.ok('placement.reply_list', { product_id, ...values })).items.map(
        ({ opportunity_id }) => opportunity_id,
      );
    expect(await ids({})).toEqual([c.id, b.id, a.id]);
    expect(await ids({ placement_id: mine.id })).toEqual([b.id, a.id]);
    expect(await ids({ kinds: ['question'] })).toEqual([c.id, a.id]);
    expect(await ids({ states: ['queued'] })).toEqual([c.id]);
    const first = await app.as.viewer.ok('placement.reply_list', { product_id, limit: 2 });
    const next = await app.as.viewer.ok('placement.reply_list', {
      product_id,
      limit: 2,
      cursor: first.next_cursor ?? '',
    });
    expect([first.items.length, next.items.map(({ opportunity_id }) => opportunity_id)]).toEqual([2, [a.id]]);
    expect(next.next_cursor).toBeNull();
    const answer = await app.as.viewer.call('placement.reply_list', { placement_id: mine.id });
    const { data, ...beside } = answer as { data: unknown };
    expect(JSON.stringify(data)).not.toContain('How much is it?');
    expect(beside).toMatchObject({
      outside: expect.arrayContaining([
        {
          from: 'ann',
          source: a.url,
          read_at: a.seen_at.toISOString(),
          text: expect.stringContaining('How'),
        },
      ]),
    });
    expect(await app.as.viewer.refused('placement.reply_list', { placement_id: missing })).toMatchObject({
      reason: 'not_found',
    });
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect(
      (await agent.ok('placement.reply_list', {})).items.filter(({ placement_id }) =>
        [mine.id, second.id].includes(placement_id),
      ),
    ).toEqual([]);
    expect(await agent.refused('placement.reply_list', { placement_id: mine.id })).toMatchObject({
      reason: 'scope',
    });
  });
});

describe('placement.export', () => {
  const lastFile = () => {
    const key = app.fakes.files.downloads.at(-1)?.key ?? '';
    return Buffer.from(app.fakes.files.kept.get(key)?.body ?? '').toString('utf8');
  };

  test('writes the rows of the list with the same filter', async () => {
    const { id: product_id } = await buildProduct(app.build, { org_id, name: 'Exported, "Pad"' });
    const linked = await placement({ product_id, posted_at: ago(2 * day) });
    await buildLink(app.build, { org_id, product_id, placement_id: linked.id });
    const removed = await placement({
      product_id,
      posted_at: ago(day),
      state: 'removed',
      removed_at: ago(minute),
      removed_reason: '=SUM(A1)',
    });
    const file = await app.as.member.ok('placement.export', { product_id });
    expect(file).toMatchObject({ row_count: 2, content_type: expect.stringContaining('text/csv') });
    const [head, first, second, end] = lastFile().replaceAll('\r', '').split('\n');
    expect(head).toContain('id,posted_at,product,network,place,title,url,state,route,released');
    expect(first).toContain(`${removed.id},${ago(day).toISOString()},"Exported, ""Pad""",`);
    // A spreadsheet does not run what somebody typed as a reason.
    expect(first).toContain("'=SUM(A1)");
    expect(second).toContain(linked.id);
    expect(second).toContain('not_connected');
    expect(end ?? '').toBe('');
    const json_file = await app.as.member.ok('placement.export', {
      product_id,
      states: ['removed'],
      format: 'json',
    });
    expect(json_file.row_count).toBe(1);
    expect(lastFile()).toContain(removed.id);
    const agent = app.platformAgent('supervisor', { productId: pad });
    expect((await agent.ok('placement.export', { states: ['removed'] })).row_count).toBe(
      (await agent.ok('placement.list', { states: ['removed'], product_id: pad })).summary?.total,
    );
  });
});

conforms('main', 'placement', () => app, {
  'placement.list': async () => {
    await placement();
    return {};
  },
  'placement.get': async () => ({ placement_id: (await placement()).id }),
  'placement.record': async () => ({ url: address(), task_id: (await waiting()).id }),
  'placement.verify': async () => {
    const row = await placement();
    return {
      placement_id: row.id,
      evidence: {
        url: row.url,
        capture_id: (await captureFile({ product_id: pad })).id,
        passage: {
          quote: 'It is here',
          from: 'dana',
          source: row.url,
          read_at: app.clock.now().toISOString(),
        },
      },
    };
  },
  'placement.check': async () => ({ placement_id: (await placement()).id }),
  'placement.removal_record': async () => ({
    placement_id: (await placement({ state: 'live', verified_by: 'person', live_verified_at: ago(day) })).id,
  }),
  'placement.send_retry': async () => {
    const task = await waiting({ queue_group: 'unblock' });
    await buildApproval(app.build, {
      org_id,
      product_id: pad,
      task_id: task.id,
      state: 'approved',
      decided_by: people.dana.membershipId,
      decided_channel: 'app',
      decided_session_id: missing,
      decided_at: ago(minute),
      leaves_at: ago(minute),
      use_by: new Date(app.clock.now().getTime() + day),
      refused_at: ago(minute),
      refused_reason: 'It did not answer',
    });
    return { task_id: task.id };
  },
  'placement.reply_list': async () => {
    await buildOpportunity(app.build, {
      org_id,
      product_id: pad,
      venue_id: forum,
      origin: 'reply',
      placement_id: (await placement()).id,
    });
    return {};
  },
  'placement.export': async () => {
    await placement();
    return {};
  },
});
