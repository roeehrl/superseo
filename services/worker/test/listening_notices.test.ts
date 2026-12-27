/** POST /hooks/reddit_alert_service: chapter 13 section 4.1. */
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { noticeAddress } from '../../../packages/connectors/src/providers/reddit_alert_service/notices.ts';
import plugin from '../../api/src/listening/plugin.ts';
import { answerWith, createWorld, day, feedAddress, hour, org_id, type World } from './listening/world.ts';

let world: World;
let connection_id: string;
beforeAll(async () => {
  world = await createWorld({ plugins: [plugin] });
}, 60_000);
afterAll(() => world?.close());
beforeEach(async () => {
  await world.reset();
  connection_id = await world.connect('alerts');
});

let deliveries = 0;
const item = (values: object = {}) => {
  deliveries += 1;
  return {
    id: `made-up-${deliveries}`,
    url: 'https://www.reddit.com/r/notes/comments/abc123/an_app/',
    title: 'offline notes - Reddit Posts - An app for offline notes?',
    content_html: '<p>I need offline notes on a train.</p>',
    date_published: world.ago(hour).toISOString(),
    username: 'asker',
    tags: ['offline notes', 'Reddit Posts'],
    ...values,
  };
};
const addressOf = (id = connection_id, notice_secret = 'made-up-notice-secret') => {
  const url = new URL(noticeAddress('https://app.example.com', { notice_secret }, id));
  return `${url.pathname}${url.search}`;
};
async function send(body: unknown, url = addressOf()) {
  const answer = await world.moving(
    Promise.resolve(
      world.app.main.http.inject({
        method: 'POST',
        url,
        headers: { 'content-type': 'application/json' },
        payload: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    ),
  );
  return answer;
}
const listens = (words = 'offline notes', venue_id = world.reddit.id, values: object = {}) =>
  world.listen(venue_id, words, values);

test('A match is stored for the query that asks for it, and scored', async () => {
  const query = await listens();
  await listens('something else');
  expect((await send(item())).statusCode).toBe(204);
  const rows = await world.all();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    url: 'https://www.reddit.com/r/notes/comments/abc123/an_app/',
    title: 'An app for offline notes?',
    extract: 'I need offline notes on a train.',
    author_handle: 'asker',
    listening_query_id: query.id,
  });
  expect(await world.eventsOf(rows[0]?.id)).toEqual(['opportunity.found']);
  const job = world.app.fakes.jobs.of('listen.conversation').at(-1);
  expect(job?.payload).toMatchObject({ opportunity_id: rows[0]?.id });
  await world.run('listen.conversation', { opportunity_id: rows[0]?.id });
  expect(await world.runs()).toHaveLength(1);
});

test('One delivery is taken once, and one thread is one conversation', async () => {
  await listens();
  const one = item();
  await send(one);
  await world.query(sql`delete from opportunities where org_id = ${org_id}`);
  expect((await send(one)).statusCode).toBe(204);
  expect(await world.all()).toEqual([]);
  await send(item());
  await send(item({ url: 'https://www.reddit.com/r/notes/comments/abc123/an_app/def456/' }));
  expect(await world.all()).toHaveLength(1);
});

test('A call without the secret of the connection is refused, and its answer repeats nothing of it', async () => {
  await listens();
  const wrong = addressOf(connection_id, 'another-secret');
  for (const url of [
    wrong,
    '/hooks/reddit_alert_service',
    `/hooks/reddit_alert_service?connection=${connection_id}`,
    addressOf('00000000-0000-4000-8000-000000000000'),
  ]) {
    const answer = await send(item(), url);
    expect(answer.statusCode).toBe(401);
    expect(answer.body).not.toContain(new URL(wrong, 'https://app.example.com').searchParams.get('token'));
  }
  expect(await world.all()).toEqual([]);
});

test('A body in no form that is known, another site and an old thread are taken and left', async () => {
  await listens();
  expect((await send('no json')).statusCode).toBe(204);
  expect((await send(item({ url: 'https://news.ycombinator.com/item?id=1' }))).statusCode).toBe(204);
  expect((await send(item({ date_published: world.ago(9 * day).toISOString() }))).statusCode).toBe(204);
  expect(await world.all()).toEqual([]);
});

test('Only the community that is asked for, and nothing while the connection is paused', async () => {
  const other = await world.venue('reddit', 'r/other', { listen_route: 'browser' });
  await listens('offline notes', other.id);
  await send(item());
  expect(await world.all()).toEqual([]);
  await send(item({ url: 'https://www.reddit.com/r/other/comments/xyz789/an_app/' }));
  expect(await world.all()).toMatchObject([{ venue_id: other.id }]);
  await world.query(sql`update connections set state = 'lost' where id = ${connection_id}`);
  await send(item({ url: 'https://www.reddit.com/r/other/comments/xyz790/an_app/' }));
  expect(await world.all()).toHaveLength(1);
});

test('The feed of the service finds the same match and stores nothing twice', async () => {
  const query = await listens();
  const one = item();
  await send(one);
  const { host, pathname } = new URL(feedAddress);
  world.put(`${host}${pathname}`, () =>
    answerWith({ version: 'https://jsonfeed.org/version/1.1', title: 'Alerts', items: [one] }),
  );
  await world.run('listen.search', { listening_query_id: query.id });
  expect((await world.one('listening_queries', query.id)).last_error).toBeNull();
  expect(await world.all()).toHaveLength(1);
});

test('No log line holds the token', async () => {
  await listens();
  const lines: string[] = [];
  const { log } = world.app.main.api;
  const kept = { info: log.info, warn: log.warn, error: log.error };
  for (const level of ['info', 'warn', 'error'] as const)
    Object.assign(log, { [level]: (...given: unknown[]) => lines.push(JSON.stringify(given)) });
  await send(item());
  await send('no json');
  await send(item(), addressOf(connection_id, 'another-secret'));
  Object.assign(log, kept);
  const token = new URL(addressOf(), 'https://app.example.com').searchParams.get('token') ?? '';
  expect(lines.length).toBeGreaterThan(0);
  expect(lines.join('\n')).not.toContain(token);
  expect(lines.join('\n')).not.toContain('token=');
});
