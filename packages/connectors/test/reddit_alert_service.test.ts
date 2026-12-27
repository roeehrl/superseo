import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { Credential, ReadOperation } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/reddit_alert_service/index.ts';
import { readMail } from '../src/providers/reddit_alert_service/matches.ts';
import { noticeAddress, noticeToken, readNotice } from '../src/providers/reddit_alert_service/notices.ts';

const feed = 'https://f5bot.com/feed/made-up-feed-secret-000111/json';
const parts = { feed_url: feed, api_token: 'f5-api-token-made-up-000222' };
const credential = { ...parts, notice_secret: 'notice-secret-made-up-000333' };
const alerts = 'https://f5bot.com/api/get-alerts';

/** Written from the documented forms, with invented values. */
const recorded = (name: string, ...pairs: [url: string, json: unknown, status?: number][]): Recording => ({
  provider: 'reddit_alert_service',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://f5bot.com/docs-api and https://jsonfeed.org/version/1.1',
  exchanges: pairs.map(([url, json, status = 200]) => ({
    request: { method: 'GET', url },
    response: { status, headers: { 'content-type': 'application/json' }, json },
  })),
});

const item = {
  id: 'F5BOT-alert-1',
  url: 'https://www.reddit.com/r/selfhosted/comments/abc123/which_log_tool/def456/',
  title: 'log crawler - Reddit Comments - Which log tool?',
  content_html: 'Any good <b>log crawler</b>?',
  date_published: '2027-01-11T19:20:30+01:00',
  group: '',
  username: 'someone',
  tags: ['log crawler', 'Reddit Comments'],
};
const other = { ...item, id: 'F5BOT-alert-2', url: 'https://news.ycombinator.com/item?id=1' };
const match = {
  ref: 't1_def456',
  url: 'https://www.reddit.com/r/selfhosted/comments/abc123/which_log_tool/def456/',
  kind: 'comment',
  conversation_ref: 't3_abc123',
  community: 'selfhosted',
  in_reply_to: null,
  title: 'Which log tool?',
  text: 'Any good log crawler?',
  author: { handle: 'someone', name: null, url: 'https://www.reddit.com/user/someone' },
  posted_at: '2027-01-11T18:20:30.000Z',
  replies: null,
  score: null,
  tags: [],
  links: [],
  keyword: 'log crawler',
};
const jsonFeed = (items: unknown[], more = {}) => ({
  version: 'https://jsonfeed.org/version/1.1',
  title: 'F5Bot',
  items,
  ...more,
});
const keyword = { id: 1, keyword: 'log crawler', flags: 'whole only-reddit', enabled: 1, group: '' };
const keywordsAnswer = { success: true, data: [keyword], count: 1 };
const check = recorded('check', [feed, jsonFeed([item])], [alerts, keywordsAnswer]);

describeConnector(connector, {
  credential,
  now: '2027-01-12T09:00:00Z',
  check: { recording: check, works: ['posts.search', 'keywords.read'] },
  connect: {
    given: { feed_url: feed, api_token: credential.api_token },
    recording: check,
    grant: { credential: parts, external_id: 'f5bot', can_write: false, scopes: [] },
  },
  reads: {
    search_posts: {
      args: { keyword: 'Log Crawler', since: '2027-01-11T00:00:00Z' },
      recording: recorded(
        'two pages',
        [feed, jsonFeed([item, other], { next_url: `${feed}?next_id=F5BOT-alert-1` })],
        [
          `${feed}?next_id=F5BOT-alert-1`,
          jsonFeed([{ ...item, id: 'F5BOT-alert-0', date_published: '2027-01-01T00:00:00Z' }], {
            next_url: `${feed}?next_id=F5BOT-alert-0`,
          }),
        ],
      ),
      answer: {
        posts: [match],
        newest_at: '2027-01-11T18:20:30.000Z',
        newest_id: 'F5BOT-alert-2',
        next_cursor: null,
        has_newer: false,
      },
      needs: ['items', 'version', 'items.0.url', 'items.0.date_published'],
    },
    keywords: {
      args: {},
      recording: recorded('keywords', [
        alerts,
        { success: true, data: [keyword, { ...keyword, id: 2, flags: 'only-hackernews', enabled: false }] },
      ]),
      answer: [
        {
          id: 1,
          keyword: 'log crawler',
          flags: 'whole only-reddit',
          group: '',
          is_enabled: true,
          watches_reddit: true,
        },
        {
          id: 2,
          keyword: 'log crawler',
          flags: 'only-hackernews',
          group: '',
          is_enabled: false,
          watches_reddit: false,
        },
      ],
      needs: ['data', 'data.0.keyword', 'success'],
    },
  },
  writes: {},
});

function setUp(recording: Recording, held: Credential) {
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
    { orgId: 'a0000000-0000-4000-8000-000000000000', credential: held },
  );
  return { clock, context, played };
}

async function accept(values: Record<string, string>, recording: Recording) {
  const { clock, context, played } = setUp(recording, values);
  if (connector.connect.kind !== 'key') throw new Error('not a key');
  const grant = await drive(clock, connector.connect.accept(context, { values, can_write: false }));
  return { grant, asked: played.asked };
}
const nothing = { feed_url: '', api_token: '', mail_from: '' };

describe('connecting the alert service', () => {
  test('a feed alone is enough, and the token is not sent to it', async () => {
    const { grant, asked } = await accept(
      { ...nothing, feed_url: `${feed}?group=seo&next_id=5` },
      recorded('feed', [`${feed}?group=seo`, jsonFeed([])]),
    );
    expect(grant.credential).toEqual({
      feed_url: `${feed}?group=seo`,
      notice_secret: expect.stringMatching(/^[\w-]{43}$/),
    });
    expect(asked.map(({ headers }) => headers.get('authorization'))).toEqual([null]);
  });

  test('a token goes to the API alone', async () => {
    const { asked } = await accept({ ...nothing, ...parts }, check);
    expect(asked.map(({ headers }) => headers.get('authorization'))).toEqual([
      null,
      `Bearer ${credential.api_token}`,
    ]);
  });

  test('an address of another host is refused, and so is a sender that is none', async () => {
    for (const wrong of [{ feed_url: 'https://evil.example/feed' }, { mail_from: 'the service' }]) {
      await expect(accept({ ...nothing, ...wrong }, recorded('none'))).rejects.toMatchObject({
        kind: 'invalid',
      });
    }
  });

  test('with neither, it takes matches by webhook, each time with a new secret', async () => {
    const one = (await accept(nothing, recorded('none'))).grant.credential;
    const two = (await accept(nothing, recorded('none'))).grant.credential;
    expect(Object.keys(one ?? {})).toEqual(['notice_secret']);
    expect(one).not.toEqual(two);
  });

  test('or by mail, from the address that was entered', async () => {
    const { grant } = await accept({ ...nothing, mail_from: 'Alerts@service.example' }, recorded('none'));
    expect(grant.credential).toMatchObject({ mail_from: 'alerts@service.example' });
  });
});

describe('the health of the alert service', () => {
  const found = async (held: Credential, recording: Recording) => {
    const { clock, context } = setUp(recording, held);
    return (await drive(clock, connector.check(context))).capabilities;
  };
  const { feed_url, api_token, notice_secret } = credential;

  test('a part that was not given is no fault', async () => {
    expect(await found({ feed_url, notice_secret }, recorded('feed', [feed, jsonFeed([item])]))).toEqual({
      'posts.search': { state: 'works' },
    });
    expect(await found({ api_token, notice_secret }, recorded('api', [alerts, keywordsAnswer]))).toEqual({
      'keywords.read': { state: 'works' },
    });
    expect(await found({ notice_secret }, recorded('none'))).toEqual({});
  });

  test('a read that needs a part that was not given says which, and does not fault the connection', async () => {
    const { context } = setUp(recorded('none'), { notice_secret });
    const search = connector.reads.search_posts as ReadOperation;
    for (const work of [search.run(context, {}), connector.reads.keywords.run(context, {})]) {
      await expect(work).rejects.toMatchObject({
        kind: 'not_connected',
        message: expect.stringContaining('without'),
      });
    }
  });

  test('a feed that has had nothing of Reddit for two weeks is told', async () => {
    const on = (date_published: string, of = item) => ({ ...of, date_published });
    const state = async (...items: unknown[]) =>
      (await found({ feed_url, notice_secret }, recorded('feed', [feed, jsonFeed(items)])))['posts.search'];
    expect(await state()).toEqual({ state: 'works' });
    expect(await state(on('2026-12-30T00:00:00Z'))).toEqual({ state: 'works' });
    expect(await state(on('2027-01-12T00:00:00Z', other), on('2026-12-20T00:00:00Z'))).toEqual({
      state: 'refused',
      reason: 'No match on Reddit since 2026-12-20. The service may have stopped reading it',
    });
    expect(await state(on('2026-12-20T00:00:00Z', other))).toEqual({ state: 'works' });
    const full = Array.from({ length: 100 }, () => on('2026-12-20T00:00:00Z', other));
    expect(await state(...full)).toMatchObject({ state: 'refused' });
  });
});

describe('reading the feed', () => {
  const alert = (number: number, date_published = item.date_published) => ({
    ...item,
    id: `F5BOT-alert-${number}`,
    date_published,
  });
  const read = async (args: unknown, recording: Recording) => {
    const { clock, context, played } = setUp(recording, credential);
    const { search_posts } = connector.reads;
    const answer = await drive(clock, search_posts.run(context, search_posts.args.parse(args)));
    expect(played.left()).toEqual([]);
    return answer;
  };
  const older = (id: number) => ({ next_url: `${feed}?next_id=${id}` });

  test('stops at the first page that is older than since', async () => {
    const recording = recorded('one page', [feed, jsonFeed([alert(9)], older(9))]);
    const answer = await read({ since: '2027-01-12T00:00:00Z' }, recording);
    expect(answer).toMatchObject({ posts: [], next_cursor: null, newest_id: 'F5BOT-alert-9' });
  });

  test('says where to go on after its three pages, without the secret of the feed', async () => {
    const answer = await read(
      { since: '2027-01-01T00:00:00Z' },
      recorded(
        'three pages',
        [feed, jsonFeed([alert(9)], older(9))],
        // A feed of one group may have an empty page in between.
        [`${feed}?next_id=9`, jsonFeed([], older(8))],
        [`${feed}?next_id=8`, jsonFeed([alert(7)], older(7))],
      ),
    );
    expect(answer).toMatchObject({ next_cursor: '7' });
    expect(answer.posts).toHaveLength(2);
    expect(JSON.stringify(answer)).not.toContain('made-up-feed-secret');
    expect(
      await read({ cursor: '7' }, recorded('the rest', [`${feed}?next_id=7`, jsonFeed([alert(6)])])),
    ).toMatchObject({ next_cursor: null, newest_id: null, posts: [{}] });
  });

  test('reads only what came after the last one, until there is no more', async () => {
    const answer = await read(
      { after: 'F5BOT-alert-9' },
      recorded(
        'newer',
        [`${feed}?prev_id=F5BOT-alert-9`, jsonFeed([alert(11), alert(10)])],
        [`${feed}?prev_id=F5BOT-alert-11`, jsonFeed([])],
      ),
    );
    expect(answer).toMatchObject({ newest_id: 'F5BOT-alert-11', has_newer: false });
    expect(answer.posts).toHaveLength(2);
  });

  test('keeps the last one when nothing came, and says when more is waiting', async () => {
    expect(
      await read({ after: '9' }, recorded('nothing', [`${feed}?prev_id=9`, jsonFeed([])])),
    ).toMatchObject({ posts: [], newest_id: '9', has_newer: false });
    const pages = [9, 10, 11].map(
      (id) =>
        [`${feed}?prev_id=${id === 9 ? 9 : `F5BOT-alert-${id}`}`, jsonFeed([alert(id + 1)])] as [
          string,
          unknown,
        ],
    );
    expect(await read({ after: '9' }, recorded('many', ...pages))).toMatchObject({
      newest_id: 'F5BOT-alert-12',
      has_newer: true,
    });
  });

  test('takes one of the two places to begin', () => {
    expect(connector.reads.search_posts.args.safeParse({ after: '1', cursor: '2' }).success).toBe(false);
  });
});

const connection_id = 'a0000000-0000-4000-8000-000000000001';
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

describe('a notice of the webhook', () => {
  const given = { credential, connection_id, body: bytes(item) };
  const token = noticeToken(credential, connection_id);

  test('is read when its address holds the secret of the connection', () => {
    expect(readNotice({ ...given, token })).toEqual({ ok: true, delivery_id: 'F5BOT-alert-1', match });
  });

  test('the address that the person enters holds it, and nothing of the credential', () => {
    const address = new URL(noticeAddress('https://app.superseo.example', credential, connection_id));
    expect(address.pathname).toBe('/hooks/reddit_alert_service');
    expect(address.searchParams.get('connection')).toBe(connection_id);
    expect(address.searchParams.get('token')).toBe(token);
    expect(address.href).not.toContain(credential.notice_secret);
  });

  test('is refused without it, or with that of another connection', () => {
    expect(readNotice({ ...given, token: null })).toMatchObject({ ok: false, why: 'unsigned' });
    const wrong = noticeToken(credential, 'a0000000-0000-4000-8000-000000000002');
    expect(readNotice({ ...given, token: wrong })).toMatchObject({ ok: false, why: 'unsigned' });
  });

  test('of another site has no match, and a broken one says where', () => {
    expect(readNotice({ ...given, token, body: bytes(other) })).toMatchObject({ ok: true, match: null });
    expect(readNotice({ ...given, token, body: bytes({ ...item, url: 3 }) })).toEqual({
      ok: false,
      why: 'unreadable',
      message: 'The notice is not as expected: url',
    });
    expect(readNotice({ ...given, token, body: new TextEncoder().encode('x') })).toMatchObject({
      why: 'unreadable',
    });
  });
});

describe('a mail of the alert service', () => {
  const held = { ...credential, mail_from: 'alerts@service.example' };
  const mail = { received_at: '2027-01-12T08:00:00Z', credential: held };

  test('gives each thread on Reddit that it links to once, also through a counting address', () => {
    const counted = `https://f5bot.com/url?u=${encodeURIComponent(match.url)}&i=1`;
    const found = readMail({
      ...mail,
      from: 'F5Bot <Alerts@service.example>',
      html: `<a href="${counted.replace('&', '&amp;')}">Which log tool?</a> <a href="https://f5bot.com/account">account</a>`,
      text: `${match.url}\nhttps://www.reddit.com/r/seo/comments/zzz999/new_thread/`,
    });
    expect(found).toMatchObject({
      ok: true,
      matches: [
        { ref: 't1_def456', title: 'Which log tool?' },
        { ref: 't3_zzz999', title: null },
      ],
    });
  });

  test('from another address, or for a connection that names none, is refused', () => {
    const from = 'alerts@service.example <other@evil.example>';
    expect(readMail({ ...mail, from, text: match.url })).toMatchObject({ ok: false, why: 'other_sender' });
    expect(readMail({ ...mail, credential, from: 'alerts@service.example', text: match.url })).toMatchObject({
      ok: false,
    });
  });
});
