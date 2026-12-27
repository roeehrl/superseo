import { people } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildApproval, buildLink, buildStandingApproval } from '@superseo/testing/builders/draft';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { webPage } from '../src/testing.ts';
import { answerWith, createWorld, day, hour, minute, org_id, story, type World } from './placements/world.ts';

let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(() => world.close());
beforeEach(() => world.reset());

const check = (placement_id: string) => world.run('placement.check_live', { placement_id });
const row = (id: string) => world.find('placements', id);

describe('a post that a stranger sees', () => {
  test('is live from the operation to the row, with its text, its file, its numbers and one event', async () => {
    const { app, now } = world;
    const { version } = await world.post();
    await world.query(sql`delete from placements where org_id = ${org_id}`);
    const task = await world.task({
      venue_id: world.hn.id,
      kind: 'communities.community_post',
      state: 'needs_person',
      queue_group: 'post_by_hand',
    });
    await world.query(sql`update drafts set task_id = ${task.id} where id = ${version.draft_id}`);
    const made = await app.as.member.ok('placement.record', {
      url: 'https://news.ycombinator.com/item?id=4001',
      task_id: task.id,
      account_id: world.maker.id,
    });
    world.shows(story(now()));
    const looked = await app.as.member.ok('placement.check', { placement_id: made.id });
    expect(looked).toBeTruthy();
    const queued = app.fakes.jobs.of('placement.check_live').at(-1);
    expect(queued?.payload).toMatchObject({ placement_id: made.id });
    expect(await check(made.id)).toMatchObject([{ outcome: 'done' }]);

    const live = await row(made.id);
    expect(live).toMatchObject({
      state: 'live',
      verified_by: 'api',
      live_text: 'I made Pad, and it works offline.',
      missed_checks: 0,
      checks: [{ found: true, by: 'api', note: null }],
    });
    expect(live.live_verified_at).toEqual(now());
    expect(await world.eventsOf(made.id)).toContain('placement.live');
    const file = await world.find('files', live.capture as string);
    expect(file).toMatchObject({
      kind: 'capture',
      state: 'ready',
      content_type: 'text/plain; charset=utf-8',
    });
    expect(await world.numbers('placement.reactions', made.id)).toMatchObject([
      { kind: 'comments', value: 2 },
      { kind: 'points', value: 12 },
    ]);
  });

  test('is read again without a second event, a second file or a second number', async () => {
    const { id } = await world.post();
    world.shows(story(world.now()));
    await check(id);
    const first = await row(id);
    world.shows(story(world.now(), { score: 15 }));
    await check(id);
    const second = await row(id);
    expect(second).toMatchObject({ state: 'live', capture: first.capture });
    expect(second.checks).toHaveLength(2);
    expect((await world.eventsOf(id)).filter((name) => name === 'placement.live')).toHaveLength(1);
    expect(await world.numbers('placement.reactions', id)).toMatchObject([
      { kind: 'comments' },
      { kind: 'points', value: 15 },
    ]);
  });

  test('takes the place of what a person said', async () => {
    const { id } = await world.post({
      state: 'live',
      verified_by: 'person',
      live_verified_at: world.now(),
      verified_by_member: people.lin.membershipId,
    });
    world.shows(story(world.now()));
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'live', verified_by: 'api', verified_by_member: null });
    expect(await world.eventsOf(id)).toEqual([]);
  });

  test('comes back after nobody found it', async () => {
    const { id } = await world.post({
      state: 'not_found',
      missed_checks: 4,
      first_missed_at: world.ago(day),
    });
    world.shows(story(world.now()));
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'live', missed_checks: 0, first_missed_at: null });
  });

  test('has a distance to the suggestion, and says that it went out unchanged where it was to be rewritten', async () => {
    await world.query(sql`update venues set text_tier = 'assisted_draft' where id = ${world.hn.id}`);
    const same = await world.post();
    world.shows(story(world.now()));
    await check(same.id);
    expect(await row(same.id)).toMatchObject({ suggestion_distance: '0.000', differs_from_approved: false });
    expect((await world.find('accounts', world.maker.id)).unchanged_suggestion_at).toEqual(world.now());

    await world.reset();
    const own = await world.post();
    world.shows(story(world.now(), { text: 'I built Pad, and it runs offline.' }));
    await check(own.id);
    // Five of the seven words stand in the same order in both.
    expect(await row(own.id)).toMatchObject({ suggestion_distance: '0.286', differs_from_approved: true });
    expect((await world.find('accounts', world.maker.id)).unchanged_suggestion_at).toBeNull();
    expect(await world.tasksAbout('placement', own.id)).toEqual([]);
  });

  test('that the platform posted and somebody edited is kept as found, and the person is asked once', async () => {
    const { id } = await world.post({ route: 'api' });
    world.shows(story(world.now(), { text: 'Something else entirely.' }));
    await check(id);
    await check(id);
    expect(await row(id)).toMatchObject({
      state: 'live',
      live_text: 'Something else entirely.',
      differs_from_approved: true,
    });
    expect(await world.tasksAbout('placement', id)).toMatchObject([
      { state: 'needs_person', title: 'Did you edit the post on Hacker News?' },
    ]);
  });

  test('says when the tagged link was taken out, or leads nowhere', async () => {
    const link = await buildLink(world.app.build, {
      org_id,
      product_id: world.pad.id,
      tag: 'pad-ab12c',
      destination: 'https://pad.example/',
    });
    const without = await world.post();
    const carry = (id: string) =>
      world.query(sql`update links set placement_id = ${id} where id = ${link.id}`);
    await carry(without.id);
    world.shows(story(world.now()));
    await check(without.id);
    expect(await row(without.id)).toMatchObject({
      state: 'live',
      checks: [{ found: true, note: 'The tagged link is not in the post' }],
    });

    await world.query(sql`delete from placements where org_id = ${org_id}`);
    const dead = await world.post();
    await carry(dead.id);
    world.shows(story(world.now(), { url: link.url }));
    world.browser.serve(link.url, webPage(link.url, 'Not here', { status: 404 }));
    await check(dead.id);
    expect(await row(dead.id)).toMatchObject({
      state: 'live',
      checks: [{ found: true, note: 'Its link leads to a page that is not there' }],
    });
  });
});

describe('a post that is not there', () => {
  test('is not found after four checks over 48 hours, and a person says whether the address is right', async () => {
    const { app } = world;
    const { id } = await world.post();
    world.shows(null);
    for (const wait of [10 * minute, 2 * hour, 22 * hour]) {
      await app.clock.advance(wait);
      await check(id);
      expect((await row(id)).state).toBe('recorded');
    }
    expect(await row(id)).toMatchObject({ missed_checks: 3 });
    await app.clock.advance(24 * hour);
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'not_found', missed_checks: 4 });
    expect(await world.eventsOf(id)).toEqual(['placement.not_found']);
    expect(await world.tasksAbout('placement', id)).toMatchObject([
      { kind: 'communities.standing_check', title: 'Is this the address of your post on Hacker News?' },
    ]);
  });

  test('is looked for again a day later when four checks could not be made in time', async () => {
    const { id } = await world.post({ created_at: world.ago(50 * hour), next_check_at: null });
    world.shows(null);
    await check(id);
    const after = await row(id);
    expect(after).toMatchObject({ state: 'recorded', missed_checks: 1 });
    expect(after.next_check_at).toEqual(new Date(world.now().getTime() + day));
  });

  test('is a miss when only its author sees it, or when it is by somebody else', async () => {
    const dead = await world.post();
    world.shows(story(world.now(), { dead: true }));
    await check(dead.id);
    expect(await row(dead.id)).toMatchObject({
      state: 'recorded',
      missed_checks: 1,
      checks: [{ found: false, note: 'Its author sees it, and nobody else does' }],
    });
    world.shows(story(world.now(), { by: 'somebody' }));
    await check(dead.id);
    expect(await row(dead.id)).toMatchObject({ state: 'recorded', missed_checks: 2 });
  });
});

describe('a post that was live', () => {
  const live = (values: object = {}) =>
    world.post({
      state: 'live',
      verified_by: 'api',
      live_verified_at: world.ago(3 * day),
      posted_at: world.ago(3 * day),
      ...values,
    });

  test('is removed after two checks a day apart, on the day it was first missed', async () => {
    const { app } = world;
    const draft = await live({ route: 'api' });
    const { id } = draft;
    const standing = await buildStandingApproval(app.build, {
      org_id,
      product_id: world.pad.id,
      venue_id: world.hn.id,
      account_id: world.maker.id,
      state: 'active',
      given_by: people.dana.membershipId,
      given_at: world.ago(4 * day),
      examples: json([{}, {}, {}]) as never,
      starts_at: world.ago(4 * day),
    });
    const approval = await buildApproval(app.build, {
      org_id,
      product_id: world.pad.id,
      draft_version_id: draft.version.id,
      standing_approval_id: standing.id,
      kind: 'standing',
      state: 'used',
      waits_because: null,
      expires_at: null,
      second_reader: 'agreed',
      used_at: world.now(),
      use_by: world.now(),
      leaves_at: world.now(),
    });
    await world.query(sql`update placements set approval_id = ${approval.id} where id = ${id}`);
    const waits = await world.task({ venue_id: world.hn.id });
    world.shows(null);
    const first = world.now();
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'live', missed_checks: 1, first_missed_at: first });
    expect((await row(id)).next_check_at).toEqual(new Date(first.getTime() + day));
    await app.clock.advance(hour);
    await check(id);
    expect((await row(id)).state).toBe('live');

    await app.clock.advance(23 * hour);
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'removed', removed_at: first });
    expect(await world.eventsOf(id)).toEqual(['placement.removed']);
    expect((await world.find('standing_approvals', standing.id)).state).toBe('paused');
    expect((await world.find('tasks', waits.id)).state).toBe('held');
    expect(await world.tasksAbout('account', world.maker.id)).toMatchObject([
      { kind: 'communities.standing_check', state: 'needs_person' },
    ]);
  });

  test('starts to count again once it was seen', async () => {
    const { id } = await live();
    world.shows(null);
    await check(id);
    world.shows(story(world.now()));
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'live', missed_checks: 0, first_missed_at: null });
  });
});

describe('a place without an API', () => {
  const url = 'https://forum.example/t/7';
  const there = (values: object = {}) => world.post({ venue_id: world.forum.id, url, ...values });

  test('is read as a stranger reads it', async () => {
    const { id } = await there();
    world.browser.serve(
      url,
      webPage(url, '<html><body><h1>Talk</h1><p>I made <b>Pad</b>, and it works offline.</p></body></html>'),
    );
    await check(id);
    expect(await row(id)).toMatchObject({
      state: 'live',
      verified_by: 'listener',
      live_text: 'I made Pad, and it works offline.',
      differs_from_approved: false,
    });
  });

  test('that asks to sign in says nothing: no miss is counted, and nothing is removed', async () => {
    const { app } = world;
    const { id } = await there({
      state: 'live',
      verified_by: 'person',
      live_verified_at: world.now(),
      verified_by_member: people.lin.membershipId,
    });
    world.browser.serve(url, webPage(url, 'Sign in', { status: 401 }));
    for (let look = 0; look < 3; look += 1) {
      await world.worker.add('placement.check_live', { org_id, placement_id: id });
      await world.moving(world.browser.workThrough(world.worker));
      await app.clock.advance(day);
    }
    const after = await row(id);
    expect(after).toMatchObject({ state: 'live', verified_by: 'person', missed_checks: 0, removed_at: null });
    const checks = after.checks as { found: boolean; note: string }[];
    expect(checks).toHaveLength(3);
    expect(checks[0]?.note).toMatch(/^It could not be checked/);
  });

  test('that shows a page without the post is a miss, and so is one that is gone', async () => {
    const { id } = await there();
    world.browser.serve(url, webPage(url, '<html><body><p>Another talk about bread.</p></body></html>'));
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'recorded', missed_checks: 1 });
    world.browser.serve(url, webPage(url, 'Gone', { status: 404 }));
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'recorded', missed_checks: 2 });
  });
});

describe('a network that does not answer', () => {
  test('is asked again when it is down, waited for when it says so, and gives up with the record told', async () => {
    const down = await world.post();
    world.put('hacker-news.firebaseio.com/v0/item/4001.json', () => answerWith({}, 503));
    expect(await check(down.id)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(await row(down.id)).toMatchObject({ checks: [], state: 'recorded' });
    for (let look = 0; look < 6; look += 1) {
      await world.app.clock.advance(3 * hour);
      await world.moving(world.worker.work());
    }
    const after = await row(down.id);
    expect(after).toMatchObject({ state: 'recorded', missed_checks: 0 });
    expect(after.checks).toMatchObject([{ found: false }]);
    expect((after.checks as { note: string }[])[0]?.note).toMatch(/^It could not be checked/);

    await world.reset();
    const slow = await world.post();
    world.put('hacker-news.firebaseio.com/v0/item/4001.json', () =>
      answerWith({}, 429, { 'retry-after': '900' }),
    );
    expect(await check(slow.id)).toMatchObject([{ outcome: 'waits' }]);
    const [waits] = await world.worker.queued('placement.check_live');
    expect(waits?.attempts).toBe(0);
  });

  test('is a failure with its reason when the answer has another form', async () => {
    const { id } = await world.post();
    world.shows({ id: 'x', type: 7 });
    expect(await check(id)).toMatchObject([{ outcome: 'tried_again' }]);
    expect((await row(id)).checks).toEqual([]);
  });

  test('a placement that is gone is no work', async () => {
    expect(await check('00000000-0000-4000-8000-000000000001')).toMatchObject([{ outcome: 'done' }]);
  });
});

describe('a pull request', () => {
  const url = 'https://github.com/codonic/pad/pull/7';
  const pull = (values: object) =>
    world.post({ venue_id: world.forum.id, url, pr_number: 7, draft_version_id: null, ...values });

  test('that is open is read by the job that follows it', async () => {
    const { id } = await pull({ pr_state: 'open' });
    await world.worker.add('placement.check_live', { org_id, placement_id: id });
    const ends = await world.moving(world.worker.work());
    expect(ends.map(({ kind }) => kind)).toEqual(['placement.check_live', 'collect.list_pull_request']);
    expect((await row(id)).state).toBe('recorded');
  });

  test('that was merged is live, and one that was closed is left alone', async () => {
    const merged = await pull({ pr_state: 'merged' });
    await check(merged.id);
    expect(await row(merged.id)).toMatchObject({ state: 'live', verified_by: 'api' });
    await world.query(sql`delete from placements where org_id = ${org_id}`);
    const closed = await pull({ pr_state: 'closed', state: 'removed', removed_at: world.now() });
    await check(closed.id);
    expect((await row(closed.id)).checks).toEqual([]);
  });
});
