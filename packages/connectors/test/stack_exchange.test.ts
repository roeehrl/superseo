import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ReadOperation } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { ConnectorError } from '../src/core/errors.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/stack_exchange/index.ts';

const api = 'https://api.stackexchange.com/2.3';
const app = { api_key: 'stack-key-made-up-0001((' };

/** Written from the documented wrapper and types, with invented values. */
const recorded = (name: string, ...pairs: [url: string, json: unknown, status?: number][]): Recording => ({
  provider: 'stack_exchange',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://api.stackexchange.com/docs',
  exchanges: pairs.map(([url, json, status = 200]) => ({
    request: { method: 'GET', url },
    response: {
      status,
      headers: { 'content-type': 'application/json', date: 'Tue, 12 Jan 2027 09:00:00 GMT' },
      json,
    },
  })),
});
const wrap = (items: unknown[], more = {}) => ({
  items,
  has_more: false,
  quota_max: 10_000,
  quota_remaining: 9_000,
  ...more,
});

const created = Date.parse('2027-01-11T10:00:00Z') / 1000;
const owner = {
  user_id: 7,
  display_name: 'Ada &amp; Co',
  link: 'https://stackoverflow.com/users/7/ada',
  user_type: 'registered',
  reputation: 90,
};
const question = {
  question_id: 900,
  title: 'How do I rank a &quot;docs&quot; site?',
  body: '<p>Tried <a href="https://example.com/a">this</a>.</p>',
  link: 'https://stackoverflow.com/questions/900/how-do-i-rank',
  creation_date: created,
  score: 2,
  answer_count: 1,
  is_answered: false,
  tags: ['seo'],
  owner,
  view_count: 10,
  content_license: 'CC BY-SA 4.0',
};
const author = { handle: '7', name: 'Ada & Co', url: 'https://stackoverflow.com/users/7/ada' };
const questionAnswer = {
  ref: 'stackoverflow:900',
  url: question.link,
  kind: 'post',
  conversation_ref: 'stackoverflow:900',
  in_reply_to: null,
  title: 'How do I rank a "docs" site?',
  text: 'Tried this.',
  author,
  posted_at: '2027-01-11T10:00:00.000Z',
  replies: 1,
  score: 2,
  tags: ['seo'],
  links: ['https://example.com/a'],
  is_answered: false,
  is_closed: false,
};
const reply = (
  ref: string,
  url: string,
  text: string,
  posted_at: string,
  who: unknown = author,
  under = 'stackoverflow:900',
) => ({
  ref: `stackoverflow:${ref}`,
  url,
  kind: 'comment',
  conversation_ref: 'stackoverflow:900',
  in_reply_to: under,
  title: questionAnswer.title,
  text,
  author: who,
  posted_at,
  replies: null,
  score: 0,
  tags: ['seo'],
  links: [],
});

const searchUrl = (page: number) =>
  `${api}/search/advanced?site=stackoverflow&q=rank&tagged=seo;web&fromdate=${created - 3600}&sort=creation&order=desc&page=${page}&pagesize=100&filter=withbody`;
const list = (page = 1, more = '') =>
  `site=stackoverflow&filter=withbody&sort=creation&order=desc&pagesize=100&page=${page}${more}`;
const one = 'site=stackoverflow&filter=withbody';
const answerOf = (answer_id: number, after: number) => ({
  answer_id,
  question_id: 900,
  body: '<p>Do this</p>',
  creation_date: created + after,
  score: 0,
  owner,
});
const commentOf = (comment_id: number, post_id: number, after: number, body = 'Which one?') => ({
  comment_id,
  post_id,
  body,
  creation_date: created + after,
  score: 0,
  owner,
});

describeConnector(connector, {
  credential: null,
  app,
  now: '2027-01-12T09:00:00Z',
  check: {
    recording: recorded('check', [`${api}/info?site=stackoverflow`, wrap([{ total_questions: 5 }])]),
    works: ['posts.search', 'posts.read'],
  },
  connect: {
    given: { api_key: 'stack-key-made-up-0002((' },
    recording: recorded('a key', [`${api}/info?site=stackoverflow`, wrap([{ total_questions: 5 }])]),
    grant: { credential: null, external_id: 'stack_exchange', can_write: false, scopes: [] },
  },
  reads: {
    search_posts: {
      args: { query: 'rank', tags: ['seo', 'web'], since: '2027-01-11T09:00:00Z' },
      recording: recorded(
        'two pages',
        [searchUrl(1), wrap([question], { has_more: true })],
        [searchUrl(2), wrap([])],
      ),
      answer: { posts: [questionAnswer], next_cursor: null, backoff_seconds: null, quota_left: 9_000 },
      needs: ['items', 'has_more', 'quota_remaining'],
    },
    post: {
      args: { ref: 'https://stackoverflow.com/questions/900/how-do-i-rank' },
      recording: recorded('one', [`${api}/questions/900?${one}`, wrap([question])]),
      answer: { found: true, seen_by_others: true, post: questionAnswer, backoff_seconds: null },
      needs: ['items', 'items.0.question_id', 'items.0.link', 'items.0.body'],
    },
    thread: {
      args: { ref: 'stackoverflow:900' },
      recording: recorded(
        'with answers and the comments of both',
        [`${api}/questions/900?${one}`, wrap([question])],
        [`${api}/questions/900/answers?${list()}`, wrap([answerOf(902, 700), answerOf(901, 600)])],
        [
          `${api}/questions/900/comments?${list()}`,
          wrap([{ ...commentOf(77, 900, 60), owner: { user_type: 'does_not_exist', display_name: 'Gone' } }]),
        ],
        [`${api}/answers/902;901/comments?${list()}`, wrap([commentOf(78, 901, 900, 'Thanks')])],
      ),
      answer: {
        post: questionAnswer,
        replies: [
          reply(
            'comment:77',
            `${question.link}#comment77_900`,
            'Which one?',
            '2027-01-11T10:01:00.000Z',
            null,
          ),
          reply('answer:901', 'https://stackoverflow.com/a/901', 'Do this', '2027-01-11T10:10:00.000Z'),
          reply('answer:902', 'https://stackoverflow.com/a/902', 'Do this', '2027-01-11T10:11:40.000Z'),
          reply(
            'comment:78',
            `${question.link}/901#comment78_901`,
            'Thanks',
            '2027-01-11T10:15:00.000Z',
            author,
            'stackoverflow:answer:901',
          ),
        ],
        truncated: false,
        backoff_seconds: null,
      },
      needs: ['items', 'items.0.comment_id', 'items.0.post_id'],
    },
  },
  writes: {},
});

async function read(method: keyof typeof connector.reads, args: unknown, recording: Recording) {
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
    { orgId: 'a0000000-0000-4000-8000-000000000000', app },
  );
  const operation = connector.reads[method as keyof typeof connector.reads] as ReadOperation;
  const answer = await drive(clock, operation.run(context, operation.args.parse(args)));
  return { answer, asked: played.asked, left: played.left(), now: clock.now() };
}

const failure = (error_id: number, error_name: string, error_message: string) =>
  recorded('a failure', [
    `${api}/questions/1?site=stackoverflow&filter=withbody`,
    { error_id, error_name, error_message },
    400,
  ]);

describe('Stack Exchange', () => {
  test('sends the key in the header and never in the address', async () => {
    const { asked } = await read(
      'post',
      { ref: '1' },
      recorded('none', [`${api}/questions/1?site=stackoverflow&filter=withbody`, wrap([])]),
    );
    expect(asked[0]?.headers.get('authorization')).toBe(`Bearer ${app.api_key}`);
    expect(asked[0]?.request.url).not.toContain('stack-key');
  });

  test.each([
    ['app_refused', 400, 'bad_parameter', '`key` doesn’t match a known application'],
    ['app_refused', 402, 'invalid_access_token', 'does not exist'],
    ['forbidden', 403, 'access_denied', 'Not for this'],
    ['invalid', 400, 'bad_parameter', 'No site found for name `x`'],
    ['unavailable', 503, 'temporarily_unavailable', 'Later'],
  ] as const)('reads %s out of error %i', async (kind, id, name, message) => {
    const times = kind === 'unavailable' ? 3 : 1;
    const one = failure(id, name, message);
    const recording = { ...one, exchanges: Array.from({ length: times }, () => one.exchanges).flat() };
    await expect(read('post', { ref: '1' }, recording)).rejects.toMatchObject({ kind });
  });

  test('a throttle says from when it may be called', async () => {
    const error: ConnectorError = await read(
      'post',
      { ref: '1' },
      failure(
        502,
        'throttle_violation',
        'too many requests from this IP, more requests available in 80 seconds',
      ),
    ).then(
      () => expect.fail('it did not fail'),
      (reason) => reason,
    );
    expect(error.kind).toBe('rate_limited');
    expect(error.retry_at?.toISOString()).toBe('2027-01-12T09:01:20.000Z');
  });

  test('stops at the pause that the API asks for, and says where to go on', async () => {
    const { answer } = await read(
      'search_posts',
      { tags: ['seo'] },
      recorded('a backoff', [
        `${api}/search/advanced?site=stackoverflow&tagged=seo&sort=creation&order=desc&page=1&pagesize=100&filter=withbody`,
        wrap([question], { has_more: true, backoff: 12 }),
      ]),
    );
    expect(answer).toMatchObject({ next_cursor: '2', backoff_seconds: 12 });
  });

  test('asks for words or a tag', () => {
    expect(connector.reads.search_posts.args.safeParse({}).success).toBe(false);
  });

  test('goes on from any page that it answered itself', async () => {
    const page = (number: number, more = {}) =>
      [
        `${api}/search/advanced?site=stackoverflow&tagged=seo&sort=creation&order=desc&page=${number}&pagesize=100&filter=withbody`,
        wrap([], more),
      ] as [string, unknown];
    const { answer } = await read(
      'search_posts',
      { tags: ['seo'], cursor: '23' },
      recorded('three pages', ...[23, 24, 25].map((number) => page(number, { has_more: true }))),
    );
    expect(answer).toMatchObject({ next_cursor: '26' });
    await read('search_posts', { tags: ['seo'], cursor: '26' }, recorded('the next', page(26)));
  });
});

describe('what names a post of Stack Exchange', () => {
  const at = (ref: string, site?: string) =>
    connector.reads.post.args.safeParse(site === undefined ? { ref } : { ref, site }).data;

  test.each([
    ['900', 'stackoverflow', 'question', '900'],
    ['https://superuser.com/questions/900/x', 'superuser', 'question', '900'],
    ['https://superuser.com/q/900/7', 'superuser', 'question', '900'],
    ['https://webmasters.stackexchange.com/questions/900', 'webmasters', 'question', '900'],
    ['https://webmasters.meta.stackexchange.com/questions/900/x', 'webmasters.meta', 'question', '900'],
    ['https://meta.stackexchange.com/q/900', 'meta', 'question', '900'],
    ['https://mathoverflow.net/questions/900/x?noredirect=1', 'mathoverflow.net', 'question', '900'],
    ['https://ja.stackoverflow.com/questions/900/x', 'ja.stackoverflow', 'question', '900'],
    ['https://stackoverflow.com/a/901', 'stackoverflow', 'answer', '901'],
    ['https://stackoverflow.com/a/901/7', 'stackoverflow', 'answer', '901'],
    ['https://stackoverflow.com/questions/900/x/901#901', 'stackoverflow', 'answer', '901'],
    ['https://stackoverflow.com/questions/900/x#901', 'stackoverflow', 'answer', '901'],
    ['https://stackoverflow.com/questions/900/x#comment77_900', 'stackoverflow', 'comment', '77'],
    ['https://superuser.com/questions/900/x/901#comment78_901', 'superuser', 'comment', '78'],
    ['https://superuser.com/posts/comments/78', 'superuser', 'comment', '78'],
    ['answer:901', 'stackoverflow', 'answer', '901'],
    ['superuser:comment:77', 'superuser', 'comment', '77'],
    ['superuser:900', 'superuser', 'question', '900'],
  ])('%s', (ref, site, kind, id) => {
    expect(at(ref)).toEqual({ site, kind, id });
  });

  test('takes the site beside a number, by its name or its host', () => {
    expect(at('900', 'superuser')).toMatchObject({ site: 'superuser' });
    expect(at('answer:901', 'superuser.com')).toMatchObject({ site: 'superuser', kind: 'answer' });
    expect(at('https://superuser.com/q/900', 'superuser')).toMatchObject({ site: 'superuser' });
  });

  test.each([
    ['https://example.com/questions/1'],
    ['https://stackoverflow.com.example.com/questions/1'],
    ['https://notstackoverflow.com/questions/1'],
    ['https://stackexchange.com/questions/1'],
    ['https://stackoverflow.com/users/7/ada'],
    ['x:900'],
    ['900/answers'],
  ])('refuses %s', (ref) => {
    expect(at(ref)).toBeUndefined();
  });

  test('refuses a site that the address contradicts', () => {
    expect(at('https://superuser.com/questions/900/x', 'stackoverflow')).toBeUndefined();
  });
});

describe('an answer and a comment of Stack Exchange', () => {
  test('an answer is read as itself, and not as its question', async () => {
    const { answer } = await read(
      'post',
      { ref: 'https://superuser.com/questions/900/x/901#901' },
      recorded('an answer', [
        `${api}/answers/901?site=superuser&filter=withbody`,
        wrap([answerOf(901, 600)], { backoff: 9 }),
      ]),
    );
    expect(answer).toMatchObject({
      found: true,
      post: {
        ref: 'superuser:answer:901',
        url: 'https://superuser.com/a/901',
        in_reply_to: 'superuser:900',
        text: 'Do this',
        title: null,
      },
      backoff_seconds: 9,
    });
  });

  test('a comment is read as itself, and one that is gone is not found', async () => {
    const url = `${api}/comments/77?${one}`;
    const { answer } = await read(
      'post',
      { ref: 'comment:77' },
      recorded('it', [url, wrap([commentOf(77, 901, 60)])]),
    );
    expect(answer).toMatchObject({
      post: { url: 'https://stackoverflow.com/posts/comments/77', text: 'Which one?', in_reply_to: null },
    });
    const { answer: none } = await read('post', { ref: 'comment:77' }, recorded('gone', [url, wrap([])]));
    expect(none).toEqual({ found: false, seen_by_others: false, post: null, backoff_seconds: null });
  });

  test('under an answer are its comments', async () => {
    const { answer } = await read(
      'thread',
      { ref: 'answer:901' },
      recorded(
        'an answer',
        [`${api}/answers/901?${one}`, wrap([answerOf(901, 600)])],
        [`${api}/answers/901/comments?${list()}`, wrap([commentOf(78, 901, 900)])],
      ),
    );
    expect(answer).toMatchObject({
      post: { ref: 'stackoverflow:answer:901' },
      replies: [
        {
          ref: 'stackoverflow:comment:78',
          in_reply_to: 'stackoverflow:answer:901',
          conversation_ref: 'stackoverflow:900',
        },
      ],
    });
  });

  test('after a comment is what was said there later', async () => {
    const { answer } = await read(
      'thread',
      { ref: 'comment:77' },
      recorded(
        'a comment',
        [`${api}/comments/77?${one}`, wrap([commentOf(77, 901, 60)])],
        [
          `${api}/posts/901/comments?${list(1, `&fromdate=${created + 60}`)}`,
          wrap([commentOf(79, 901, 90), commentOf(77, 901, 60)]),
        ],
      ),
    );
    expect((answer as { replies: { ref: string }[] }).replies.map(({ ref }) => ref)).toEqual([
      'stackoverflow:comment:79',
    ]);
  });
});

describe('a long or a slow thread of Stack Exchange', () => {
  const since = '2027-01-11T10:30:00Z';
  const recent = `&fromdate=${created + 1800}`;

  test('since: finds the new comment under an old answer, and what is on a later page', async () => {
    const old = Array.from({ length: 100 }, (_, index) => answerOf(1000 + index, 100));
    const ids = [902, ...old.map(({ answer_id }) => answer_id)];
    const under = (some: number[]) => `${api}/answers/${some.join(';')}/comments?${list(1, recent)}`;
    const { answer, left } = await read(
      'thread',
      { ref: '900', since },
      recorded(
        'over 100 answers',
        [`${api}/questions/900?${one}`, wrap([question])],
        [
          `${api}/questions/900/answers?${list()}`,
          wrap([answerOf(902, 7200), ...old.slice(0, 99)], { has_more: true }),
        ],
        [`${api}/questions/900/answers?${list(2)}`, wrap(old.slice(99))],
        [
          `${api}/questions/900/comments?${list(1, recent)}`,
          wrap([commentOf(80, 900, 5000)], { has_more: true }),
        ],
        [`${api}/questions/900/comments?${list(2, recent)}`, wrap([commentOf(81, 900, 4000)])],
        [under(ids.slice(0, 100)), wrap([])],
        [under(ids.slice(100)), wrap([commentOf(82, 1099, 6000)])],
      ),
    );
    expect(left).toEqual([]);
    expect((answer as { replies: { ref: string }[] }).replies).toMatchObject([
      { ref: 'stackoverflow:comment:81' },
      { ref: 'stackoverflow:comment:80' },
      { ref: 'stackoverflow:comment:82', in_reply_to: 'stackoverflow:answer:1099' },
      { ref: 'stackoverflow:answer:902' },
    ]);
    expect(answer).toMatchObject({ truncated: false });
  });

  const slow = (backoff: number, more = false) =>
    recorded(
      'a pause',
      [`${api}/questions/900?${one}`, wrap([question], { backoff: 5 })],
      [`${api}/questions/900/answers?${list()}`, wrap([], { backoff, has_more: more })],
      ...(more ? [[`${api}/questions/900/answers?${list(2)}`, wrap([])] as [string, unknown]] : []),
      [`${api}/questions/900/comments?${list()}`, wrap([])],
    );

  test('says how long the next read has to wait', async () => {
    const { answer } = await read('thread', { ref: '900' }, slow(30));
    expect(answer).toMatchObject({ backoff_seconds: 30 });
  });

  test('keeps the pause before it calls the same method again', async () => {
    const { answer, now } = await read('thread', { ref: '900' }, slow(12, true));
    expect(answer).toMatchObject({ backoff_seconds: null });
    expect(now.getTime()).toBeGreaterThanOrEqual(Date.parse('2027-01-12T09:00:12Z'));
  });

  test('a pause that is too long to stand still for ends the read with its end', async () => {
    await expect(read('thread', { ref: '900' }, slow(60, true))).rejects.toMatchObject({
      kind: 'rate_limited',
      retry_at: new Date('2027-01-12T09:01:00Z'),
    });
  });
});
