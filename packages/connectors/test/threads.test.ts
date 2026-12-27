import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ConnectionFacts } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/threads/index.ts';
import { readAddress } from '../src/providers/threads/post.ts';

const app = { client_id: '990602627938098', client_secret: 'made-up-app-secret' };
const credential = { access_token: 'made-up-access-token' };
const me = '17841405793187218';
const scopes = [
  'threads_basic',
  'threads_content_publish',
  'threads_manage_replies',
  'threads_read_replies',
  'threads_keyword_search',
];
const connection = { external_id: me, external_name: '@codonic', scopes };
const redirect_uri = 'https://app.superseo.example/connections/callback';
const graph = 'https://graph.threads.com';

const recording = (name: string, ...exchanges: Exchange[]): Recording => ({
  provider: 'threads',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://developers.facebook.com/documentation/threads, December 2026',
  exchanges,
});

const token = 'access_token=[hidden]';
const got = (path: string, query: Record<string, string | number>, json: unknown): Exchange => {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) params.append(name, String(value));
  return {
    request: { method: 'GET', url: `${graph}/${path}?${params}&${token}` },
    response: { status: 200, headers: { 'content-type': 'application/json' }, json },
  };
};
const sent = (path: string, body: unknown, json: unknown, query = `?${token}`): Exchange => ({
  request: { method: 'POST', url: `${graph}/${path}${query}`, body },
  response: { status: 200, headers: { 'content-type': 'application/json' }, json },
});
const refused = (exchange: Exchange, status: number, json: unknown): Exchange => ({
  ...exchange,
  response: { status, headers: { 'content-type': 'application/json' }, json },
});

const top =
  'id,text,username,permalink,timestamp,media_type,link_attachment_url,topic_tag,has_replies,is_quote_post';
const all = `${top},is_reply,root_post,replied_to`;
/** The lists of answers know no page behind the preview. */
const inReplies = all.replace('link_attachment_url,', '');

const question = {
  id: '18000000000000001',
  text: 'Which app keeps notes beside a web page?',
  username: 'jane.reads',
  permalink: 'https://www.threads.com/@jane.reads/post/DAb1',
  timestamp: '2027-01-12T08:00:00+0000',
  media_type: 'TEXT_POST',
  topic_tag: 'Reading',
  has_replies: true,
  is_reply: false,
  is_quote_post: false,
};
const ours = {
  id: '18000000000000002',
  text: 'Pad 1.4 works offline.',
  username: 'codonic',
  permalink: 'https://www.threads.com/@codonic/post/DAb2',
  timestamp: '2027-01-11T15:00:00+0000',
  media_type: 'TEXT_POST',
  link_attachment_url: 'https://pad.codonic.example/1-4',
  has_replies: false,
  is_quote_post: false,
};
const read = {
  id: question.id,
  url: question.permalink,
  text: question.text,
  author: 'jane.reads',
  created_at: '2027-01-12T08:00:00.000Z',
  media: 'text_post',
  link: null,
  topic: 'Reading',
  has_replies: true,
  is_reply: false,
  is_quote: false,
  root_id: null,
  replied_to_id: null,
};
const readOurs = {
  ...read,
  id: ours.id,
  url: ours.permalink,
  text: ours.text,
  author: 'codonic',
  created_at: '2027-01-11T15:00:00.000Z',
  link: ours.link_attachment_url,
  topic: null,
  has_replies: false,
};
const cursors = (after: string) => ({ cursors: { before: 'before', after } });

const member = got('v1.0/me', { fields: 'id,username' }, { id: me, username: 'codonic' });
const limitOf = (posts: number, replies: number) =>
  got(
    `v1.0/${me}/threads_publishing_limit`,
    { fields: 'quota_usage,config,reply_quota_usage,reply_config' },
    {
      data: [
        {
          quota_usage: posts,
          config: { quota_total: 250, quota_duration: 86_400 },
          reply_quota_usage: replies,
          reply_config: { quota_total: 1000, quota_duration: 86_400 },
        },
      ],
    },
  );

const roomFor = (of: 'posts' | 'replies', used = 3) =>
  of === 'posts'
    ? got(
        `v1.0/${me}/threads_publishing_limit`,
        { fields: 'quota_usage,config' },
        { data: [{ quota_usage: used, config: { quota_total: 250, quota_duration: 86_400 } }] },
      )
    : got(
        `v1.0/${me}/threads_publishing_limit`,
        { fields: 'reply_quota_usage,reply_config' },
        { data: [{ reply_quota_usage: used, reply_config: { quota_total: 1000, quota_duration: 86_400 } }] },
      );
const probe = (data: unknown[]) =>
  got(
    'v1.0/keyword_search',
    { q: 'today', search_mode: 'KEYWORD', search_type: 'RECENT', fields: all, limit: 10 },
    { data },
  );

/** 90 days after the moment of the tests. */
const until = Date.parse('2027-04-12T09:00:00Z') / 1000;
const facts = (granted: readonly string[] = scopes): Exchange => ({
  request: {
    method: 'GET',
    url: `${graph}/v1.0/debug_token?${token}&input_token=${encodeURIComponent('[hidden]')}`,
  },
  response: {
    status: 200,
    headers: { 'content-type': 'application/json' },
    json: {
      data: {
        type: 'USER',
        application: 'SuperSEO',
        data_access_expires_at: until,
        is_valid: true,
        scopes: granted,
        user_id: me,
      },
    },
  },
});
const long = { access_token: '[hidden]', token_type: 'bearer', expires_in: 5_184_000 };
const code = sent(
  'oauth/access_token',
  {
    client_id: app.client_id,
    client_secret: '[hidden]',
    grant_type: 'authorization_code',
    redirect_uri,
    code: 'AQBx-made-up',
  },
  { access_token: '[hidden]', token_type: 'bearer', user_id: 17_841 },
  '',
);
const exchanged: Exchange = {
  request: {
    method: 'GET',
    url: `${graph}/access_token?grant_type=th_exchange_token&client_secret=[hidden]&${token}`,
  },
  response: { status: 200, headers: { 'content-type': 'application/json' }, json: long },
};
const renewed = got('refresh_access_token', { grant_type: 'th_refresh_token' }, long);

const container = '17889615691921648';
const made = { id: '18000000000000009' };
const text = 'Pad works offline now.';
const url = 'https://www.threads.com/@codonic/post/DAb9';
const statusOf = (status: string, more: Record<string, string> = {}) =>
  got(`v1.0/${container}`, { fields: 'status,error_message' }, { status, id: container, ...more });
const begun = (body: Record<string, string>) =>
  sent(`v1.0/${me}/threads`, { media_type: 'TEXT', ...body }, { id: container });
const published = sent(`v1.0/${me}/threads_publish`, { creation_id: container }, made);
const address = got(`v1.0/${made.id}`, { fields: 'id,permalink' }, { ...made, permalink: url });
/** A minute before the write began. */
const since = Date.parse('2027-01-12T08:59:00Z') / 1000;
const ownSince = (list: 'threads' | 'replies', data: unknown[]) =>
  got(
    `v1.0/${me}/${list}`,
    { fields: list === 'threads' ? top : inReplies, since, limit: 100 },
    { data, paging: cursors('after') },
  );

const answered = {
  id: '18000000000000011',
  text: 'Does it work offline?',
  username: 'jane.reads',
  permalink: 'https://www.threads.com/@jane.reads/post/DAb3',
  timestamp: '2027-01-12T08:30:00+0000',
  media_type: 'TEXT_POST',
  has_replies: false,
  is_reply: true,
  is_reply_owned_by_me: false,
  root_post: { id: ours.id },
  replied_to: { id: ours.id },
};
const readAnswer = {
  ...read,
  id: answered.id,
  url: answered.permalink,
  text: answered.text,
  created_at: '2027-01-12T08:30:00.000Z',
  topic: null,
  has_replies: false,
  is_reply: true,
  root_id: ours.id,
  replied_to_id: ours.id,
};
const kindOf = (id: string, is_reply: boolean) =>
  got(`v1.0/${id}`, { fields: 'id,is_reply' }, { id, is_reply });
const under = (
  id: string,
  list: 'replies' | 'conversation',
  data: unknown[],
  next: string | null,
  after?: string,
) =>
  got(
    `v1.0/${id}/${list}`,
    {
      fields: `${inReplies},is_reply_owned_by_me`,
      reverse: 'true',
      ...(after === undefined ? {} : { after }),
    },
    { data, ...(next === null ? {} : { paging: cursors(next) }) },
  );

describeConnector(connector, {
  credential,
  app,
  connection,
  check: {
    recording: recording('the member and their quota', member, limitOf(25, 10), probe([question])),
    works: ['posts.search', 'posts.read', 'replies.read', 'posts.write', 'replies.write'],
  },
  connect: {
    given: { code: 'AQBx-made-up#_', state: 'the-state-of-this-consent' },
    recording: recording('a consent', code, exchanged, member, facts()),
    grant: {
      credential: { access_token: '[hidden]' },
      // A day before the 60 days are over: a token that has ended cannot be renewed.
      expires_at: new Date('2027-03-12T09:00:00Z'),
      ends_at: new Date('2027-04-12T09:00:00Z'),
      external_id: me,
      external_name: '@codonic',
      scopes,
      can_write: true,
      resources: [],
    },
  },
  renew: {
    recording: recording('a new token', renewed, facts()),
    renewal: {
      credential: { access_token: '[hidden]' },
      expires_at: new Date('2027-03-12T09:00:00Z'),
      ends_at: new Date('2027-04-12T09:00:00Z'),
    },
  },
  reads: {
    search_posts: {
      args: { query: 'notes beside', since: '2027-01-10T00:00:00Z' },
      recording: recording(
        'a search',
        got(
          'v1.0/keyword_search',
          {
            q: 'notes beside',
            search_mode: 'KEYWORD',
            search_type: 'RECENT',
            fields: all,
            since: Date.parse('2027-01-10T00:00:00Z') / 1000,
            limit: 100,
          },
          { data: [question] },
        ),
      ),
      answer: { posts: [read] },
      needs: ['data', 'data.0.id', 'data.0.timestamp', 'data.0.media_type'],
    },
    account_posts: {
      args: { since: '2027-01-01T00:00:00Z', until: '2027-01-12T00:00:00Z', most: 300 },
      recording: recording(
        'two pages, and an empty one',
        ...[
          { after: null, data: [ours], next: 'page-2' },
          { after: 'page-2', data: [{ ...ours, id: '18000000000000003' }], next: 'page-3' },
          { after: 'page-3', data: [], next: null },
        ].map(({ after, data, next }) =>
          got(
            `v1.0/${me}/threads`,
            {
              fields: top,
              since: Date.parse('2027-01-01T00:00:00Z') / 1000,
              until: Date.parse('2027-01-12T00:00:00Z') / 1000,
              limit: 100,
              ...(after === null ? {} : { after }),
            },
            { data, ...(next === null ? {} : { paging: cursors(next) }) },
          ),
        ),
      ),
      answer: { posts: [readOurs, { ...readOurs, id: '18000000000000003' }], next_cursor: null },
      needs: ['data'],
    },
    post: {
      args: { post_id: question.id },
      recording: recording('one post', got(`v1.0/${question.id}`, { fields: all }, question)),
      answer: read,
      needs: ['id', 'timestamp', 'media_type'],
    },
    find_post: {
      args: {
        url: 'https://www.threads.net/@jane.reads/post/DAb1?xmt=AQ',
        text: 'Which app keeps #notes beside a web page?',
      },
      recording: recording(
        'the post among two',
        got(
          'v1.0/keyword_search',
          {
            q: 'Which app keeps notes beside a',
            search_mode: 'KEYWORD',
            search_type: 'RECENT',
            fields: all,
            author_username: 'jane.reads',
            limit: 100,
          },
          { data: [ours, question] },
        ),
      ),
      answer: read,
      needs: ['data', 'data.1.id'],
    },
    thread: {
      args: { post_id: ours.id },
      recording: recording(
        'the answers of two people and one of our own',
        kindOf(ours.id, false),
        under(
          ours.id,
          'conversation',
          [answered, { ...answered, ...made, is_reply_owned_by_me: true }],
          'page-2',
        ),
        under(ours.id, 'conversation', [{ ...answered, id: '18000000000000012' }], 'page-3', 'page-2'),
        under(ours.id, 'conversation', [], null, 'page-3'),
      ),
      answer: { posts: [readAnswer, { ...readAnswer, id: '18000000000000012' }], next_cursor: null },
      needs: ['data'],
    },
  },
  writes: {
    send_post: {
      args: { text, link: 'https://pad.codonic.example/1-4' },
      recording: recording(
        'a post that is ready at the second look',
        roomFor('posts'),
        begun({ text, link_attachment: 'https://pad.codonic.example/1-4' }),
        statusOf('IN_PROGRESS'),
        statusOf('FINISHED'),
        published,
        address,
      ),
      answer: { id: made.id, url },
      found: recording(
        'it is there',
        ownSince('threads', [ours, { ...ours, ...made, text: `${text} `, permalink: url }]),
      ),
      not_found: recording('it is not there', ownSince('threads', [ours])),
    },
    send_reply: {
      args: { post_id: question.id, text: 'Pad does.' },
      recording: recording(
        'an answer',
        roomFor('replies'),
        begun({ text: 'Pad does.', reply_to_id: question.id }),
        statusOf('FINISHED'),
        published,
        address,
      ),
      answer: { id: made.id, url },
      found: recording(
        'it is there',
        ownSince('replies', [
          { ...ours, ...made, text: 'Pad does.', permalink: url, replied_to: { id: question.id } },
        ]),
      ),
      // The same words under another post are another answer.
      not_found: recording(
        'it is not there',
        ownSince('replies', [{ ...ours, text: 'Pad does.', replied_to: { id: '18000000000000077' } }]),
      ),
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
      app,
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

describe('the consent of Threads', () => {
  test('asks for five permissions', async () => {
    const { context } = at([]);
    const { url: page } = await connector.connect.start(context, {
      redirect_uri,
      state: 'state-1',
      can_write: true,
    });
    expect(page).toMatch(/^https:\/\/threads\.com\/oauth\/authorize\?/);
    expect(Object.fromEntries(new URL(page).searchParams)).toEqual({
      client_id: app.client_id,
      redirect_uri,
      scope: scopes.join(','),
      response_type: 'code',
      state: 'state-1',
    });
  });

  test('may only read when the member left out the posts', async () => {
    const { context, run } = at([code, exchanged, member, facts(['threads_basic'])]);
    const grant = connector.connect.finish(context, { params: { code: 'AQBx-made-up' }, redirect_uri });
    expect(await run(grant)).toMatchObject({ can_write: false, scopes: ['threads_basic'] });
  });

  test('tells a member who said no, a used code and a wrong app apart', async () => {
    const finish = (params: Record<string, string>, exchanges: Exchange[]) => {
      const { context, no } = at(exchanges);
      return no(connector.connect.finish(context, { params, redirect_uri }));
    };
    const given = { code: 'AQBx-made-up' };
    expect(
      await finish({ error: 'access_denied', error_description: 'The user denied your request' }, []),
    ).toMatchObject({ kind: 'forbidden', code: 'access_denied' });
    const answered = (error_message: string) =>
      refused(code, 400, { error_type: 'OAuthException', code: 400, error_message });
    expect(await finish(given, [answered('Matching code was not found or was already used')])).toMatchObject({
      kind: 'credential_refused',
    });
    expect(await finish(given, [answered('Invalid client_secret')])).toMatchObject({ kind: 'app_refused' });
  });

  test('keeps a new token when nobody can say how long the consent lasts', async () => {
    const { context, run } = at([
      renewed,
      refused(facts(), 400, { error: { message: 'The App_id did not match', code: 100 } }),
    ]);
    const ends_at = new Date('2027-02-01T00:00:00Z');
    expect(await run(connector.renew(context, { ends_at }))).toMatchObject({
      credential: { access_token: '[hidden]' },
      ends_at,
    });
  });
});

describe('what Threads refuses', () => {
  test.each([
    ['credential_refused', 400, 190, undefined, 'Error validating access token: it has expired'],
    ['app_refused', 400, 190, undefined, 'Error validating application. It was deleted'],
    ['app_refused', 400, 101, undefined, 'Missing client ID'],
    ['forbidden', 400, 10, undefined, 'The application does not have permission for this action'],
    ['forbidden', 400, 200, undefined, 'It needs threads_content_publish'],
    ['quota_spent', 400, 9, 2_207_042, 'The most posts were reached'],
    ['invalid', 400, 100, undefined, 'The text is too long'],
  ])('is told apart: %s for %i and %i', async (kind, status, number, error_subcode, message) => {
    const { context, no } = at([
      roomFor('posts'),
      refused(begun({ text }), status, {
        error: { message, type: 'OAuthException', code: number, error_subcode },
      }),
    ]);
    expect(await no(connector.writes.send_post.run(context, { text }, write))).toMatchObject({
      kind,
      happened: 'no',
    });
  });

  test('is asked for again when it was too much at once', async () => {
    const one = got(`v1.0/${question.id}`, { fields: all }, question);
    const { context, run } = at([refused(one, 400, { error: { message: 'Too many calls', code: 4 } }), one]);
    expect(await run(connector.reads.post.run(context, { post_id: question.id }))).toEqual(read);
  });

  test('is null for a post that is gone', async () => {
    const one = got(`v1.0/${question.id}`, { fields: all }, question);
    const { context, run } = at([
      refused(one, 400, { error: { message: 'It does not exist', code: 100, error_subcode: 33 } }),
    ]);
    expect(await run(connector.reads.post.run(context, { post_id: question.id }))).toBeNull();
  });
});

describe('a post of Threads', () => {
  test.each([
    ['posts', 250],
    ['replies', 1000],
  ] as const)('is not begun when the %s of 24 hours are used up', async (of, used) => {
    const { context, no, played } = at([roomFor(of, used)]);
    const work =
      of === 'posts'
        ? connector.writes.send_post.run(context, { text }, write)
        : connector.writes.send_reply.run(context, { text, post_id: question.id }, write);
    expect(await no(work)).toMatchObject({ kind: 'quota_spent', happened: 'no' });
    expect(played.left()).toEqual([]);
  });

  test('with a tag is found again, though Threads keeps it without its sign', async () => {
    const args = { text: 'Pad works offline now. #notes' };
    const { context, run } = at([
      ownSince('threads', [ours, { ...ours, ...made, text: 'Pad works offline now. notes', permalink: url }]),
    ]);
    const found = connector.writes.send_post.find?.(context, args, { ...write, since: context.clock.now() });
    expect(await run(found ?? Promise.reject())).toEqual({ id: made.id, url });
  });

  test('is refused before it is approved when it is too long or has too many links', () => {
    const takes = (given: { text: string; link?: string }) =>
      connector.writes.send_post.args.safeParse(given).success;
    expect(takes({ text: 'a'.repeat(500) })).toBe(true);
    expect(takes({ text: 'a'.repeat(501) })).toBe(false);
    // An emoji counts as its four bytes.
    expect(takes({ text: `${'a'.repeat(496)}👾` })).toBe(true);
    expect(takes({ text: `${'a'.repeat(497)}👾` })).toBe(false);
    const five = 'www.a.example www.b.example www.c.example www.d.example https://e.example/x';
    expect(takes({ text: five })).toBe(true);
    // The same one twice is one.
    expect(takes({ text: `${five} www.a.example.`, link: 'https://e.example/x' })).toBe(true);
    expect(takes({ text: five, link: 'https://f.example' })).toBe(false);
    expect(
      connector.writes.send_reply.args.safeParse({ post_id: question.id, text: `${five} www.f.example` })
        .success,
    ).toBe(false);
  });

  test('says why it could not be prepared', async () => {
    const { context, no } = at([
      roomFor('posts'),
      begun({ text }),
      statusOf('ERROR', { error_message: 'UNKNOWN' }),
    ]);
    expect(await no(connector.writes.send_post.run(context, { text }, write))).toMatchObject({
      kind: 'invalid',
      code: 'ERROR',
      message: expect.stringContaining('UNKNOWN'),
    });
  });

  test('is given up before the time of a write is over', async () => {
    const { context, clock, no, played } = at([
      roomFor('posts'),
      begun({ text }),
      ...Array.from({ length: 6 }, () => statusOf('IN_PROGRESS')),
    ]);
    const began = clock.now().getTime();
    expect(await no(connector.writes.send_post.run(context, { text }, write))).toMatchObject({
      kind: 'unavailable',
      happened: 'unknown',
    });
    expect(played.left()).toEqual([]);
    expect(clock.now().getTime() - began).toBeLessThan(60_000);
  });

  test('is published once more when the answer was lost, and is the same post', async () => {
    const { context, run } = at([
      roomFor('posts'),
      begun({ text }),
      statusOf('FINISHED'),
      refused(published, 500, { error: { message: 'Try again', code: 2 } }),
      published,
      got(`v1.0/${made.id}`, { fields: 'id,permalink' }, made),
    ]);
    // An address is missing for a post that Threads has flagged.
    expect(await run(connector.writes.send_post.run(context, { text }, write))).toEqual({
      id: made.id,
      url: null,
    });
  });
});

describe('the answers under a post of Threads', () => {
  const { thread } = connector.reads;

  test('are those right below it when it is an answer itself', async () => {
    const { context, run } = at([kindOf(ours.id, true), under(ours.id, 'replies', [answered], null)]);
    const args = thread.args.parse({ post_id: ours.id });
    expect(await run(thread.run(context, args))).toEqual({ posts: [readAnswer], next_cursor: null });
  });

  test('stop at what is known already, and at the most that is wanted', async () => {
    const old = { ...answered, id: '18000000000000013', timestamp: '2027-01-11T16:00:00+0000' };
    const known = at([kindOf(ours.id, false), under(ours.id, 'conversation', [answered, old], 'page-2')]);
    const since = thread.args.parse({ post_id: ours.id, since: '2027-01-12T00:00:00Z' });
    expect(await known.run(thread.run(known.context, since))).toEqual({
      posts: [readAnswer],
      next_cursor: null,
    });
    const full = at([kindOf(ours.id, false), under(ours.id, 'conversation', [answered], 'page-2')]);
    const most = thread.args.parse({ post_id: ours.id, most: 1 });
    expect(await full.run(thread.run(full.context, most))).toMatchObject({ next_cursor: 'page-2' });
  });
});

describe('an address of Threads', () => {
  test.each([
    ['https://www.threads.com/@jane.reads/post/DAb1', { author: 'jane.reads', code: 'DAb1' }],
    ['https://threads.net/@jane.reads/post/DA-b_1/?x=1', { author: 'jane.reads', code: 'DA-b_1' }],
    ['https://www.threads.com/t/DAb1', { author: null, code: 'DAb1' }],
    ['https://www.threads.com/@jane.reads', null],
    ['https://threads.com.evil.example/@jane.reads/post/DAb1', null],
    ['no address', null],
  ])('%s', (address, names) => {
    expect(readAddress(address)).toEqual(names);
  });

  test('of a post that the search does not show sends the answer to a person', async () => {
    const { context, no } = at([
      got(
        'v1.0/keyword_search',
        {
          q: 'Which app',
          search_mode: 'KEYWORD',
          search_type: 'RECENT',
          fields: all,
          author_username: 'jane.reads',
          limit: 100,
        },
        { data: [ours] },
      ),
    ]);
    const { find_post } = connector.reads;
    expect(find_post.args.safeParse({ url: 'https://www.threads.com/@jane', text: 'Hi' }).success).toBe(
      false,
    );
    const args = find_post.args.parse({ url: question.permalink, text: 'Which app' });
    expect(await no(find_post.run(context, args))).toMatchObject({
      kind: 'not_found',
      message: expect.stringContaining('by hand'),
    });
  });
});

test('no day of Threads has more calls than a member may search', () => {
  for (const { amount, burst, per_ms } of connector.limits) {
    expect(per_ms).toBe(86_400_000);
    expect(amount + burst).toBeLessThanOrEqual(2_200);
  }
});

describe('the check of Threads', () => {
  test.each([
    ['its own posts alone', [{ ...ours, text: 'Out today' }]],
    ['nothing', []],
  ])('does not call the search working when it finds %s', async (_, data) => {
    const { context, run } = at([member, limitOf(0, 0), probe(data)]);
    expect((await run(connector.check(context))).capabilities).toMatchObject({
      'posts.search': { state: 'refused', reason: expect.stringContaining('approved') },
      'posts.write': { state: 'works' },
    });
  });

  test('says what the member did not agree to', async () => {
    const { context, run } = at([member], { scopes: ['threads_basic'] });
    expect(await run(connector.check(context))).toMatchObject({
      quota_used: null,
      capabilities: { 'posts.read': { state: 'works' }, 'posts.write': { state: 'refused' } },
    });
  });

  test('says how much of a day is used, and when posts are refused', async () => {
    const used = at([member, limitOf(50, 900), probe([question])]);
    expect(await used.run(connector.check(used.context))).toMatchObject({ quota_used: 0.9 });
    const taken = at([
      member,
      refused(limitOf(0, 0), 403, { error: { message: 'It needs a permission', code: 10 } }),
      probe([question]),
    ]);
    expect(await taken.run(connector.check(taken.context))).toMatchObject({
      quota_used: null,
      capabilities: { 'posts.search': { state: 'works' }, 'replies.write': { state: 'refused' } },
    });
  });
});
