import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ReadOperation } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { ConnectorError } from '../src/core/errors.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/product_hunt/index.ts';
import { costOf, dearest, queries, quota } from '../src/providers/product_hunt/queries.ts';

const api = 'https://api.producthunt.com/v2/api/graphql';
const app = { developer_token: 'ph-developer-token-made-up-01' };

/** Written from the published schema, with invented values. */
const recorded = (
  name: string,
  ...pairs: [
    query: string,
    variables: Record<string, unknown>,
    json: unknown,
    status?: number,
    left?: number,
  ][]
): Recording => ({
  provider: 'product_hunt',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://api.producthunt.com/v2/docs and its schema.graphql',
  exchanges: pairs.map(([query, variables, json, status = 200, left = 5000]) => ({
    request: { method: 'POST', url: api, body: { query, variables } },
    response: {
      status,
      headers: {
        'content-type': 'application/json',
        date: 'Tue, 12 Jan 2027 09:00:00 GMT',
        'x-rate-limit-limit': '6250',
        'x-rate-limit-remaining': String(left),
        'x-rate-limit-reset': '600',
      },
      json,
    },
  })),
});

const user = { id: '11', name: 'Mo Maker', username: 'mo', url: 'https://www.producthunt.com/@mo' };
const hidden = { id: '0', name: '[REDACTED]', username: '[REDACTED]', url: 'https://www.producthunt.com/' };
const post = (id: string, createdAt = '2027-01-11T08:01:00Z') => ({
  id,
  slug: `launch-${id}`,
  name: 'Crawly',
  tagline: 'Reads your logs',
  description: 'For teams.',
  url: `https://www.producthunt.com/posts/launch-${id}`,
  website: 'https://www.producthunt.com/r/ABC',
  createdAt,
  featuredAt: null,
  votesCount: 40,
  commentsCount: 2,
  user,
  topics: { edges: [{ node: { slug: 'seo', name: 'SEO' } }] },
});
const launch = (id: string, posted_at = '2027-01-11T08:01:00.000Z') => ({
  ref: id,
  url: `https://www.producthunt.com/posts/launch-${id}`,
  kind: 'post',
  conversation_ref: id,
  in_reply_to: null,
  title: 'Crawly: Reads your logs',
  text: 'For teams.',
  author: { handle: 'mo', name: 'Mo Maker', url: user.url },
  posted_at,
  replies: 2,
  score: 40,
  tags: ['seo'],
  links: ['https://www.producthunt.com/r/ABC'],
  website: 'https://www.producthunt.com/r/ABC',
  featured_at: null,
});
const comment = (id: string, parentId: string | null, who = user) => ({
  id,
  body: 'Does it read CDN logs?',
  url: `https://www.producthunt.com/posts/launch-1?comment=${id}`,
  createdAt: `2027-01-11T09:0${id.at(-1)}:00Z`,
  votesCount: 1,
  parentId,
  user: who,
});
const commentAnswer = (id: string, parent: string, who: unknown = launch('1').author) => ({
  ref: `comment:${id}`,
  url: `https://www.producthunt.com/posts/launch-1?comment=${id}`,
  kind: 'comment',
  conversation_ref: '1',
  in_reply_to: parent,
  title: 'Crawly: Reads your logs',
  text: 'Does it read CDN logs?',
  author: who,
  posted_at: `2027-01-11T09:0${id.at(-1)}:00.000Z`,
  replies: null,
  score: 1,
  tags: ['seo'],
  links: [],
});

/** An answer to a comment, with the moment of the newest that stands under it in turn. */
const answering = (id: string, parentId: string, who = user, newest?: string) => ({
  ...comment(id, parentId, who),
  replies: { edges: newest === undefined ? [] : [{ node: { createdAt: newest } }] },
});
const end = { hasNextPage: false, endCursor: null };
const nodes = (...items: unknown[]) => ({ edges: items.map((node) => ({ node })), pageInfo: end });
const topicsFound = {
  data: { topics: { edges: [{ node: { slug: 'seo', name: 'SEO', followersCount: 9, postsCount: 3 } }] } },
};
const since = '2027-01-10T00:00:00Z';
const postsVariables = { topic: 'seo', postedAfter: since };

describeConnector(connector, {
  credential: null,
  app,
  now: '2027-01-12T09:00:00Z',
  check: {
    recording: recorded('check', [queries.topics, {}, topicsFound]),
    works: ['posts.search', 'posts.read'],
  },
  connect: {
    given: { developer_token: 'ph-developer-token-made-up-02' },
    recording: recorded('a token', [queries.topics, {}, topicsFound]),
    grant: { credential: null, external_id: 'product_hunt', can_write: false, scopes: [] },
  },
  reads: {
    topics: {
      args: { query: 'seo' },
      recording: recorded('topics', [queries.topics, { query: 'seo' }, topicsFound]),
      answer: [{ slug: 'seo', name: 'SEO', followers: 9, posts: 3 }],
      needs: ['data', 'data.topics', 'data.topics.edges.0.node.slug'],
    },
    search_posts: {
      args: { topic: 'seo', since },
      recording: recorded(
        'two pages',
        [
          queries.posts,
          postsVariables,
          {
            data: {
              posts: { edges: [{ node: post('1') }], pageInfo: { hasNextPage: true, endCursor: 'MQ' } },
            },
          },
        ],
        [queries.posts, { ...postsVariables, after: 'MQ' }, { data: { posts: nodes(post('2')) } }],
      ),
      answer: { posts: [launch('1'), launch('2')], next_cursor: null },
      needs: ['data.posts', 'data.posts.pageInfo', 'data.posts.edges.0.node.id'],
    },
    post: {
      args: { ref: 'https://www.producthunt.com/posts/launch-1' },
      recording: recorded('a launch', [queries.post, { slug: 'launch-1' }, { data: { post: post('1') } }]),
      answer: { found: true, seen_by_others: true, post: launch('1') },
      needs: ['data.post', 'data.post.createdAt', 'data.post.user'],
    },
    thread: {
      args: { ref: '1' },
      recording: recorded('comments', [
        queries.thread,
        { id: '1' },
        {
          data: {
            post: {
              ...post('1'),
              comments: nodes({
                ...comment('51', null),
                replies: {
                  edges: [{ node: answering('52', '51', hidden) }],
                  pageInfo: { hasNextPage: false },
                },
              }),
            },
          },
        },
      ]),
      answer: {
        post: launch('1'),
        replies: [commentAnswer('51', '1'), commentAnswer('52', 'comment:51', null)],
        next_cursor: null,
        more_under: [],
      },
      needs: ['data.post', 'data.post.comments', 'data.post.comments.edges.0.node.body'],
    },
    account: {
      args: { account: '@mo' },
      recording: recorded('an account', [
        queries.account,
        { username: 'mo' },
        {
          data: {
            user: { ...user, headline: 'Makes', createdAt: '2024-01-01T00:00:00Z', isMaker: true },
          },
        },
      ]),
      answer: {
        handle: 'mo',
        url: user.url,
        created_at: '2024-01-01T00:00:00.000Z',
        description: 'Makes',
        is_maker: true,
        is_hidden: false,
      },
      needs: ['data.user', 'data.user.createdAt'],
    },
    account_posts: {
      args: { account: 'mo' },
      recording: recorded('its launches', [
        queries.accountPosts,
        { username: 'mo' },
        { data: { user: { submittedPosts: nodes(post('1')), madePosts: nodes(post('1')) } } },
      ]),
      answer: { posts: [launch('1')], comments_listed: false, truncated: false },
      needs: ['data.user', 'data.user.madePosts'],
    },
  },
  writes: {},
});

async function read(method: keyof typeof connector.reads, args: unknown, recording: Recording) {
  const clock = createTestClock('2027-01-12T09:00:00Z');
  const { context } = createContext(
    {
      fetch: replay(recording).fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000', app },
  );
  const operation = connector.reads[method as keyof typeof connector.reads] as ReadOperation;
  return drive(clock, operation.run(context, operation.args.parse(args)));
}

const one = (json: unknown, status = 200) => recorded('one', [queries.post, { id: '1' }, json, status]);

describe('Product Hunt', () => {
  test.each([
    ['app_refused', { data: null, errors: [{ error: 'invalid_oauth_token', error_description: 'No' }] }],
    ['forbidden', { data: null, errors: [{ error: 'invalid_scope' }] }],
    ['rate_limited', { data: null, errors: [{ error: 'rate_limit_reached' }] }],
    ['invalid', { errors: [{ message: 'Query has complexity of 9000, which exceeds max complexity' }] }],
    ['invalid', { data: { post: null }, errors: [{ message: 'Something else' }] }],
  ] as const)('reads %s out of the errors of an answer', async (kind, json) => {
    await expect(read('post', { ref: '1' }, one(json))).rejects.toMatchObject({ kind });
  });

  test('a 429 says from when it may be asked', async () => {
    const error: ConnectorError = await read('post', { ref: '1' }, one({}, 429)).then(
      () => expect.fail('it did not fail'),
      (reason) => reason,
    );
    expect(error.kind).toBe('rate_limited');
    expect(error.retry_at?.toISOString()).toBe('2027-01-12T09:10:00.000Z');
  });

  test('a comment that is gone is not found', async () => {
    const answer = await read(
      'post',
      { ref: 'comment:5' },
      recorded('gone', [queries.comment, { id: '5' }, { data: { comment: null } }]),
    );
    expect(answer).toEqual({ found: false, seen_by_others: false, post: null });
  });

  test('a blanked account says that it is hidden', async () => {
    const answer = await read(
      'account',
      { account: 'other' },
      recorded('hidden', [
        queries.account,
        { username: 'other' },
        { data: { user: { ...hidden, headline: null, createdAt: '1970-01-01T00:00:00Z', isMaker: false } } },
      ]),
    );
    expect(answer).toMatchObject({ handle: 'other', is_hidden: true, created_at: null, is_maker: null });
  });

  test('an address that is no launch is refused', () => {
    expect(connector.reads.post.args.safeParse({ ref: 'https://evil.example/posts/x' }).success).toBe(false);
  });

  test('a limit that comes as an answer says from when it may be asked too', async () => {
    const json = { data: null, errors: [{ error: 'rate_limit_reached' }] };
    await expect(read('post', { ref: '1' }, one(json))).rejects.toMatchObject({
      retry_at: new Date('2027-01-12T09:10:00Z'),
    });
  });
});

describe('the points of Product Hunt', () => {
  test('a list costs its fields for each entry, and the marks of the page once', () => {
    expect(costOf('query { posts(first: 1) { edges { node { id name } } } }')).toBe(5);
    expect(costOf('query Q($a: ID) { a(first: 10) { edges { node { id } } pageInfo { endCursor } } }')).toBe(
      33,
    );
  });

  test('the pace cannot use up more than there are, whatever is asked', () => {
    for (const query of Object.values(queries)) expect(costOf(query)).toBeLessThanOrEqual(dearest);
    const [{ amount, burst, per_ms }] = connector.limits;
    expect(per_ms).toBe(quota.per_ms);
    expect((amount + burst) * dearest).toBeLessThanOrEqual(quota.points);
  });

  test('a long list stops before the points are gone, and says where to go on', async () => {
    const first = { edges: [{ node: post('1') }], pageInfo: { hasNextPage: true, endCursor: 'MQ' } };
    const answer = await read(
      'search_posts',
      { topic: 'seo' },
      recorded('few points', [queries.posts, { topic: 'seo' }, { data: { posts: first } }, 200, 300]),
    );
    expect(answer).toMatchObject({ posts: [{ ref: '1' }], next_cursor: 'MQ' });
  });
});

describe('the addresses of Product Hunt', () => {
  const at = (ref: string) => connector.reads.post.args.safeParse({ ref }).data?.ref;
  const site = 'https://www.producthunt.com';

  test.each([
    [`${site}/posts/launch-1`, { slug: 'launch-1' }],
    [`${site}/posts/launch-1?comment=51`, { comment: '51' }],
    [`${site}/products/solidcraft`, { product: 'solidcraft' }],
    [`${site}/products/solidcraft?utm_source=feed&utm_medium=rss-feed`, { product: 'solidcraft' }],
    [`${site}/products/solidcraft/launches/solidcraft-2`, { slug: 'solidcraft-2' }],
    [`${site}/products/solidcraft?launch=solidcraft-2`, { slug: 'solidcraft-2' }],
    [`${site}/products/solidcraft?comment=51`, { comment: '51' }],
    [`${site}/products/solidcraft/launches/solidcraft-2?comment=51#comment-51`, { comment: '51' }],
    [`${site}/products/solidcraft?launch=solidcraft-2#comment-51`, { comment: '51' }],
    ['https://producthunt.com/products/solidcraft/', { product: 'solidcraft' }],
  ])('%s', (address, place) => {
    expect(at(address)).toEqual(place);
  });

  test.each([
    [`${site}/products/solidcraft/reviews`],
    [`${site}/products/solidcraft?comment=x`],
    [`${site}/topics/seo`],
    ['https://www.producthunt.com.evil.example/products/x'],
    ['http://www.producthunt.com/products/x'],
  ])('refuses %s', (address) => {
    expect(at(address)).toBeUndefined();
  });

  const ofProduct = (found: unknown) =>
    read(
      'post',
      { ref: `${site}/products/solidcraft` },
      recorded('a product', [queries.post, { slug: 'solidcraft' }, { data: { post: found } }]),
    );

  test('the page of a product leads to its launch', async () => {
    const found = { ...post('9'), slug: 'solidcraft', url: `${site}/products/solidcraft?utm_source=api` };
    expect(await ofProduct(found)).toMatchObject({ found: true, post: { ref: '9' } });
  });

  test('a product whose launch cannot be told is not said to be gone', async () => {
    for (const found of [null, { ...post('9'), url: `${site}/products/another` }]) {
      await expect(ofProduct(found)).rejects.toMatchObject({
        kind: 'invalid',
        message: expect.stringContaining('address of the launch'),
      });
    }
  });
});

describe('what is new under a launch or a comment', () => {
  const since = '2027-01-11T12:00:00Z';
  const late = '2027-01-11T15:00:00Z';
  const more = { hasNextPage: true, endCursor: 'MQ' };
  const page = (comments: unknown) => ({ data: { post: { ...post('1'), comments } } });
  const under = (edges: unknown[], hasNextPage = false) => ({
    replies: { edges: edges.map((node) => ({ node })), pageInfo: { hasNextPage } },
  });

  test('a new answer to an old comment is found behind a page of old ones', async () => {
    const answer = await read(
      'thread',
      { ref: '1', since },
      recorded(
        'two pages',
        [
          queries.thread,
          { id: '1' },
          page({ edges: [{ node: { ...comment('53', null), ...under([]) } }], pageInfo: more }),
        ],
        [
          queries.thread,
          { id: '1', after: 'MQ' },
          page(
            nodes({
              ...comment('51', null),
              ...under([{ ...answering('52', '51'), createdAt: late }]),
            }),
          ),
        ],
      ),
    );
    expect(answer).toMatchObject({
      replies: [{ ref: 'comment:52', in_reply_to: 'comment:51' }],
      next_cursor: null,
      more_under: [],
    });
  });

  test('a comment with more answers than came is named, and one whose newest under it is old is not', async () => {
    const recent = (id: string, parent: string) => ({ ...answering(id, parent), createdAt: late });
    const answer = await read(
      'thread',
      { ref: '1', since },
      recorded('more', [
        queries.thread,
        { id: '1' },
        page(
          nodes(
            { ...comment('61', null), ...under([recent('62', '61')], true) },
            { ...comment('63', null), ...under([recent('64', '63'), answering('65', '63')], true) },
            {
              ...comment('66', null),
              ...under([
                answering('67', '66', user, late),
                answering('68', '66', user, '2027-01-11T10:00:00Z'),
              ]),
            },
          ),
        ),
      ]),
    );
    expect(answer).toMatchObject({ more_under: ['comment:61', 'comment:63', 'comment:67'] });
  });

  test('the answers of a comment are read page by page', async () => {
    const answered = (replies: unknown) => ({ data: { comment: { ...comment('51', null), replies } } });
    const answer = await read(
      'thread',
      { ref: 'https://www.producthunt.com/products/crawly?comment=51' },
      recorded(
        'a comment',
        [
          queries.commentThread,
          { id: '51' },
          answered({ edges: [{ node: answering('54', '51') }], pageInfo: more }),
        ],
        [
          queries.commentThread,
          { id: '51', after: 'MQ' },
          answered(nodes(answering('52', '51', user, late))),
        ],
      ),
    );
    expect(answer).toMatchObject({
      post: { ref: 'comment:51' },
      replies: [
        { ref: 'comment:52', in_reply_to: 'comment:51' },
        { ref: 'comment:54', in_reply_to: 'comment:51' },
      ],
      next_cursor: null,
      more_under: ['comment:52'],
    });
  });

  test('a comment that is gone has no thread', async () => {
    await expect(
      read(
        'thread',
        { ref: 'comment:5' },
        recorded('gone', [queries.commentThread, { id: '5' }, { data: { comment: null } }]),
      ),
    ).rejects.toMatchObject({ kind: 'not_found' });
  });
});
