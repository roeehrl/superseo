import { people } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildApproval, buildLink, buildStandingApproval } from '@superseo/testing/builders/draft';
import { buildProductSource } from '@superseo/testing/builders/product';
import { buildSitePage } from '@superseo/testing/builders/search_answers';
import { buildAccount } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { showsChange } from '../src/placements_jobs/pull-request.ts';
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

  test('has its second look a day later again when nobody could look, and long after the last timer', async () => {
    const { id } = await live({
      created_at: world.ago(29 * day),
      posted_at: world.ago(29 * day),
      missed_checks: 1,
      first_missed_at: world.ago(day),
      next_check_at: null,
    });
    world.put('hacker-news.firebaseio.com/v0/item/4001.json', () => answerWith({}, 503));
    await check(id);
    for (let tries = 0; tries < 6 && (await row(id)).next_check_at === null; tries += 1) {
      await world.app.clock.advance(3 * hour);
      await world.moving(world.worker.work());
    }
    const after = await row(id);
    expect(after).toMatchObject({ state: 'live', missed_checks: 1, last_checked_at: world.now() });
    expect(after.next_check_at).toEqual(new Date(world.now().getTime() + day));
    world.shows(null);
    await world.app.clock.advance(day);
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'removed' });
  });

  test('is a question to a person when four looks in a row said nothing', async () => {
    const { id } = await live({
      missed_checks: 1,
      first_missed_at: world.ago(5 * day),
      next_check_at: null,
      venue_id: world.forum.id,
      url: 'https://forum.example/t/5',
    });
    world.browser.serve(
      'https://forum.example/t/5',
      webPage('https://forum.example/t/5', 'Down', { status: 502 }),
    );
    for (let look = 0; look < 4; look += 1) {
      await check(id);
      await world.app.clock.advance(day);
    }
    expect(await row(id)).toMatchObject({ state: 'live', missed_checks: 1 });
    expect(await world.tasksAbout('placement', id)).toMatchObject([
      { title: 'Can you see the post on Forum?', state: 'needs_person' },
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

describe('a page and the name of the account', () => {
  const url = 'https://forum.example/t/8';
  const as = async (handle: string, values: object = {}) => {
    const { id: account_id } = await buildAccount(world.app.build, {
      org_id,
      venue_id: world.forum.id,
      handle,
    });
    return world.post({ venue_id: world.forum.id, url, account_id, ...values });
  };
  const live = () => ({ state: 'live', verified_by: 'listener', live_verified_at: world.now() });
  const serve = (words: string) =>
    world.browser.serve(url, webPage(url, `<html><body><p>${words}</p></body></html>`));

  test('that stands inside another word is no sighting', async () => {
    const { id } = await as('dana');
    serve('How to fold bandanas at home, in nine steps.');
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'recorded', missed_checks: 1, live_text: null });
  });

  test('that somebody else wrote does not keep a post that is gone', async () => {
    const { app } = world;
    const { id } = await as('maker_five', { ...live(), route: 'api' });
    serve('whatever maker_five said was deleted, good.');
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'live', missed_checks: 1 });
    await app.clock.advance(day);
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'removed' });
  });

  test('says too little of a post that a person may have written anew', async () => {
    const { id } = await as('maker_six');
    serve('maker_six wrote about something of their own here.');
    await check(id);
    const after = await row(id);
    expect(after).toMatchObject({ state: 'recorded', missed_checks: 0 });
    expect((after.checks as { note: string }[])[0]?.note).toContain('names the account');
  });
});

describe('a place that nobody can read from outside', () => {
  const url = 'https://forum.example/members/9';
  const looks = async (id: string) => {
    for (const wait of [10 * minute, 2 * hour, 22 * hour, 24 * hour]) {
      await world.app.clock.advance(wait);
      await check(id);
    }
  };
  // The robots.txt is read once for a run of a job, so this one holds for the whole site.
  const close = () =>
    world.browser.serve(
      'https://forum.example/robots.txt',
      webPage('https://forum.example/robots.txt', 'User-agent: *\nDisallow: /members/', {
        content_type: 'text/plain',
      }),
    );

  test('is live by the word of the person who posted there', async () => {
    close();
    const { id } = await world.post({
      venue_id: world.forum.id,
      url,
      posted_by: people.lin.membershipId,
    });
    await looks(id);
    expect(await row(id)).toMatchObject({
      state: 'live',
      verified_by: 'person',
      verified_by_member: people.lin.membershipId,
      live_verified_at: world.now(),
      missed_checks: 0,
    });
    expect(await world.eventsOf(id)).toEqual(['placement.live']);
    expect(await world.tasksAbout('placement', id)).toEqual([]);
  });

  test('is asked about once where the platform sent the post', async () => {
    close();
    const { id } = await world.post({ venue_id: world.forum.id, url, route: 'browser' });
    await looks(id);
    expect(await row(id)).toMatchObject({ state: 'recorded', verified_by: null });
    const asked = await world.tasksAbout('placement', id);
    expect(asked).toMatchObject([
      { kind: 'communities.standing_check', title: 'Can you see the post on Forum?', state: 'needs_person' },
    ]);
    await world.query(sql`update tasks set state = 'cancelled', cancel_reason = 'Seen'
      where record_id = ${id}`);
    await world.app.clock.advance(5 * day);
    await check(id);
    expect(await world.tasksAbout('placement', id)).toHaveLength(1);
  });
});

describe('a form that was sent to a directory', () => {
  const url = 'https://forum.example/tools/pad';
  const fields = {
    name: 'Pad',
    tagline: 'Notes that work without a network',
    description: 'Pad keeps every note on your own machine and opens in a blink.',
    category: 'Writing',
  };
  const listed = async () => {
    const made = await world.post({ venue_id: world.forum.id, url, route: 'browser' });
    await world.query(sql`update draft_versions set body = null, fields = ${JSON.stringify(fields)}::jsonb
      where id = ${made.version.id}`);
    return made.id;
  };
  const page = (tagline: string, description: string) =>
    webPage(
      url,
      `<html><body><h1>Pad</h1><p>${tagline}</p><h2>About this tool</h2><p>${description}</p><p>Listed in <a href="/c">Writing</a></p></body></html>`,
    );

  test('is as it was approved when each answer stands on the page', async () => {
    const id = await listed();
    world.browser.serve(url, page(fields.tagline, fields.description));
    await check(id);
    expect(await row(id)).toMatchObject({
      state: 'live',
      differs_from_approved: false,
      live_text: `${fields.tagline}\n${fields.description}`,
    });
    expect(await world.tasksAbout('placement', id)).toEqual([]);
  });

  test('is marked when an answer is another one, and nobody is asked for what was cut out of a page', async () => {
    const id = await listed();
    world.browser.serve(url, page('The best notes of the year', fields.description));
    await check(id);
    expect(await row(id)).toMatchObject({ state: 'live', differs_from_approved: true });
    expect(await world.tasksAbout('placement', id)).toEqual([]);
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
    const kinds = ends.map(({ kind }) => kind);
    expect(kinds).toContain('collect.list_pull_request');
    expect(kinds.filter((kind) => kind === 'placement.check_live')).toHaveLength(1);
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

  test('is live only when the site shows its change, and then the engines are told', async () => {
    const { app } = world;
    const address = 'https://pad.example/pricing';
    const source = await buildProductSource(app.build, {
      org_id,
      product_id: world.pad.id,
      url: 'https://pad.example',
      indexnow_key: 'a1b2c3d4e5f6a7b8',
    });
    await buildSitePage(app.build, {
      org_id,
      product_id: world.pad.id,
      url: address,
      repo_path: 'content/pricing.md',
    });
    const { version } = await world.post();
    await world.query(sql`delete from placements where org_id = ${org_id}`);
    const change = [
      {
        path: 'content/pricing.md',
        before: '# Pricing\n\nPad costs four dollars a month.\n',
        after: '# Pricing\n\nPad is free for one person and costs four dollars for a team.\n',
      },
    ];
    await world.query(sql`update draft_versions set change_set = ${JSON.stringify(change)}::jsonb
      where id = ${version.id}`);
    const { id } = await pull({ route: 'pull_request', pr_state: 'merged', draft_version_id: version.id });
    const serve = (words: string) =>
      world.browser.serve(
        address,
        webPage(address, `<html><body><h1>Pricing</h1><p>${words}</p></body></html>`),
      );
    serve('Pad costs four dollars a month.');
    await check(id);
    const waits = await row(id);
    expect(waits).toMatchObject({ state: 'recorded', missed_checks: 0, verified_by: null });
    expect(waits.next_check_at).toEqual(new Date(world.now().getTime() + 10 * minute));
    expect((waits.checks as { note: string }[])[0]?.note).toContain('does not show it yet');
    expect(await world.worker.queued('send.indexnow')).toEqual([]);

    await app.clock.advance(2 * day);
    await check(id);
    await check(id);
    expect(await world.tasksAbout('placement', id)).toMatchObject([
      { title: 'Was pull request 7 published?', state: 'needs_person' },
    ]);

    serve('Pad is <b>free</b> for one person and costs four dollars for a team.');
    await world.worker.add('placement.check_live', { org_id, placement_id: id });
    const ends = await world.moving(world.worker.work());
    expect(ends.map(({ kind }) => kind)).toContain('send.indexnow');
    const after = await row(id);
    expect(after).toMatchObject({ state: 'live', verified_by: 'listener' });
    expect(after.indexnow_notices).toMatchObject([{ source_id: source.id, urls: [address] }]);
  });

  test.each([
    ['a line of a page', '<p>New words for all</p>', '<p>Old words for all</p>', 'New words for all', true],
    ['the page before', '<p>New words for all</p>', '<p>Old words for all</p>', 'Old words for all', false],
    ['a title in the head', 'title: "Notes for teams"', 'title: "Notes"', 'x Notes for teams y', true],
    ['a part that was taken out', 'Kept line here', 'Kept line here\nGone line here', 'Kept line here', true],
    [
      'a part that is still there',
      'Kept line here',
      'Kept line here\nGone line here',
      'Gone line here',
      false,
    ],
    ['a program', 'const a = 2;', 'const a = 1;', 'Whatever', null],
  ])('%s', (_what, after, before, shown, answer) => {
    expect(showsChange(shown, [{ before, after }])).toBe(answer);
  });
});
