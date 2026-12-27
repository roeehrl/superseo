/** `listen.search`: chapter 13 sections 4.1 and 5.1. */
import { buildBudget } from '@superseo/testing/builders/knowledge_agents';
import { buildTask } from '@superseo/testing/builders/plans';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import * as mastodon from '../../../packages/connectors/test/mastodon.recordings.ts';
import { feedOf, readItems } from '../src/listening_jobs/feed.ts';
import { streamsOf } from '../src/listening_jobs/mastodon.ts';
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
  type World,
} from './listening/world.ts';

let world: World;
beforeAll(async () => {
  world = await createWorld();
}, 60_000);
afterAll(() => world?.close());
beforeEach(() => world.reset());

const run = (id: string) => world.run('listen.search', { listening_query_id: id });
const queued = async (kind: Parameters<World['worker']['queued']>[0]) =>
  (await world.worker.queued(kind)).map(({ payload }) => payload);
const candidatesOf = (run: Record<string, unknown> | undefined) =>
  (run?.brief as { candidates?: Record<string, unknown>[] } | undefined)?.candidates ?? [];
const at = (row: Record<string, unknown>, column: string) => (row[column] as Date).toISOString();
/** The agents are paused, so that a found conversation is looked at before any run scores it. */
const pauseAgents = () =>
  world.app.build.row('feature_switches', {
    key: 'kill.org_agents',
    org_id,
    is_on: true,
    reason: 'A test',
  } as never);

describe('A search of a network', () => {
  test('stores what is new, once, with its window, and hands it to one run of the Listener', async () => {
    const query = await world.listen(world.hn.id, 'offline notes');
    world.put(
      search,
      hits(
        hit(5001, world.ago(2 * hour), 'Ask HN: offline notes?', 'Is there an app that works offline?'),
        hit(5002, world.ago(30 * hour), 'Which notes app do you use?', 'It has to sync by itself.'),
      ),
    );
    await world.worker.add('listen.search', { org_id, listening_query_id: query.id });
    const began = world.now();
    const ends = await world.work();
    expect(ends[0]).toMatchObject({ kind: 'listen.search', outcome: 'done' });

    const rows = await world.all();
    expect(rows.map(({ conversation_key }) => conversation_key).sort()).toEqual([
      'hacker_news:5001',
      'hacker_news:5002',
    ]);
    const [first] = rows.filter(({ url }) => String(url).endsWith('5001'));
    expect(first).toMatchObject({
      origin: 'found',
      venue_id: world.hn.id,
      title: 'Ask HN: offline notes?',
      extract: 'Is there an app that works offline?',
      author_handle: 'asker',
      language: 'en',
      freshness: 'fresh',
      listening_query_id: query.id,
    });
    expect(Number(first?.stale_at) - Number(first?.posted_at)).toBe(48 * hour);
    expect(rows.find(({ url }) => String(url).endsWith('5002'))).toMatchObject({ freshness: 'aging' });
    // It is said once the Listener has scored it.
    expect(await world.eventsOf(first?.id)).toEqual([]);

    const runs = await world.runs();
    expect(runs).toHaveLength(1);
    expect(candidatesOf(runs[0])).toHaveLength(2);
    expect(rows.every(({ scored_run_id }) => scored_run_id === runs[0]?.id)).toBe(true);

    const after = await world.one('listening_queries', query.id);
    expect(at(after, 'next_poll_at')).toBe(new Date(began.getTime() + 10 * minute).toISOString());
    expect(after).toMatchObject({ last_error: null });
    expect(at(after, 'last_ok_at')).toBe(at(after, 'last_polled_at'));
  });

  test('goes back two windows at first, then to where it stopped, and does nothing before its time', async () => {
    const query = await world.listen(world.hn.id, 'offline notes');
    world.put(search, hits());
    await run(query.id);
    const from = (url: URL | undefined) =>
      Number(/created_at_i>=(\d+)/.exec(url?.searchParams.get('numericFilters') ?? '')?.[1]) * 1000;
    const first = world.now().getTime();
    expect(Math.abs(first - from(world.asked.at(-1)) - 4 * day)).toBeLessThan(minute);

    expect(await run(query.id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked).toHaveLength(1);

    await world.app.clock.advance(10 * minute);
    await run(query.id);
    expect(world.asked).toHaveLength(2);
    expect(Math.abs(first - 10 * minute - from(world.asked.at(-1)))).toBeLessThan(minute);
  });

  test('is read at once where a person asks for it', async () => {
    const query = await world.listen(world.hn.id, 'offline notes');
    world.put(search, hits());
    await run(query.id);
    await world.app.clock.advance(minute);
    await world.query(sql`update listening_queries set next_poll_at = ${world.now()} where id = ${query.id}`);
    await run(query.id);
    expect(world.asked).toHaveLength(2);
  });

  test('leaves out what nobody would answer', async () => {
    await pauseAgents();
    const query = await world.listen(world.hn.id, 'offline notes');
    await world.conversation(world.hn.id, { conversation_key: 'hacker_news:5010' });
    world.put(
      search,
      hits(
        hit(5010, world.ago(hour), 'Stored already'),
        hit(5011, world.ago(5 * day), 'Older than twice the window'),
        hit(
          5012,
          world.ago(hour),
          'Welche App für Notizen ist die beste?',
          'Ich suche eine App für meine Notizen, die auch ohne Verbindung funktioniert und nicht so teuer ist.',
        ),
        hit(5013, world.ago(hour), 'By an account of ours', '', 'maker_one'),
        hit(5014, world.ago(hour), 'It was taken away', '[flagged]'),
        hit(5015, world.ago(hour), 'Which notes app is good?'),
      ),
    );
    await run(query.id);
    const rows = await world.all();
    expect(rows.map(({ conversation_key }) => conversation_key).sort()).toEqual([
      'hacker_news:5010',
      'hacker_news:5015',
    ]);
  });

  test('reads nothing where the place is paused or closed for the product', async () => {
    const query = await world.listen(world.hn.id, 'offline notes');
    await world.tie(world.hn.id, { state: 'closed', state_reason: 'No fit' });
    expect(await run(query.id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked).toEqual([]);
    const after = await world.one('listening_queries', query.id);
    expect((after.next_poll_at as Date) > world.now()).toBe(true);
    expect(after.last_polled_at).toBeNull();
  });

  test('ends what grew too old, and leaves what somebody works on', async () => {
    const query = await world.listen(world.hn.id, 'offline notes');
    world.put(search, hits());
    const old = await world.conversation(world.hn.id, { stale_at: world.ago(hour) });
    const open = await world.conversation(world.hn.id, { stale_at: world.ago(hour), state: 'queued' });
    await buildTask(world.app.build, {
      org_id,
      product_id: world.pad.id,
      kind: 'communities.community_reply',
      title: 'Answer',
      reason: 'It fits',
      engine: 'communities',
      state: 'needs_person',
      opportunity_id: open.id,
    });
    await run(query.id);
    expect(await world.one('opportunities', old.id)).toMatchObject({ state: 'expired', freshness: 'stale' });
    expect(await world.eventsOf(old.id)).toEqual(['opportunity.expired']);
    expect(await world.one('opportunities', open.id)).toMatchObject({ state: 'queued' });
  });
});

describe('The scores', () => {
  test('of a run are kept for every conversation, also those that it does not queue', async () => {
    await world.tie(world.hn.id, { account_id: world.maker.id, state: 'active' });
    const query = await world.listen(world.hn.id, 'offline notes');
    world.put(
      search,
      hits(
        hit(5020, world.ago(hour), 'Which app works offline?', 'It must work offline.'),
        hit(5021, world.ago(hour), 'My notes on the talk', 'Some words about a talk.'),
      ),
    );
    await pauseAgents();
    expect(await run(query.id)).toMatchObject([{ outcome: 'waits' }]);
    const rows = await world.all();
    expect(rows.every(({ scored_run_id }) => scored_run_id === null)).toBe(true);
    const [good, weak] = ['5020', '5021'].map((n) => rows.find(({ url }) => String(url).endsWith(n)));

    await world.query(sql`delete from feature_switches where org_id = ${org_id}`);
    world.script({
      [String(good?.id)]: { fit: 0.9, quote: 'It must work offline.' },
      [String(weak?.id)]: { fit: 0.2, quote: 'Some words about a talk.' },
    });
    await world.app.clock.advance(10 * minute);
    world.put(search, hits());
    await world.work();
    await world.tick();
    await world.work();
    expect(await world.runs()).toHaveLength(1);
    const scored = await world.one('opportunities', String(weak?.id));
    expect(scored).toMatchObject({ state: 'new', kind: 'question', fit: '0.20' });
    expect(scored.scored_at).not.toBeNull();
    expect(await world.eventsOf(weak?.id)).toEqual(['opportunity.found']);
    expect((await world.eventsOf(good?.id)).filter((name) => name === 'opportunity.found')).toHaveLength(1);
    expect(scored.reasons).toMatchObject([
      { reason: 'It asks for this', evidence: { quote: 'Some words about a talk.' } },
    ]);
    expect(await world.one('opportunities', String(good?.id))).toMatchObject({ fit: '0.90' });
  });

  test('begin with the risks that code finds', async () => {
    await world.tie(world.hn.id, { account_id: world.maker.id, state: 'active' });
    await world.query(sql`update accounts set standing = 'limited', karma = 5 where id = ${world.maker.id}`);
    await world.query(sql`update venues set verify_state = 'unverified', account_gates = '{"karma": 50}'
      where id = ${world.hn.id}`);
    const query = await world.listen(world.hn.id, 'offline notes');
    world.put(search, hits(hit(5030, world.ago(hour), 'Which app works offline?')));
    await run(query.id);
    await world.query(sql`update venues set verify_state = 'verified', account_gates = '{}'
      where id = ${world.hn.id}`);
    const [first] = await world.runs();
    const [candidate] = candidatesOf(first);
    expect(candidate).toMatchObject({ account_id: world.maker.id, freshness: 'fresh' });
    const risks = candidate?.risks as { risk: string; is_blocking: boolean }[];
    expect(risks).toEqual(
      expect.arrayContaining([
        { risk: 'The network holds the account maker_one back: its standing is limited.', is_blocking: true },
        { risk: 'Hacker News asks for 50 karma, and maker_one has 5.', is_blocking: true },
        { risk: 'Nobody verified the rules of Hacker News yet.', is_blocking: false },
      ]),
    );
  });
});

describe('From the operation and the sweep', () => {
  test('a query that a member sets is read in the next minute', async () => {
    world.put(search, hits(hit(5050, world.ago(hour), 'Which app works offline?')));
    await world.app.as.member.ok('venue.listen_set', {
      product_id: world.pad.id,
      venue_id: world.hn.id,
      queries: [{ query: 'offline notes' }],
    });
    world.app.clock.advance(minute);
    await world.worker.add('sweep.timers');
    const kinds = (await world.work()).map(({ kind }) => kind);
    expect(kinds).toContain('listen.search');
    expect(await world.all()).toHaveLength(1);
  });

  test('what was found waits for its score while the budget for agents is used up', async () => {
    const query = await world.listen(world.hn.id, 'offline notes');
    world.put(search, hits(hit(5060, world.ago(hour), 'Which app works offline?')));
    await buildBudget(world.app.build, { org_id, product_id: world.pad.id, amount_micros: 0 });
    expect(await run(query.id)).toMatchObject([{ outcome: 'waits' }]);
    expect(await world.runs()).toEqual([]);
    expect(await world.all()).toMatchObject([{ state: 'new', scored_run_id: null }]);
    await world.query(sql`delete from budgets where org_id = ${org_id}`);
    world.put(search, hits());
    await world.app.clock.advance(hour);
    await world.work();
    expect(await world.runs()).toHaveLength(1);
    expect(await world.all()).toHaveLength(1);
  });
});

describe('A network that cannot be read', () => {
  test('says so and is read again later: its connection does not work', async () => {
    const query = await world.listen(world.x.id, 'offline notes');
    expect(await run(query.id)).toMatchObject([{ outcome: 'done' }]);
    const after = await world.one('listening_queries', query.id);
    expect(after.last_error).toBe('Its sign-in ended.');
    expect(after.last_ok_at).toBeNull();
    expect((after.next_poll_at as Date) > world.now()).toBe(true);
  });

  test('that names a time is waited for, and no try is used up', async () => {
    const query = await world.listen(world.hn.id, 'offline notes');
    world.put(search, () => answerWith({ error: 'slow down' }, 429, { 'retry-after': '3600' }));
    const ends = await run(query.id);
    expect(ends).toMatchObject([{ outcome: 'waits' }]);
    const after = await world.one('listening_queries', query.id);
    expect(after).toMatchObject({ last_error: null, last_polled_at: null });
    expect(after.next_poll_at).toEqual(ends[0]?.next);

    world.put(search, hits(hit(5040, world.now(), 'Which app works offline?')));
    await world.app.clock.advance(hour + minute);
    await world.work();
    expect(await world.all()).toHaveLength(1);
  });

  test('is tried again, and after the last try its batch is left out and its health shown', async () => {
    const query = await world.listen(world.hn.id, 'offline notes');
    world.put(search, () => answerWith({ message: 'down' }, 500));
    const outcomes: string[] = [];
    outcomes.push(...(await run(query.id)).map(({ outcome }) => outcome));
    for (let n = 0; n < 8 && outcomes.at(-1) === 'tried_again'; n += 1) {
      await world.app.clock.advance(3 * hour);
      outcomes.push(...(await world.work()).map(({ outcome }) => outcome));
    }
    expect(outcomes.at(-1)).toBe('failed');
    const after = await world.one('listening_queries', query.id);
    expect(after.last_error).not.toBeNull();
    expect((after.next_poll_at as Date) > world.now()).toBe(true);
    expect(await world.all()).toEqual([]);
  });

  test('that answers nonsense keeps the raw answer and fails with the reason', async () => {
    const query = await world.listen(world.hn.id, 'offline notes');
    world.put(search, { something: 'else' });
    const put = vi.spyOn(world.app.main.api.ports.files, 'put');
    expect(await run(query.id)).toMatchObject([{ outcome: 'tried_again' }]);
    expect(put.mock.calls.map(([{ key }]) => key)).toContainEqual(
      expect.stringContaining(`org/${org_id}/raw/hacker_news/`),
    );
    put.mockRestore();
    expect(await world.all()).toEqual([]);
  });
});

describe('A network that is paid by the read', () => {
  const post = (id: string, text: string) => ({
    id,
    text,
    author_id: '99',
    created_at: world.ago(hour).toISOString(),
    lang: 'en',
    public_metrics: { like_count: 1, reply_count: 0, retweet_count: 0, quote_count: 0 },
  });

  test('counts its reads and their cost in the month, and stops when the budget is spent', async () => {
    const connection_id = await world.connect('x');
    const query = await world.listen(world.x.id, 'offline notes', {
      reads_month: '2026-12-01',
      reads_used: 400,
      cost_micros: 2_000_000,
    });
    world.put('api.x.com/2/tweets/search/recent', {
      data: [post('7001', 'Which app works offline?')],
      meta: { result_count: 1 },
    });
    const first = await run(query.id);
    expect(first).toMatchObject([{ outcome: 'done' }]);
    expect(await world.all()).toHaveLength(1);
    const counted = await world.one('listening_queries', query.id);
    expect(counted).toMatchObject({ reads_used: 1, reads_month: '2027-01-01' });
    expect(Number(counted.cost_micros)).toBe(5_000);

    await world.query(sql`update connections set quota = jsonb_set(quota, '{paid}',
      '{"month": "2027-01", "spent_micros": 10000000}') where id = ${connection_id}`);
    await world.app.clock.advance(2 * hour);
    const before = world.asked.length;
    expect(await run(query.id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked).toHaveLength(before);
    const spent = await world.one('listening_queries', query.id);
    expect(spent.last_error).toMatch(/budget/i);
    expect((spent.next_poll_at as Date) > world.now()).toBe(true);
  });

  test('has a batch cut at its limit, and the row says when', async () => {
    await world.connect('x');
    const query = await world.listen(world.x.id, 'offline notes');
    world.put('api.x.com/2/tweets/search/recent', () =>
      answerWith({
        data: Array.from({ length: 50 }, (_, n) => ({
          id: String(8000 + n),
          text: `Which app works offline, ${n}?`,
          author_id: '99',
          created_at: world.ago(hour).toISOString(),
          lang: 'en',
          public_metrics: { like_count: 1, reply_count: 0, retweet_count: 0, quote_count: 0 },
        })),
        meta: { result_count: 50, next_token: 'more' },
      }),
    );
    expect(await run(query.id)).toMatchObject([{ outcome: 'done' }]);
    expect(world.asked).toHaveLength(1);
    const cursor = JSON.parse(String((await world.one('listening_queries', query.id)).poll_cursor)).search;
    expect(cursor.more).toBeNull();
    expect(cursor.cut_at).not.toBeNull();
    expect(cursor.since).toBe(cursor.cut_at);
  });

  test('gives up where the credential is refused, and the connection says it', async () => {
    const connection_id = await world.connect('x');
    const query = await world.listen(world.x.id, 'offline notes');
    world.put('api.x.com/2/tweets/search/recent', () =>
      answerWith({ title: 'Unauthorized', detail: 'Unauthorized', status: 401 }, 401),
    );
    world.put('api.x.com/2/oauth2/token', () => answerWith({ error: 'invalid_request' }, 400));
    expect(await run(query.id)).toMatchObject([{ outcome: 'failed' }]);
    expect((await world.one('connections', connection_id)).first_refused_at).not.toBeNull();
    expect((await world.one('listening_queries', query.id)).last_error).not.toBeNull();
  });
});

describe('A site without an API', () => {
  test('is searched on the open web, and each page is read whole before it is scored', async () => {
    const query = await world.listen(world.forum.id, 'offline notes');
    world.put('searxng:8080/search', {
      query: 'x',
      results: [
        {
          title: 'Notes without a connection',
          url: 'https://forum.example/t/12',
          content: 'Is there an app?',
        },
        { title: 'Elsewhere', url: 'https://other.example/t/1', content: 'Not on the forum' },
      ],
      unresponsive_engines: [],
    });
    await run(query.id);
    const after = await world.one('listening_queries', query.id);
    if (after.last_error !== null) throw new Error(String(after.last_error));
    const asked = world.asked.find(({ host }) => host === 'searxng:8080');
    expect(asked?.searchParams.get('q')).toBe('site:forum.example offline notes');
    const rows = await world.all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ url: 'https://forum.example/t/12', title: 'Notes without a connection' });
    expect(await queued('listen.conversation')).toEqual([]);
  });
});

describe('A site with a feed', () => {
  const feed = 'https://forum.example/latest.rss';
  const item = (n: number, title: string, at: Date, text = '') =>
    `<item><title>${title}</title><link>https://forum.example/t/${n}</link><dc:creator><![CDATA[asker]]></dc:creator>
      <description><![CDATA[<p>${text}</p>]]></description><pubDate>${at.toUTCString()}</pubDate></item>`;
  const rss = (...items: string[]) =>
    `<?xml version="1.0"?><rss version="2.0"><channel><title>Forum</title>${items.join('')}</channel></rss>`;
  const xml = (text: string) => webPage(feed, text, { content_type: 'application/rss+xml' });
  const home = `<html><head><link rel="alternate" type="application/rss+xml" title="Comments" href="/comments.rss">
    <link rel="alternate" type="application/rss+xml" title="Latest" href="/latest.rss"></head><body><p>Forum</p></body></html>`;

  test('is read by it, each hour, and is not searched on the open web', async () => {
    const query = await world.listen(world.forum.id, 'offline notes');
    world.browser.serve('https://forum.example/', home);
    world.browser.serve(
      feed,
      xml(
        rss(
          item(21, 'Notes that work offline?', world.ago(hour), 'Which app is good for this?'),
          item(22, 'My notes', world.ago(hour), 'Some words about a talk.'),
          item(23, 'Offline notes', world.ago(9 * day)),
        ),
      ),
    );
    const began = world.now();
    await run(query.id);
    expect(world.asked).toEqual([]);
    const rows = await world.all();
    expect(rows).toMatchObject([
      {
        url: 'https://forum.example/t/21',
        title: 'Notes that work offline?',
        author_handle: 'asker',
        extract: '',
      },
    ]);
    const after = await world.one('listening_queries', query.id);
    expect(after.last_error).toBeNull();
    expect(at(after, 'next_poll_at')).toBe(new Date(began.getTime() + hour).toISOString());
  });

  test('that cannot be read is searched on the open web instead', async () => {
    const query = await world.listen(world.forum.id, 'offline notes');
    world.browser.serve('https://forum.example/', home);
    world.browser.serve(feed, xml('<html><body>Sign in</body></html>'));
    world.put('searxng:8080/search', {
      query: 'x',
      results: [{ title: 'Notes', url: 'https://forum.example/t/12', content: 'Is there an app?' }],
      unresponsive_engines: [],
    });
    const began = world.now();
    await run(query.id);
    expect(await world.all()).toHaveLength(1);
    expect(at(await world.one('listening_queries', query.id), 'next_poll_at')).toBe(
      new Date(began.getTime() + day).toISOString(),
    );
    world.browser.serve('https://forum.example/', '<html><body><p>Forum</p></body></html>');
  });

  test('in Atom names its address, its author and its day in other places', () => {
    const atom = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title type="html">A &amp;amp; B</title>
      <link rel="self" href="https://a.example/self"/><link rel="alternate" href="/t/1?a=1&amp;b=2"/>
      <author><name>dana</name></author><published>2027-01-12T08:00:00Z</published>
      <content type="html">&lt;p&gt;Some words&lt;/p&gt;</content></entry></feed>`;
    expect(readItems(atom, 'https://a.example/feed')).toEqual([
      {
        url: 'https://a.example/t/1?a=1&b=2',
        title: 'A & B',
        text: 'Some words',
        author: ['dana'],
        posted_at: new Date('2027-01-12T08:00:00Z'),
        language: null,
        is_closed: false,
      },
    ]);
    expect(readItems('<html></html>', 'https://a.example/')).toBeNull();
    expect(feedOf(home, 'https://forum.example/')).toBe(feed);
  });
});

describe('Mastodon', () => {
  const { host, omar } = mastodon;
  const status = (id: string, text: string, values: object = {}) =>
    mastodon.status(omar, id, {
      at: world.ago(hour).toISOString(),
      content: `<p>${text}</p>`,

      ...values,
    });
  const stream = (tag: string) => `${host}/api/v1/timelines/tag/${tag}`;
  const found = async () => (await world.all()).map(({ extract }) => extract).sort();
  const listens = async (words: string, community: string | null = null) => {
    await world.connect('mastodon');
    const place = await world.venue('mastodon', community, { name: community ?? 'Mastodon' });
    return world.listen(place.id, words);
  };

  test('is read by its hashtags, also on a server that has no search', async () => {
    const query = await listens('offline notes');
    world.put(stream('offline'), [status('801', 'Which #offline #notes app is good?')]);
    world.put(stream('offlinenotes'), [
      status('802', 'I look for an app for #offlinenotes'),
      status('801', 'Which #offline #notes app is good?'),
    ]);
    world.put(`${host}/api/v2/search`, { statuses: [], accounts: [], hashtags: [] });
    expect(await run(query.id)).toMatchObject([{ outcome: 'done' }]);
    expect(await found()).toEqual([
      'I look for an app for #offlinenotes',
      'Which #offline #notes app is good?',
    ]);
    const first = world.asked.find(({ pathname }) => pathname.endsWith('/tag/offline'));
    expect(first?.searchParams.getAll('all[]')).toEqual(['notes']);
  });

  test('is searched too where the server offers it', async () => {
    const query = await listens('notes');
    world.put(stream('notes'), []);
    world.put(`${host}/api/v2/search`, (url) =>
      answerWith({ statuses: url.searchParams.get('offset') ? [] : [status('803', 'An app for my notes?')] }),
    );
    await run(query.id);
    expect(await found()).toEqual(['An app for my notes?']);
  });

  test('is read as one server where the entry is one', async () => {
    const query = await listens('notes', host);
    const elsewhere = 'https://other.example/@dana/9';
    world.put(stream('notes'), [
      status('804', 'Here: #notes'),
      { ...status('805', 'There: #notes'), url: elsewhere, uri: elsewhere },
    ]);
    world.put(`${host}/api/v2/search`, { statuses: [] });
    await run(query.id);
    expect((await world.one('listening_queries', query.id)).last_error).toBeNull();
    expect(await found()).toEqual(['Here: #notes']);
  });

  test('asks for the hashtags of the query, and for that of the place', () => {
    expect(streamsOf('#pkm offline', null)).toEqual([{ tag: 'pkm', all: [] }]);
    expect(streamsOf('offline app', '#notes')).toEqual([{ tag: 'notes', all: [] }]);
    expect(streamsOf('one two three four five six', null)).toEqual([
      { tag: 'one', all: ['two', 'three', 'four', 'five'] },
    ]);
  });
});

describe('A batch that is larger than one reading', () => {
  test('goes on where it stopped before the time moves, and nothing between is lost', async () => {
    await pauseAgents();
    const query = await world.listen(world.hn.id, 'offline notes');
    const began = world.now();
    const until = (url: URL) =>
      Number(/created_at_i<=(\d+)/.exec(url.searchParams.get('numericFilters') ?? '')?.[1]) * 1000;
    // Ten pages of one post each, an hour apart. A reading takes five.
    const posts = Array.from({ length: 10 }, (_, n) =>
      hit(6000 + n, new Date(began.getTime() - (n + 1) * hour), `Which app works offline, ${n}?`),
    );
    world.put(search, (url) => {
      const before = until(url);
      const left = posts.filter(({ created_at_i }) => Number.isNaN(before) || created_at_i * 1000 <= before);
      const page = Number(url.searchParams.get('page') ?? 0);
      return answerWith({ hits: left.slice(page, page + 1), page, nbPages: left.length });
    });
    const cursor = async () =>
      JSON.parse(String((await world.one('listening_queries', query.id)).poll_cursor)).search;
    await run(query.id);
    expect(await world.all()).toHaveLength(5);
    expect(await cursor()).toMatchObject({ since: null, more: { began: expect.any(String) } });
    for (let n = 0; n < 4 && (await cursor()).more !== null; n += 1) {
      world.app.clock.advance(11 * minute);
      await run(query.id);
    }
    expect(await world.all()).toHaveLength(10);
    const { since, more } = await cursor();
    expect(more).toBeNull();
    // What was written since the batch began is asked for by the next one.
    expect(Math.abs(Date.parse(since) - began.getTime())).toBeLessThan(minute);
  });
});
