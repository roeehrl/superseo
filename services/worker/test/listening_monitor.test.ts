/** `listen.keyword_monitor`: chapter 13 sections 4.1 and 4.2. */
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { goalOf, understand } from '../src/listening_jobs/monitor.ts';
import { letCloudSignIn, workThrough } from './agent_reading/world.ts';
import { answerWith, createWorld, day, feedAddress, hour, type World } from './listening/world.ts';

// An Operator, its session and the Listener after it are many jobs.
vi.setConfig({ testTimeout: 60_000 });

let world: World;
beforeAll(async () => {
  world = await createWorld();
}, 60_000);
afterAll(() => world?.close());
beforeEach(async () => {
  await world.reset();
  await letCloudSignIn(world.app, true);
});

const thread = 'https://www.reddit.com/r/notes/comments/abc123/an_app/';
const matches = (...more: object[]) =>
  JSON.stringify({
    matches: [
      {
        url: thread,
        title: 'An app for notes?',
        text: 'It has to work offline.',
        author: 'asker',
        posted_at: world.ago(hour).toISOString(),
      },
      ...more,
    ],
  });
const operatorSays = (value: string | null, outcome = 'goal_met', why = 'It was read') => {
  const output = {
    outcome,
    value,
    url: 'https://www.reddit.com/',
    evidence: { passage: null, screenshot_file_id: null },
    why,
    handoff_reason: outcome === 'needs_person' ? 'captcha' : null,
  };
  for (const provider of [world.app.fakes.providers.anthropic, world.app.fakes.providers.gemini])
    provider.script('operator.act', { output });
};
const listens = () => world.listen(world.reddit.id, 'offline notes');
async function run(id: string, mostMs?: number) {
  const payload = { listening_query_id: id, account_id: world.redditor.id };
  await world.worker.add(
    'listen.keyword_monitor',
    { org_id: world.redditor.org_id, ...payload },
    { queue: `account:${world.redditor.id}`, key: `listen.keyword_monitor:${id}` },
  );
  const ends = await world.moving(workThrough(world.app, world.worker, world.browser, mostMs));
  return ends.filter(({ kind }) => kind === 'listen.keyword_monitor');
}

describe('The monitor', () => {
  test('is read by an Operator as the member, and what it shows is stored and scored', async () => {
    const query = await listens();
    await world.app.as.member.ok('venue.get', { venue_id: world.reddit.id });
    operatorSays(
      matches(
        { url: 'https://evil.example/r/notes/comments/zzz/', title: 'Elsewhere' },
        { url: `${thread}more_words/def456/`, title: 'The same thread again' },
        { url: 'https://www.reddit.com/r/notes/comments/own1/mine/', title: 'Ours', author: 'pad_maker' },
      ),
    );
    const ends = await run(query.id);
    expect(ends.at(-1)).toMatchObject({ outcome: 'done' });
    const [operator] = await world.runs('operator');
    expect(operator?.brief).toMatchObject({ goal: goalOf('offline notes', null) });

    const rows = await world.all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      url: thread,
      title: 'An app for notes?',
      origin: 'found',
      listening_query_id: query.id,
    });
    const place = await world.one('venues', String(rows[0]?.venue_id));
    expect(place).toMatchObject({ network: 'reddit', community: 'r/notes', verify_state: 'unverified' });
    expect(await world.runs()).toHaveLength(1);
    const after = await world.one('listening_queries', query.id);
    expect(after.last_error).toBeNull();
    expect(after.last_ok_at).not.toBeNull();
    expect((after.next_poll_at as Date) > world.now()).toBe(true);

    await run(query.id);
    expect(await world.runs('operator')).toHaveLength(1);
  });

  test('that nobody signs in for is tried 3 times, and then waits for a person', async () => {
    const query = await listens();
    operatorSays(null, 'needs_person', 'Reddit asks for a code');
    const ends = await run(query.id, day);
    expect(ends.at(-1)).toMatchObject({ outcome: 'done' });
    expect(await world.runs('operator')).toHaveLength(3);
    const after = await world.one('listening_queries', query.id);
    expect(after.last_error).toBe('Nobody took the hand-off, 3 times. It waits for a person.');
    expect((after.next_poll_at as Date) > world.now()).toBe(true);
  });

  test('that could not be read says why, and stores nothing', async () => {
    const query = await listens();
    operatorSays(null, 'goal_not_met', 'Reddit Pro is not offered to this account');
    await run(query.id);
    expect(await world.one('listening_queries', query.id)).toMatchObject({
      last_error: 'Reddit Pro is not offered to this account',
      last_ok_at: null,
    });
    expect(await world.all()).toEqual([]);
  });

  test('that is read as nonsense fails with its reason', async () => {
    const query = await listens();
    operatorSays('There are a few matches');
    const ends = await run(query.id);
    expect(ends.map(({ outcome }) => outcome)).toContain('tried_again');
    expect((await world.one('listening_queries', query.id)).last_error).toBe(
      'What was read of the monitor is no list of matches',
    );
    expect(await world.runs('operator')).toHaveLength(1);
  });

  test('is not read where the place is read by hand', async () => {
    const query = await listens();
    await world.query(sql`update venues set listen_route = 'by_hand' where id = ${world.reddit.id}`);
    await run(query.id);
    await world.query(sql`update venues set listen_route = 'browser' where id = ${world.reddit.id}`);
    expect(await world.runs('operator')).toEqual([]);
  });
});

test('The monitor and the alerts share one query, and each keeps its own time', async () => {
  await world.connect('alerts');
  const { host, pathname } = new URL(feedAddress);
  world.put(`${host}${pathname}`, () =>
    answerWith({ version: 'https://jsonfeed.org/version/1.1', title: 'Alerts', items: [] }),
  );
  const query = await listens();
  operatorSays(matches());
  const both = async () => {
    await world.run('listen.search', { listening_query_id: query.id });
    await run(query.id);
  };
  const reads = async () => ({
    alerts: world.asked.filter((url) => url.host === host).length,
    monitor: (await world.runs('operator')).length,
  });
  await both();
  const first = await reads();
  expect(first.monitor).toBe(1);
  expect(first.alerts).toBeGreaterThan(0);

  world.app.clock.advance(31 * 60_000);
  await both();
  const second = await reads();
  expect(second.monitor).toBe(1);
  expect(second.alerts).toBeGreaterThan(first.alerts);

  world.app.clock.advance(60_000);
  await world.query(sql`update listening_queries set next_poll_at = ${world.now()} where id = ${query.id}`);
  await both();
  const asked = await reads();
  expect(asked.monitor).toBe(2);
  expect(asked.alerts).toBeGreaterThan(second.alerts);
});

test('A block of code around the list, a day ahead and a wrong form', () => {
  const now = new Date('2027-01-12T09:00:00Z');
  const given = JSON.stringify({ matches: [{ url: thread, posted_at: '2027-02-01T00:00:00Z' }] });
  expect(understand(`\`\`\`json\n${given}\n\`\`\``, now)).toMatchObject([{ url: thread, posted_at: null }]);
  expect(understand('{"matches":"none"}', now)).toEqual({
    wrong: 'What was read of the monitor has another form than was asked for',
  });
  expect(understand(null, now)).toHaveProperty('wrong');
});
