import { createTestClock, createTestIds, type TestClock } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ConnectionFacts, Credential } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/bluesky/index.ts';
import { facetsOf, fits, lengthOf } from '../src/providers/bluesky/text.ts';
import {
  answered,
  credential,
  get,
  getPublic,
  mina,
  omar,
  password,
  recorded,
  ref,
  send,
  session,
  uri,
  view,
  wrongPassword,
} from './bluesky.recordings.ts';

/** 12 January 2027 at 09:00 as a record's key, with the mark of the write `placement-1`. */
const newKey = '3n6vimug3w5dm';
const now = '2027-01-12T09:00:00.000Z';

const question = {
  text: 'Which tool shows how AI answers name a shop? #SEO https://shop.example/guide?a=1',
  at: '2027-01-12T08:10:00.000Z',
};
const asked = view(omar, '3mcaaaaaaaa2a', {
  ...question,
  record: {
    facets: [
      {
        index: { byteStart: 45, byteEnd: 49 },
        features: [{ $type: 'app.bsky.richtext.facet#tag', tag: 'SEO' }],
      },
      {
        index: { byteStart: 50, byteEnd: 80 },
        features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://shop.example/guide?a=1' }],
      },
    ],
  },
});
const askedAnswer = answered(omar, '3mcaaaaaaaa2a', question, {
  links: ['https://shop.example/guide?a=1'],
  tags: ['SEO'],
});

const older = { text: 'An older question', at: '2027-01-11T10:00:00.000Z' };
const answerOfMina = { text: 'We measure it by hand', at: '2027-01-12T08:20:00.000Z' };
const answerOfOmar = { text: 'How long does that take?', at: '2027-01-12T08:30:00.000Z' };
const replyTo = (parent: string) => ({
  reply: { root: ref(omar, '3mcaaaaaaaa2a'), parent: ref(parent === '3mcbbbbbbbb2b' ? mina : omar, parent) },
});
const inThread = { conversation_ref: uri(omar, '3mcaaaaaaaa2a') };
const minaView = view(mina, '3mcbbbbbbbb2b', { ...answerOfMina, record: replyTo('3mcaaaaaaaa2a') });
const minaAnswer = answered(mina, '3mcbbbbbbbb2b', answerOfMina, {
  ...inThread,
  in_reply_to: uri(omar, '3mcaaaaaaaa2a'),
});
const omarView = view(omar, '3mccccccccc2c', { ...answerOfOmar, record: replyTo('3mcbbbbbbbb2b') });
const omarAnswer = answered(omar, '3mccccccccc2c', answerOfOmar, {
  ...inThread,
  in_reply_to: uri(mina, '3mcbbbbbbbb2b'),
});
const node = (post: unknown, more: object = {}) => ({
  $type: 'app.bsky.feed.defs#threadViewPost',
  post,
  ...more,
});

const search = { q: 'ai answers', sort: 'latest', since: '2027-01-11T09:00:00Z', lang: 'en', limit: 100 };
const plainSearch = { q: 'ai', sort: 'latest', limit: 100 };
const profile = {
  ...mina,
  displayName: 'Mina',
  description: 'I make Codonic',
  followersCount: 812,
  followsCount: 120,
  postsCount: 644,
  createdAt: '2024-03-01T08:00:00.000Z',
  labels: [{ src: 'did:plc:moderation', uri: mina.did, val: 'spam', cts: '2026-12-01T08:00:00.000Z' }],
};
const feed = { actor: mina.did, filter: 'posts_and_replies_only', includePins: 'false', limit: 100 };
const said = { reasons: ['mention', 'reply', 'quote'], limit: 100 };
const notice = (reason: string, seen: ReturnType<typeof view>, indexedAt: string) => {
  const { uri: at, cid, author, record, labels } = seen;
  return { uri: at, cid, author, reason, record, isRead: false, indexedAt, labels };
};
const counts = { replies: null, reposts: null, likes: null, quotes: null };

const getSession = get(
  'com.atproto.server.getSession',
  {},
  { ...mina, active: true },
  { headers: { 'ratelimit-limit': '3000', 'ratelimit-remaining': '2250', 'ratelimit-reset': '1799745900' } },
);
const checks = [
  getSession,
  get('app.bsky.feed.searchPosts', { q: 'hello', limit: 1 }, { posts: [asked] }),
  get('app.bsky.actor.getProfile', { actor: mina.did }, profile),
  get('app.bsky.notification.listNotifications', { ...said, limit: 1 }, { notifications: [] }),
];

const text = 'Hi @omar.example, we do: https://codonic.example/ai (free) #AI';
const facets = [
  {
    index: { byteStart: 3, byteEnd: 16 },
    features: [{ $type: 'app.bsky.richtext.facet#mention', did: omar.did }],
  },
  {
    index: { byteStart: 25, byteEnd: 51 },
    features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://codonic.example/ai' }],
  },
  { index: { byteStart: 59, byteEnd: 62 }, features: [{ $type: 'app.bsky.richtext.facet#tag', tag: 'AI' }] },
];
const resolved = getPublic('com.atproto.identity.resolveHandle', { handle: omar.handle }, { did: omar.did });
const record = (more: object) => ({
  $type: 'app.bsky.feed.post',
  text,
  createdAt: now,
  langs: ['en'],
  facets,
  ...more,
});
const create = (more: object = {}) =>
  send(
    'com.atproto.repo.createRecord',
    { repo: mina.did, collection: 'app.bsky.feed.post', rkey: newKey, validate: true, record: record(more) },
    { ...ref(mina, newKey), validationStatus: 'valid' },
  );
const made = {
  ref: uri(mina, newKey),
  url: `https://bsky.app/profile/mina.bsky.social/post/${newKey}`,
};
const ownRecords = { repo: mina.did, collection: 'app.bsky.feed.post', limit: 100 };
const owned = (key: string, words: string) => ({ ...ref(mina, key), value: { ...record({}), text: words } });
const oldRecord = owned('3mbaaaaaaaa2a', 'From December');
const listed = (...records: unknown[]) => get('com.atproto.repo.listRecords', ownRecords, { records });
const find = {
  // Another post at the same moment, one that another program named, and ours.
  found: recorded('its record is there', listed(owned('my-own-key', text), owned(newKey, text), oldRecord)),
  not_found: recorded(
    'the same text from another write',
    listed(owned('3n6vimug3w5dn', text), owned(newKey, 'Another text'), oldRecord),
  ),
};
const toAnswer = get('app.bsky.feed.getPosts', { uris: uri(omar, '3mccccccccc2c') }, { posts: [omarView] });

describeConnector(connector, {
  credential,
  connection: { external_id: mina.did, external_name: '@mina.bsky.social' },
  check: {
    recording: recorded('the session, a search, the profile and the notices', ...checks),
    works: ['posts.search', 'posts.read', 'mentions.read', 'posts.write'],
  },
  reads: {
    search_posts: {
      args: { query: 'ai answers', since: search.since, language: 'en' },
      recording: recorded(
        'two pages of a search',
        get('app.bsky.feed.searchPosts', search, { cursor: '100', hitsTotal: 2, posts: [asked] }),
        get(
          'app.bsky.feed.searchPosts',
          { ...search, cursor: '100' },
          { posts: [view(omar, '3mcddddddd22d', older)] },
        ),
      ),
      answer: { posts: [askedAnswer, answered(omar, '3mcddddddd22d', older)], next_cursor: null },
      needs: ['posts', 'posts.0.uri', 'posts.0.record', 'posts.0.author.handle', 'posts.0.indexedAt'],
    },
    post: {
      args: { ref: 'https://bsky.app/profile/omar.example/post/3mcaaaaaaaa2a' },
      recording: recorded(
        'a post by its address on the web, as a stranger sees it',
        resolved,
        getPublic('app.bsky.feed.getPosts', { uris: uri(omar, '3mcaaaaaaaa2a') }, { posts: [asked] }),
      ),
      answer: { found: true, seen_by_others: true, post: askedAnswer },
      needs: ['posts', 'posts.0.uri', 'posts.0.record'],
    },
    thread: {
      args: { ref: uri(mina, '3mcbbbbbbbb2b') },
      recording: recorded(
        'a reply with what it answers and what answers it',
        get(
          'app.bsky.feed.getPostThread',
          { uri: uri(mina, '3mcbbbbbbbb2b'), depth: 10, parentHeight: 80 },
          {
            thread: node(minaView, {
              parent: node(asked),
              replies: [
                node(omarView, { replies: [] }),
                {
                  $type: 'app.bsky.feed.defs#notFoundPost',
                  uri: uri(omar, '3mceeeeeeee2e'),
                  notFound: true,
                },
              ],
            }),
          },
        ),
      ),
      answer: { ancestors: [askedAnswer], replies: [omarAnswer], behind_block: [] },
      needs: ['thread', 'thread.post', 'thread.replies.0.post.uri'],
    },
    account: {
      args: {},
      recording: recorded('the profile', get('app.bsky.actor.getProfile', { actor: mina.did }, profile)),
      answer: {
        ref: mina.did,
        handle: 'mina.bsky.social',
        name: 'Mina',
        description: 'I make Codonic',
        url: 'https://bsky.app/profile/mina.bsky.social',
        created_at: '2024-03-01T08:00:00.000Z',
        followers: 812,
        following: 120,
        posts: 644,
        labels: ['spam'],
      },
      needs: ['did', 'handle', 'followersCount', 'postsCount'],
    },
    account_posts: {
      args: { since: '2027-01-12T00:00:00Z' },
      recording: recorded(
        'two pages, the second far enough back',
        get('app.bsky.feed.getAuthorFeed', feed, { cursor: 'page-2', feed: [{ post: minaView }] }),
        get(
          'app.bsky.feed.getAuthorFeed',
          { ...feed, cursor: 'page-2' },
          { cursor: 'page-3', feed: [{ post: view(mina, '3mcddddddd22d', older) }] },
        ),
      ),
      answer: { posts: [minaAnswer], next_cursor: null },
      needs: ['feed', 'feed.0.post', 'feed.0.post.record'],
    },
    mentions: {
      args: { since: '2027-01-12T00:00:00Z' },
      recording: recorded(
        'a reply, and a mention of the day before',
        get('app.bsky.notification.listNotifications', said, {
          cursor: 'page-2',
          notifications: [
            notice('reply', omarView, '2027-01-12T08:30:01.000Z'),
            notice('mention', asked, '2027-01-11T08:00:00.000Z'),
          ],
        }),
      ),
      answer: {
        mentions: [
          { kind: 'reply', seen_at: '2027-01-12T08:30:01.000Z', post: { ...omarAnswer, ...counts } },
        ],
        next_cursor: null,
        leaves_out: [
          'authors_muted',
          'authors_blocked',
          'replies_hidden_by_the_account',
          'posts_held_for_review',
        ],
      },
      needs: ['notifications', 'notifications.0.reason', 'notifications.0.uri'],
    },
  },
  writes: {
    send_post: {
      args: { text, languages: ['en'] },
      recording: recorded('a post with a mention, a link and a tag', resolved, create()),
      answer: made,
      ...find,
    },
    send_reply: {
      args: { to: uri(omar, '3mccccccccc2c'), text, languages: ['en'] },
      recording: recorded(
        'a reply to a reply',
        toAnswer,
        resolved,
        create({
          reply: { root: ref(omar, '3mcaaaaaaaa2a'), parent: ref(omar, '3mccccccccc2c') },
        }),
      ),
      answer: made,
      ...find,
    },
  },
  connect: {
    given: { handle: '@Mina.bsky.social', app_password: password },
    recording: recorded(
      'a session of an app password',
      send(
        'com.atproto.server.createSession',
        { identifier: 'mina.bsky.social', password: '[hidden]' },
        session(),
      ),
    ),
    grant: {
      external_id: mina.did,
      external_name: '@mina.bsky.social',
      scopes: ['com.atproto.appPass'],
      can_write: false,
      expires_at: new Date('2027-01-12T11:00:00.000Z'),
      ends_at: null,
      resources: [],
    },
  },
  renew: {
    recording: recorded(
      'a new session of the old one',
      send('com.atproto.server.refreshSession', null, session()),
    ),
    renewal: { expires_at: new Date('2027-01-12T11:00:00.000Z'), ends_at: null },
  },
});

// ------------------------------------------------------------------------------- what the suite does not ask

const connection: ConnectionFacts = {
  id: 'a0000000-0000-4000-8000-000000000001',
  host: '',
  external_id: mina.did,
  external_name: '@mina.bsky.social',
  scopes: [],
  can_write: true,
  granted_resources: [],
  selected_resources: [],
};

function start(fetch: typeof globalThis.fetch, of: { credential?: Credential; can_write?: boolean } = {}) {
  const clock: TestClock = createTestClock();
  const { context } = createContext(
    {
      fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    {
      orgId: 'a0000000-0000-4000-8000-000000000000',
      connection: { ...connection, can_write: of.can_write ?? true },
      credential: of.credential ?? credential,
    },
  );
  return { context, drive: <Result>(work: Promise<Result>) => drive(clock, work) };
}
function play(exchanges: Exchange[], of: Parameters<typeof start>[1] = {}) {
  const played = replay(recorded('one test', ...exchanges));
  const { context, drive: run } = start(played.fetch, of);
  const { reads, writes, connect } = connector;
  return {
    played,
    post: (ref: string) => run(reads.post.run(context, { ref })),
    thread: (ref: string) => run(reads.thread.run(context, { ref, depth: 10 })),
    mentions: () => run(reads.mentions.run(context, { cursor: null })),
    search: (args: object) => run(reads.search_posts.run(context, reads.search_posts.args.parse(args))),
    account: (account: string) => run(reads.account.run(context, reads.account.args.parse({ account }))),
    accountPosts: (args: object) =>
      run(reads.account_posts.run(context, reads.account_posts.args.parse(args))),
    write: (given: unknown) =>
      run(writes.send_post.run(context, writes.send_post.args.parse(given), { key: 'placement-1' })),
    reply: (given: unknown) =>
      run(writes.send_reply.run(context, writes.send_reply.args.parse(given), { key: 'placement-1' })),
    accept: (values: Record<string, string>) =>
      run(connect.kind === 'key' ? connect.accept(context, { values, can_write: true }) : Promise.reject()),
    renew: () => run(connector.renew(context)),
    revoke: () => run(connector.revoke(context)),
    check: () => run(connector.check(context)),
  };
}
const signingIn = (answer: unknown, status = 200) =>
  send('com.atproto.server.createSession', { identifier: mina.handle, password: '[hidden]' }, answer, {
    status,
  });
const typed = { handle: mina.handle, app_password: password };

describe('connecting', () => {
  test('a wrong app password is refused in the words of Bluesky, and is in no error', async () => {
    const { accept } = play([signingIn(wrongPassword, 401)]);
    const error = await accept(typed).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind: 'credential_refused', code: 'AuthenticationRequired' });
    expect(String(error)).toContain('Invalid identifier or password');
    expect(JSON.stringify(error)).not.toContain(password);
  });

  test('the password of the account itself is not even sent', async () => {
    const { accept, played } = play([]);
    await expect(accept({ ...typed, app_password: 'correct horse battery' })).rejects.toMatchObject({
      kind: 'invalid',
      message: expect.stringContaining('App passwords'),
    });
    await expect(accept({ ...typed, handle: 'mina' })).rejects.toMatchObject({ kind: 'invalid' });
    expect(played.asked).toEqual([]);
  });

  test('an app password that opens direct messages is not kept, and its session is ended', async () => {
    const claims = Buffer.from(JSON.stringify({ scope: 'com.atproto.appPassPrivileged', exp: 1 }));
    const asked: string[] = [];
    const { context, drive: run } = start((async (input: string) => {
      asked.push(input.slice(input.lastIndexOf('.') + 1));
      return Response.json(
        session({ accessJwt: `x.${claims.toString('base64url')}.y`, refreshJwt: 'refresh-1' }),
      );
    }) as unknown as typeof fetch);
    const accepted =
      connector.connect.kind === 'key'
        ? run(connector.connect.accept(context, { values: typed, can_write: true }))
        : null;
    await expect(accepted).rejects.toMatchObject({
      kind: 'invalid',
      message: expect.stringContaining('direct messages'),
    });
    expect(asked).toEqual(['createSession', 'deleteSession']);
  });

  test('the token says itself when it ends', async () => {
    const claims = Buffer.from(JSON.stringify({ scope: 'com.atproto.appPass', exp: 1_799_748_000 }));
    const { context, drive: run } = start((async () =>
      Response.json(
        session({ accessJwt: `x.${claims.toString('base64url')}.y` }),
      )) as unknown as typeof fetch);
    expect((await run(connector.renew(context))).expires_at).toEqual(new Date(1_799_748_000_000));
  });

  test('a session that ended is begun again with the app password, by the id of the account', async () => {
    const { renew, played } = play([
      send(
        'com.atproto.server.refreshSession',
        null,
        { error: 'ExpiredToken', message: 'Token has expired' },
        { status: 400 },
      ),
      send(
        'com.atproto.server.createSession',
        { identifier: mina.did, password: '[hidden]' },
        session({ handle: 'mina.example' }),
      ),
    ]);
    expect((await renew()).credential).toMatchObject({ handle: 'mina.example', app_password: password });
    expect(played.asked[0]?.headers.get('authorization')).toBe(`Bearer ${credential.refresh_token}`);
    expect(played.asked[1]?.headers.get('authorization')).toBeNull();
  });

  test('an app password that was removed is a credential that is refused', async () => {
    const { renew } = play([
      send('com.atproto.server.refreshSession', null, { error: 'ExpiredToken' }, { status: 400 }),
      send(
        'com.atproto.server.createSession',
        { identifier: mina.did, password: '[hidden]' },
        wrongPassword,
        { status: 401 },
      ),
    ]);
    await expect(renew()).rejects.toMatchObject({ kind: 'credential_refused' });
  });

  test('a sign-in that Bluesky finds wrong now is a credential that is refused', async () => {
    const { renew } = play([
      send('com.atproto.server.refreshSession', null, { error: 'ExpiredToken' }, { status: 400 }),
      send(
        'com.atproto.server.createSession',
        { identifier: mina.did, password: '[hidden]' },
        { error: 'InvalidRequest', message: 'Account is not on this server' },
        { status: 400 },
      ),
    ]);
    await expect(renew()).rejects.toMatchObject({
      kind: 'credential_refused',
      message: expect.stringContaining('Account is not on this server'),
    });
  });

  test('ends the session when a person disconnects, also when it is over', async () => {
    // The app password stays there, so the access has not ended.
    expect(await play([send('com.atproto.server.deleteSession', null, null)]).revoke()).toBe(false);
    await play([
      send('com.atproto.server.deleteSession', null, { error: 'ExpiredToken' }, { status: 400 }),
    ]).revoke();
  });
});

describe('the check', () => {
  test('says how much of the five minutes is used', async () => {
    expect((await play(checks).check()).quota_used).toBe(0.25);
  });

  test('tells an account that Bluesky stopped, and says nothing of writing where nobody asked for it', async () => {
    const stopped = { ...mina, active: false, status: 'suspended' };
    const all = [get('com.atproto.server.getSession', {}, stopped), ...checks.slice(1)];
    expect((await play(all).check()).capabilities['posts.write']).toEqual({
      state: 'refused',
      reason: 'The account is suspended at Bluesky',
    });
    const { capabilities } = await play(checks, { can_write: false }).check();
    expect(capabilities).not.toHaveProperty(['posts.write']);
  });
});

test('the check says which part is refused, and that the others work', async () => {
  const [session, search, ...others] = checks;
  if (session === undefined || search === undefined) throw new Error('The check has no recordings');
  const refused = {
    ...search,
    response: { ...search.response, status: 403, json: { error: 'Forbidden', message: 'No search for you' } },
  };
  expect((await play([session, refused, ...others]).check()).capabilities).toEqual({
    'posts.search': { state: 'refused', reason: expect.stringContaining('No search for you') },
    'posts.read': { state: 'works' },
    'mentions.read': { state: 'works' },
    'posts.write': { state: 'works' },
  });
});

test('the limits hold the points of an account, with every call taken for a post', () => {
  const limit = connector.limits.find(({ scope }) => scope === 'connection');
  expect(limit).toMatchObject({ per_ms: 3_600_000 });
  // 5,000 points an hour, and a post costs 3.
  expect((limit?.amount ?? 0) * 3).toBeLessThanOrEqual(5_000);
  expect((limit?.amount ?? 0) * 3).toBeGreaterThan(4_990);
});

describe('a record as another program wrote it', () => {
  const nulls = view(omar, '3mcaaaaaaaa2a', {
    ...question,
    record: {
      langs: null,
      tags: ['seo', null],
      reply: null,
      facets: [
        { index: null, features: [{ $type: 'app.bsky.richtext.facet#link', uri: null, tag: null }] },
        { features: null },
        null,
        { features: [{ $type: 'app.bsky.richtext.facet#link', uri: 'https://shop.example/', tag: null }] },
      ],
      embed: { $type: 'app.bsky.embed.external', external: null, media: null },
    },
  });
  const read = answered(omar, '3mcaaaaaaaa2a', question, {
    languages: [],
    links: ['https://shop.example/'],
    tags: ['seo'],
  });
  const broken = (key: string, record: Readonly<Record<string, unknown>> = { text: null }) =>
    view(omar, key, { ...answerOfOmar, record });

  test('is read without the parts that are null', async () => {
    const found = [get('app.bsky.feed.searchPosts', plainSearch, { posts: [nulls] })];
    expect((await play(found).search({ query: 'ai' })).posts).toEqual([read]);
  });

  test('takes the time of Bluesky where it has none', async () => {
    const timeless = view(omar, '3mcaaaaaaaa2a', { ...question, record: { createdAt: null } });
    const found = [get('app.bsky.feed.searchPosts', plainSearch, { posts: [timeless] })];
    expect((await play(found).search({ query: 'ai' })).posts[0]?.posted_at).toBe(question.at);
  });

  test('is left out when it cannot be read, and takes no other post with it', async () => {
    const posts = [broken('3mceeeeeeee2e'), nulls, broken('3mcfffffff22f', { reply: { root: null } })];
    const found = [get('app.bsky.feed.searchPosts', plainSearch, { posts })];
    expect((await play(found).search({ query: 'ai' })).posts).toEqual([read]);

    const own = [get('app.bsky.feed.getAuthorFeed', feed, { feed: posts.map((post) => ({ post })) })];
    expect((await play(own).accountPosts({})).posts).toEqual([read]);

    const notifications = posts.map((one) => notice('reply', one, now));
    const told = [get('app.bsky.notification.listNotifications', said, { notifications })];
    expect((await play(told).mentions()).mentions.map(({ post }) => post.ref)).toEqual([read.ref]);
  });

  test('does not hide what others answered to it', async () => {
    const thread = node(asked, {
      parent: node(broken('3mceeeeeeee2e'), { parent: node(minaView) }),
      replies: [node(broken('3mcfffffff22f'), { replies: [node(omarView)] })],
    });
    const uriOfAsked = uri(omar, '3mcaaaaaaaa2a');
    const found = [
      get('app.bsky.feed.getPostThread', { uri: uriOfAsked, depth: 10, parentHeight: 80 }, { thread }),
    ];
    expect(await play(found).thread(uriOfAsked)).toEqual({
      ancestors: [minaAnswer],
      replies: [omarAnswer],
      behind_block: [],
    });
  });

  test('is a post that is there, when it is asked for alone', async () => {
    const at = uri(omar, '3mceeeeeeee2e');
    const found = [getPublic('app.bsky.feed.getPosts', { uris: at }, { posts: [broken('3mceeeeeeee2e')] })];
    expect(await play(found).post(at)).toEqual({ found: true, seen_by_others: true, post: null });
  });

  test('is answered with its nulls, and not when nobody can say in which conversation it is', async () => {
    const at = uri(omar, '3mcaaaaaaaa2a');
    const asking = (post: unknown) => get('app.bsky.feed.getPosts', { uris: at }, { posts: [post] });
    const parent = ref(omar, '3mcaaaaaaaa2a');
    const reply = send(
      'com.atproto.repo.createRecord',
      {
        repo: mina.did,
        collection: 'app.bsky.feed.post',
        rkey: newKey,
        validate: true,
        record: {
          $type: 'app.bsky.feed.post',
          text: 'Yes',
          createdAt: now,
          reply: { root: parent, parent },
        },
      },
      ref(mina, newKey),
    );
    expect(await play([asking(nulls), reply]).reply({ to: at, text: 'Yes' })).toEqual(made);
    const { reply: write, played } = play([asking(broken('3mcaaaaaaaa2a', { reply: { root: null } }))]);
    await expect(write({ to: at, text: 'Yes' })).rejects.toMatchObject({ kind: 'unexpected_answer' });
    expect(played.asked).toHaveLength(1);
  });

  test('gives the links of a card that stands beside a quote', async () => {
    const quoting = view(omar, '3mcaaaaaaaa2a', {
      ...question,
      record: {
        embed: {
          $type: 'app.bsky.embed.recordWithMedia',
          external: null,
          record: { $type: 'app.bsky.embed.record', record: ref(mina, '3mcbbbbbbbb2b') },
          media: {
            $type: 'app.bsky.embed.external',
            external: { uri: 'https://card.example/', title: 'A card', description: '' },
          },
        },
      },
    });
    const found = [get('app.bsky.feed.searchPosts', plainSearch, { posts: [quoting] })];
    expect((await play(found).search({ query: 'ai' })).posts[0]?.links).toEqual(['https://card.example/']);
  });
});

test('a search asks for everything that it is narrowed by, in the words of Bluesky', async () => {
  const { search, played } = play([
    get(
      'app.bsky.feed.searchPosts',
      {
        q: 'ai answers',
        sort: 'top',
        since: '2027-01-11T09:00:00Z',
        until: '2027-01-12T09:00:00Z',
        lang: 'en',
        author: omar.handle,
        mentions: mina.did,
        domain: 'shop.example',
        url: 'https://shop.example/guide',
        tag: ['seo', 'geo'],
        limit: 100,
        cursor: '100',
      },
      { posts: [asked] },
    ),
  ]);
  const { posts } = await search({
    query: 'ai answers',
    sort: 'top',
    since: '2027-01-11T09:00:00Z',
    until: '2027-01-12T09:00:00Z',
    language: 'en',
    author: `@${omar.handle}`,
    mentions: mina.did,
    domain: 'shop.example',
    url: 'https://shop.example/guide',
    tags: ['seo', 'geo'],
    cursor: '100',
  });
  expect(posts).toEqual([askedAnswer]);
  expect(played.left()).toEqual([]);
});

test('another account is read by its handle, with its posts', async () => {
  // Its owner may have typed nothing, and its profile is a record of a stranger too.
  const { displayName, description, labels, ...bare } = { ...profile, ...omar };
  const theirs = { ...bare, displayName: null, createdAt: 'long ago' };
  const { account } = play([get('app.bsky.actor.getProfile', { actor: omar.handle }, theirs)]);
  expect(await account('@omar.example')).toMatchObject({
    ref: omar.did,
    handle: omar.handle,
    name: null,
    description: '',
    created_at: null,
    labels: [],
  });
  const { accountPosts } = play([
    get('app.bsky.feed.getAuthorFeed', { ...feed, actor: omar.did }, { feed: [{ post: asked }] }),
  ]);
  expect(await accountPosts({ account: omar.did })).toEqual({ posts: [askedAnswer], next_cursor: null });
});

describe('what Bluesky answers when something is wrong', () => {
  test('a token that ended comes with the status 400, and is a credential to renew', async () => {
    const { mentions } = play([
      get(
        'app.bsky.notification.listNotifications',
        said,
        { error: 'ExpiredToken', message: 'Token has expired' },
        { status: 400 },
      ),
    ]);
    await expect(mentions()).rejects.toMatchObject({ kind: 'credential_refused', code: 'ExpiredToken' });
  });

  test('its limit says itself when it is over', async () => {
    const { mentions, played } = play([
      get(
        'app.bsky.notification.listNotifications',
        said,
        { error: 'RateLimitExceeded', message: 'Rate Limit Exceeded' },
        { status: 429, headers: { 'ratelimit-reset': String(Date.parse('2027-01-12T09:40:00Z') / 1000) } },
      ),
    ]);
    await expect(mentions()).rejects.toMatchObject({
      kind: 'rate_limited',
      retry_at: new Date('2027-01-12T09:40:00Z'),
    });
    expect(played.asked).toHaveLength(1);
  });
});

describe('a post as a stranger sees it', () => {
  const asking = (posts: unknown[]) =>
    getPublic('app.bsky.feed.getPosts', { uris: uri(omar, '3mcaaaaaaaa2a') }, { posts });

  test('is asked for without the sign-in', async () => {
    const { post, played } = play([asking([asked])]);
    await post(uri(omar, '3mcaaaaaaaa2a'));
    expect(played.asked[0]?.headers.get('authorization')).toBeNull();
  });

  test('is gone when it is left out, and when its author is', async () => {
    const gone = { found: false, seen_by_others: false, post: null };
    expect(await play([asking([])]).post(uri(omar, '3mcaaaaaaaa2a'))).toEqual(gone);
    const nobody = getPublic(
      'com.atproto.identity.resolveHandle',
      { handle: omar.handle },
      { error: 'InvalidRequest', message: 'Unable to resolve handle' },
      { status: 400 },
    );
    expect(await play([nobody]).post('https://bsky.app/profile/omar.example/post/3mcaaaaaaaa2a')).toEqual(
      gone,
    );
  });

  test('is hidden by a moderator, or shown to members alone by its author', async () => {
    const label = (val: string) => ({ src: omar.did, uri: omar.did, val, cts: now });
    const hidden = { ...asked, labels: [label('!hide')] };
    const forMembers = { ...asked, author: { ...asked.author, labels: [label('!no-unauthenticated')] } };
    expect(await play([asking([hidden])]).post(uri(omar, '3mcaaaaaaaa2a'))).toMatchObject({
      found: true,
      seen_by_others: false,
      post: { labels: ['!hide'] },
    });
    expect(await play([asking([forMembers])]).post(uri(omar, '3mcaaaaaaaa2a'))).toMatchObject({
      seen_by_others: null,
    });
  });

  test('takes the card for a link, and the earlier of the two times', async () => {
    const carded = {
      ...asked,
      indexedAt: '2027-01-12T08:00:00.000Z',
      editedAt: '2027-01-12T08:05:00.000Z',
      record: {
        ...asked.record,
        facets: undefined,
        embed: {
          $type: 'app.bsky.embed.external',
          external: { uri: 'https://card.example/', title: 'A card' },
        },
      },
    };
    expect(await play([asking([carded])]).post(uri(omar, '3mcaaaaaaaa2a'))).toMatchObject({
      post: {
        links: ['https://card.example/'],
        posted_at: '2027-01-12T08:00:00.000Z',
        edited_at: '2027-01-12T08:05:00.000Z',
      },
    });
  });
});

test('a conversation that is gone, or behind a block, is told apart', async () => {
  const of = (thread: unknown, status = 200) => [
    get(
      'app.bsky.feed.getPostThread',
      { uri: uri(omar, '3mcaaaaaaaa2a'), depth: 10, parentHeight: 80 },
      thread,
      { status },
    ),
  ];
  const at = uri(omar, '3mcaaaaaaaa2a');
  await expect(
    play(of({ error: 'NotFound', message: `Post not found: ${at}` }, 400)).thread(at),
  ).rejects.toMatchObject({ kind: 'not_found' });
  await expect(
    play(of({ thread: { $type: 'app.bsky.feed.defs#notFoundPost', uri: at, notFound: true } })).thread(at),
  ).rejects.toMatchObject({ kind: 'not_found' });
  const blocked = {
    $type: 'app.bsky.feed.defs#blockedPost',
    uri: at,
    blocked: true,
    author: { did: omar.did },
  };
  await expect(play(of({ thread: blocked })).thread(at)).rejects.toMatchObject({ kind: 'forbidden' });
  // A reply behind a block is not shown, and it is said that there is one.
  const under = { ...blocked, uri: uri(omar, '3mceeeeeeee2e') };
  expect(await play(of({ thread: node(asked, { replies: [under] }) })).thread(at)).toEqual({
    ancestors: [],
    replies: [],
    behind_block: [under.uri],
  });
});

test('a list that does not end is cut, and says where the next read goes on', async () => {
  const pages = [1, 2, 3, 4, 5].map((page) =>
    get('app.bsky.notification.listNotifications', page === 1 ? said : { ...said, cursor: `page-${page}` }, {
      cursor: `page-${page + 1}`,
      notifications: [notice('mention', asked, now)],
    }),
  );
  const { mentions, next_cursor } = await play(pages).mentions();
  expect(mentions).toHaveLength(5);
  expect(next_cursor).toBe('page-6');
});

describe('writing', () => {
  test('uploads the images first, and says what they show', async () => {
    const blob = {
      $type: 'blob',
      ref: { $link: 'bafkreimadeupimage' },
      mimeType: 'image/png',
      size: 5,
    };
    const { write, played } = play([
      send('com.atproto.repo.uploadBlob', '[5 bytes]', { blob }),
      send(
        'com.atproto.repo.createRecord',
        {
          repo: mina.did,
          collection: 'app.bsky.feed.post',
          rkey: newKey,
          validate: true,
          record: {
            $type: 'app.bsky.feed.post',
            text: 'A picture',
            createdAt: now,
            embed: { $type: 'app.bsky.embed.images', images: [{ image: blob, alt: 'A chart' }] },
          },
        },
        ref(mina, newKey),
      ),
    ]);
    const content = Buffer.from('image').toString('base64');
    expect(
      await write({ text: 'A picture', images: [{ type: 'image/png', content, alt: 'A chart' }] }),
    ).toEqual(made);
    expect(played.asked[0]?.headers.get('content-type')).toBe('image/png');
  });

  test('a mention of nobody stays text', async () => {
    const nobody = getPublic(
      'com.atproto.identity.resolveHandle',
      { handle: 'nobody.example' },
      { error: 'InvalidRequest', message: 'Unable to resolve handle' },
      { status: 400 },
    );
    const plain = send(
      'com.atproto.repo.createRecord',
      {
        repo: mina.did,
        collection: 'app.bsky.feed.post',
        rkey: newKey,
        validate: true,
        record: { $type: 'app.bsky.feed.post', text: 'Hi @nobody.example', createdAt: now },
      },
      ref(mina, newKey),
    );
    expect(await play([nobody, plain]).write({ text: 'Hi @nobody.example' })).toEqual(made);
  });

  test('answers no post that is gone, or that takes no reply from us', async () => {
    const asking = (posts: unknown[]) =>
      get('app.bsky.feed.getPosts', { uris: uri(omar, '3mcaaaaaaaa2a') }, { posts });
    const given = { to: uri(omar, '3mcaaaaaaaa2a'), text: 'Yes' };
    await expect(play([asking([])]).reply(given)).rejects.toMatchObject({ kind: 'not_found' });
    const closed = { ...asked, viewer: { replyDisabled: true } };
    await expect(play([asking([closed])]).reply(given)).rejects.toMatchObject({
      kind: 'forbidden',
      happened: 'no',
    });
  });

  test('takes what Bluesky takes, counted as a person counts', () => {
    const { args } = connector.writes.send_post;
    const family = '👨‍👩‍👧‍👦';
    expect(lengthOf(family)).toBe(1);
    expect(args.safeParse({ text: 'a'.repeat(300) }).success).toBe(true);
    expect(args.safeParse({ text: 'a'.repeat(301) }).success).toBe(false);
    expect(args.safeParse({ text: ' ' }).success).toBe(false);
    // 3,000 bytes: 120 of these are 120 characters and exactly that many bytes.
    expect(fits(family.repeat(120))).toBe(true);
    expect(fits(family.repeat(121))).toBe(false);
    expect(
      connector.writes.send_reply.args.safeParse({ text: 'Yes', to: 'https://x.example/1' }).success,
    ).toBe(false);
  });
});

test('what is a link, a mention and a tag is found by the places of its bytes', async () => {
  const marked = async (given: string) => {
    const bytes = Buffer.from(given);
    const found = await facetsOf(given, async (handle) => (handle === 'omar.example' ? omar.did : null));
    return found.map(({ index, features: [feature] }) => [
      bytes.subarray(index.byteStart, index.byteEnd).toString(),
      feature?.$type.split('#')[1],
    ]);
  };
  expect(await marked('Größe 👋 (https://a.example/x_(y)). #größe, @omar.example!')).toEqual([
    ['https://a.example/x_(y)', 'link'],
    ['#größe', 'tag'],
    ['@omar.example', 'mention'],
  ]);
  expect(await marked('(see https://a.example/b), node.js, #1, mail@omar.example @nobody.example')).toEqual([
    ['https://a.example/b', 'link'],
  ]);
  expect(await marked('Hi ＃東京 now, #\ufe0f\u20e3 #\u20e3 #1.2 #se\u200bo #v2!')).toEqual([
    ['＃東京', 'tag'],
    ['#se', 'tag'],
    ['#v2', 'tag'],
  ]);
  const [wide] = await facetsOf('＃東京', async () => null);
  expect(wide?.features).toEqual([{ $type: 'app.bsky.richtext.facet#tag', tag: '東京' }]);
});
