/**
 * What is read from YouTube: videos by keyword for the Listener, one video or comment as a stranger sees it,
 * the comments under it, those under the channel's own videos, and the channel itself. Chapter 13 sections
 * 4.1, 4.3 and 5.10.
 *
 * A read is one unit of the 10,000 that the platform's Google project has a day. A search is not: there are
 * 100 of them a day, so each asks for one page, as full as it can be. YouTube has no list of the comments
 * that a channel wrote under the videos of others.
 */
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import {
  aboutComment,
  api,
  asStranger,
  channelId,
  channelName,
  readChannel,
  site,
  withQuotaOfItsOwn,
} from './client.ts';
import {
  type Comment,
  commentSchema,
  named,
  postRef,
  type RawComment,
  type RawVideo,
  threadSchema,
  toComment,
  topOf,
  toVideo,
  type Video,
  videoParts,
  videoSchema,
} from './posts.ts';

const moment = z.iso.datetime({ offset: true });
const cursor = z.string().min(1).optional();
const isSince = (at: string, since: string | undefined) =>
  since === undefined || Date.parse(at) >= Date.parse(since);
/** YouTube takes seconds, and no parts of them. */
const second = (at: string) => new Date(at).toISOString().replace(/\.\d+Z$/, 'Z');

const pageOf = <Item extends z.ZodType>(item: Item) =>
  z.object({ nextPageToken: z.string().min(1).optional(), items: z.array(item) });

type Headers = Readonly<Record<string, string>>;

/** In the order that they are asked for. One that is gone, or private to somebody else, is left out. */
export async function videosOf(
  context: ConnectorContext,
  ids: readonly string[],
  headers: Headers = {},
): Promise<RawVideo[]> {
  if (ids.length === 0) return [];
  const { body } = await context.http.send({
    url: `${api}/videos`,
    query: { part: videoParts, id: ids.join(',') },
    headers,
    answer: z.object({ items: z.array(videoSchema) }),
  });
  const byId = new Map(body.items.map((video) => [video.id, video]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

const search_posts = read({
  capability: 'posts.search',
  args: z.strictObject({
    /** In YouTube's words: `a|b` for either, `-c` for without. */
    query: z.string().trim().min(1).max(500),
    sort: z.enum(['latest', 'relevance']).default('latest'),
    since: moment.optional(),
    until: moment.optional(),
    /** Two letters. It prefers the language, and leaves none out. */
    language: z.string().min(2).optional(),
    /** Two letters of a country where the video can be seen. */
    region: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    most: z.int().min(1).max(50).default(50),
    cursor,
  }),
  async run(context, { query, sort, since, until, language, region, most, cursor: from }) {
    const { body } = await withQuotaOfItsOwn('searches', () =>
      context.http.send({
        url: `${api}/search`,
        query: {
          part: 'snippet',
          type: 'video',
          q: query,
          order: sort === 'latest' ? 'date' : 'relevance',
          publishedAfter: since === undefined ? undefined : second(since),
          publishedBefore: until === undefined ? undefined : second(until),
          relevanceLanguage: language,
          regionCode: region,
          maxResults: most,
          pageToken: from,
        },
        answer: pageOf(z.object({ id: z.object({ videoId: z.string().min(1) }) })),
      }),
    );
    // The search cuts the description short, and has no numbers.
    const videos = await videosOf(context, [...new Set(body.items.map(({ id }) => id.videoId))]);
    return { posts: videos.map(toVideo), next_cursor: body.nextPageToken ?? null };
  },
});

// ------------------------------------------------------------------------------------------------- one post

async function commentOf(
  context: ConnectorContext,
  id: string,
  headers: Headers = {},
): Promise<RawComment | null> {
  try {
    const { body } = await aboutComment('not_found', () =>
      context.http.send({
        url: `${api}/comments`,
        query: { part: 'snippet', id, textFormat: 'plainText' },
        headers,
        answer: z.object({ items: z.array(commentSchema) }),
      }),
    );
    return body.items.find((comment) => comment.id === id) ?? null;
  } catch (error) {
    if (isConnectorError(error, 'not_found')) return null;
    throw error;
  }
}

const post = read({
  capability: 'posts.read',
  args: z.strictObject({ ref: postRef }),
  /**
   * First as the channel, which sees its private videos and its comments that are held. What looks public is
   * then looked for with no sign-in, because a comment can be hidden from everyone but its author. Without
   * the key of the platform's project nobody can look so, and `seen_by_others` is null.
   */
  async run(
    context,
    { ref },
  ): Promise<{ found: boolean; seen_by_others: boolean | null; post: Video | Comment | null }> {
    const { video, comment } = named(ref);
    const stranger = asStranger(context);
    if (comment !== null) {
      const raw = await commentOf(context, comment);
      if (raw === null) return { found: false, seen_by_others: false, post: null };
      const found = toComment(raw, video);
      if (!found.is_public) return { found: true, seen_by_others: false, post: found };
      const seen = stranger === null ? null : (await commentOf(context, comment, stranger)) !== null;
      return { found: true, seen_by_others: seen, post: found };
    }
    const ids = video === null ? [] : [video];
    const [raw] = await videosOf(context, ids);
    if (raw === undefined) return { found: false, seen_by_others: false, post: null };
    const found = toVideo(raw);
    const isUp = found.visibility !== 'private' && ['uploaded', 'processed'].includes(found.upload_state);
    if (!isUp) return { found: true, seen_by_others: false, post: found };
    const seen = stranger === null ? null : (await videosOf(context, ids, stranger)).length > 0;
    return { found: true, seen_by_others: seen, post: found };
  },
});

// ------------------------------------------------------------------------------------------------- comments

const perPage = 100;

/** All answers to a comment. */
export async function answersTo(context: ConnectorContext, top: string): Promise<RawComment[]> {
  const { items } = await readPages<RawComment, string>({
    most_pages: 20,
    async page(at) {
      const { body } = await aboutComment('not_found', () =>
        context.http.send({
          url: `${api}/comments`,
          query: {
            part: 'snippet',
            parentId: top,
            textFormat: 'plainText',
            maxResults: perPage,
            pageToken: at,
          },
          answer: pageOf(commentSchema),
        }),
      );
      return { items: body.items, next: body.nextPageToken ?? null };
    },
  });
  return items;
}

type Thread = z.infer<typeof threadSchema>;

interface ThreadsAsked {
  readonly of: { readonly videoId: string } | { readonly allThreadsRelatedToChannelId: string };
  readonly from: string | null;
  readonly most_pages: number;
  /** Stops at the first page with a thread that began before it. */
  readonly begun_since?: string | undefined;
  /** Those that wait for the owner of the channel, whom alone YouTube gives them, and not the published. */
  readonly held?: boolean;
}

/** The threads that began last come first. An answer does not move its thread. */
export const readThreads = (context: ConnectorContext, asked: ThreadsAsked) =>
  readPages<Thread, string>({
    from: asked.from,
    most_pages: asked.most_pages,
    async page(at) {
      const { body } = await aboutComment('not_found', () =>
        context.http.send({
          url: `${api}/commentThreads`,
          query: {
            part: 'snippet,replies',
            ...asked.of,
            moderationStatus: asked.held === true ? 'heldForReview' : undefined,
            order: 'time',
            textFormat: 'plainText',
            maxResults: perPage,
            pageToken: at,
          },
          answer: pageOf(threadSchema),
        }),
      );
      return { items: body.items, next: body.nextPageToken ?? null };
    },
    enough: (threads) =>
      threads.some(({ snippet }) => !isSince(snippet.topLevelComment.snippet.publishedAt, asked.begun_since)),
  });

/** A thread comes with some of its answers. The others are asked for where there are more. */
async function commentsIn(context: ConnectorContext, { id, snippet, replies }: Thread): Promise<Comment[]> {
  const video = snippet.videoId ?? null;
  const given = replies?.comments ?? [];
  const answers = given.length < snippet.totalReplyCount ? await answersTo(context, id) : given;
  return [snippet.topLevelComment, ...answers].map((one) => toComment(one, video));
}

async function commentsOf(context: ConnectorContext, threads: readonly Thread[], since: string | undefined) {
  const comments: Comment[] = [];
  for (const one of threads) comments.push(...(await commentsIn(context, one)));
  return comments
    .filter(({ posted_at, edited_at }) => isSince(edited_at ?? posted_at, since))
    .sort((a, b) => a.posted_at.localeCompare(b.posted_at));
}

const thread = read({
  capability: 'posts.read',
  args: z.strictObject({
    ref: postRef,
    /** Only what was written or changed since then. Every thread is looked at all the same. */
    since: moment.optional(),
    /** Of a video with more than 500 threads. */
    cursor,
  }),
  /** Under a video everything, and under a comment the other comments of its thread. */
  async run(context, { ref, since, cursor: from = null }) {
    const { video, comment } = named(ref);
    if (comment !== null) {
      const answers = (await answersTo(context, topOf(comment)))
        .filter(({ id }) => id !== comment)
        .map((one) => toComment(one, video))
        .filter(({ posted_at, edited_at }) => isSince(edited_at ?? posted_at, since))
        .sort((a, b) => a.posted_at.localeCompare(b.posted_at));
      return { replies: answers, next_cursor: null };
    }
    const { items, next } = await readThreads(context, { of: { videoId: video ?? '' }, from, most_pages: 5 });
    return { replies: await commentsOf(context, items, since), next_cursor: next };
  },
});

const mentions = read({
  capability: 'posts.read',
  args: z.strictObject({ since: moment.optional(), cursor }),
  /**
   * The comments under all videos of the channel, in the threads that began since then. A late answer in an
   * older thread is found by `thread`.
   */
  async run(context, { since, cursor: from = null }) {
    const own = channelId(context);
    const { items, next } = await readThreads(context, {
      of: { allThreadsRelatedToChannelId: own },
      from,
      most_pages: 5,
      begun_since: since,
    });
    const comments = await commentsOf(
      context,
      items.filter(({ snippet }) => isSince(snippet.topLevelComment.snippet.publishedAt, since)),
      since,
    );
    return {
      mentions: comments.filter(({ author }) => author.ref !== own),
      next_cursor: next,
    };
  },
});

// -------------------------------------------------------------------------------------------------- channel

const account = read({
  capability: 'posts.read',
  args: z.strictObject({}),
  async run(context) {
    const channel = await readChannel(context);
    const { snippet, statistics } = channel;
    return {
      ref: channel.id,
      handle: snippet.customUrl?.startsWith('@') === true ? snippet.customUrl.slice(1) : null,
      name: snippet.title,
      description: snippet.description ?? '',
      url: `${site}/${channelName(channel).startsWith('@') ? channelName(channel) : `channel/${channel.id}`}`,
      created_at: new Date(snippet.publishedAt).toISOString(),
      /** Rounded down to three digits by YouTube. */
      followers: statistics.subscriberCount ?? null,
      /** The public ones. */
      posts: statistics.videoCount ?? null,
      views: statistics.viewCount ?? null,
    };
  },
});

const uploadSchema = z.object({
  snippet: z.object({ title: z.string(), publishedAt: moment }),
  contentDetails: z.object({ videoId: z.string().min(1) }),
});
export type Upload = z.infer<typeof uploadSchema>;

/** The list of the channel's uploads, the last one first. It has a new video before the search does. */
export async function readUploads(
  context: ConnectorContext,
  given: { from: string | null; most_pages: number; since?: string | undefined },
) {
  const { contentDetails } = await readChannel(context);
  return readPages<Upload, string>({
    from: given.from,
    most_pages: given.most_pages,
    async page(at) {
      const { body } = await context.http.send({
        url: `${api}/playlistItems`,
        query: {
          part: 'snippet,contentDetails',
          playlistId: contentDetails.relatedPlaylists.uploads,
          maxResults: 50,
          pageToken: at,
        },
        answer: pageOf(uploadSchema),
      });
      return { items: body.items, next: body.nextPageToken ?? null };
    },
    enough: (found) => found.some(({ snippet }) => !isSince(snippet.publishedAt, given.since)),
  });
}

const account_posts = read({
  capability: 'posts.read',
  args: z.strictObject({ since: moment.optional(), cursor }),
  /** The channel's own videos, the private and the unlisted ones too: `visibility` says which they are. */
  async run(context, { since, cursor: from = null }) {
    const { items, next } = await readUploads(context, { from, most_pages: 4, since });
    const ids = items
      .filter(({ snippet }) => isSince(snippet.publishedAt, since))
      .map(({ contentDetails }) => contentDetails.videoId);
    const videos: RawVideo[] = [];
    for (let at = 0; at < ids.length; at += 50) {
      videos.push(...(await videosOf(context, ids.slice(at, at + 50))));
    }
    return { posts: videos.map(toVideo), next_cursor: next };
  },
});

export const reads = { search_posts, post, thread, mentions, account, account_posts };
