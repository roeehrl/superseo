/** `listen.conversation`: chapter 13 sections 4.1 and 5.1, chapter 21 section 25.1. */
import { people } from '@superseo/api/testing';
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import { buildAccount } from '@superseo/testing/builders/venue';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { webPage } from '../src/testing.ts';
import {
  answerWith,
  createWorld,
  day,
  hit,
  hits,
  hour,
  minute,
  org_id,
  search,
  showStory,
  type World,
} from './listening/world.ts';

let world: World;
beforeAll(async () => {
  world = await createWorld();
}, 60_000);
afterAll(() => world?.close());
beforeEach(() => world.reset());

const run = (id: string) => world.run('listen.conversation', { opportunity_id: id });
const candidatesOf = (one: Record<string, unknown> | undefined) =>
  (one?.brief as { candidates?: Record<string, unknown>[] } | undefined)?.candidates ?? [];
const onHackerNews = (values: object = {}) =>
  world.conversation(world.hn.id, {
    url: 'https://news.ycombinator.com/item?id=5001',
    conversation_key: 'hacker_news:5001',
    origin: 'added',
    ...values,
  });

describe('A conversation that a member added', () => {
  test('is read with everything under it, from the operation to its score', async () => {
    showStory(world, 5001, world.ago(3 * hour), 'I need an app that works offline.', [
      'helper',
      'I use paper.',
    ]);
    await world.app.as.member.ok('venue.opportunity_add', {
      product_id: world.pad.id,
      url: 'https://news.ycombinator.com/item?id=5001',
    });
    const [added] = await world.all();
    const [job] = world.app.fakes.jobs.of('listen.conversation');
    expect(job?.payload).toMatchObject({ opportunity_id: added?.id });
    world.script({ [String(added?.id)]: { fit: 0.4, quote: 'works offline' } });
    expect(await run(String(added?.id))).toMatchObject([{ outcome: 'done' }]);

    const read = await world.one('opportunities', String(added?.id));
    expect(read).toMatchObject({
      title: 'Ask HN: a notes app?',
      author_handle: 'asker',
      freshness: 'fresh',
      state: 'new',
    });
    expect(read.extract).toBe('I need an app that works offline.\n\nAnswer by helper:\nI use paper.');
    expect(Number(read.stale_at) - Number(read.posted_at)).toBe(48 * hour);
    await world.tick();
    await world.work();
    expect(await world.one('opportunities', String(added?.id))).toMatchObject({
      fit: '0.40',
      kind: 'question',
      state: 'new',
    });
  });

  test('is read once: a second job starts no second run', async () => {
    showStory(world, 5001, world.ago(hour), 'I need an app that works offline.');
    const { id } = await onHackerNews();
    await run(id);
    const asked = world.asked.length;
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked).toHaveLength(asked);
    expect(await world.runs()).toHaveLength(1);
  });

  test('with its words is not read, and one that is old is scored and says so', async () => {
    const { id } = await onHackerNews({
      extract: 'I need an app that works offline.',
      posted_at: world.ago(5 * day),
    });
    await run(id);
    expect(world.asked).toEqual([]);
    const [first] = await world.runs();
    expect(candidatesOf(first)).toMatchObject([
      { opportunity_id: id, text: 'I need an app that works offline.', freshness: 'stale' },
    ]);
    expect(await world.one('opportunities', id)).toMatchObject({ state: 'new', freshness: 'stale' });
  });

  test('that somebody queued or dismissed is left alone', async () => {
    const { id } = await onHackerNews({ state: 'dismissed' });
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked).toEqual([]);
    expect(await world.runs()).toEqual([]);
  });

  test('keeps no score where it is gone, and a person can still act', async () => {
    world.put('hacker-news.firebaseio.com/v0/item/5001.json', () => answerWith(null));
    const { id } = await onHackerNews();
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.one('opportunities', id)).toMatchObject({
      state: 'new',
      fit: null,
      scored_run_id: null,
    });
    await world.app.as.member.ok('venue.opportunity_dismiss', { opportunity_id: id, reason: 'too_late' });
  });

  test('waits while the agents are paused, and is scored when they go on', async () => {
    const { id } = await onHackerNews({ extract: 'I need an app that works offline.' });
    await world.app.build.row('feature_switches', {
      key: 'kill.org_agents',
      org_id,
      is_on: true,
      reason: 'A test',
    } as never);
    expect(await run(id)).toMatchObject([{ outcome: 'waits' }]);
    expect(await world.runs()).toEqual([]);
    await world.query(sql`delete from feature_switches where org_id = ${org_id}`);
    world.app.clock.advance(hour);
    await world.work();
    expect(await world.runs()).toHaveLength(1);
  });

  test('stays without a score where the provider is down to the last try', async () => {
    world.put('hacker-news.firebaseio.com/v0/item/5001.json', () => answerWith({}, 500));
    const { id } = await onHackerNews();
    let [end] = await run(id);
    expect(end?.outcome).toBe('tried_again');
    for (let n = 0; n < 8 && end?.outcome === 'tried_again'; n += 1) {
      world.app.clock.advance(3 * hour);
      [end] = await world.work();
    }
    expect(end?.outcome).toBe('failed');
    expect(await world.one('opportunities', id)).toMatchObject({ state: 'new', fit: null });
  });
});

describe('A page of the open web', () => {
  const url = 'https://forum.example/t/12';
  const page = (at: Date) =>
    `<html lang="en"><head><title>Notes without a connection</title>
      <meta property="article:published_time" content="${at.toISOString()}"></head>
      <body><p>Is there an app for notes that works offline? I travel a lot and have no connection.</p></body></html>`;

  test('is found by a search, read whole, and handed to the Listener', async () => {
    const query = await world.listen(world.forum.id, 'offline notes');
    world.put('searxng:8080/search', {
      query: 'x',
      results: [{ title: 'Notes', url, content: 'Is there an app?' }],
      unresponsive_engines: [],
    });
    world.browser.serve(url, page(world.ago(2 * hour)));
    await world.run('listen.search', { listening_query_id: query.id });
    await world.work();
    const [row] = await world.all();
    expect(row).toMatchObject({ url, title: 'Notes', language: 'en', freshness: 'fresh' });
    expect(row?.extract).toContain('works offline');
    expect(Number(world.now()) - Number(row?.posted_at)).toBeGreaterThanOrEqual(2 * hour);
    const [first] = await world.runs();
    expect(candidatesOf(first)).toMatchObject([{ opportunity_id: row?.id, venue_id: world.forum.id }]);
  });

  test('that turns out too old is over, and no model reads it', async () => {
    const { id } = await world.conversation(world.forum.id, { url, title: 'Notes' });
    world.browser.serve(url, page(world.ago(5 * day)));
    await run(id);
    expect(await world.one('opportunities', id)).toMatchObject({ state: 'expired' });
    expect(await world.eventsOf(id)).toEqual(['opportunity.expired']);
    expect(await world.runs()).toEqual([]);
  });

  test('that names no day has the window from when it was seen, says so, and ends with it', async () => {
    const { id } = await world.conversation(world.forum.id, { url, title: 'Notes', seen_at: world.now() });
    world.browser.serve(
      url,
      '<html lang="en"><body><p>Is there an app for notes that works offline? I travel a lot.</p></body></html>',
    );
    await run(id);
    const row = await world.one('opportunities', id);
    expect(row).toMatchObject({ posted_at: null, state: 'new', freshness: 'fresh' });
    expect(Number(row.stale_at) - Number(row.seen_at)).toBe(48 * hour);
    const [first] = await world.runs();
    expect(candidatesOf(first)[0]?.risks).toContainEqual({
      risk: 'The page does not say when this was written.',
      is_blocking: false,
    });
    world.app.clock.advance(49 * hour);
    await world.worker.add('sweep.timers');
    await world.work();
    expect(await world.one('opportunities', id)).toMatchObject({ state: 'expired', freshness: 'stale' });
  });

  test.each([
    [
      'is in another language than was asked for',
      '<html lang="de"><body><p>Ich suche eine App für meine Notizen, die auch ohne Verbindung funktioniert und nicht so teuer ist.</p></body></html>',
    ],
    [
      'takes no answer any more',
      '<html lang="en"><body><p>Is there an app for notes that works offline?</p><p>This topic was automatically closed 30 days after the last reply. New replies are no longer allowed.</p></body></html>',
    ],
    [
      'was written by an account of the organization',
      '<html lang="en"><head><script type="application/ld+json">{"@type":"DiscussionForumPosting","author":{"@type":"Person","name":"forum_maker"}}</script></head><body><p>Is there an app for notes that works offline? I travel a lot and there is no connection on most of the trains that I take, so it has to keep all of my notes on the phone and must not lose them when it is back on the network again in the evening.</p></body></html>',
    ],
  ])('that %s ends before a model reads it', async (_, markup) => {
    await buildAccount(world.app.build, {
      org_id,
      venue_id: world.forum.id,
      owner_id: people.lin.membershipId,
      handle: 'forum_maker',
    });
    const query = await world.listen(world.forum.id, 'offline notes');
    const { id } = await world.conversation(world.forum.id, {
      url,
      title: 'Notes',
      language: 'en',
      listening_query_id: query.id,
    });
    world.browser.serve(url, markup);
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    await world.query(sql`delete from accounts where handle = 'forum_maker'`);
    expect(await world.one('opportunities', id)).toMatchObject({ state: 'expired', scored_run_id: null });
    expect(await world.runs()).toEqual([]);
  });

  test('that cannot be read leaves the conversation without a score', async () => {
    const { id } = await world.conversation(world.forum.id, { url });
    world.browser.serve(url, webPage(url, 'gone', { status: 404 }));
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    world.browser.serve(url, new RefusedError(refuse.state('out of reach', 'No answer.').refusal));
    expect(await run(id)).toMatchObject([{ outcome: 'done' }]);
    expect(await world.one('opportunities', id)).toMatchObject({ state: 'new', fit: null, extract: '' });
  });
});

test('An issue on a repository of the product stays an issue, whatever is asked in it', async () => {
  const github = await world.venue('github', 'codonic/pad', { name: 'codonic/pad' });
  const { id } = await world.conversation(github.id, {
    url: 'https://github.com/codonic/pad/issues/7',
    conversation_key: 'github:codonic/pad/issues/7',
    origin: 'own',
    title: 'It does not start',
    extract: 'It does not start without a connection.',
    posted_at: world.ago(hour),
  });
  world.script({ [id]: { fit: 0.4, quote: 'without a connection' } });
  await run(id);
  await world.tick();
  await world.work();
  expect(await world.one('opportunities', id)).toMatchObject({ kind: 'issue', fit: '0.40' });
});

test('One that a search handed over already is not read again', async () => {
  const query = await world.listen(world.hn.id, 'offline notes');
  world.put(search, hits(hit(5001, world.ago(hour), 'Which app works offline?')));
  await world.run('listen.search', { listening_query_id: query.id });
  const [row] = await world.all();
  world.app.clock.advance(minute);
  await run(String(row?.id));
  expect(await world.runs()).toHaveLength(1);
});
