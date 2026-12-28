import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ConnectionFacts } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/dev_to/index.ts';
import { linksInHtml, textOf } from '../src/providers/dev_to/text.ts';

const credential = { api_key: 'made-up-api-key-of-dev' };
const connection = { external_id: '71', external_name: '@codonic', scopes: [] };
const api = 'https://dev.to/api';

const recording = (name: string, ...exchanges: Exchange[]): Recording => ({
  provider: 'dev_to',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://developers.forem.com/api/v1 and the source of Forem, December 2026',
  exchanges,
});
const headers = { 'content-type': 'application/json; charset=utf-8' };
const got = (path: string, json: unknown): Exchange => ({
  request: { method: 'GET', url: `${api}/${path}` },
  response: { status: 200, headers, json },
});
const sent = (method: 'POST' | 'PUT', path: string, article: unknown, json: unknown): Exchange => ({
  request: { method, url: `${api}/${path}`, body: { article } },
  response: { status: method === 'POST' ? 201 : 200, headers, json },
});
const refused = (exchange: Exchange, status: number, json: unknown, more = {}): Exchange => ({
  ...exchange,
  response: { status, headers: { ...headers, ...more }, json },
});

const me = got('users/me', {
  type_of: 'user',
  id: 71,
  username: 'codonic',
  name: 'Codonic',
  twitter_username: null,
  github_username: 'codonic',
  email: 'person@example.com',
  summary: 'We make Pad.',
  location: null,
  website_url: 'https://codonic.example',
  joined_at: 'Dec 27, 2015',
  profile_image: 'https://media2.dev.to/71.png',
  badge_ids: [],
  followers_count: 1204,
});

const jane = {
  name: 'Jane Reads',
  username: 'jane_reads',
  twitter_username: null,
  github_username: null,
  user_id: 502,
  website_url: null,
  profile_image: 'https://media2.dev.to/502.png',
  profile_image_90: 'https://media2.dev.to/502-90.png',
};
const listed = {
  type_of: 'article',
  id: 3_100_001,
  title: 'How do you keep notes beside a page?',
  description: 'I have tried four tools.',
  readable_publish_date: 'Jan 11',
  slug: 'how-do-you-keep-notes-2k1a',
  path: '/jane_reads/how-do-you-keep-notes-2k1a',
  url: 'https://dev.to/jane_reads/how-do-you-keep-notes-2k1a',
  comments_count: 3,
  public_reactions_count: 12,
  collection_id: null,
  published_timestamp: '2027-01-11T10:00:00Z',
  language: 'en',
  ai_disclosure_level: 'no_ai',
  positive_reactions_count: 12,
  cover_image: null,
  social_image: 'https://media2.dev.to/s.png',
  canonical_url: 'https://dev.to/jane_reads/how-do-you-keep-notes-2k1a',
  created_at: '2027-01-11T09:00:00Z',
  edited_at: null,
  crossposted_at: null,
  published_at: '2027-01-11T10:00:00Z',
  last_comment_at: '2027-01-12T07:00:00Z',
  reading_time_minutes: 2,
  tag_list: ['productivity', 'webdev'],
  tags: 'productivity, webdev',
  user: jane,
};
const readListed = {
  kind: 'article',
  ref: '3100001',
  url: listed.url,
  conversation_ref: '3100001',
  in_reply_to: null,
  author: { ref: '502', handle: 'jane_reads', name: 'Jane Reads', url: 'https://dev.to/jane_reads' },
  title: listed.title,
  text: listed.description,
  is_whole: false,
  language: 'en',
  posted_at: '2027-01-11T10:00:00.000Z',
  edited_at: null,
  canonical_url: null,
  links: [],
  tags: ['productivity', 'webdev'],
  replies: 3,
  likes: 12,
  views: null,
  ai_disclosure: 'no_ai',
};
/** One article alone has its tags the other way round. */
const markdown = 'I have tried four, such as [Pad](https://pad.codonic.example/). Which one do you use?';
const single = {
  ...listed,
  tag_list: 'productivity, webdev',
  tags: ['productivity', 'webdev'],
  body_html: '<p>I have tried four.</p>',
  body_markdown: markdown,
};

const own = {
  type_of: 'article',
  id: 3_100_050,
  title: 'Pad works offline',
  description: 'What changed.',
  published: true,
  published_at: '2027-01-12T08:59:30.120Z',
  slug: 'pad-works-offline-1b',
  path: '/codonic/pad-works-offline-1b',
  url: 'https://dev.to/codonic/pad-works-offline-1b',
  comments_count: 0,
  public_reactions_count: 1,
  page_views_count: 40,
  published_timestamp: '2027-01-12T08:59:30Z',
  body_markdown: 'It is out.\n\nMade with help from AI.',
  positive_reactions_count: 1,
  cover_image: null,
  tag_list: ['webdev'],
  canonical_url: 'https://codonic.example/blog/offline',
  reading_time_minutes: 1,
  user: { ...jane, name: 'Codonic', username: 'codonic', user_id: 71 },
};
const older = {
  ...own,
  id: 3_000_001,
  title: 'Pad 1.0',
  body_markdown: 'The first.',
  published_timestamp: '2026-12-01T08:00:00Z',
};
const mine = (page: number, articles: unknown[]) =>
  got(`articles/me/published?page=${page}&per_page=100`, articles);

const comment = (id_code: string, created_at: string, body_html: string, more: object = {}) => ({
  type_of: 'comment',
  id_code,
  created_at,
  ai_disclosure_level: 'not_disclosed',
  ai_disclosure_label: null,
  body_html,
  user: jane,
  children: [],
  ...more,
});
const answer = comment('3b2', '2027-01-12T07:00:00Z', '<p>Thanks &amp; <em>agreed</em>.</p>');
const gone = comment('3b1', '2027-01-11T12:00:00Z', '<p>[deleted]</p>', { user: {}, children: [answer] });
const first = comment(
  '3a0',
  '2027-01-11T11:00:00Z',
  '<p>I use <a href="https://pad.codonic.example/">Pad</a>.</p>\n\n',
);
const said = (id: string, posted_at: string, text: string, more: object = {}) => ({
  kind: 'comment',
  ref: `comment:${id}`,
  url: `https://dev.to/jane_reads/comment/${id}`,
  conversation_ref: '3100001',
  in_reply_to: '3100001',
  author: readListed.author,
  text,
  posted_at,
  links: [],
  ai_disclosure: 'not_disclosed',
  ...more,
});

const article = { title: own.title, body_markdown: own.body_markdown, ai_disclosure: 'some_ai' };
const made = { ref: '3100050', url: own.url };
const published = sent(
  'POST',
  'articles',
  {
    title: own.title,
    body_markdown: own.body_markdown,
    tags: ['webdev'],
    canonical_url: own.canonical_url,
    main_image: 'https://codonic.example/offline.png',
    ai_disclosure_level: 'some_ai',
    published: true,
  },
  { ...single, id: own.id, url: own.url },
);

describeConnector(connector, {
  credential,
  connection,
  check: { recording: recording('the author', me), works: ['posts.search', 'posts.read', 'posts.write'] },
  connect: {
    given: { api_key: credential.api_key },
    recording: recording('a key', me),
    grant: {
      credential,
      expires_at: null,
      ends_at: null,
      external_id: '71',
      external_name: '@codonic',
      scopes: [],
      can_write: false,
      resources: [],
    },
  },
  reads: {
    search_posts: {
      args: { query: 'notes beside', since: '2027-01-10T10:00:00Z', most: 2 },
      recording: recording(
        'a full page, with one from before the time of day',
        got('articles/search?q=notes+beside&top=2&page=1&per_page=2', [
          listed,
          { ...listed, id: 3_100_000, published_timestamp: '2027-01-10T09:59:00Z' },
        ]),
      ),
      answer: { posts: [readListed], next_cursor: '2' },
      needs: ['0.id', '0.title', '0.published_timestamp', '0.comments_count', '0.user'],
    },
    post: {
      args: { ref: listed.url },
      recording: recording('one article', got('articles/jane_reads/how-do-you-keep-notes-2k1a', single)),
      answer: {
        found: true,
        seen_by_others: true,
        post: { ...readListed, text: markdown, is_whole: true, links: ['https://pad.codonic.example/'] },
      },
      needs: ['id', 'url', 'user.username'],
    },
    thread: {
      args: { ref: '3100001' },
      recording: recording('a tree with a comment that is gone', got('comments?a_id=3100001', [gone, first])),
      answer: {
        replies: [
          said('3a0', '2027-01-11T11:00:00.000Z', 'I use Pad.', { links: ['https://pad.codonic.example/'] }),
          said('3b2', '2027-01-12T07:00:00.000Z', 'Thanks & agreed.', { in_reply_to: 'comment:3b1' }),
        ],
      },
      needs: ['0.id_code', '0.children', '1.body_html', '1.created_at'],
    },
    account: {
      args: {},
      recording: recording('the author', me),
      answer: {
        ref: '71',
        handle: 'codonic',
        name: 'Codonic',
        description: 'We make Pad.',
        url: 'https://dev.to/codonic',
        created_at: '2015-12-27T00:00:00.000Z',
        followers: 1204,
      },
      needs: ['id', 'username', 'joined_at'],
    },
    account_posts: {
      args: { since: '2027-01-01T00:00:00Z' },
      recording: recording('own articles', mine(1, [own, older])),
      answer: {
        posts: [
          {
            ...readListed,
            ref: '3100050',
            conversation_ref: '3100050',
            url: own.url,
            author: { ref: '71', handle: 'codonic', name: 'Codonic', url: 'https://dev.to/codonic' },
            title: own.title,
            text: own.body_markdown,
            is_whole: true,
            language: null,
            posted_at: '2027-01-12T08:59:30.000Z',
            canonical_url: own.canonical_url,
            tags: ['webdev'],
            replies: 0,
            likes: 1,
            views: 40,
            ai_disclosure: null,
          },
        ],
        next_cursor: null,
      },
      needs: ['0.id', '0.published_timestamp'],
    },
  },
  writes: {
    send_article: {
      args: {
        ...article,
        tags: ['webdev'],
        canonical_url: own.canonical_url,
        cover_image: 'https://codonic.example/offline.png',
      },
      recording: recording('an article', published),
      answer: made,
      found: recording('it is there', mine(1, [{ ...own, title: 'Pad  works offline ' }, older])),
      // The same title a month ago is another article.
      not_found: recording('it is not there', mine(1, [{ ...older, title: own.title }])),
    },
    update_article: {
      args: { ref: '3100050', title: 'Pad works offline now', ai_disclosure: 'no_ai' },
      recording: recording(
        'a change',
        sent(
          'PUT',
          'articles/3100050',
          { title: 'Pad works offline now', ai_disclosure_level: 'no_ai' },
          { ...single, id: own.id, url: own.url },
        ),
      ),
      answer: made,
    },
  },
});

function at(exchanges: Exchange[], given: Partial<ConnectionFacts> = {}) {
  const clock = createTestClock();
  const played = replay({ name: 'a test', exchanges });
  const { context } = createContext(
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
        ...given,
      },
      credential,
      app: {},
    },
  );
  const run = <R>(work: Promise<R>) => drive(clock, work);
  const no = (work: Promise<unknown>) =>
    run(
      work.then(
        () => null,
        (error: unknown) => error,
      ),
    );
  return { context, clock, played, run, no };
}
const write = { key: 'placement-1' };
const { reads, writes } = connector;

describe('every call to dev.to', () => {
  test('has the key and the version in its headers', async () => {
    const { context, played, run } = at([me]);
    await run(reads.account.run(context, {}));
    const [asked] = played.asked;
    const given = new Headers(asked?.headers);
    expect(given.get('api-key')).toBe(credential.api_key);
    expect(given.get('accept')).toBe('application/vnd.forem.api-v1+json');
  });

  test('may only read when the connection says so', async () => {
    const { context, run } = at([me], { can_write: false });
    expect(Object.keys((await run(connector.check(context))).capabilities)).toEqual([
      'posts.search',
      'posts.read',
    ]);
  });
});

describe('what dev.to refuses', () => {
  const post = (status: number, json: unknown, more = {}) => {
    const { context, clock, no } = at([refused(published, status, json, more)]);
    const args = writes.send_article.args.parse({
      ...article,
      tags: ['webdev'],
      canonical_url: own.canonical_url,
      cover_image: 'https://codonic.example/offline.png',
    });
    return no(writes.send_article.run(context, args, write)).then((error) => ({ error, clock }));
  };

  test('a wrong key', async () => {
    const { error } = await post(401, { error: 'unauthorized', status: 401 });
    expect(error).toMatchObject({ kind: 'credential_refused', happened: 'no' });
  });

  test('an article that breaks its rules, in its own words', async () => {
    const said = 'Title has already been used in the last five minutes';
    const { error } = await post(422, { error: said, status: 422 });
    expect(error).toMatchObject({ kind: 'invalid', happened: 'no' });
    expect((error as Error).message).toContain(said);
  });

  test('too many articles, with the moment of the next', async () => {
    const { error, clock } = await post(
      429,
      { error: 'Rate limit reached', status: 429 },
      {
        'retry-after': '300',
      },
    );
    expect(error).toMatchObject({
      kind: 'rate_limited',
      retry_at: new Date(clock.now().getTime() + 300_000),
    });
  });
});

describe('the pace of dev.to', () => {
  test('is held for its searches, its reads and its changes, whatever the calls are', () => {
    const [limit, ...others] = connector.limits;
    expect(others).toEqual([]);
    expect(limit.scope).toBe('app');
    const inTime = (ms: number) => limit.burst + (limit.amount * ms) / limit.per_ms;
    // 30 searches in a minute, and one change in a second.
    expect(inTime(60_000)).toBeLessThanOrEqual(30);
    expect(limit.burst).toBe(1);
    expect(limit.per_ms / limit.amount).toBeGreaterThanOrEqual(1_000);
  });
});

describe('the reads of dev.to', () => {
  test('ends a tag that is given without its time, and goes on with one that is not', async () => {
    const since = '2027-01-11T12:00:00Z';
    const search = async (...times: string[]) => {
      const page = times.map((published_timestamp, id) => ({
        ...listed,
        id,
        published_timestamp,
        published_at: published_timestamp,
      }));
      const { context, run } = at([got('articles?tag=webdev&top=1&page=1&per_page=2', page)]);
      const args = reads.search_posts.args.parse({ tag: 'webdev', since, most: 2 });
      return run(reads.search_posts.run(context, args));
    };
    // All of the tag, the newest first: only older ones follow.
    expect(await search('2027-01-12T08:00:00Z', '2026-11-01T08:00:00Z')).toMatchObject({
      posts: [{ ref: '0' }],
      next_cursor: null,
    });
    expect(await search('2026-11-01T08:00:00Z', '2026-10-01T08:00:00Z')).toEqual({
      posts: [],
      next_cursor: null,
    });
    // The best-liked of one day back: from before `since`, and one from after it may follow.
    expect(await search('2027-01-11T10:00:00Z', '2027-01-11T09:30:00Z')).toEqual({
      posts: [],
      next_cursor: '2',
    });
  });

  test('goes on with a tag where the last page ended', async () => {
    const { context, run, played } = at([got('articles?tag=webdev&page=3&per_page=100', [listed])]);
    const args = reads.search_posts.args.parse({ tag: 'webdev', cursor: '3' });
    expect(await run(reads.search_posts.run(context, args))).toMatchObject({
      posts: [{ ref: '3100001' }],
      next_cursor: null,
    });
    expect(played.left()).toEqual([]);
  });

  test('looks back two years at most, and one day at least', async () => {
    for (const [since, top] of [
      ['2020-01-01T00:00:00Z', 730],
      ['2027-01-12T09:00:00Z', 1],
    ]) {
      const { context, run } = at([got(`articles?tag=webdev&top=${top}&page=1&per_page=100`, [])]);
      const args = reads.search_posts.args.parse({ tag: 'webdev', since });
      expect(await run(reads.search_posts.run(context, args))).toEqual({ posts: [], next_cursor: null });
    }
  });

  test.each([{}, { query: 'a', tag: 'b' }, { tag: 'a-b' }, { tag: 'a', most: 1001 }])(
    'refuses the search %j',
    (args) => {
      expect(reads.search_posts.args.safeParse(args).success).toBe(false);
    },
  );

  test('says that an article is gone, and a comment that is deleted', async () => {
    const nothing = { found: false, seen_by_others: false, post: null };
    const missing = at([refused(got('articles/3100001', null), 404, { error: 'not found', status: 404 })]);
    expect(await missing.run(reads.post.run(missing.context, { ref: '3100001' }))).toEqual(nothing);
    const deleted = at([got('comments/3b1', gone)]);
    expect(await deleted.run(reads.post.run(deleted.context, { ref: 'comment:3b1' }))).toEqual(nothing);
  });

  test('reads a comment by its address, and what is below it', async () => {
    const ref = 'https://dev.to/jane_reads/comment/3a0';
    const { context, run } = at([
      got('comments/3a0', first),
      got('comments/3a0', { ...first, children: [answer] }),
    ]);
    expect(await run(reads.post.run(context, { ref }))).toMatchObject({
      found: true,
      post: { ref: 'comment:3a0', conversation_ref: null, in_reply_to: null, text: 'I use Pad.' },
    });
    expect(await run(reads.thread.run(context, { ref }))).toMatchObject({
      replies: [{ ref: 'comment:3b2', in_reply_to: 'comment:3a0' }],
    });
  });

  test('finds the number of an article before it asks for its comments', async () => {
    const { context, run, played } = at([
      got('articles/jane_reads/how-do-you-keep-notes-2k1a', single),
      got('comments?a_id=3100001', []),
    ]);
    expect(await run(reads.thread.run(context, { ref: listed.url }))).toEqual({ replies: [] });
    expect(played.left()).toEqual([]);
  });

  test('takes the pages of the own articles until one is too old', async () => {
    const full = Array.from({ length: 100 }, (_, index) => ({ ...own, id: index + 1 }));
    const { context, run, played } = at([mine(1, full), mine(2, [older, ...full.slice(1)])]);
    const { posts, next_cursor } = await run(
      reads.account_posts.run(context, { since: '2027-01-01T00:00:00Z', cursor: null }),
    );
    expect(posts).toHaveLength(199);
    expect(next_cursor).toBeNull();
    expect(played.left()).toEqual([]);
  });

  test('gives where to go on after five full pages', async () => {
    const full = Array.from({ length: 100 }, (_, index) => ({ ...own, id: index + 1 }));
    const { context, run } = at([1, 2, 3, 4, 5].map((page) => mine(page, full)));
    expect((await run(reads.account_posts.run(context, { cursor: null }))).next_cursor).toBe('6');
  });

  test.each([
    'https://example.com/a/b',
    'https://dev.to/jane_reads',
    'comment:',
    'ftp://dev.to/a/b',
    'words',
  ])('does not take %s for a post', (ref) => {
    expect(reads.post.args.safeParse({ ref }).success).toBe(false);
  });
});

describe('an article to dev.to', () => {
  const takes = (more: object) => writes.send_article.args.safeParse({ ...article, ...more }).success;

  test('says what help from AI there was', () => {
    expect(takes({})).toBe(true);
    expect(takes({ ai_disclosure: undefined })).toBe(false);
  });

  test.each([
    { body_markdown: '---\ntitle: Another\npublished: true\n---\nText' },
    { title: 'a'.repeat(129) },
    { tags: ['a', 'b', 'c', 'd', 'e'] },
    { tags: ['two words'] },
    { canonical_url: 'javascript:alert(1)' },
    { body_markdown: 'a'.repeat(800 * 1024 + 1) },
  ])('is refused before it is sent, case %#', (more) => {
    expect(takes(more)).toBe(false);
  });

  test('is changed by its address, and never by nothing or for a comment', async () => {
    const { context, run, played } = at([
      got('articles/codonic/pad-works-offline-1b', { ...single, id: own.id, url: own.url }),
      sent('PUT', 'articles/3100050', { tags: [] }, { ...single, id: own.id, url: own.url }),
    ]);
    const args = writes.update_article.args.parse({ ref: own.url, tags: [] });
    expect(await run(writes.update_article.run(context, args, write))).toEqual(made);
    expect(played.left()).toEqual([]);
    expect(writes.update_article.args.safeParse({ ref: own.url }).success).toBe(false);
    expect(writes.update_article.args.safeParse({ ref: 'comment:3a0', title: 'a' }).success).toBe(false);
  });

  describe('with a block of settings in its text', () => {
    const block =
      '---\ntitle: "Pad 1.0"\npublished: true\ntags: webdev, notes\ncanonical_url: https://codonic.example/old\n---\nThe text.';
    const kept = {
      ...single,
      id: own.id,
      url: own.url,
      title: 'Pad 1.0',
      description: 'The text.',
      canonical_url: 'https://codonic.example/old',
      tags: ['webdev', 'notes'],
      ai_disclosure_level: 'some_ai',
      body_markdown: block,
    };
    const change = (given: Record<string, unknown>, body: object, answered: object) => {
      const { context, no } = at([sent('PUT', 'articles/3100050', body, answered)]);
      const args = writes.update_article.args.parse({ ref: '3100050', ...given });
      return no(writes.update_article.run(context, args, write));
    };

    test.each([
      ['title', { title: 'Pad 2.0' }, {}],
      ['description', { description: 'Another.' }, {}],
      ['tags', { tags: ['webdev'] }, {}],
      ['canonical_url', { canonical_url: 'https://codonic.example/new' }, {}],
      ['series', { series: 'Pad' }, {}],
      ['ai_disclosure', { ai_disclosure: 'fully_autonomous' }, { ai_disclosure_level: 'fully_autonomous' }],
    ])('is not said to be changed when dev.to kept the old %s', async (name, given, body) => {
      const error = await change(given, name === 'ai_disclosure' ? body : given, kept);
      expect(error).toMatchObject({ kind: 'invalid', happened: 'no' });
      expect((error as Error).message).toContain(name);
      expect((error as Error).message).toContain('block of settings');
    });

    test('is changed where the block says nothing about it, or the same', async () => {
      const given = {
        title: 'Pad 1.0',
        tags: ['notes', 'webdev'],
        cover_image: 'https://codonic.example/a.png',
      };
      const { cover_image: main_image, ...same } = given;
      expect(await change(given, { ...same, main_image }, kept)).toBeNull();
    });

    test('is not needed to see that the disclosure is another one', async () => {
      const error = await change(
        { ai_disclosure: 'some_ai' },
        { ai_disclosure_level: 'some_ai' },
        { ...kept, ai_disclosure_level: 'not_disclosed', body_markdown: 'The text.' },
      );
      expect(error).toMatchObject({ kind: 'invalid' });
    });

    test('may have a tag by its other name when there is no block', async () => {
      const answered = { ...kept, tags: ['javascript'], body_markdown: 'The text.' };
      expect(await change({ tags: ['js'] }, { tags: ['js'] }, answered)).toBeNull();
    });
  });

  test('has no comment: those go out by hand', () => {
    expect(Object.keys(writes)).toEqual(['send_article', 'update_article']);
  });
});

test('the text of a comment is what is read on the page', () => {
  const html =
    '<p>One\ntwo</p>\n\n<ul>\n<li>a</li>\n<li>b &lt;c&gt;</li>\n</ul>\n\n' +
    '<div class="highlight"><pre class="highlight plaintext"><code>if x:\n  y()\n</code></pre></div>';
  expect(textOf(html)).toBe('One two\n\na\nb <c>\n\nif x:\n  y()');
  expect(
    linksInHtml(
      '<a class="comment-mentioned-user" href="https://dev.to/ben">@ben</a> <a href="https://a.example/?b=1&amp;c=2">x</a> <a href="#top">y</a>',
    ),
  ).toEqual(['https://a.example/?b=1&c=2']);
});
