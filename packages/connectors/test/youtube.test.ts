import { createTestClock, createTestIds } from '@superseo/testing';
import { codonic, people } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { ConnectionFacts } from '../src/core/adapter.ts';
import { createContext, createMintCache, type MintCache } from '../src/core/context.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { type Recording, replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector from '../src/providers/youtube/index.ts';
import { partBytes } from '../src/providers/youtube/upload.ts';
import { createSetting, app as platformApp, type Setting, status } from './setting.ts';

const app = {
  client_id: '1234567890-made.up.apps.googleusercontent.com',
  client_secret: 'made-up-client-secret',
};
const withKey = { ...app, api_key: 'made-up-key-of-the-project' };
const credential = {
  access_token: 'made-up-access-token',
  refresh_token: 'made-up-refresh-token',
};
const upload = 'https://www.googleapis.com/auth/youtube.upload';
const comments = 'https://www.googleapis.com/auth/youtube.force-ssl';
const own = 'UCcodonic0000000000000AA';
const connection = { external_id: own, external_name: '@codonic', scopes: [comments, upload] };
const redirect_uri = 'https://app.superseo.example/connections/callback';
const api = 'https://youtube.googleapis.com/youtube/v3';

const recording = (name: string, ...exchanges: Exchange[]): Recording => ({
  provider: 'youtube',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://developers.google.com/youtube/v3/docs, December 2026',
  exchanges,
});
const headers = { 'content-type': 'application/json; charset=UTF-8', date: 'Tue, 12 Jan 2027 09:00:00 GMT' };
const got = (path: string, query: Record<string, string | number>, json: unknown): Exchange => ({
  request: {
    method: 'GET',
    url: `${api}/${path}?${new URLSearchParams(Object.entries(query).map(([name, value]): [string, string] => [name, String(value)]))}`,
  },
  response: { status: 200, headers, json },
});
const sent = (path: string, body: unknown, json: unknown): Exchange => ({
  request: { method: 'POST', url: `${api}/${path}?part=snippet`, body },
  response: { status: 200, headers, json },
});
const refused = (exchange: Exchange, status: number, reason: string, message = 'No.'): Exchange => ({
  ...exchange,
  response: {
    status,
    headers,
    json: { error: { code: status, message, errors: [{ message, domain: 'youtube.quota', reason }] } },
  },
});
const list = (kind: string, items: unknown[], more: object = {}) => ({
  kind: `youtube#${kind}ListResponse`,
  etag: 'e1',
  ...more,
  pageInfo: { totalResults: items.length, resultsPerPage: 50 },
  items,
});

// ------------------------------------------------------------------------------------------------ the channel

const uploads = 'UUcodonic0000000000000AA';
const channel = {
  kind: 'youtube#channel',
  etag: 'e2',
  id: own,
  snippet: {
    title: 'Codonic',
    description: 'We make Pad.',
    customUrl: '@codonic',
    publishedAt: '2021-03-04T10:00:00.5Z',
  },
  contentDetails: { relatedPlaylists: { likes: '', uploads } },
  statistics: { viewCount: '90210', subscriberCount: '1230', hiddenSubscriberCount: false, videoCount: '14' },
};
const channelQuery = { part: 'snippet,contentDetails,statistics', mine: 'true' };
const member = got('channels', channelQuery, list('channel', [channel]));

// ---------------------------------------------------------------------------------------- videos and comments

const videoId = 'dQw4w9WgXcQ';
const video = {
  kind: 'youtube#video',
  etag: 'e3',
  id: videoId,
  snippet: {
    publishedAt: '2027-01-11T10:00:00Z',
    channelId: 'UCjane000000000000000000',
    title: 'Notes beside a page',
    description: 'Four tools: https://pad.codonic.example/ and more.',
    channelTitle: 'Jane Reads',
    tags: ['notes'],
    categoryId: '28',
    liveBroadcastContent: 'none',
    defaultAudioLanguage: 'en',
  },
  status: {
    uploadStatus: 'processed',
    privacyStatus: 'public',
    license: 'youtube',
    embeddable: true,
    publicStatsViewable: true,
    madeForKids: false,
  },
  statistics: { viewCount: '4200', likeCount: '31', favoriteCount: '0', commentCount: '3' },
};
const readVideo = {
  kind: 'video',
  ref: videoId,
  url: `https://www.youtube.com/watch?v=${videoId}`,
  conversation_ref: videoId,
  in_reply_to: null,
  author: {
    ref: 'UCjane000000000000000000',
    name: 'Jane Reads',
    url: 'https://www.youtube.com/channel/UCjane000000000000000000',
  },
  title: 'Notes beside a page',
  text: 'Four tools: https://pad.codonic.example/ and more.',
  language: 'en',
  posted_at: '2027-01-11T10:00:00.000Z',
  edited_at: null,
  links: ['https://pad.codonic.example/'],
  tags: ['notes'],
  replies: 3,
  likes: 31,
  views: 4200,
  visibility: 'public',
  upload_state: 'processed',
  refused_for: null,
};
const videos = (ids: string[], items: unknown[]) =>
  got('videos', { part: 'snippet,statistics,status', id: ids.join(',') }, list('video', items));

const topId = 'UgyTop0000000000000000AaABAg';
const comment = (id: string, text: string, publishedAt: string, more: object = {}) => ({
  kind: 'youtube#comment',
  etag: 'e4',
  id,
  snippet: {
    channelId: own,
    textDisplay: text,
    textOriginal: text,
    authorDisplayName: '@sam',
    authorProfileImageUrl: 'https://yt3.example/sam.jpg',
    authorChannelUrl: 'http://www.youtube.com/@sam',
    authorChannelId: { value: 'UCsam0000000000000000000' },
    canRate: true,
    viewerRating: 'none',
    likeCount: 2,
    publishedAt,
    updatedAt: publishedAt,
    ...more,
  },
});
const byUs = { authorDisplayName: '@codonic', authorChannelId: { value: own } };
const top = comment(topId, 'Does it work offline?', '2027-01-12T07:00:00Z', { videoId });
const answerId = `${topId}.9aBcDeFgHi1`;
const answered = comment(answerId, 'It does.', '2027-01-12T08:59:30Z', { ...byUs, parentId: topId });
const threadOf = (topLevelComment: typeof top, replies: unknown[] = [], total = replies.length) => ({
  kind: 'youtube#commentThread',
  etag: 'e5',
  id: topLevelComment.id,
  snippet: {
    channelId: own,
    videoId,
    topLevelComment,
    canReply: true,
    totalReplyCount: total,
    isPublic: true,
  },
  ...(replies.length === 0 ? {} : { replies: { comments: replies } }),
});
const threads = (
  of: Record<string, string>,
  items: unknown[],
  { page, next, held }: { page?: string; next?: string; held?: boolean } = {},
) =>
  got(
    'commentThreads',
    {
      part: 'snippet,replies',
      ...of,
      ...(held === true ? { moderationStatus: 'heldForReview' } : {}),
      order: 'time',
      textFormat: 'plainText',
      maxResults: 100,
      ...(page === undefined ? {} : { pageToken: page }),
    },
    list('commentThread', items, next === undefined ? {} : { nextPageToken: next }),
  );
const answers = (items: unknown[], page?: string, next?: string) =>
  got(
    'comments',
    {
      part: 'snippet',
      parentId: topId,
      textFormat: 'plainText',
      maxResults: 100,
      ...(page === undefined ? {} : { pageToken: page }),
    },
    list('comment', items, next === undefined ? {} : { nextPageToken: next }),
  );
const oneComment = (id: string, items: unknown[]) =>
  got('comments', { part: 'snippet', id, textFormat: 'plainText' }, list('comment', items));

const said = (id: string, text: string, posted_at: string, more: object = {}) => ({
  kind: 'comment',
  ref: id,
  url: `https://www.youtube.com/watch?v=${videoId}&lc=${id}`,
  conversation_ref: videoId,
  in_reply_to: videoId,
  author: { ref: 'UCsam0000000000000000000', name: '@sam', url: 'http://www.youtube.com/@sam' },
  text,
  posted_at,
  edited_at: null,
  links: [],
  likes: 2,
  is_public: true,
  ...more,
});
const readTop = said(topId, 'Does it work offline?', '2027-01-12T07:00:00.000Z');
const readAnswer = said(answerId, 'It does.', '2027-01-12T08:59:30.000Z', {
  in_reply_to: topId,
  author: { ref: own, name: '@codonic', url: 'http://www.youtube.com/@sam' },
});

// ------------------------------------------------------------------------------------------------- the uploads

const item = (id: string, title: string, publishedAt: string) => ({
  kind: 'youtube#playlistItem',
  etag: 'e6',
  id: `VVV.${id}`,
  snippet: {
    publishedAt,
    channelId: own,
    title,
    description: '',
    playlistId: uploads,
    position: 0,
    resourceId: { kind: 'youtube#video', videoId: id },
  },
  contentDetails: { videoId: id, videoPublishedAt: publishedAt },
});
const uploadsPage = (items: unknown[], page?: string, next?: string) =>
  got(
    'playlistItems',
    {
      part: 'snippet,contentDetails',
      playlistId: uploads,
      maxResults: 50,
      ...(page === undefined ? {} : { pageToken: page }),
    },
    list('playlistItem', items, next === undefined ? {} : { nextPageToken: next }),
  );

const newId = 'aaaaaaaaaaa';
const oldId = 'bbbbbbbbbbb';
const session = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=AB12';
const film = new Uint8Array(40).fill(7);
const fileOf = (bytes: Uint8Array, chunk = 16) => ({
  content_type: 'video/mp4',
  size_bytes: bytes.length,
  sha256: 'a'.repeat(64),
  async *open() {
    for (let at = 0; at < bytes.length; at += chunk) yield bytes.subarray(at, at + chunk);
  },
});
const args = {
  title: 'Pad works offline',
  description: 'What changed.',
  tags: ['notes', 'web page'],
  category: '28',
  language: 'en',
  synthetic_media: true,
  notify_subscribers: false,
  file: fileOf(film),
};
const begun: Exchange = {
  request: {
    method: 'POST',
    url: 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false',
    body: {
      snippet: {
        title: 'Pad works offline',
        description: 'What changed.',
        tags: ['notes', 'web page'],
        categoryId: '28',
        defaultLanguage: 'en',
      },
      status: { privacyStatus: 'public', selfDeclaredMadeForKids: false, containsSyntheticMedia: true },
    },
  },
  response: { status: 200, headers: { location: session, 'content-length': '0' }, text: '' },
};
const put = (bytes: number, response: Exchange['response']): Exchange => ({
  request: { method: 'PUT', url: session, body: `[${bytes} bytes]` },
  response,
});
const made = { status: 201, headers, json: { ...video, id: newId } };
const waits = (range?: string) => ({
  status: 308,
  headers: { 'content-length': '0', ...(range === undefined ? {} : { range }) },
  text: '',
});

// ------------------------------------------------------------------------------------------------- connecting

const tokens = (scope: string, more: object = { refresh_token: '[hidden]' }): Exchange => ({
  request: {
    method: 'POST',
    url: 'https://oauth2.googleapis.com/token',
    body: {
      grant_type: 'authorization_code',
      code: '4/0AbCode',
      redirect_uri,
      code_verifier: '[hidden]',
      client_id: app.client_id,
      client_secret: '[hidden]',
    },
  },
  response: {
    status: 200,
    headers,
    json: { access_token: '[hidden]', expires_in: 3599, scope, token_type: 'Bearer', ...more },
  },
});
const both = `${comments} ${upload}`;
const given = { code: '4/0AbCode', scope: comments };

describeConnector(connector, {
  credential,
  app,
  connection,
  check: {
    recording: recording('the channel', member),
    works: ['posts.search', 'posts.read', 'posts.write', 'replies.write'],
  },
  connect: {
    given,
    keep: { verifier: 'made-up-verifier-of-this-consent', can_write: false },
    recording: recording('a consent', tokens(comments), member),
    grant: {
      credential: { access_token: '[hidden]', refresh_token: '[hidden]' },
      expires_at: new Date('2027-01-12T09:59:59Z'),
      external_id: own,
      external_name: '@codonic',
      scopes: [comments],
      can_write: false,
      resources: [],
    },
  },
  renew: {
    recording: recording('a new token', {
      ...tokens(both, {}),
      request: {
        method: 'POST',
        url: 'https://oauth2.googleapis.com/token',
        body: {
          grant_type: 'refresh_token',
          refresh_token: '[hidden]',
          client_id: app.client_id,
          client_secret: '[hidden]',
        },
      },
    }),
    renewal: {
      credential: { access_token: '[hidden]', refresh_token: credential.refresh_token },
      expires_at: new Date('2027-01-12T09:59:59Z'),
    },
  },
  reads: {
    search_posts: {
      args: { query: 'notes|pad', since: '2027-01-10T00:00:00.123Z', language: 'en', region: 'US', most: 2 },
      recording: recording(
        'a search, and the videos it found without the one that is gone',
        got(
          'search',
          {
            part: 'snippet',
            type: 'video',
            q: 'notes|pad',
            order: 'date',
            publishedAfter: '2027-01-10T00:00:00Z',
            relevanceLanguage: 'en',
            regionCode: 'US',
            maxResults: 2,
          },
          list(
            'search',
            [videoId, oldId].map((id) => ({
              kind: 'youtube#searchResult',
              etag: 'e7',
              id: { kind: 'youtube#video', videoId: id },
              snippet: { publishedAt: '2027-01-11T10:00:00Z', title: 'Notes', description: 'Four …' },
            })),
            { nextPageToken: 'CAIQAA', regionCode: 'US' },
          ),
        ),
        videos([videoId, oldId], [video]),
      ),
      answer: { posts: [readVideo], next_cursor: 'CAIQAA' },
      needs: ['items', 'items.0.id', 'items.0.snippet.publishedAt', 'items.0.status.privacyStatus'],
    },
    post: {
      args: { ref: `https://youtu.be/${videoId}?si=abc` },
      recording: recording('one video', videos([videoId], [video])),
      // The app of this suite has no key of the project, so nobody looked as a stranger.
      answer: { found: true, seen_by_others: null, post: readVideo },
      needs: ['items', 'items.0.snippet.title', 'items.0.statistics', 'items.0.status.uploadStatus'],
    },
    thread: {
      args: { ref: videoId },
      recording: recording(
        'two pages, and a thread with more answers than it shows',
        threads({ videoId }, [threadOf(top, [answered], 1)], { next: 'p2' }),
        threads(
          { videoId },
          [threadOf(comment('UgyOld0000000000000000AaABAg', 'First', '2027-01-11T11:00:00Z', { videoId }))],
          { page: 'p2' },
        ),
      ),
      answer: {
        replies: [
          said('UgyOld0000000000000000AaABAg', 'First', '2027-01-11T11:00:00.000Z'),
          readTop,
          readAnswer,
        ],
        next_cursor: null,
      },
      needs: ['items', 'items.0.snippet.topLevelComment', 'items.0.snippet.totalReplyCount'],
    },
    mentions: {
      args: { since: '2027-01-12T00:00:00Z' },
      recording: recording(
        'the comments under all videos, until one is too old',
        threads(
          { allThreadsRelatedToChannelId: own },
          [
            threadOf(top, [answered]),
            threadOf(comment('UgyOld0000000000000000AaABAg', 'First', '2027-01-11T11:00:00Z', { videoId })),
          ],
          { next: 'p2' },
        ),
      ),
      // What the channel itself wrote is no mention.
      answer: { mentions: [readTop], next_cursor: null },
      needs: ['items', 'items.0.snippet.topLevelComment.snippet.publishedAt'],
    },
    account: {
      args: {},
      recording: recording('the channel', member),
      answer: {
        ref: own,
        handle: 'codonic',
        name: 'Codonic',
        description: 'We make Pad.',
        url: 'https://www.youtube.com/@codonic',
        created_at: '2021-03-04T10:00:00.500Z',
        followers: 1230,
        posts: 14,
        views: 90210,
      },
      needs: ['items.0.id', 'items.0.snippet.publishedAt', 'items.0.statistics'],
    },
    account_posts: {
      args: { since: '2027-01-01T00:00:00Z' },
      recording: recording(
        'the uploads, until one is too old',
        member,
        uploadsPage(
          [
            item(newId, 'Pad works offline', '2027-01-12T08:00:00Z'),
            item(oldId, 'Pad', '2026-12-01T08:00:00Z'),
          ],
          undefined,
          'p2',
        ),
        videos([newId], [{ ...video, id: newId, statistics: {} }]),
      ),
      answer: {
        posts: [
          {
            ...readVideo,
            ref: newId,
            conversation_ref: newId,
            url: `https://www.youtube.com/watch?v=${newId}`,
            replies: null,
            likes: null,
            views: null,
          },
        ],
        next_cursor: null,
      },
      needs: ['items', 'items.0.snippet.channelId'],
    },
  },
  writes: {
    send_video: {
      args,
      recording: recording('an upload', begun, put(40, made)),
      answer: { ref: newId, url: `https://www.youtube.com/watch?v=${newId}` },
      found: recording(
        'it is there',
        member,
        uploadsPage([item(newId, 'Pad works offline', '2027-01-12T08:59:30Z')]),
      ),
      // The same title a month ago is another video.
      not_found: recording(
        'it is not there',
        member,
        uploadsPage([item(oldId, 'Pad works offline', '2026-12-12T08:59:30Z')]),
      ),
    },
    send_comment: {
      args: { to: videoId, text: 'Pad does this too.' },
      recording: recording(
        'a comment',
        sent(
          'commentThreads',
          {
            snippet: { videoId, topLevelComment: { snippet: { textOriginal: 'Pad does this too.' } } },
          },
          threadOf(comment(topId, 'Pad does this too.', '2027-01-12T09:00:00Z', { ...byUs, videoId })),
        ),
      ),
      answer: { ref: topId, url: `https://www.youtube.com/watch?v=${videoId}&lc=${topId}` },
      found: recording(
        'it is there',
        threads({ videoId }, [
          threadOf(comment(topId, 'Pad does this too. ', '2027-01-12T08:59:30Z', { ...byUs, videoId })),
        ]),
      ),
      // The same words of somebody else are not ours, and under our own video YouTube shows what is held.
      not_found: recording(
        'it is not there',
        threads({ videoId }, [
          threadOf(comment(topId, 'Pad does this too.', '2027-01-12T08:59:30Z', { videoId })),
        ]),
        videos([videoId], [{ ...video, snippet: { ...video.snippet, channelId: own } }]),
        threads({ videoId }, [], { held: true }),
      ),
    },
    send_reply: {
      // An answer to an answer goes into the thread.
      args: { to: answerId, text: 'It does.' },
      recording: recording(
        'an answer',
        got(
          'commentThreads',
          { part: 'snippet', id: topId, textFormat: 'plainText' },
          list('commentThread', [threadOf(top)]),
        ),
        sent('comments', { snippet: { parentId: topId, textOriginal: 'It does.' } }, answered),
      ),
      answer: { ref: answerId, url: `https://www.youtube.com/watch?v=${videoId}&lc=${answerId}` },
      found: recording(
        'it is there',
        answers([answered]),
        got(
          'commentThreads',
          { part: 'snippet', id: topId, textFormat: 'plainText' },
          list('commentThread', [threadOf(top)]),
        ),
      ),
      not_found: recording('it is not there', answers([])),
    },
  },
});

// ---------------------------------------------------------------------------------------------------------------

type App = Readonly<Record<string, string>>;
function at(
  exchanges: Exchange[],
  given: Partial<ConnectionFacts> = {},
  more: { app?: App; keep?: object; mints?: MintCache; signal?: AbortSignal } = {},
) {
  const clock = createTestClock();
  const played = replay({ name: 'a test', exchanges });
  const { context } = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: more.mints ?? createMintCache(),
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
      credential: { ...credential, ...more.keep },
      app: more.app ?? app,
      ...(more.signal === undefined ? {} : { signal: more.signal }),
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
const keep = { verifier: 'made-up-verifier-of-this-consent', can_write: true };

describe('the consent of YouTube', () => {
  test.each([
    [true, both],
    [false, comments],
  ])('asks for what the design names, writing %s', async (can_write, scope) => {
    const { context } = at([]);
    const { url, keep: kept } = await connector.connect.start(context, {
      redirect_uri,
      state: 's1',
      can_write,
    });
    const page = new URL(url);
    expect(page.origin + page.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(page.searchParams)).toMatchObject({
      client_id: app.client_id,
      redirect_uri,
      scope,
      state: 's1',
      access_type: 'offline',
      prompt: 'consent',
      code_challenge_method: 'S256',
    });
    expect(kept).toMatchObject({ can_write });
  });

  const finish = (exchanges: Exchange[], params: Record<string, string> = given) => {
    const { context, run, no } = at(exchanges, {}, { keep });
    const work = connector.connect.finish(context, { params, redirect_uri });
    return { work, run, no };
  };

  test('may write comments when the person left out the upload', async () => {
    const { work, run } = finish([tokens(comments), member]);
    expect(await run(work)).toMatchObject({ can_write: true, scopes: [comments] });
    const { context, run: check } = at([member], { scopes: [comments] });
    expect((await check(connector.check(context))).capabilities).toMatchObject({
      'posts.write': { state: 'refused' },
      'replies.write': { state: 'works' },
    });
  });

  test('sends no video without that permission, although YouTube would take it', async () => {
    const { context, no, played } = at([], { scopes: [comments] });
    const error = await no(writes.send_video.run(context, writes.send_video.args.parse(args), write));
    expect(error).toMatchObject({ kind: 'forbidden', happened: 'no' });
    expect(played.asked).toEqual([]);
  });

  test('is refused without the comments, without a second token, and by a no', async () => {
    const without = finish([tokens(upload)]);
    expect(await without.no(without.work)).toMatchObject({ kind: 'forbidden' });
    const hour = finish([tokens(both, {})]);
    expect(await hour.no(hour.work)).toMatchObject({ kind: 'forbidden' });
    const no = finish([], { error: 'access_denied' });
    expect(await no.no(no.work)).toMatchObject({ kind: 'forbidden', code: 'access_denied' });
  });

  test('says that a Google account has no channel, and does not call the sign-in lost', async () => {
    const { items: _, ...none } = list('channel', []);
    for (const answer of [
      got('channels', channelQuery, none),
      refused(member, 401, 'youtubeSignupRequired', 'Unauthorized'),
    ]) {
      const { work, no } = finish([tokens(both), answer]);
      expect(await no(work)).toMatchObject({ kind: 'forbidden' });
    }
  });
});

describe('what YouTube refuses', () => {
  test.each([
    ['quota_spent', 403, 'quotaExceeded', '2027-01-13T08:00:00.000Z'],
    ['quota_spent', 400, 'uploadLimitExceeded', undefined],
    ['invalid', 403, 'commentsDisabled', undefined],
    ['invalid', 400, 'commentTextTooLong', undefined],
    ['invalid', 400, 'operationNotSupported', undefined],
    ['forbidden', 403, 'insufficientPermissions', undefined],
    ['forbidden', 403, 'ineligibleAccount', undefined],
    ['not_found', 404, 'videoNotFound', undefined],
    ['credential_refused', 401, 'authError', undefined],
    ['app_refused', 400, 'keyInvalid', undefined],
  ])('is told apart: %s for %i %s', async (kind, status, reason, until) => {
    const { context, no } = at([
      refused(threads({ videoId }, []), status, reason, 'See <a href="/youtube/v3">the page</a>.'),
    ]);
    const error = await no(reads.thread.run(context, reads.thread.args.parse({ ref: videoId })));
    expect(error).toMatchObject({ kind });
    expect((error as { retry_at?: Date }).retry_at?.toISOString()).toBe(until);
    expect((error as Error).message).not.toContain('<a');
  });
});

describe('a refusal about one comment', () => {
  const asked = got(
    'commentThreads',
    { part: 'snippet', id: topId, textFormat: 'plainText' },
    list('commentThread', [threadOf(top)]),
  );
  const newThread = sent(
    'commentThreads',
    { snippet: { videoId, topLevelComment: { snippet: { textOriginal: 'a' } } } },
    {},
  );
  const newReply = sent('comments', { snippet: { parentId: topId, textOriginal: 'a' } }, {});
  type Context = ReturnType<typeof at>['context'];
  const cases: [string, string, Exchange[], (context: Context) => Promise<unknown>][] = [
    [
      'thread',
      'not_found',
      [threads({ videoId }, [])],
      (c) => reads.thread.run(c, { ref: videoId, cursor: null }),
    ],
    ['its answers', 'not_found', [answers([])], (c) => reads.thread.run(c, { ref: topId, cursor: null })],
    [
      'send_comment',
      'invalid',
      [newThread],
      (c) => writes.send_comment.run(c, { to: videoId, text: 'a' }, write),
    ],
    [
      'send_reply',
      'invalid',
      [asked, newReply],
      (c) => writes.send_reply.run(c, { to: topId, text: 'a' }, write),
    ],
  ];

  test.each(cases)('says nothing about the permission: %s', async (_, kind, exchanges, work) => {
    const before = exchanges.slice(0, -1);
    const last = exchanges.at(-1) as Exchange;
    const one = at([...before, refused(last, 403, 'forbidden')]);
    expect(await one.no(work(one.context))).toMatchObject({ kind, status: 403, happened: 'no' });
    const scope = at([...before, refused(last, 403, 'insufficientPermissions')]);
    expect(await scope.no(work(scope.context))).toMatchObject({ kind: 'forbidden' });
  });
});

describe('a comment that YouTube does not list', () => {
  const find = async (...exchanges: Exchange[]) => {
    const { context, clock, run, played } = at(exchanges);
    const given = { to: videoId, text: 'Pad does this too.' };
    const found = await run(
      Promise.resolve(writes.send_comment.find?.(context, given, { ...write, since: clock.now() })).catch(
        (error: unknown) => error,
      ),
    );
    expect(played.left()).toEqual([]);
    return found;
  };
  const ours = { ...video, snippet: { ...video.snippet, channelId: own } };

  test('is left to a person under the video of somebody else, which may hold it', async () => {
    const unknown = { kind: 'unknown_outcome', happened: 'unknown' };
    expect(await find(threads({ videoId }, []), videos([videoId], [video]))).toMatchObject(unknown);
    expect(await find(threads({ videoId }, []), videos([videoId], []))).toMatchObject(unknown);
  });

  test('is found among those that wait, under an own video', async () => {
    const waiting = comment(topId, 'Pad does this too.', '2027-01-12T09:00:00Z', {
      ...byUs,
      videoId,
      moderationStatus: 'heldForReview',
    });
    expect(
      await find(
        threads({ videoId }, []),
        videos([videoId], [ours]),
        threads({ videoId }, [threadOf(waiting)], { held: true }),
      ),
    ).toEqual({ ref: topId, url: `https://www.youtube.com/watch?v=${videoId}&lc=${topId}` });
  });
});

test('a pace that is too fast is told with its wait', async () => {
  const slow = refused(threads({ videoId }, []), 403, 'rateLimitExceeded');
  const { context, clock, no } = at([
    { ...slow, response: { ...slow.response, headers: { ...headers, 'retry-after': '120' } } },
  ]);
  expect(await no(reads.thread.run(context, { ref: videoId, cursor: null }))).toMatchObject({
    kind: 'rate_limited',
    retry_at: new Date(clock.now().getTime() + 120_000),
  });
});

describe('one post, as a stranger sees it', () => {
  const look = async (ref: string, exchanges: Exchange[], given: App = withKey) => {
    const { context, run, played } = at(exchanges, {}, { app: given });
    const { found, seen_by_others } = await run(reads.post.run(context, { ref }));
    expect(played.left()).toEqual([]);
    return { found, seen_by_others, asked: played.asked.map((one) => new Headers(one.headers)) };
  };

  test('is asked for a second time with the key of the project and no sign-in', async () => {
    const one = oneComment(topId, [top]);
    const { asked, ...seen } = await look(topId, [one, one]);
    expect(seen).toEqual({ found: true, seen_by_others: true });
    expect(asked[0]?.get('authorization')).toBe(`Bearer ${credential.access_token}`);
    expect(asked[0]?.get('x-goog-api-key')).toBeNull();
    expect(asked[1]?.get('authorization')).toBeNull();
    expect(asked[1]?.get('x-goog-api-key')).toBe(withKey.api_key);
  });

  test('is not known without the key, when it looks public', async () => {
    const unknown = { found: true, seen_by_others: null };
    expect(await look(topId, [oneComment(topId, [top])], app)).toMatchObject(unknown);
    expect(await look(videoId, [videos([videoId], [video])], app)).toMatchObject(unknown);
    const held = { ...top, snippet: { ...top.snippet, moderationStatus: 'heldForReview' } };
    expect(await look(topId, [oneComment(topId, [held])], app)).toMatchObject({ seen_by_others: false });
  });

  test('is hidden when YouTube forbids it to a stranger', async () => {
    const one = oneComment(topId, [top]);
    expect(await look(topId, [one, refused(one, 403, 'forbidden')])).toMatchObject({
      found: true,
      seen_by_others: false,
    });
  });

  test('is hidden when only its author finds it', async () => {
    const hidden = { found: true, seen_by_others: false };
    expect(await look(topId, [oneComment(topId, [top]), oneComment(topId, [])])).toMatchObject(hidden);
    expect(await look(videoId, [videos([videoId], [video]), videos([videoId], [])])).toMatchObject(hidden);
  });

  test('is hidden while it is held, private or rejected, and nobody is asked again', async () => {
    const hidden = { found: true, seen_by_others: false };
    const held = { ...top, snippet: { ...top.snippet, moderationStatus: 'heldForReview' } };
    expect(await look(topId, [oneComment(topId, [held])])).toMatchObject(hidden);
    const film = (status: object) =>
      videos([videoId], [{ ...video, status: { ...video.status, ...status } }]);
    expect(await look(videoId, [film({ privacyStatus: 'private' })])).toMatchObject(hidden);
    expect(
      await look(videoId, [film({ uploadStatus: 'rejected', rejectionReason: 'duplicate' })]),
    ).toMatchObject(hidden);
  });

  test('is gone', async () => {
    const gone = { found: false, seen_by_others: false };
    expect(await look(topId, [oneComment(topId, [])])).toMatchObject(gone);
    expect(await look(topId, [refused(oneComment(topId, []), 404, 'commentNotFound')])).toMatchObject(gone);
    expect(await look(videoId, [videos([videoId], [])])).toMatchObject(gone);
  });

  test('keeps the video of its address, which YouTube does not say of a comment alone', async () => {
    const ref = `https://www.youtube.com/watch?v=${videoId}&lc=${topId}`;
    const one = oneComment(topId, [comment(topId, 'Does it work offline?', '2027-01-12T07:00:00Z')]);
    const known = at([one]);
    expect(await known.run(reads.post.run(known.context, { ref }))).toMatchObject({
      post: { url: ref, conversation_ref: videoId },
    });
    const alone = at([one]);
    expect(await alone.run(reads.post.run(alone.context, { ref: topId }))).toMatchObject({
      post: { url: null, conversation_ref: null },
    });
  });

  test.each([
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', true],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', true],
    ['https://www.youtube.com/live/dQw4w9WgXcQ?feature=share', true],
    ['https://www.youtube.com/@codonic', false],
    ['https://example.com/watch?v=dQw4w9WgXcQ', false],
    ['words', false],
  ])('is named by %s: %s', (ref, is) => {
    expect(reads.post.args.safeParse({ ref }).success).toBe(is);
  });
});

describe('the comments', () => {
  test('asks for the answers that a thread does not show, on every page of them', async () => {
    const more = comment(`${topId}.9aBcDeFgHi2`, 'Good.', '2027-01-12T08:59:40Z', { parentId: topId });
    const { context, run, played } = at([
      threads({ videoId }, [threadOf(top, [answered], 2)]),
      answers([answered], undefined, 'p2'),
      answers([more], 'p2'),
    ]);
    const { replies } = await run(reads.thread.run(context, { ref: videoId, cursor: null }));
    expect(replies.map(({ ref }) => ref)).toEqual([topId, answerId, more.id]);
    expect(played.left()).toEqual([]);
  });

  test('gives only what was written or changed since then', async () => {
    const changed = { ...top, snippet: { ...top.snippet, updatedAt: '2027-01-12T08:50:00Z' } };
    const older = comment('UgyOld0000000000000000AaABAg', 'First', '2027-01-11T11:00:00Z', { videoId });
    const { context, run } = at([threads({ videoId }, [threadOf(changed), threadOf(older)])]);
    const { replies } = await run(
      reads.thread.run(context, { ref: videoId, cursor: null, since: '2027-01-12T08:00:00Z' }),
    );
    expect(replies).toMatchObject([{ ref: topId, edited_at: '2027-01-12T08:50:00.000Z' }]);
  });

  test('reads the others in the thread of a comment', async () => {
    const more = comment(`${topId}.9aBcDeFgHi2`, 'Good.', '2027-01-12T08:59:40Z', { parentId: topId });
    const { context, run } = at([answers([answered, more])]);
    expect(await run(reads.thread.run(context, { ref: answerId, cursor: null }))).toMatchObject({
      replies: [{ ref: more.id, in_reply_to: topId }],
      next_cursor: null,
    });
  });

  test('gives where to go on after five pages', async () => {
    const pages = [1, 2, 3, 4, 5].map((page) =>
      threads({ videoId }, [threadOf(top)], {
        ...(page === 1 ? {} : { page: `p${page}` }),
        next: `p${page + 1}`,
      }),
    );
    const { context, run } = at(pages);
    expect((await run(reads.thread.run(context, { ref: videoId, cursor: null }))).next_cursor).toBe('p6');
  });

  test('is not sent where the channel may not answer, or where the comment is gone', async () => {
    const asked = (items: unknown[]) =>
      got(
        'commentThreads',
        { part: 'snippet', id: topId, textFormat: 'plainText' },
        list('commentThread', items),
      );
    const { snippet, ...rest } = threadOf(top);
    for (const [items, kind] of [
      [[{ ...rest, snippet: { ...snippet, canReply: false } }], 'invalid'],
      [[], 'not_found'],
    ] as const) {
      const { context, no } = at([asked([...items])]);
      const error = await no(writes.send_reply.run(context, { to: topId, text: 'It does.' }, write));
      expect(error).toMatchObject({ kind, happened: 'no' });
    }
  });

  test('goes under a video, and an answer to a comment', () => {
    expect(writes.send_comment.args.safeParse({ to: topId, text: 'a' }).success).toBe(false);
    expect(writes.send_reply.args.safeParse({ to: videoId, text: 'a' }).success).toBe(false);
    expect(writes.send_comment.args.safeParse({ to: videoId, text: 'a'.repeat(10_001) }).success).toBe(false);
  });
});

describe('the upload of a video', () => {
  const given = (bytes = film, chunk = 16) =>
    writes.send_video.args.parse({ ...args, file: fileOf(bytes, chunk) });
  const ranges = (played: ReturnType<typeof at>['played']) =>
    played.asked.flatMap((one) => new Headers(one.headers).get('content-range') ?? []);
  const answer = { ref: newId, url: `https://www.youtube.com/watch?v=${newId}` };

  test('sends a big file in parts, one after the other', async () => {
    const big = new Uint8Array(partBytes + 5);
    const { context, run, played } = at([
      begun,
      put(partBytes, waits(`bytes=0-${partBytes - 1}`)),
      put(5, made),
    ]);
    expect(await run(writes.send_video.run(context, given(big, 3_000_000), write))).toEqual(answer);
    expect(ranges(played)).toEqual([
      `bytes 0-${partBytes - 1}/${big.length}`,
      `bytes ${partBytes}-${partBytes + 4}/${big.length}`,
    ]);
    const [first] = played.asked.map((one) => new Headers(one.headers));
    expect(first?.get('x-upload-content-length')).toBe(String(big.length));
    expect(first?.get('x-upload-content-type')).toBe('video/mp4');
  });

  test('asks how much has arrived when a part broke off, and goes on from there', async () => {
    const broke = { status: 503, headers, json: {} };
    const { context, run, played } = at([begun, put(40, broke), put(0, waits('bytes=0-24')), put(15, made)]);
    expect(await run(writes.send_video.run(context, given(), write))).toEqual(answer);
    expect(ranges(played)).toEqual(['bytes 0-39/40', 'bytes */40', 'bytes 25-39/40']);
  });

  test('begins the part again when nothing arrived, and is done when all of it had', async () => {
    const broke = { status: 503, headers, json: {} };
    const again = at([begun, put(40, broke), put(0, waits()), put(40, made)]);
    expect(await again.run(writes.send_video.run(again.context, given(), write))).toEqual(answer);
    const done = at([begun, put(40, broke), put(0, made)]);
    expect(await done.run(writes.send_video.run(done.context, given(), write))).toEqual(answer);
  });

  test('gives up after five tries, and when YouTube has forgotten the upload', async () => {
    const broke = put(40, { status: 503, headers, json: {} });
    const tries = [1, 2, 3, 4].flatMap(() => [broke, put(0, waits())]);
    const five = at([begun, ...tries, broke]);
    expect(await five.no(writes.send_video.run(five.context, given(), write))).toMatchObject({
      kind: 'unavailable',
    });
    expect(five.played.left()).toEqual([]);
    const forgotten = at([begun, refused(put(40, made), 404, 'notFound')]);
    expect(await forgotten.no(writes.send_video.run(forgotten.context, given(), write))).toMatchObject({
      kind: 'unavailable',
    });
  });

  test('goes on where an earlier try ended, in the same upload', async () => {
    const mints = createMintCache();
    const broke = put(40, { status: 400, headers, json: {} });
    const first = at([begun, { ...broke, response: { status: 403, headers, json: {} } }], {}, { mints });
    expect(await first.no(writes.send_video.run(first.context, given(), write))).toMatchObject({
      kind: 'forbidden',
    });
    const second = at([put(0, waits('bytes=0-24')), put(15, made)], {}, { mints });
    expect(await second.run(writes.send_video.run(second.context, given(), write))).toEqual(answer);
    expect(ranges(second.played)).toEqual(['bytes */40', 'bytes 25-39/40']);
    // YouTube may have made the video of what arrived, and another write has an upload of its own.
    const done = at([put(0, made)], {}, { mints });
    expect(await done.run(writes.send_video.run(done.context, given(), write))).toEqual(answer);
    const other = at([begun, put(40, made)], {}, { mints });
    const key = { key: 'placement-2' };
    expect(await other.run(writes.send_video.run(other.context, given(), key))).toEqual(answer);
  });

  test('begins anew when YouTube has forgotten the upload of an earlier try', async () => {
    const mints = createMintCache();
    const lost = refused(put(40, made), 404, 'notFound');
    const first = at([begun, lost], {}, { mints });
    expect(await first.no(writes.send_video.run(first.context, given(), write))).toMatchObject({
      kind: 'unavailable',
    });
    const second = at([refused(put(0, made), 404, 'notFound'), begun, put(40, made)], {}, { mints });
    expect(await second.run(writes.send_video.run(second.context, given(), write))).toEqual(answer);
  });

  test('waits when YouTube has the whole file and no video yet', async () => {
    const mints = createMintCache();
    const first = at([begun, put(40, { status: 403, headers, json: {} })], {}, { mints });
    await first.no(writes.send_video.run(first.context, given(), write));
    const { context, clock, no } = at([put(0, waits('bytes=0-39'))], {}, { mints });
    expect(await no(writes.send_video.run(context, given(), write))).toMatchObject({
      kind: 'in_progress',
      happened: 'unknown',
      retry_at: new Date(clock.now().getTime() + 60_000),
    });
  });

  test('says that it was cancelled while it waited', async () => {
    const stop = new AbortController();
    const broke = put(40, { status: 503, headers, json: {} });
    const { context, clock, played } = at([begun, broke], {}, { signal: stop.signal });
    const work = writes.send_video.run(context, given(), write).catch((error: unknown) => error);
    const turn = () => new Promise((resolve) => setImmediate(resolve));
    while (played.left().length > 0) await turn();
    // Now it waits before it asks how much has arrived.
    for (let count = 0; count < 20; count += 1) await turn();
    expect(clock.waiting).toBe(1);
    stop.abort();
    expect(await work).toMatchObject({ kind: 'cancelled', happened: 'unknown' });
  });

  test('makes no video of a file that is longer or shorter than was said', async () => {
    for (const size_bytes of [39, 41]) {
      const file = { ...fileOf(film), size_bytes };
      const { context, no } = at([begun, put(40, waits('bytes=0-39'))]);
      const parsed = writes.send_video.args.parse({ ...args, file });
      expect(await no(writes.send_video.run(context, parsed, write))).toMatchObject({ kind: 'invalid' });
    }
  });

  test.each([
    { title: 'a <b>' },
    { title: 'a'.repeat(101) },
    { description: 'a'.repeat(5001) },
    { tags: ['a'.repeat(300), 'b'.repeat(200)] },
    { file: { ...fileOf(film), content_type: 'image/png' } },
    { file: { ...fileOf(film), open: 'no' } },
  ])('is refused before it is sent, case %#', (more) => {
    expect(writes.send_video.args.safeParse({ ...args, ...more }).success).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------- with the host

describe('a connection to YouTube at work', () => {
  const orgId = codonic.id;
  let setting: Setting;
  let connection_id = '';
  beforeAll(async () => {
    setting = await createSetting([connector]);
    setting.apps.set('google@', platformApp(JSON.stringify(app)));
    setting.provider(({ url }) =>
      url.includes('/token')
        ? { access_token: 'a-token', refresh_token: 'r-token', expires_in: 3599, scope: both }
        : list('channel', [channel]),
    );
    const { host, asOmar } = setting;
    const prepared = await host.connect.prepare(orgId, {
      provider: 'youtube',
      redirect_uri,
      can_write: true,
    });
    const { url } = await asOmar('connection.connect', (call) => host.connect.begin(call, prepared, {}));
    const finished = await host.connect.finish(orgId, {
      state: new URL(url).searchParams.get('state') ?? '',
      params: { code: 'the-code' },
      redirect_uri,
      membership_id: people.omar.membershipId,
    });
    ({ connection_id } = await asOmar('connection.connect', (call) => host.connect.complete(call, finished)));
    await host.check(orgId, connection_id);
  });
  afterAll(() => setting.database.drop());

  const no = (work: Promise<unknown>) =>
    setting.drive(
      work.then(
        () => null,
        (error: unknown) => error,
      ),
    );
  const spent = () =>
    status(
      403,
      { error: { code: 403, message: 'No.', errors: [{ reason: 'quotaExceeded' }] } },
      { date: 'Tue, 12 Jan 2027 09:00:00 GMT' },
    );
  const search = () =>
    setting.host.read(orgId, {
      provider: 'youtube',
      connection_id,
      method: 'search_posts',
      args: { query: 'a' },
    });
  const say = (key: string) =>
    setting.host.write(orgId, {
      connection_id,
      method: 'send_comment',
      key,
      args: { to: videoId, text: 'Pad does this too.' },
    });
  const midnight = new Date('2027-01-13T08:00:00Z');

  test('sends a comment after the searches or the uploads of the day are used up', async () => {
    setting.provider(({ url }) => {
      if (url.includes('/search') || url.includes('uploadType')) return spent();
      if (url.includes('/commentThreads')) return { id: topId };
      throw new Error(`Nobody expected ${url}`);
    });
    expect(await no(search())).toMatchObject({
      kind: 'rate_limited',
      code: 'quotaExceeded',
      retry_at: midnight,
    });
    const video = { connection_id, method: 'send_video', key: 'no-upload', args };
    expect(await no(setting.host.write(orgId, video))).toMatchObject({
      kind: 'rate_limited',
      happened: 'no',
      retry_at: midnight,
    });
    expect(await setting.row(connection_id)).toMatchObject({
      state: 'healthy',
      slowed_until: null,
      last_error: null,
    });
    expect(await setting.drive(say('after-a-search'))).toMatchObject({ answer: { ref: topId } });
  });

  test('sends a file for which one write is too short, in several', async () => {
    const big = new Uint8Array(partBytes * 5);
    let has = 0;
    let sent = 0;
    const starts: string[] = [];
    setting.provider(async ({ url, method, body }) => {
      if (url.includes('/channels')) return list('channel', [channel]);
      if (url.includes('/playlistItems')) return list('playlistItem', []);
      if (method === 'POST') {
        starts.push(url);
        return new Response('', { headers: { location: session } });
      }
      const sofar = () =>
        new Response(null, { status: 308, headers: has === 0 ? {} : { range: `bytes=0-${has - 1}` } });
      if (body === '') return sofar();
      sent += 1;
      // The fourth part never gets an answer, so that the host ends that write in the middle.
      if (sent === 4 || sent === 5) return new Promise(() => {});
      await setting.clock.wait(35_000);
      has += partBytes;
      return has === big.length ? { ...video, id: newId } : sofar();
    });
    const send = () =>
      setting.host.write(orgId, {
        connection_id,
        method: 'send_video',
        key: 'a-long-film',
        args: { ...args, file: fileOf(big, partBytes) },
      });
    const goesOn = { kind: 'in_progress', happened: 'unknown' };
    expect(await no(send())).toMatchObject(goesOn);
    // No third part was begun, for which there was no time.
    expect(sent).toBe(2);
    expect(has).toBe(2 * partBytes);
    expect(await no(send())).toMatchObject(goesOn);
    expect(has).toBe(3 * partBytes);
    expect(await setting.drive(send())).toMatchObject({ answer: { ref: newId } });
    expect(starts).toHaveLength(1);
    expect(await setting.row(connection_id)).toMatchObject({ state: 'healthy', last_error: null });
  });

  test('holds back everything when the units of the day are used up', async () => {
    setting.provider(spent);
    expect(await no(say('no-units'))).toMatchObject({ kind: 'quota_spent' });
    expect(await setting.row(connection_id)).toMatchObject({ slowed_until: midnight });
  });
});
