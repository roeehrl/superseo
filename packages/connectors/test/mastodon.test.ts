import { createTestClock, createTestIds, type TestClock } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ConnectionFacts } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import { linksOf, textOf } from '../src/providers/mastodon/html.ts';
import connector from '../src/providers/mastodon/index.ts';
import {
  answered,
  app,
  credential,
  get,
  host,
  mina,
  next,
  omar,
  recorded,
  send,
  status,
} from './mastodon.recordings.ts';

const redirect = 'https://app.superseo.example/connections/callback';

const askedAt = '2027-01-12T08:10:00.000Z';
const asked = status(omar, '900', {
  at: askedAt,
  content:
    '<p>Which tool shows how AI answers name a shop?</p><p><a href="https://social.example/tags/seo" class="mention hashtag" rel="tag">#<span>SEO</span></a> <a href="https://shop.example/guide?a=1&amp;b=2" rel="nofollow noopener" target="_blank"><span class="invisible">https://</span><span class="ellipsis">shop.example/guide</span><span class="invisible">?a=1&amp;b=2</span></a></p>',
  more: { tags: [{ name: 'seo', url: 'https://social.example/tags/seo' }] },
});
const askedAnswer = answered(
  omar,
  '900',
  'Which tool shows how AI answers name a shop?\n\n#SEO https://shop.example/guide?a=1&b=2',
  askedAt,
  { links: ['https://shop.example/guide?a=1&b=2'], tags: ['seo'] },
);

const minaAt = '2027-01-12T08:20:00.000Z';
const minaStatus = status(mina, '910', {
  at: minaAt,
  content: '<p>We measure it by hand</p>',
  more: { in_reply_to_id: '900' },
});
const minaAnswer = answered(mina, '910', 'We measure it by hand', minaAt, {
  conversation_ref: null,
  in_reply_to: '900',
});
const replyAt = '2027-01-12T08:30:00.000Z';
const omarStatus = status(omar, '920', {
  at: replyAt,
  content: '<p>How long does that take?</p>',
  more: { in_reply_to_id: '910' },
});
const omarAnswer = answered(omar, '920', 'How long does that take?', replyAt, {
  conversation_ref: null,
  in_reply_to: '910',
});
const olderAt = '2027-01-10T10:00:00.000Z';
const older = status(omar, '700', { at: olderAt, content: '<p>An older question</p>' });
const secret = status(omar, '930', {
  at: replyAt,
  content: '<p>Between us</p>',
  more: { visibility: 'direct' },
});

const tagPath = '/api/v1/timelines/tag/seo';
const tagged = { 'any[]': 'geo', since_id: '600', limit: 40 };
const ownPath = '/api/v1/accounts/101/statuses';
const own = { exclude_reblogs: true, limit: 40 };
const noticesPath = '/api/v1/notifications';
const noticesOf = (type: string) => ({ 'types[]': type, include_filtered: true, limit: 80 });
const notice = (id: string, at: string, of: object) => ({
  id,
  type: 'mention',
  created_at: at,
  account: omar,
  group_key: `ungrouped-${id}`,
  ...of,
});
const verify = '/api/v1/accounts/verify_credentials';
const used = {
  headers: {
    'x-ratelimit-limit': '300',
    'x-ratelimit-remaining': '225',
    'x-ratelimit-reset': '2027-01-12T09:05:00.000000Z',
  },
};
const checks = [
  get(verify, {}, { ...mina, source: {} }, used),
  get(
    '/api/v2/search',
    { q: 'hello', type: 'statuses', limit: 1 },
    { accounts: [], statuses: [], hashtags: [] },
  ),
  get(noticesPath, { 'types[]': 'mention', limit: 1 }, []),
];

const text = 'We do: https://codonic.example/ai';
const madeAt = '2027-01-12T09:00:01.000Z';
const written = (id: string, more: object = {}) =>
  status(mina, id, { at: madeAt, content: '<p>We do: https://codonic.example/ai</p>', more: { ...more } });
const source = (id: string, words = text, spoiler_text = '') =>
  get(`/api/v1/statuses/${id}/source`, {}, { id, text: words, spoiler_text });
const made = { ref: '1000', url: 'https://social.example/@mina/1000' };
const oldPost = status(mina, '650', { at: olderAt, content: '<p>From the week before</p>' });

const instance = {
  domain: host,
  title: 'A server of the tests',
  version: '4.5.2',
  source_url: 'https://github.com/mastodon/mastodon',
  languages: ['en'],
  configuration: {
    statuses: { max_characters: 500, max_media_attachments: 4, characters_reserved_per_url: 23 },
  },
  rules: [
    { id: '1', text: 'No advertising', hint: 'Not even for your own product' },
    { id: '2', text: 'Be kind' },
  ],
};

describeConnector(connector, {
  credential,
  app,
  connection: {
    host,
    external_id: mina.id,
    external_name: `@mina@${host}`,
    scopes: ['read', 'write:statuses'],
  },
  check: {
    recording: recorded('the account, a search and the notices', ...checks),
    works: ['posts.read', 'posts.search', 'mentions.read', 'posts.write'],
  },
  reads: {
    hashtag_posts: {
      args: { tag: '#seo', any: ['geo'], newer_than: '600', since: '2027-01-11T00:00:00Z' },
      recording: recorded(
        'two pages of a hashtag, the second far enough back',
        get(tagPath, tagged, [secret, asked], next(tagPath, '900')),
        get(tagPath, { ...tagged, max_id: '900' }, [older], next(tagPath, '700')),
      ),
      answer: { posts: [askedAnswer], next_cursor: null },
      needs: ['0.id', '0.content', '0.created_at', '0.account.acct', '0.visibility'],
    },
    search_posts: {
      args: { query: 'ai answers' },
      recording: recorded(
        'a search, and the end of it',
        get('/api/v2/search', { q: 'ai answers', type: 'statuses', limit: 40 }, { statuses: [asked, older] }),
        get('/api/v2/search', { q: 'ai answers', type: 'statuses', limit: 40, offset: 40 }, { statuses: [] }),
      ),
      answer: {
        posts: [askedAnswer, answered(omar, '700', 'An older question', olderAt)],
        next_cursor: null,
      },
      needs: ['statuses'],
    },
    post: {
      args: { ref: 'https://social.example/@omar/900' },
      recording: recorded(
        'a post for a stranger, and for the member',
        get('/api/v1/statuses/900', {}, asked),
        get('/api/v1/statuses/900', {}, asked),
      ),
      answer: { found: true, seen_by_others: true, post: askedAnswer },
      needs: ['id', 'content', 'uri', 'visibility'],
    },
    thread: {
      args: { ref: '910' },
      recording: recorded(
        'a reply with what it answers and what answers it',
        get('/api/v1/statuses/910/context', {}, { ancestors: [asked], descendants: [omarStatus, secret] }),
      ),
      answer: { ancestors: [askedAnswer], replies: [omarAnswer] },
      needs: ['ancestors', 'descendants', 'descendants.0.id'],
    },
    account: {
      args: {},
      recording: recorded('the account', get(verify, {}, mina)),
      answer: {
        ref: '101',
        handle: `mina@${host}`,
        name: 'Mina',
        description: 'I make Codonic',
        url: 'https://social.example/@mina',
        created_at: '2023-05-02T00:00:00.000Z',
        followers: 230,
        following: 88,
        posts: 412,
        last_posted_on: '2027-01-12',
        is_bot: false,
        is_locked: false,
        is_limited: false,
        is_suspended: false,
        moved_to: null,
      },
      needs: ['id', 'acct', 'created_at', 'statuses_count'],
    },
    account_posts: {
      args: { since: '2027-01-12T00:00:00Z' },
      recording: recorded(
        'two pages, the second far enough back',
        get(ownPath, own, [minaStatus], next(ownPath, '910')),
        get(ownPath, { ...own, max_id: '910' }, [oldPost], next(ownPath, '650')),
      ),
      answer: { posts: [minaAnswer], next_cursor: null },
      needs: ['0.id', '0.content'],
    },
    mentions: {
      args: {},
      recording: recorded(
        'a reply, a direct message and a mention',
        get(noticesPath, noticesOf('mention'), [
          notice('55', replyAt, { status: omarStatus }),
          notice('54', replyAt, { status: secret }),
          notice('53', askedAt, { status: asked }),
        ]),
      ),
      answer: {
        mentions: [
          { notice_ref: '55', kind: 'reply', seen_at: replyAt, post: omarAnswer },
          { notice_ref: '53', kind: 'mention', seen_at: askedAt, post: askedAnswer },
        ],
        next_cursor: null,
      },
      needs: ['0.id', '0.type', '0.created_at', '0.status.id'],
    },
    warnings: {
      args: { newer_than: '40' },
      recording: recorded(
        'a post that the moderators removed',
        get(noticesPath, { ...noticesOf('moderation_warning'), since_id: '40' }, [
          notice('60', replyAt, {
            type: 'moderation_warning',
            moderation_warning: {
              id: '7',
              action: 'delete_statuses',
              text: 'This is advertising',
              status_ids: ['910'],
              target_account: mina,
              appeal: null,
              created_at: replyAt,
            },
          }),
          // A server that does not know the type answers with others.
          notice('59', replyAt, { type: 'favourite', status: minaStatus }),
        ]),
      ),
      answer: {
        warnings: [
          {
            notice_ref: '60',
            warned_at: replyAt,
            action: 'delete_statuses',
            text: 'This is advertising',
            post_refs: ['910'],
          },
        ],
        next_cursor: null,
      },
      needs: ['0.id', '0.type', '0.moderation_warning.action'],
    },
    server: {
      args: {},
      recording: recorded('the server with its rules', get('/api/v2/instance', {}, instance)),
      answer: {
        domain: host,
        title: 'A server of the tests',
        version: '4.5.2',
        languages: ['en'],
        max_characters: 500,
        characters_per_link: 23,
        rules: [
          { ref: '1', text: 'No advertising', hint: 'Not even for your own product' },
          { ref: '2', text: 'Be kind', hint: '' },
        ],
      },
      needs: ['rules', 'configuration.statuses.max_characters', 'domain'],
    },
  },
  writes: {
    send_post: {
      args: { text, language: 'en', content_note: 'A tool of mine' },
      recording: recorded(
        'a post with a content note',
        send(
          '/api/v1/statuses',
          { status: text, visibility: 'public', spoiler_text: 'A tool of mine', language: 'en' },
          written('1000', { spoiler_text: 'A tool of mine' }),
        ),
      ),
      answer: made,
      found: recorded(
        'a reply with the text, another note, and ours',
        get(ownPath, own, [
          written('1002', { in_reply_to_id: '900' }),
          written('1001'),
          written('1000', { spoiler_text: 'A tool of mine' }),
          oldPost,
        ]),
        source('1001'),
        source('1000', text, 'A tool of mine'),
      ),
      not_found: recorded(
        'a post that was deleted meanwhile, and another one',
        get(ownPath, own, [written('1001'), written('1003'), oldPost]),
        get('/api/v1/statuses/1001/source', {}, { error: 'Record not found' }, { status: 404 }),
        source('1003', 'Something else'),
      ),
    },
    send_reply: {
      args: { to: '920', text },
      recording: recorded(
        'a reply as public as what it answers',
        get('/api/v1/statuses/920', {}, { ...omarStatus, visibility: 'unlisted' }),
        send(
          '/api/v1/statuses',
          { status: text, visibility: 'unlisted', in_reply_to_id: '920' },
          written('1000', { in_reply_to_id: '920', visibility: 'unlisted' }),
        ),
      ),
      answer: made,
      found: recorded(
        'our reply on the second page',
        get(ownPath, own, [written('1001')]),
        get(ownPath, { ...own, max_id: '1001' }, [written('1000', { in_reply_to_id: '920' }), oldPost]),
        // The same words in a post that answers nothing, while what ours answers is still there.
        source('1001'),
        get('/api/v1/statuses/920', {}, omarStatus),
        source('1000'),
      ),
      not_found: recorded(
        'the same text under another post, and no more',
        get(ownPath, own, [written('1001', { in_reply_to_id: '900' })]),
        get(ownPath, { ...own, max_id: '1001' }, []),
      ),
    },
  },
  connect: {
    given: { code: 'made-up-code' },
    keep: { verifier: 'made-up-verifier' },
    recording: recorded(
      'a token, and whose it is',
      send(
        '/oauth/token',
        {
          grant_type: 'authorization_code',
          code: 'made-up-code',
          redirect_uri: redirect,
          code_verifier: '[hidden]',
          client_id: app.client_id,
          client_secret: '[hidden]',
        },
        { access_token: '[hidden]', token_type: 'Bearer', scope: 'read', created_at: 1_799_744_400 },
      ),
      get(verify, {}, mina),
    ),
    grant: {
      external_id: '101',
      external_name: `@mina@${host}`,
      scopes: ['read'],
      can_write: false,
      expires_at: null,
      ends_at: null,
      resources: [],
    },
  },
});

// ------------------------------------------------------------------------------- what the suite does not ask

const connection: ConnectionFacts = {
  id: 'a0000000-0000-4000-8000-000000000001',
  host,
  external_id: mina.id,
  external_name: `@mina@${host}`,
  scopes: ['read', 'write:statuses'],
  can_write: true,
  granted_resources: [],
  selected_resources: [],
};

function play(exchanges: Exchange[], of: Partial<ConnectionFacts> = {}) {
  const played = replay(recorded('one test', ...exchanges));
  const clock: TestClock = createTestClock();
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
      connection: { ...connection, ...of },
      credential,
      app,
    },
  );
  const run = <Result>(work: Promise<Result>) => drive(clock, work);
  const { reads, writes, connect } = connector;
  const at = { key: 'placement-1' };
  return {
    played,
    context,
    check: () => run(connector.check(context)),
    post: (ref: string) => run(reads.post.run(context, reads.post.args.parse({ ref }))),
    account: (account: string) => run(reads.account.run(context, reads.account.args.parse({ account }))),
    tagged: (args: object) =>
      run(reads.hashtag_posts.run(context, reads.hashtag_posts.args.parse({ tag: 'seo', ...args }))),
    search: (args: object) =>
      run(reads.search_posts.run(context, reads.search_posts.args.parse({ query: 'ai', ...args }))),
    write: (args: object) => run(writes.send_post.run(context, writes.send_post.args.parse(args), at)),
    findPost: (args: object) =>
      run(
        Promise.resolve(
          writes.send_post.find?.(context, writes.send_post.args.parse(args), { ...at, since: clock.now() }),
        ),
      ),
    reply: (args: object) => run(writes.send_reply.run(context, writes.send_reply.args.parse(args), at)),
    findReply: (args: object) =>
      run(
        Promise.resolve(
          writes.send_reply.find?.(context, writes.send_reply.args.parse(args), {
            ...at,
            since: clock.now(),
          }),
        ),
      ),
    register: () => run(connector.registerApp(context, { redirect_uri: redirect })),
    revoke: () => run(connector.revoke(context)),
    start: (can_write: boolean) =>
      connect.kind === 'oauth'
        ? run(connect.start(context, { redirect_uri: redirect, state: 'state-1', can_write }))
        : Promise.reject(),
  };
}

test.each([
  ['social.example', host],
  [' https://Social.example/ ', host],
  ['@mina@social.example', host],
  ['mina@social.example', host],
  ['bücher.example', 'xn--bcher-kva.example'],
  ['social', null],
  ['', null],
  ['127.0.0.1', null],
  ['https://social.example/@mina', null],
  ['social.example:8080', null],
  ['http://social.example', null],
])('the server in %j is %j', (typed, read) => {
  expect(connector.readHost(typed)).toBe(read);
});

describe('connecting', () => {
  const registered = send(
    '/api/v1/apps',
    { client_name: 'SuperSEO', redirect_uris: redirect, scopes: 'read write:statuses' },
    { id: '5', name: 'SuperSEO', ...app },
  );
  const tokenOfApp = (json: unknown, code = 200) =>
    send(
      '/oauth/token',
      {
        client_id: app.client_id,
        client_secret: '[hidden]',
        grant_type: 'client_credentials',
        redirect_uri: redirect,
        scope: 'read',
      },
      json,
      { status: code },
    );

  test('registers an app on a server that has none, with the scopes of the design', async () => {
    const { register, played } = play([registered, tokenOfApp({ access_token: '[hidden]' })]);
    expect(await register()).toEqual({ name: 'SuperSEO on social.example', credential: app });
    expect(played.left()).toEqual([]);
    for (const { headers } of played.asked) expect(headers.get('authorization')).toBeNull();
    // The second request only keeps old servers from tidying the app away.
    expect(await play([registered, tokenOfApp({ error: 'invalid_scope' }, 400)]).register()).toMatchObject({
      credential: app,
    });
  });

  test('asks for the right to post only from a person who gives it', async () => {
    const scopeOf = ({ url }: { url: string }) => new URL(url).searchParams.get('scope');
    expect(scopeOf(await play([]).start(false))).toBe('read');
    const writing = await play([]).start(true);
    expect(scopeOf(writing)).toBe('read write:statuses');
    expect(writing.url.startsWith('https://social.example/oauth/authorize?')).toBe(true);
  });

  test('gives the token back when a person disconnects', async () => {
    const { revoke, played } = play([
      send('/oauth/revoke', { ...app, client_secret: '[hidden]', token: '[hidden]' }, {}),
    ]);
    expect(await revoke()).toBe(true);
    expect(played.left()).toEqual([]);
  });
});

describe('the check', () => {
  test('says how much of the five minutes is used, and nothing of writing where nobody asked for it', async () => {
    const { capabilities, quota_used } = await play(checks, { can_write: false }).check();
    expect(quota_used).toBe(0.25);
    expect(capabilities).not.toHaveProperty(['posts.write']);
  });

  test('tells an account that the server switched off, and a scope that is missing', async () => {
    const off = { error: 'Your login is currently disabled' };
    const stopped = checks.map(({ request, response }) => ({
      request,
      response: { ...response, status: 403, json: off },
    }));
    const { capabilities } = await play(stopped).check();
    const refused = { state: 'refused', reason: expect.stringContaining('Your login is currently disabled') };
    expect(capabilities).toEqual({
      'posts.read': refused,
      'posts.search': refused,
      'mentions.read': refused,
      'posts.write': refused,
    });
    expect((await play(checks, { scopes: ['read'] }).check()).capabilities['posts.write']).toMatchObject({
      state: 'refused',
    });
  });
});

describe('what Mastodon answers when something is wrong', () => {
  const failing = (code: number, json: unknown, headers: Record<string, string> = {}) =>
    play([get('/api/v1/accounts/lookup', { acct: 'omar@example.com' }, json, { status: code, headers })]);

  test('a token that was taken back', async () => {
    const error = await failing(401, { error: 'The access token was revoked' })
      .account('@omar@example.com')
      .catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind: 'credential_refused', code: null });
    expect(String(error)).toContain('The access token was revoked');
    expect(JSON.stringify(error)).not.toContain(credential.access_token);
  });

  test('its limit says itself when it is over', async () => {
    const { account, played } = failing(
      429,
      { error: 'Too many requests' },
      { 'x-ratelimit-reset': '2027-01-12T09:04:30.000000Z' },
    );
    await expect(account('omar@example.com')).rejects.toMatchObject({
      kind: 'rate_limited',
      retry_at: new Date('2027-01-12T09:04:30Z'),
    });
    expect(played.asked).toHaveLength(1);
  });

  test('a post that is too long is refused by the server, in its words', async () => {
    const { write } = play([
      send(
        '/api/v1/statuses',
        { status: 'Long', visibility: 'public' },
        { error: 'Validation failed: Text character limit of 500 exceeded' },
        { status: 422 },
      ),
    ]);
    await expect(write({ text: 'Long' })).rejects.toMatchObject({
      kind: 'invalid',
      happened: 'no',
      message: expect.stringContaining('character limit of 500'),
    });
  });

  test('our app is gone from the server, which is no fault of the member', async () => {
    const { revoke } = play([
      send(
        '/oauth/revoke',
        { ...app, client_secret: '[hidden]', token: '[hidden]' },
        { error: 'invalid_client', error_description: 'Client authentication failed' },
        { status: 401 },
      ),
    ]);
    await expect(revoke()).rejects.toMatchObject({ kind: 'app_refused', code: 'invalid_client' });
  });
});

describe('a post', () => {
  const path = '/api/v1/statuses/900';

  test('a stranger is asked for first, without the sign-in', async () => {
    const { post, played } = play([get(path, {}, asked), get(path, {}, asked)]);
    await post('900');
    expect(played.asked.map(({ headers }) => headers.has('authorization'))).toEqual([false, true]);
  });

  test('is gone, or is seen by the member alone, or nobody can say', async () => {
    const no = { error: 'Record not found' };
    const gone = [get(path, {}, no, { status: 404 }), get(path, {}, no, { status: 404 })];
    expect(await play(gone).post('900')).toEqual({ found: false, seen_by_others: false, post: null });
    const held = [get(path, {}, no, { status: 404 }), get(path, {}, asked)];
    expect(await play(held).post('900')).toMatchObject({ found: true, seen_by_others: false });
    const closed = [
      get(path, {}, { error: 'This method requires an authenticated user' }, { status: 401 }),
      get(path, {}, asked),
    ];
    expect(await play(closed).post('900')).toMatchObject({ found: true, seen_by_others: null });
  });

  test('of another server is looked up by its address', async () => {
    const elsewhere = 'https://example.com/@omar/123456';
    const lookup = (statuses: unknown[]) =>
      get('/api/v2/search', { q: elsewhere, type: 'statuses', resolve: true, limit: 1 }, { statuses });
    const found = [lookup([asked]), get(path, {}, asked), get(path, {}, asked)];
    expect(await play(found).post(elsewhere)).toMatchObject({ found: true, post: { ref: '900' } });
    expect(await play([lookup([])]).post(elsewhere)).toMatchObject({ found: false });
  });

  test('that is a direct message is not read', async () => {
    const direct = [
      get('/api/v1/statuses/930', {}, {}, { status: 404 }),
      get('/api/v1/statuses/930', {}, secret),
    ];
    await expect(play(direct).post('930')).rejects.toMatchObject({ kind: 'forbidden' });
  });
});

test('a hashtag is narrowed by as many others as Mastodon reads', async () => {
  const { args } = connector.reads.hashtag_posts;
  const names = ['a1', 'b2', 'c3', 'd4', 'e5'];
  const takes = (given: object) => args.safeParse({ tag: 'seo', ...given });
  expect(takes({ any: names.slice(0, 3), all: names.slice(0, 4), none: names.slice(0, 4) }).success).toBe(
    true,
  );
  // With the hashtag itself these are five.
  for (const given of [{ any: names.slice(0, 4) }, { all: names }, { none: names }]) {
    expect(takes(given).error?.issues[0]?.message).toContain('ignores the rest');
  }
  const none = names.slice(0, 4);
  const { tagged: read, played } = play([get(tagPath, { 'none[]': none, limit: 40 }, [asked])]);
  expect((await read({ none })).posts).toEqual([askedAnswer]);
  expect(played.left()).toEqual([]);
});

describe('a list that does not end', () => {
  test('is cut, and says where the next read goes on', async () => {
    const page = (max_id: string | null, then: string) =>
      get(tagPath, { limit: 40, ...(max_id === null ? {} : { max_id }) }, [asked], next(tagPath, then));
    const { tagged: read } = play([
      page(null, '890'),
      page('890', '880'),
      page('880', '870'),
      page('870', '860'),
      page('860', '850'),
    ]);
    const { posts, next_cursor } = await read({});
    expect(posts).toHaveLength(5);
    expect(next_cursor).toBe('850');
    expect(
      (await play([get(tagPath, { limit: 40, max_id: '850' }, [])]).tagged({ cursor: '850' })).posts,
    ).toEqual([]);
  });

  test('of the search goes on by the number of posts, and stops far enough back', async () => {
    const at = (offset: number) => ({ q: 'ai', type: 'statuses', limit: 40, offset });
    const { search } = play([
      get('/api/v2/search', at(200), { statuses: [asked] }),
      get('/api/v2/search', at(240), { statuses: [older] }),
    ]);
    const { posts, next_cursor } = await search({ cursor: '200', since: '2027-01-12T00:00:00Z' });
    expect(posts.map(({ ref }) => ref)).toEqual(['900']);
    expect(next_cursor).toBeNull();
  });
});

describe('writing', () => {
  test('gives Mastodon the key of the write', async () => {
    const { write, played } = play([
      send('/api/v1/statuses', { status: text, visibility: 'unlisted' }, written('1000')),
    ]);
    await write({ text, visibility: 'unlisted' });
    expect(played.asked[0]?.headers.get('idempotency-key')).toBe('placement-1');
  });

  test.each(['private', 'direct'])('answers no post that is %s', async (visibility) => {
    const { reply, played } = play([get('/api/v1/statuses/920', {}, { ...omarStatus, visibility })]);
    await expect(reply({ to: '920', text })).rejects.toMatchObject({ kind: 'forbidden', happened: 'no' });
    expect(played.asked).toHaveLength(1);
  });

  test('finds a reply whose conversation was deleted meanwhile', async () => {
    const elsewhere = 'https://example.com/@omar/123456';
    const { findReply } = play([
      get('/api/v2/search', { q: elsewhere, type: 'statuses', resolve: true, limit: 1 }, { statuses: [] }),
      get(ownPath, own, [written('1000'), oldPost]),
      source('1000'),
    ]);
    expect(await findReply({ to: elsewhere, text })).toEqual(made);
  });

  test('finds a reply whose parent was deleted, by the id of the parent', async () => {
    const { findReply, played } = play([
      get(ownPath, own, [written('1001'), written('1000'), oldPost]),
      source('1001', 'Something else'),
      source('1000'),
      get('/api/v1/statuses/920', {}, { error: 'Record not found' }, { status: 404 }),
    ]);
    expect(await findReply({ to: '920', text })).toEqual(made);
    expect(played.left()).toEqual([]);
  });

  test('finds a post from whose ends Mastodon took the white space', async () => {
    const { findPost } = play([
      get(ownPath, own, [written('1000', { spoiler_text: 'A tool of mine' }), oldPost]),
      source('1000', text, 'A tool of mine'),
    ]);
    expect(await findPost({ text: `\n${text} \n`, content_note: 'A tool of mine ' })).toEqual(made);
  });

  test('takes no empty text, and no other visibility', () => {
    const { args } = connector.writes.send_post;
    expect(args.safeParse({ text: ' ' }).success).toBe(false);
    expect(args.safeParse({ text, visibility: 'direct' }).success).toBe(false);
    expect(connector.writes.send_reply.args.safeParse({ text, to: 'nowhere' }).success).toBe(false);
  });
});

test('the HTML of a post is read as its text and its links', () => {
  const html =
    '<p><span class="h-card"><a href="https://example.com/@omar" class="u-url mention">@<span>omar</span></a></span> Fish &amp; chips &lt;3<br>it&#39;s &#x1F44B; &unknown;.</p><ul><li>one</li><li>two</li></ul><p>End</p>';
  expect(textOf(html)).toBe("@omar Fish & chips <3\nit's 👋 &unknown;.\n\none\ntwo\n\nEnd");
  expect(linksOf(html)).toEqual([]);
  expect(textOf('&amp;lt;')).toBe('&lt;');
  expect(textOf('')).toBe('');
});
