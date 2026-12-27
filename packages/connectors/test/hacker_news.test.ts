import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ReadOperation } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/hacker_news/index.ts';

const algolia = 'https://hn.algolia.com/api/v1';
const firebase = 'https://hacker-news.firebaseio.com/v0';

/** Written from the documented forms, with invented values. */
const recorded = (name: string, ...pairs: [url: string, json: unknown, status?: number][]): Recording => ({
  provider: 'hacker_news',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://hn.algolia.com/api and https://github.com/HackerNews/API',
  exchanges: pairs.map(([url, json, status = 200]) => ({
    request: { method: 'GET', url },
    response: { status, headers: { 'content-type': 'application/json' }, json },
  })),
});

const at = (iso: string) => Date.parse(iso) / 1000;
const story = {
  objectID: '4001',
  _tags: ['story', 'author_maker_one', 'story_4001', 'show_hn'],
  created_at_i: at('2027-01-11T10:00:00Z'),
  author: 'maker_one',
  title: 'Show HN: A crawler that reads logs',
  url: 'https://example.com/crawler',
  story_text: 'We built it.<p>Try <a href="https:&#x2F;&#x2F;example.com&#x2F;try">this</a>',
  points: 12,
  num_comments: 2,
};
const comment = {
  objectID: '4002',
  _tags: ['comment', 'author_reader', 'story_4001'],
  created_at_i: at('2027-01-11T09:00:00Z'),
  author: 'reader',
  comment_text: 'Is there a tool for this? I&#x27;d pay.',
  story_id: 4001,
  story_title: 'Show HN: A crawler that reads logs',
  parent_id: 4001,
  points: null,
};
const storyAnswer = {
  ref: '4001',
  url: 'https://news.ycombinator.com/item?id=4001',
  kind: 'post',
  conversation_ref: '4001',
  in_reply_to: null,
  title: 'Show HN: A crawler that reads logs',
  text: 'We built it.\n\nTry this',
  author: { handle: 'maker_one', name: null, url: 'https://news.ycombinator.com/user?id=maker_one' },
  posted_at: '2027-01-11T10:00:00.000Z',
  replies: 2,
  score: 12,
  tags: ['show_hn'],
  links: ['https://example.com/crawler', 'https://example.com/try'],
};
const commentAnswer = {
  ref: '4002',
  url: 'https://news.ycombinator.com/item?id=4002',
  kind: 'comment',
  conversation_ref: '4001',
  in_reply_to: '4001',
  title: 'Show HN: A crawler that reads logs',
  text: "Is there a tool for this? I'd pay.",
  author: { handle: 'reader', name: null, url: 'https://news.ycombinator.com/user?id=reader' },
  posted_at: '2027-01-11T09:00:00.000Z',
  replies: null,
  score: null,
  tags: [],
  links: [],
};
const hits = (page: number, nbPages: number, ...found: unknown[]) => ({ hits: found, page, nbPages });
const since = '2027-01-10T00:00:00Z';
const searchUrl = (page: number) =>
  `${algolia}/search_by_date?query=crawler&tags=(story,comment)&numericFilters=created_at_i>=${at(since)}&hitsPerPage=100&page=${page}&typoTolerance=false`;

const node = (
  id: number,
  author: string | null,
  text: string | null,
  time: string,
  children: unknown[] = [],
) => ({
  id,
  type: 'comment',
  author,
  created_at_i: at(time),
  title: null,
  text,
  url: null,
  parent_id: 4001,
  story_id: 4001,
  points: null,
  children,
});
const tree = {
  ...node(4001, 'maker_one', 'We built it.', '2027-01-11T10:00:00Z', [
    node(4004, null, null, '2027-01-11T11:00:00Z', [
      node(4005, 'third', 'Under a deleted one', '2027-01-11T13:00:00Z'),
    ]),
    node(4003, 'reader', 'Nice', '2027-01-11T12:00:00Z'),
  ]),
  type: 'story',
  title: 'Show HN: A crawler',
  url: 'https://example.com/crawler',
  parent_id: null,
  points: 12,
};
const reply = (id: string, author: string, text: string, posted: string) => ({
  ref: id,
  url: `https://news.ycombinator.com/item?id=${id}`,
  kind: 'comment',
  conversation_ref: '4001',
  in_reply_to: '4001',
  title: 'Show HN: A crawler',
  text,
  author: { handle: author, name: null, url: `https://news.ycombinator.com/user?id=${author}` },
  posted_at: posted,
  replies: 0,
  score: null,
  tags: [],
  links: [],
});

const item = {
  id: 4002,
  type: 'comment',
  by: 'reader',
  time: at('2027-01-11T09:00:00Z'),
  text: 'Is there a tool for this?',
  parent: 4001,
};
const user = { id: 'maker_one', created: at('2024-03-01T00:00:00Z'), karma: 512, about: 'I make<p>things' };

describeConnector(connector, {
  credential: null,
  now: '2027-01-12T09:00:00Z',
  check: {
    recording: recorded(
      'check',
      [`${algolia}/search_by_date?tags=story&hitsPerPage=1`, hits(0, 1, story)],
      [`${firebase}/maxitem.json`, 4010],
    ),
    works: ['posts.search', 'posts.read'],
  },
  reads: {
    search_posts: {
      args: { query: 'crawler', since },
      recording: recorded(
        'two pages',
        [searchUrl(0), hits(0, 2, story)],
        [searchUrl(1), hits(1, 2, comment)],
      ),
      answer: { posts: [storyAnswer, commentAnswer], next_until: null },
      needs: ['hits', 'hits.0.created_at_i', 'hits.0.author', 'nbPages'],
    },
    post: {
      args: { ref: 'https://news.ycombinator.com/item?id=4002' },
      recording: recorded('a comment', [`${firebase}/item/4002.json`, item]),
      answer: {
        found: true,
        seen_by_others: true,
        post: {
          ...commentAnswer,
          conversation_ref: null,
          title: null,
          text: 'Is there a tool for this?',
          tags: [],
        },
      },
      needs: ['type', 'id'],
    },
    thread: {
      args: { ref: '4001', since: '2027-01-11T11:30:00Z' },
      recording: recorded('a tree', [`${algolia}/items/4001`, tree]),
      answer: {
        post: {
          ...reply('4001', 'maker_one', 'We built it.', '2027-01-11T10:00:00.000Z'),
          kind: 'post',
          in_reply_to: null,
          replies: 2,
          score: 12,
          links: ['https://example.com/crawler'],
        },
        replies: [
          reply('4003', 'reader', 'Nice', '2027-01-11T12:00:00.000Z'),
          reply('4005', 'third', 'Under a deleted one', '2027-01-11T13:00:00.000Z'),
        ],
      },
      needs: ['children', 'created_at_i'],
    },
    account: {
      args: { account: 'maker_one' },
      recording: recorded('an account', [`${firebase}/user/maker_one.json`, user]),
      answer: {
        handle: 'maker_one',
        url: 'https://news.ycombinator.com/user?id=maker_one',
        created_at: '2024-03-01T00:00:00.000Z',
        karma: 512,
        description: 'I make\n\nthings',
      },
      needs: ['karma', 'created'],
    },
    account_posts: {
      args: { account: 'maker_one' },
      recording: recorded('its posts', [
        `${algolia}/search_by_date?query=&tags=(story,comment),author_maker_one&hitsPerPage=100&page=0&typoTolerance=false`,
        hits(0, 1, story),
      ]),
      answer: { posts: [storyAnswer], next_until: null },
      needs: ['hits', 'hits.0.objectID'],
    },
  },
  writes: {},
});

async function read(method: string, args: unknown, recording: Recording) {
  const clock = createTestClock('2027-01-12T09:00:00Z');
  const played = replay(recording);
  const { context } = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    { orgId: 'a0000000-0000-4000-8000-000000000000' },
  );
  const operation = connector.reads[method as keyof typeof connector.reads] as ReadOperation;
  return drive(clock, operation.run(context, operation.args.parse(args)));
}

describe('what Hacker News shows of a post', () => {
  const seen = (json: unknown) =>
    read('post', { ref: '4002' }, recorded('one', [`${firebase}/item/4002.json`, json]));

  test('one that was never there or was deleted is not found', async () => {
    expect(await seen(null)).toEqual({ found: false, seen_by_others: false, post: null });
    expect(await seen({ id: 4002, type: 'comment', deleted: true })).toMatchObject({ found: false });
  });

  test('a dead one is there and hidden from others', async () => {
    expect(await seen({ ...item, dead: true })).toMatchObject({ found: true, seen_by_others: false });
  });

  test('a long search says where the older ones begin', async () => {
    const pages = [0, 1, 2, 3, 4].map(
      (page) =>
        [
          `${algolia}/search_by_date?query=x&tags=story&hitsPerPage=100&page=${page}&typoTolerance=false`,
          hits(page, 9, { ...story, objectID: String(5000 - page), created_at_i: story.created_at_i - page }),
        ] as [string, unknown],
    );
    const answer = await read(
      'search_posts',
      { query: 'x', kind: 'story' },
      recorded('five pages', ...pages),
    );
    expect(answer).toMatchObject({ next_until: '2027-01-11T09:59:56.000Z' });
  });

  test('an account that the item API knows nothing of is not found', async () => {
    await expect(
      read(
        'account',
        { account: 'nobody_here' },
        recorded('none', [`${firebase}/user/nobody_here.json`, null]),
      ),
    ).rejects.toMatchObject({ kind: 'not_found' });
  });

  test('a name or an item that could lead elsewhere is refused', () => {
    expect(connector.reads.account.args.safeParse({ account: '../item/1' }).success).toBe(false);
    expect(connector.reads.post.args.safeParse({ ref: '1.json?x=' }).success).toBe(false);
  });
});
