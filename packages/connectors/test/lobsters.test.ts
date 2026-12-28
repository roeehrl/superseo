import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ReadOperation } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/lobsters/index.ts';

const site = 'https://lobste.rs';

/** Written in the form of the site's JSON, with invented values. */
const recorded = (name: string, ...pairs: [url: string, json: unknown, status?: number][]): Recording => ({
  provider: 'lobsters',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'The JSON forms that https://lobste.rs answers with',
  exchanges: pairs.map(([url, json, status = 200]) => ({
    request: { method: 'GET', url },
    response: { status, headers: { 'content-type': 'application/json' }, json },
  })),
});

const story = (short_id: string, created_at: string, title: string, description = '') => ({
  short_id,
  created_at,
  title,
  url: `https://example.com/${short_id}`,
  score: 4,
  flags: 0,
  comment_count: 2,
  description,
  description_plain: '',
  submitter_user: 'maker',
  user_is_author: true,
  tags: ['programming'],
  short_id_url: `${site}/s/${short_id}`,
  comments_url: `${site}/s/${short_id}/a_title`,
});
const storyAnswer = (short_id: string, posted_at: string, title: string, text = '') => ({
  ref: short_id,
  url: `${site}/s/${short_id}/a_title`,
  kind: 'post',
  conversation_ref: short_id,
  in_reply_to: null,
  title,
  text,
  author: { handle: 'maker', name: null, url: `${site}/~maker` },
  posted_at,
  replies: 2,
  score: 4,
  tags: ['programming'],
  links: [`https://example.com/${short_id}`],
});

const comment = (short_id: string, parent_comment: string | null, words: string, more = {}) => ({
  short_id,
  created_at: '2027-01-11T12:00:00.000-06:00',
  last_edited_at: '2027-01-11T12:00:00.000-06:00',
  is_deleted: false,
  is_moderated: false,
  score: 3,
  flags: 0,
  parent_comment,
  comment: `<p>${words}</p>`,
  comment_plain: words,
  depth: parent_comment === null ? 0 : 1,
  commenting_user: 'reader',
  short_id_url: `${site}/c/${short_id}`,
  url: `${site}/s/aaaaaa/a_title#c_${short_id}`,
  ...more,
});
const withComments = {
  ...story('aaaaaa', '2027-01-11T10:00:00.000-06:00', 'A log crawler', '<p>Words</p>'),
  comments: [
    comment('cccc01', null, 'First'),
    comment('cccc02', 'cccc01', 'Answer'),
    comment('cccc03', null, 'Gone', { is_deleted: true }),
    comment('cccc04', null, 'Other'),
  ],
};
const commentAnswer = (id: string, parent: string, text: string) => ({
  ref: `${site}/s/aaaaaa#c_${id}`,
  url: `${site}/s/aaaaaa/a_title#c_${id}`,
  kind: 'comment',
  conversation_ref: 'aaaaaa',
  in_reply_to: parent,
  title: 'A log crawler',
  text,
  author: { handle: 'reader', name: null, url: `${site}/~reader` },
  posted_at: '2027-01-11T18:00:00.000Z',
  replies: null,
  score: 3,
  tags: ['programming'],
  links: [],
});

/** A full page of 25, so that there is a next one. */
const fullPage = Array.from({ length: 25 }, (_, index) =>
  story(
    `p${String(index).padStart(5, '0')}`,
    '2027-01-11T10:00:00.000-06:00',
    index === 0 ? 'A log crawler' : 'Something else',
  ),
);
const lastPage = [
  story('bbbbbb', '2027-01-10T10:00:00.000-06:00', 'Older', '<p>About crawlers</p>'),
  story('dddddd', '2027-01-01T10:00:00.000-06:00', 'Much older crawler'),
];

describeConnector(connector, {
  credential: null,
  now: '2027-01-12T09:00:00Z',
  check: {
    recording: recorded('check', [`${site}/newest.json`, lastPage]),
    works: ['posts.search', 'posts.read'],
  },
  reads: {
    search_posts: {
      args: { tags: ['programming', 'web'], words: ['Crawler'], since: '2027-01-09T00:00:00Z' },
      recording: recorded(
        'two pages',
        [`${site}/t/programming,web.json`, fullPage],
        [`${site}/t/programming,web/page/2.json`, lastPage],
      ),
      answer: {
        posts: [
          storyAnswer('p00000', '2027-01-11T16:00:00.000Z', 'A log crawler'),
          storyAnswer('bbbbbb', '2027-01-10T16:00:00.000Z', 'Older', 'About crawlers'),
        ],
        next_cursor: null,
      },
      needs: ['0.short_id', '0.created_at', '0.submitter_user', '0.comments_url'],
    },
    post: {
      args: { ref: `${site}/s/aaaaaa/a_title#c_cccc02` },
      recording: recorded('a comment', [`${site}/s/aaaaaa.json`, withComments]),
      answer: {
        found: true,
        seen_by_others: true,
        post: commentAnswer('cccc02', `${site}/s/aaaaaa#c_cccc01`, 'Answer'),
      },
      needs: ['comments', 'title'],
    },
    thread: {
      args: { ref: 'aaaaaa' },
      recording: recorded('a story', [`${site}/s/aaaaaa.json`, withComments]),
      answer: {
        post: {
          ...storyAnswer('aaaaaa', '2027-01-11T16:00:00.000Z', 'A log crawler', 'Words'),
          links: ['https://example.com/aaaaaa'],
        },
        replies: [
          commentAnswer('cccc01', 'aaaaaa', 'First'),
          commentAnswer('cccc02', `${site}/s/aaaaaa#c_cccc01`, 'Answer'),
          commentAnswer('cccc04', 'aaaaaa', 'Other'),
        ],
      },
      needs: ['comments', 'short_id'],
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
    { orgId: 'a0000000-0000-4000-8000-000000000000' },
  );
  const operation = connector.reads[method as keyof typeof connector.reads] as ReadOperation;
  return drive(clock, operation.run(context, operation.args.parse(args)));
}

describe('a story or a comment of Lobsters', () => {
  test('one that is gone is not found', async () => {
    const answer = await read(
      'post',
      { ref: 'zzzzzz' },
      recorded('gone', [`${site}/s/zzzzzz.json`, {}, 404]),
    );
    expect(answer).toEqual({ found: false, seen_by_others: false, post: null });
  });

  test('a removed comment is there and not seen', async () => {
    const answer = await read(
      'post',
      { ref: 'aaaaaa#c_cccc03' },
      recorded('removed', [`${site}/s/aaaaaa.json`, withComments]),
    );
    expect(answer).toMatchObject({ found: true, seen_by_others: false });
  });

  test('a thread under a comment holds its answers alone', async () => {
    const answer = await read(
      'thread',
      { ref: 'aaaaaa#c_cccc01' },
      recorded('under', [`${site}/s/aaaaaa.json`, withComments]),
    );
    expect(answer).toMatchObject({ post: { text: 'First' }, replies: [{ text: 'Answer' }] });
  });

  test('a read of many pages says where the next one goes on', async () => {
    const pages = [1, 2, 3, 4].map(
      (page) =>
        [page === 1 ? `${site}/newest.json` : `${site}/newest/page/${page}.json`, fullPage] as [
          string,
          unknown,
        ],
    );
    expect(await read('search_posts', {}, recorded('many', ...pages))).toMatchObject({ next_cursor: '5' });
  });

  test('a text story with a null url parses in post and search_posts', async () => {
    const textStory = {
      ...story(
        'text01',
        '2027-01-11T10:00:00.000-06:00',
        'Ask Lobsters: crawler notes',
        '<p>See <a href="https://example.org/notes">notes</a>.</p>',
      ),
      url: null,
    };
    const seen = await read(
      'post',
      { ref: 'text01' },
      recorded('text story', [`${site}/s/text01.json`, { ...textStory, comments: [] }]),
    );
    expect(seen).toMatchObject({
      found: true,
      seen_by_others: true,
      post: { ref: 'text01', links: ['https://example.org/notes'] },
    });
    const found = await read(
      'search_posts',
      { words: ['crawler'] },
      recorded('text story feed', [`${site}/newest.json`, [textStory]]),
    );
    expect(found).toMatchObject({
      posts: [{ ref: 'text01', links: ['https://example.org/notes'] }],
      next_cursor: null,
    });
  });
});
