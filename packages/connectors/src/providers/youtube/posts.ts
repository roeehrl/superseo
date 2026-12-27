/**
 * A video and a comment of YouTube, as every read answers them, and the ways to name one. Chapter 13
 * sections 4 and 5. The reference of either is its id.
 */
import { z } from 'zod';
import { numberText, site } from './client.ts';

const moment = z.iso.datetime({ offset: true });
const iso = (given: string) => new Date(given).toISOString();

const linksOf = (text: string): string[] => [
  ...new Set((text.match(/https?:\/\/[^\s<>"'()]+/g) ?? []).map((link) => link.replace(/[.,;:!?]+$/, ''))),
];

const channelUrl = (id: string) => `${site}/channel/${id}`;
export const videoUrl = (id: string) => `${site}/watch?v=${id}`;
export const commentUrl = (video: string, comment: string) => `${videoUrl(video)}&lc=${comment}`;

export const videoParts = 'snippet,statistics,status';
export const videoSchema = z.object({
  id: z.string().min(1),
  snippet: z.object({
    publishedAt: moment,
    channelId: z.string().min(1),
    channelTitle: z.string(),
    title: z.string(),
    description: z.string(),
    tags: z.array(z.string()).optional(),
    defaultLanguage: z.string().optional(),
    defaultAudioLanguage: z.string().optional(),
  }),
  /** A number that its owner hides is left out, and so is that of the comments where there can be none. */
  statistics: z.object({
    viewCount: numberText.optional(),
    likeCount: numberText.optional(),
    commentCount: numberText.optional(),
  }),
  status: z.object({
    uploadStatus: z.string(),
    privacyStatus: z.enum(['public', 'unlisted', 'private']),
    failureReason: z.string().optional(),
    rejectionReason: z.string().optional(),
  }),
});
export type RawVideo = z.infer<typeof videoSchema>;

export function toVideo({ id, snippet, statistics, status }: RawVideo) {
  return {
    kind: 'video' as const,
    ref: id,
    url: videoUrl(id),
    conversation_ref: id,
    in_reply_to: null,
    author: {
      ref: snippet.channelId,
      name: snippet.channelTitle || null,
      url: channelUrl(snippet.channelId),
    },
    title: snippet.title,
    /** The description, whole. */
    text: snippet.description,
    language: snippet.defaultLanguage ?? snippet.defaultAudioLanguage ?? null,
    posted_at: iso(snippet.publishedAt),
    edited_at: null,
    links: linksOf(snippet.description),
    tags: snippet.tags ?? [],
    /** Null where comments are switched off. */
    replies: statistics.commentCount ?? null,
    likes: statistics.likeCount ?? null,
    views: statistics.viewCount ?? null,
    visibility: status.privacyStatus,
    /** `uploaded` while YouTube works on it, `processed`, `failed`, `rejected` or `deleted`. */
    upload_state: status.uploadStatus,
    /** Why it failed or was rejected, such as `duplicate` or `copyright`. */
    refused_for: status.rejectionReason ?? status.failureReason ?? null,
  };
}
export type Video = ReturnType<typeof toVideo>;

export const commentSchema = z.object({
  id: z.string().min(1),
  snippet: z.object({
    videoId: z.string().min(1).optional(),
    textDisplay: z.string(),
    /** As it was typed. */
    textOriginal: z.string().optional(),
    parentId: z.string().min(1).optional(),
    authorDisplayName: z.string(),
    authorChannelUrl: z.string().optional(),
    authorChannelId: z.object({ value: z.string().min(1) }).optional(),
    likeCount: z.int().nonnegative(),
    /** Only there for one that waits for the owner of the channel, or was taken for spam. */
    moderationStatus: z.string().optional(),
    publishedAt: moment,
    updatedAt: moment,
  }),
});
export type RawComment = z.infer<typeof commentSchema>;

/** `video` where the answer does not say it: YouTube names the video only in a thread. */
export function toComment({ id, snippet }: RawComment, video: string | null) {
  const at = snippet.videoId ?? video;
  const author = snippet.authorChannelId?.value ?? null;
  const text = snippet.textOriginal ?? snippet.textDisplay;
  return {
    kind: 'comment' as const,
    ref: id,
    url: at === null ? null : commentUrl(at, id),
    /** The video. */
    conversation_ref: at,
    /** The comment that it answers, or the video. */
    in_reply_to: snippet.parentId ?? at,
    author: {
      ref: author,
      /** The handle, with its @, for nearly everyone. */
      name: snippet.authorDisplayName || null,
      url: snippet.authorChannelUrl ?? (author === null ? null : channelUrl(author)),
    },
    text,
    posted_at: iso(snippet.publishedAt),
    edited_at: snippet.updatedAt === snippet.publishedAt ? null : iso(snippet.updatedAt),
    links: linksOf(text),
    likes: snippet.likeCount,
    /** False: it is held for the owner of the channel, or was taken for spam. */
    is_public: snippet.moderationStatus === undefined || snippet.moderationStatus === 'published',
  };
}
export type Comment = ReturnType<typeof toComment>;

export const threadSchema = z.object({
  id: z.string().min(1),
  snippet: z.object({
    videoId: z.string().min(1).optional(),
    topLevelComment: commentSchema,
    canReply: z.boolean(),
    totalReplyCount: z.int().nonnegative(),
  }),
  /** At most five of them. */
  replies: z.object({ comments: z.array(commentSchema) }).optional(),
});

// ------------------------------------------------------------------------------------------------ addresses

export interface Named {
  readonly video: string | null;
  readonly comment: string | null;
}

const videoId = /^[\w-]{11}$/;
/** An answer to a comment has the id of the comment, a point, and one of its own. */
const commentId = /^Ug[\w-]{10,}(?:\.[\w-]+)?$/;

function readRef(given: string): Named | null {
  if (videoId.test(given)) return { video: given, comment: null };
  if (commentId.test(given)) return { video: null, comment: given };
  const url = URL.canParse(given) ? new URL(given) : null;
  if (url === null || !/^https?:$/.test(url.protocol)) return null;
  const host = url.host.replace(/^(?:www|m)\./, '');
  const path =
    host === 'youtu.be'
      ? url.pathname.slice(1)
      : host === 'youtube.com'
        ? (url.searchParams.get('v') ?? /^\/(?:shorts|live|embed)\/([^/]+)/.exec(url.pathname)?.[1] ?? '')
        : '';
  if (!videoId.test(path)) return null;
  const comment = url.searchParams.get('lc');
  return { video: path, comment: comment !== null && commentId.test(comment) ? comment : null };
}

/** A video or a comment, by its id or by its address on the web. */
export const postRef = z
  .string()
  .trim()
  .refine((given) => readRef(given) !== null, {
    error: 'This is no video or comment of YouTube',
  });
/** A comment under a video leads to its video. */
export const videoRef = postRef.refine((given) => readRef(given)?.video !== null, {
  error: 'This is a comment, and no video',
});
export const commentRef = postRef.refine((given) => readRef(given)?.comment !== null, {
  error: 'This is a video, and no comment',
});

export function named(ref: string): Named {
  const found = readRef(ref);
  if (found === null) throw new Error('The reference was not checked');
  return found;
}

/** The comment that began the thread: YouTube has answers of one level only. */
export const topOf = (comment: string): string => comment.split('.')[0] ?? comment;
