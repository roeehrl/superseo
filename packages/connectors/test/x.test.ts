import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ConnectionFacts } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/x/index.ts';
import { lengthOf } from '../src/providers/x/text.ts';
import {
  account,
  answer,
  credit,
  fields,
  got,
  ids,
  janes,
  maker,
  me,
  meta,
  ownPost,
  problem,
  question,
  recording,
  sent,
  tokens,
  userFields,
  whoAmI,
} from './x.recordings.ts';

const client = { client_id: 'pad-client-id', client_secret: 'made-up-client-secret' };
const credential = {
  ...client,
  access_token: 'made-up-access-token',
  refresh_token: 'made-up-refresh-token',
  owns_app: false,
};
const connection = {
  external_id: me,
  external_name: '@codonic_pad',
  scopes: ['tweet.read', 'users.read', 'tweet.write', 'offline.access'],
};

const jane = {
  id: maker,
  username: 'jane_reads',
  name: 'Jane Bloggs',
  url: 'https://x.com/jane_reads',
  description: 'Reads too much',
  created_at: '2013-12-14T04:35:55.000Z',
  is_protected: false,
  is_verified: false,
  followers: 412,
  following: 180,
  posts: 3021,
};
const blank = { in_reply_to_user_id: null, replied_to_id: null, quoted_id: null, reposted_id: null };
const asked = {
  ...blank,
  id: ids.asked,
  url: `https://x.com/i/web/status/${ids.asked}`,
  text: 'Which app keeps notes beside a web page & syncs them?',
  created_at: question.created_at,
  language: 'en',
  author_id: maker,
  author: null,
  conversation_id: ids.asked,
  likes: 5,
  replies: 2,
  reposts: 2,
  quotes: 1,
  bookmarks: 3,
  impressions: 120,
};
const own = {
  ...asked,
  id: ids.own,
  url: `https://x.com/i/web/status/${ids.own}`,
  text: 'Pad 1.4 keeps your notes beside the page. https://pad.codonic.example/1-4',
  created_at: ownPost.created_at,
  author_id: me,
  conversation_id: ids.own,
  likes: 14,
  replies: 1,
  impressions: 903,
};
const answered = {
  ...asked,
  id: ids.answered,
  url: `https://x.com/jane_reads/status/${ids.answered}`,
  text: answer.text,
  created_at: answer.created_at,
  author: jane,
  conversation_id: ids.own,
  in_reply_to_user_id: me,
  replied_to_id: ids.own,
  likes: 0,
  replies: 0,
  impressions: 11,
};

const withAuthors = { 'tweet.fields': fields, expansions: 'author_id', 'user.fields': userFields };
const lookUp = (id: string, json: unknown, more = {}) =>
  got('/tweets', { ids: id, 'tweet.fields': fields, ...more }, json);
const around = (id: string) => ({
  since_id: String(BigInt(id) - 1n),
  until_id: String(BigInt(id) + 1n),
  max_results: 5,
});
const gone = { errors: [problem('resource-not-found', 'Not Found Error', 'Could not find tweet', 200)] };
const text = 'Pad now works offline.';
const url = `https://x.com/codonic_pad/status/${ids.sent}`;
/** The account's own posts since a minute before the write began. */
const since = { start_time: '2027-01-12T08:59:00Z', 'tweet.fields': fields, max_results: 100 };
const timeline = (json: unknown) => got(`/users/${me}/tweets`, since, json);
const written = (body: unknown) =>
  sent('/tweets', body, { data: { id: ids.sent, text, edit_history_tweet_ids: [ids.sent] } }, 201);
const refresh = (more: Record<string, unknown> = {}) =>
  sent(
    '/oauth2/token',
    { grant_type: 'refresh_token', refresh_token: '[hidden]', ...more },
    tokens('tweet.read users.read tweet.write offline.access'),
  );

describeConnector(connector, {
  credential,
  connection,
  check: {
    recording: recording('the credit', credit(7.5)),
    works: ['posts.search', 'posts.read', 'numbers.read', 'posts.write', 'replies.write'],
  },
  connect: {
    given: { ...client, refresh_token: 'made-up-refresh-token' },
    recording: recording('a client with a refresh token', refresh(), got('/users/me', {}, { data: account })),
    grant: {
      credential: { ...credential, access_token: '[hidden]', refresh_token: '[hidden]' },
      expires_at: new Date('2027-01-12T11:00:00Z'),
      ends_at: null,
      external_id: me,
      external_name: '@codonic_pad',
      scopes: connection.scopes,
      can_write: false,
      resources: [],
    },
  },
  renew: {
    recording: recording('new tokens', refresh()),
    renewal: {
      credential: { ...credential, access_token: '[hidden]', refresh_token: '[hidden]' },
      expires_at: new Date('2027-01-12T11:00:00Z'),
      ends_at: null,
    },
  },
  reads: {
    search_posts: {
      args: { query: '"notes beside" -is:retweet', since_id: ids.own, most: 20 },
      recording: recording(
        'two pages of a search',
        got(
          '/tweets/search/recent',
          {
            query: '"notes beside" -is:retweet',
            since_id: ids.own,
            'tweet.fields': fields,
            max_results: 20,
          },
          {
            data: [question],
            meta: meta(1, { newest_id: ids.asked, oldest_id: ids.asked, next_token: 'page-2' }),
          },
        ),
        got(
          '/tweets/search/recent',
          {
            query: '"notes beside" -is:retweet',
            since_id: ids.own,
            'tweet.fields': fields,
            max_results: 19,
            next_token: 'page-2',
          },
          { data: [ownPost], meta: meta(1, { newest_id: ids.own, oldest_id: ids.own }) },
        ),
      ),
      answer: { posts: [asked, own], next_cursor: null, newest_id: ids.asked },
      needs: ['data', 'meta', 'meta.result_count', 'data.0.id', 'data.0.text', 'data.0.created_at'],
    },
    account: {
      args: {},
      recording: recording('the account', whoAmI),
      answer: {
        id: me,
        username: 'codonic_pad',
        name: 'Codonic Pad',
        url: 'https://x.com/codonic_pad',
        description: 'Notes beside every page',
        created_at: account.created_at,
        is_protected: false,
        is_verified: true,
        followers: 1204,
        following: 96,
        posts: 340,
        longest_post: 280,
      },
      needs: ['data', 'data.id', 'data.username'],
    },
    account_posts: {
      args: { start_time: '2026-12-13T00:00:00Z', most: 50 },
      recording: recording(
        'what the account posted in 30 days',
        got(
          `/users/${me}/tweets`,
          { start_time: '2026-12-13T00:00:00Z', 'tweet.fields': fields, max_results: 50 },
          { data: [ownPost], meta: meta(1, { newest_id: ids.own }) },
        ),
      ),
      answer: { posts: [own], next_cursor: null, newest_id: ids.own },
      needs: ['data', 'data.0.id', 'data.0.public_metrics', 'data.0.public_metrics.like_count'],
    },
    mentions: {
      args: { since_id: ids.old, most: 5 },
      recording: recording(
        'who named the account',
        got(
          `/users/${me}/mentions`,
          { since_id: ids.old, ...withAuthors, max_results: 5 },
          {
            data: [answer],
            includes: { users: [janes] },
            meta: meta(1, { newest_id: ids.answered, next_token: 'more' }),
          },
        ),
      ),
      answer: { posts: [answered], next_cursor: 'more', newest_id: ids.answered },
      needs: ['data.0.id', 'includes.users.0.username'],
    },
    thread: {
      args: { post_id: ids.own },
      recording: recording(
        'an answer, and a mention elsewhere',
        got(
          `/users/${me}/mentions`,
          { since_id: ids.own, ...withAuthors, max_results: 100 },
          {
            data: [answer, { ...question, text: '@codonic_pad hello' }],
            includes: { users: [janes] },
            meta: meta(2, { newest_id: ids.answered }),
          },
        ),
      ),
      answer: { posts: [answered], next_cursor: null, newest_id: ids.answered },
      needs: ['data', 'data.0.id'],
    },
    post: {
      args: { post_id: ids.asked },
      recording: recording('one post', lookUp(ids.asked, { data: [question] })),
      answer: asked,
      needs: ['data', 'data.0.id', 'data.0.public_metrics.reply_count'],
    },
    post_numbers: {
      args: { post_id: ids.own },
      recording: recording(
        'the numbers of a post of yesterday',
        got(
          `/users/${me}/tweets`,
          { ...around(ids.own), 'tweet.fields': `${fields},non_public_metrics` },
          {
            data: [
              {
                ...ownPost,
                non_public_metrics: {
                  impression_count: 903,
                  engagements: 41,
                  url_link_clicks: 12,
                  user_profile_clicks: 4,
                },
              },
            ],
            meta: meta(1),
          },
        ),
      ),
      answer: {
        post_id: ids.own,
        likes: 14,
        replies: 1,
        reposts: 2,
        quotes: 1,
        bookmarks: 3,
        impressions: 903,
        private_numbers: { impressions: 903, engagements: 41, link_clicks: 12, profile_clicks: 4 },
      },
      needs: ['data', 'data.0.id', 'data.0.public_metrics.quote_count'],
    },
  },
  writes: {
    send_post: {
      args: { text },
      recording: recording('a post', written({ text })),
      answer: { id: ids.sent, url, cost_micros: 15_000 },
      found: recording(
        'it is there',
        timeline({ data: [ownPost, { ...ownPost, id: ids.sent, text, entities: undefined }], meta: meta(2) }),
      ),
      // The same words in an answer to somebody are another post.
      not_found: recording(
        'it is not there',
        timeline({
          data: [{ ...ownPost, text, referenced_tweets: [{ type: 'replied_to', id: ids.asked }] }],
          meta: meta(1),
        }),
      ),
    },
    send_reply: {
      args: { post_id: ids.answered, text: 'It does, since 1.4: https://pad.codonic.example/offline' },
      recording: recording(
        'an answer',
        written({
          text: 'It does, since 1.4: https://pad.codonic.example/offline',
          reply: { in_reply_to_tweet_id: ids.answered },
        }),
      ),
      answer: { id: ids.sent, url, cost_micros: 200_000 },
      found: recording(
        'it is there',
        timeline({
          data: [
            {
              ...ownPost,
              id: ids.sent,
              text: '@jane_reads It does, since 1.4: https://t.co/zz9',
              entities: {
                urls: [{ url: 'https://t.co/zz9', expanded_url: 'https://pad.codonic.example/offline' }],
              },
              referenced_tweets: [{ type: 'replied_to', id: ids.answered }],
            },
          ],
          meta: meta(1),
        }),
      ),
      not_found: recording('nothing was posted', timeline({ meta: meta(0) })),
    },
  },
});

function at(
  exchanges: Exchange[],
  more: { credential?: Record<string, unknown>; connection?: Partial<ConnectionFacts> } = {},
) {
  const clock = createTestClock();
  const played = replay({ name: 'a test', exchanges });
  const made = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    {
      orgId: 'a0000000-0000-4000-8000-000000000000',
      connection: {
        id: 'a0000000-0000-4000-8000-000000000001',
        host: '',
        can_write: true,
        granted_resources: [],
        selected_resources: [],
        ...connection,
        ...more.connection,
      },
      credential: more.credential ?? credential,
      app: null,
    },
  );
  return { context: made.context, played, cost: made.cost, run: <R>(work: Promise<R>) => drive(clock, work) };
}
const refusal = (work: Promise<unknown>) =>
  work.then(
    () => null,
    (error: unknown) => error,
  );

describe('the searches of X', () => {
  const page = (query: Record<string, string | number>, json: unknown = { meta: meta(0) }) =>
    got(
      '/tweets/search/recent',
      { query: 'notes', ...query, 'tweet.fields': fields, max_results: 100 },
      json,
    );

  test('go no further back than X does, when the last one was long ago', async () => {
    const { context, run, cost } = at([page({ start_time: '2027-01-05T09:10:00Z' })]);
    const args = connector.reads.search_posts.args.parse({ query: 'notes', since_id: ids.old });
    expect(await run(connector.reads.search_posts.run(context, args))).toEqual({
      posts: [],
      next_cursor: null,
      newest_id: null,
    });
    expect(cost()).toBe(0);
  });

  test('take a range of dates, and leave out an end that is now', async () => {
    const { context, run } = at([
      page({ start_time: '2027-01-10T00:00:00Z', end_time: '2027-01-11T00:00:00Z' }),
      page({ start_time: '2027-01-10T00:00:00Z' }),
    ]);
    for (const end_time of ['2027-01-11T00:00:00Z', '2027-01-12T09:00:00Z']) {
      const args = connector.reads.search_posts.args.parse({
        query: 'notes',
        start_time: '2027-01-10T00:00:00Z',
        end_time,
      });
      await run(connector.reads.search_posts.run(context, args));
    }
  });

  test('say what they cost, authors included, and use the token of the account', async () => {
    const { context, run, cost, played } = at([
      got(
        '/tweets/search/recent',
        { query: 'notes', ...withAuthors, max_results: 100 },
        { data: [question, answer], includes: { users: [janes] }, meta: meta(2) },
      ),
    ]);
    const args = connector.reads.search_posts.args.parse({ query: 'notes', authors: true });
    expect(connector.reads.search_posts.cost_micros?.(args)).toBe(1_500_000);
    const { posts } = await run(connector.reads.search_posts.run(context, args));
    expect(posts.map(({ author }) => author?.followers)).toEqual([412, 412]);
    expect(cost()).toBe(20_000);
    expect(played.asked[0]?.headers.get('authorization')).toBe('Bearer made-up-access-token');
  });

  test.each([
    ['2027-01-12T00:00:00Z', { start_time: '2027-01-12T00:00:00Z' }],
    ['2027-01-11T00:00:00Z', { since_id: ids.own }],
  ])('begin at the later of a post and a moment: %s', async (start_time, asks) => {
    const { context, run, played } = at([page(asks)]);
    const args = connector.reads.search_posts.args.parse({ query: 'notes', since_id: ids.own, start_time });
    await run(connector.reads.search_posts.run(context, args));
    expect(played.left()).toEqual([]);
    const own = at([
      got(`/users/${me}/tweets`, { ...asks, 'tweet.fields': fields, max_results: 100 }, { meta: meta(0) }),
    ]);
    const given = connector.reads.account_posts.args.parse({ since_id: ids.own, start_time });
    await own.run(connector.reads.account_posts.run(own.context, given));
    expect(own.played.left()).toEqual([]);
  });

  test('stop when the rest is smaller than a page can be, and go on from there', async () => {
    const { context, run, played } = at([
      got(
        '/tweets/search/recent',
        { query: 'notes', 'tweet.fields': fields, max_results: 10, next_token: 'page-3' },
        { data: [question], meta: meta(1, { next_token: 'page-4' }) },
      ),
    ]);
    const args = connector.reads.search_posts.args.parse({ query: 'notes', most: 10, cursor: 'page-3' });
    expect(await run(connector.reads.search_posts.run(context, args))).toMatchObject({
      next_cursor: 'page-4',
    });
    expect(played.left()).toEqual([]);
  });
});

describe('the numbers of a post of X', () => {
  test('leave out the private ones after 30 days', async () => {
    const { context, run } = at([
      got(
        `/users/${me}/tweets`,
        { ...around(ids.old), 'tweet.fields': fields },
        { data: [{ ...ownPost, id: ids.old }], meta: meta(1) },
      ),
    ]);
    const answered = await run(connector.reads.post_numbers.run(context, { post_id: ids.old }));
    expect(answered).toMatchObject({ likes: 14, private_numbers: null });
  });

  test('call a post gone only when X does', async () => {
    const empty = got(
      `/users/${me}/tweets`,
      { ...around(ids.old), 'tweet.fields': fields },
      { meta: meta(0) },
    );
    const there = at([empty, lookUp(ids.old, { data: [{ ...ownPost, id: ids.old }] })]);
    expect(
      await there.run(connector.reads.post_numbers.run(there.context, { post_id: ids.old })),
    ).toMatchObject({ likes: 14 });
    expect(there.cost()).toBe(5_000);
    const away = at([empty, lookUp(ids.old, gone)]);
    expect(await away.run(connector.reads.post_numbers.run(away.context, { post_id: ids.old }))).toBeNull();
    expect(away.cost()).toBe(0);
  });
});

describe('the price of the own posts of an account of X', () => {
  const list = got(
    `/users/${me}/tweets`,
    { 'tweet.fields': fields, max_results: 100 },
    { data: [ownPost], meta: meta(1) },
  );
  const read = async (owns_app: boolean) => {
    const { context, run, cost } = at([list], { credential: { ...credential, owns_app } });
    await run(connector.reads.account_posts.run(context, connector.reads.account_posts.args.parse({})));
    return cost();
  };

  test('is the ordinary one, unless the account owns the app', async () => {
    expect(await read(false)).toBe(5_000);
    expect(await read(true)).toBe(1_000);
  });

  test('is reserved in full, because nobody knows it before', () => {
    const { account_posts, mentions, thread, post_numbers } = connector.reads;
    expect(account_posts.cost_micros?.(account_posts.args.parse({ most: 10 }))).toBe(50_000);
    expect(mentions.cost_micros?.(mentions.args.parse({ most: 10 }))).toBe(150_000);
    expect(thread.cost_micros?.(thread.args.parse({ post_id: ids.own, most: 10, authors: false }))).toBe(
      50_000,
    );
    expect(post_numbers.cost_micros?.({ post_id: ids.own })).toBe(5_000);
  });

  test('is said for the look after a lost write too', async () => {
    const { context, run, cost } = at([timeline({ data: [ownPost], meta: meta(1) })]);
    const { send_post: post } = connector.writes;
    const write = { key: 'placement-1', since: context.clock.now() };
    expect(await run(post.find?.(context, { text, long: false }, write) ?? Promise.reject())).toBeNull();
    expect(cost()).toBe(5_000);
  });
});

describe('the length of a post of X', () => {
  test.each([
    ['café', 4],
    ['cafe\u0301', 4],
    ['👨‍👩‍👧‍👦🙋🏽', 4],
    ['日本', 4],
    ['See https://pad.codonic.example/a/very/long/path/of/a/page.', 4 + 23 + 1],
    ['pad.com', 23],
    ['node.js', 7],
  ])('of %s is counted as X counts it', (given, length) => {
    expect(lengthOf(given)).toBe(length);
  });

  test('is checked before anything is approved, and is longer with X Premium', () => {
    const { send_post: post, send_reply: reply } = connector.writes;
    const takes = (given: object) => post.args.safeParse(given).success;
    expect(takes({ text: 'a'.repeat(280) })).toBe(true);
    expect(takes({ text: 'a'.repeat(281) })).toBe(false);
    expect(takes({ text: '日'.repeat(141) })).toBe(false);
    expect(takes({ text: 'a'.repeat(281), long: true })).toBe(true);
    expect(takes({ text: 'a'.repeat(25_001), long: true })).toBe(false);
    expect(reply.args.safeParse({ post_id: ids.own, text: 'a'.repeat(281) }).success).toBe(false);
  });

  test('is told by the account', async () => {
    const said = async (subscription_type: string | undefined) => {
      const answered = { ...account, subscription_type };
      const { context, run } = at([
        { ...whoAmI, response: { ...whoAmI.response, json: JSON.parse(JSON.stringify({ data: answered })) } },
      ]);
      return (await run(connector.reads.account.run(context, {}))).longest_post;
    };
    expect(await said('None')).toBe(280);
    expect(await said('Premium')).toBe(25_000);
    expect(await said(undefined)).toBeNull();
  });
});

test('no window of X has more calls than its lowest limit', () => {
  for (const { amount, burst, per_ms } of connector.limits) {
    expect(per_ms).toBe(15 * 60_000);
    expect(amount + burst).toBeLessThanOrEqual(75);
  }
});

test('a post of X that is gone is null, and a long one is read whole', async () => {
  const { context, run } = at([
    lookUp(ids.asked, gone),
    lookUp(ids.asked, { data: [{ ...question, note_tweet: { text: 'All of it' } }] }),
    lookUp(ids.asked, {
      data: [
        {
          ...question,
          public_metrics: { repost_count: 7, reply_count: 0, like_count: 0, quote_count: 0 },
          referenced_posts: [{ type: 'quoted', id: ids.own }],
          note_post: { text: 'In the other words' },
        },
      ],
    }),
  ]);
  const read = () => run(connector.reads.post.run(context, { post_id: ids.asked, authors: false }));
  expect(await read()).toBeNull();
  expect(await read()).toMatchObject({ text: 'All of it' });
  expect(await read()).toMatchObject({ text: 'In the other words', reposts: 7, quoted_id: ids.own });
});

describe('what X refuses', () => {
  const asked = (status: number, json: unknown, headers: Record<string, string> = {}) => {
    const { context, run } = at([
      {
        ...written({ text }),
        response: { status, headers: { 'content-type': 'application/json', ...headers }, json },
      },
    ]);
    return run(
      refusal(connector.writes.send_post.run(context, { text, long: false }, { key: 'placement-1' })),
    );
  };

  test.each([
    ['quota_spent', 402, problem('credits-depleted', 'Credits Depleted', 'No credits are left', 402)],
    ['quota_spent', 429, { ...problem('usage-capped', 'Usage Capped', 'The month is used up', 429) }],
    ['forbidden', 403, problem('missing-scopes', 'Missing Scopes', 'tweet.write is missing', 403)],
    [
      'forbidden',
      403,
      problem('not-authorized-for-resource', 'Not authorized', 'client IP not allowed: 192.0.2.1', 403),
    ],
    [
      'not_found',
      403,
      problem('not-authorized-for-resource', 'Not authorized', 'Sorry, you cannot see this Post', 403),
    ],
    [
      'invalid',
      403,
      {
        type: 'about:blank',
        title: 'Forbidden',
        detail: 'You are not allowed to create a Tweet with duplicate content.',
        status: 403,
      },
    ],
    [
      'credential_refused',
      401,
      { title: 'Unauthorized', type: 'about:blank', status: 401, detail: 'Unauthorized' },
    ],
  ])('is told apart: %s for %i', async (kind, status, json) => {
    expect(await asked(status, json)).toMatchObject({ kind, happened: 'no' });
  });

  test('waits until the window begins again', async () => {
    const reset = Date.parse('2027-01-12T09:12:00Z') / 1000;
    const error = await asked(429, { title: 'Too Many Requests' }, { 'x-rate-limit-reset': String(reset) });
    expect(error).toMatchObject({ kind: 'rate_limited', retry_at: new Date('2027-01-12T09:12:00Z') });
  });

  test('is unknown when X had the key before and does not say what came of it', async () => {
    const json = problem('idempotency-conflict', 'Conflict', 'The first request is being worked on', 409);
    expect(await asked(409, json)).toMatchObject({ kind: 'unknown_outcome', happened: 'unknown' });
  });
});

test('a write of X carries the key and the token of the account', async () => {
  const { context, run, played } = at([written({ text })]);
  await run(connector.writes.send_post.run(context, { text, long: false }, { key: 'placement-1' }));
  const [headers] = played.asked.map((request) => request.headers);
  expect(headers?.get('idempotency-key')).toBe('placement-1');
  expect(headers?.get('authorization')).toBe('Bearer made-up-access-token');
});

describe('the check of X', () => {
  const check = async (exchanges: Exchange[], given: Partial<ConnectionFacts> = {}) => {
    const { context, run, cost, played } = at(exchanges, { connection: given });
    const result = await run(connector.check(context));
    expect(played.left()).toEqual([]);
    return { result, cost: cost() };
  };

  test('reads the credit with the token of the account, and pays for nothing', async () => {
    const { result, cost } = await check([credit(7.5)]);
    expect(result.quota_used).toBeCloseTo(0.25);
    expect(cost).toBeNull();
    // More than a month of the budget is left.
    expect((await check([credit(40)])).result.quota_used).toBe(0);
  });

  test('is over the level of the warning before the credit is gone', async () => {
    const { result } = await check([credit(1.5)]);
    expect(result.quota_used).toBeGreaterThan(0.8);
    expect(result.capabilities['posts.search']).toEqual({ state: 'works' });
  });

  test('says that nothing works when the credit is gone', async () => {
    const { result } = await check([credit(0)]);
    expect(result.quota_used).toBe(1);
    expect(Object.keys(result.capabilities).sort()).toEqual([...connector.capabilities].sort());
    for (const held of Object.values(result.capabilities)) {
      expect(held).toMatchObject({ state: 'refused', reason: expect.stringContaining('credit') });
    }
  });

  test('says when nothing can be posted', async () => {
    const { result } = await check([credit(7.5)], { scopes: ['tweet.read', 'users.read', 'offline.access'] });
    expect(result.capabilities).toMatchObject({
      'posts.search': { state: 'works' },
      'posts.write': { state: 'refused' },
    });
  });

  test('keeps the connection where X has no credit to speak of, and pays for nothing', async () => {
    const refused = (type: string, status: number) => ({
      ...credit(0),
      response: { status, headers: {}, json: problem(type, 'Refused', 'Refused', status) },
    });
    const { result, cost } = await check([refused('client-forbidden', 403)]);
    expect(result).toMatchObject({ quota_used: null, capabilities: { 'posts.read': { state: 'works' } } });
    expect(cost).toBeNull();
    expect((await check([refused('credits-depleted', 402)])).result.quota_used).toBe(1);
    const { context, run } = at([refused('user-suspended', 403)]);
    expect(await run(refusal(connector.check(context)))).toMatchObject({ kind: 'forbidden' });
  });
});

describe('connecting X', () => {
  const accept = (values: Record<string, string>, exchanges: Exchange[]) => {
    const { context, run, played } = at(exchanges);
    const work = refusalOr(connector.connect.accept(context, { values, can_write: true }));
    return run(work).then((answer) => ({ answer, played }));
  };
  const refusalOr = <R>(work: Promise<R>) => work.catch((error: unknown) => error);

  test('exchanges the two tokens of an older app, and does not keep them', async () => {
    const values = { ...client, access_token: 'old-access-token', access_token_secret: 'old-access-secret' };
    const { answer: grant, played } = await accept(values, [
      sent(
        '/oauth2/token',
        {
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          subject_token: 'old-access-token',
          subject_token_type: 'urn:x:params:oauth:token-type:oauth1_token',
          oauth_token_secret: 'old-access-secret',
          scope: 'tweet.read users.read tweet.write offline.access',
        },
        tokens('tweet.read users.read tweet.write offline.access'),
      ),
      got('/users/me', {}, { data: account }),
    ]);
    expect(grant).toMatchObject({ can_write: true, credential: { owns_app: false } });
    expect(JSON.stringify(grant)).not.toContain('old-access');
    const basic = Buffer.from('pad-client-id:made-up-client-secret').toString('base64');
    expect(played.asked[0]?.headers.get('authorization')).toBe(`Basic ${basic}`);
  });

  test('knows whether the app belongs to the account', async () => {
    const accepted = async (app_owner: string) => {
      const values = { ...client, refresh_token: 'made-up-refresh-token', app_owner };
      const { answer } = await accept(values, [refresh(), got('/users/me', {}, { data: account })]);
      return answer;
    };
    expect(await accepted('@Codonic_Pad')).toMatchObject({ credential: { owns_app: true } });
    expect(await accepted('@jane_reads')).toMatchObject({ credential: { owns_app: false } });
  });

  test('refuses what is missing before anything is sent', async () => {
    expect((await accept(client, [])).answer).toMatchObject({ kind: 'invalid' });
    expect((await accept({ ...client, access_token: 'old' }, [])).answer).toMatchObject({ kind: 'invalid' });
    expect((await accept({ client_id: 'a' }, [])).answer).toMatchObject({ kind: 'invalid' });
  });

  test('refuses a client that X does not know, and a token that may not be renewed', async () => {
    const values = { ...client, refresh_token: 'made-up-refresh-token' };
    const unknown = {
      ...refresh(),
      response: { status: 401, headers: {}, json: { error: 'invalid_client' } },
    };
    expect((await accept(values, [unknown])).answer).toMatchObject({ kind: 'credential_refused' });
    const short = {
      ...refresh(),
      response: { ...refresh().response, json: tokens('tweet.read users.read') },
    };
    expect((await accept(values, [short])).answer).toMatchObject({
      kind: 'forbidden',
      message: expect.stringContaining('offline.access'),
    });
  });

  test('ends the access when it is disconnected', async () => {
    const revoke = sent('/oauth2/revoke', { token: '[hidden]' }, { revoked: true });
    const { context, run, played } = at([revoke, revoke]);
    expect(await run(connector.revoke?.(context) ?? Promise.reject(new Error('It cannot')))).toBe(true);
    expect(played.left()).toEqual([]);
  });
});
