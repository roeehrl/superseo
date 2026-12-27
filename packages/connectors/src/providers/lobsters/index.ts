/**
 * Lobsters: the public feeds by tag, in their JSON form, and one story with its comments. No sign-in.
 * Chapter 13 section 4.1. Nothing is written by API.
 *
 * The site has no search by API, so a listening query is its tags and, on top of them, words that are looked
 * for in the titles and texts of what the feeds hold.
 *
 * The forms were taken from the answers of https://lobste.rs, which publishes no reference.
 *
 * Its https://lobste.rs/robots.txt forbids every address here to a program that it does not name:
 * `User-agent: *`, `Crawl-delay: 1`, `Disallow: /`. Only some search engines are named, and the use of its
 * texts as input of a model is refused to them too (`Content-Signal: ai-input=no`). Section 4.1 lists the
 * site as read by its public feeds, so the two disagree. Until the site allows it, or the owner decides,
 * the connector belongs switched off: the row `lobsters` of `provider_apps` with `is_enabled` false.
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { inUtc, moment, nextPageCursor, pageCursor } from '../../core/fields.ts';
import { readPages } from '../../core/pages.ts';
import {
  type Conversation,
  gone,
  linksIn,
  oldestFirst,
  plainText,
  type Seen,
} from '../hacker_news/conversation.ts';

const provider = 'lobsters';
const site = 'https://lobste.rs';
/** 25 stories each. */
const pageSize = 25;
const mostPages = 4;

const tag = z.string().regex(/^[\w+.-]{1,40}$/, 'This is no tag of Lobsters');
/** A story, or a comment of one: `abc123`, or an address such as `https://lobste.rs/s/abc123/title#c_def456`. */
const ref = z
  .string()
  .trim()
  .transform((given, check) => {
    const found = /^(?:https:\/\/lobste\.rs\/s\/)?([a-z0-9]{6})(?:\/[^#?]*)?(?:#c_([a-z0-9]{6}))?$/.exec(
      given,
    );
    if (found === null) {
      check.addIssue({ code: 'custom', message: 'This is no story of Lobsters' });
      return z.NEVER;
    }
    return { story: found[1] ?? '', comment: found[2] ?? null };
  });

const authorOf = (name: string) => ({ handle: name, name: null, url: `${site}/~${name}` });

const storySchema = z.object({
  short_id: z.string().min(1),
  created_at: moment,
  title: z.string(),
  url: z.string().nullable(),
  score: z.number(),
  comment_count: z.number(),
  description: z.string(),
  submitter_user: z.string(),
  tags: z.array(z.string()),
  comments_url: z.string(),
});
type Story = z.infer<typeof storySchema>;

const commentSchema = z.object({
  short_id: z.string().min(1),
  created_at: moment,
  is_deleted: z.boolean(),
  is_moderated: z.boolean(),
  score: z.number(),
  parent_comment: z.string().nullable(),
  comment: z.string(),
  commenting_user: z.string(),
  url: z.string(),
});
type Comment = z.infer<typeof commentSchema>;

function ofStory(story: Story): Conversation {
  return {
    ref: story.short_id,
    url: story.comments_url,
    kind: 'post',
    conversation_ref: story.short_id,
    in_reply_to: null,
    title: story.title,
    text: plainText(story.description),
    author: authorOf(story.submitter_user),
    posted_at: inUtc(story.created_at),
    replies: story.comment_count,
    score: story.score,
    tags: story.tags,
    links: [
      ...new Set([
        ...(story.url === null || story.url === '' ? [] : [story.url]),
        ...linksIn(story.description),
      ]),
    ],
  };
}

/** The reference of a comment names its story, so that it can be read again. */
const commentRef = (story: string, comment: string) => `${site}/s/${story}#c_${comment}`;

function ofComment(story: Story, comment: Comment): Conversation {
  return {
    ref: commentRef(story.short_id, comment.short_id),
    url: comment.url,
    kind: 'comment',
    conversation_ref: story.short_id,
    in_reply_to:
      comment.parent_comment === null ? story.short_id : commentRef(story.short_id, comment.parent_comment),
    title: story.title,
    text: plainText(comment.comment),
    author: authorOf(comment.commenting_user),
    posted_at: inUtc(comment.created_at),
    replies: null,
    score: comment.score,
    tags: story.tags,
    links: linksIn(comment.comment),
  };
}

async function storyWithComments(context: ConnectorContext, story: string) {
  const { body } = await context.http.send({
    url: `${site}/s/${story}.json`,
    answer: storySchema.extend({ comments: z.array(commentSchema) }),
  });
  return body;
}

/** A comment that was deleted or removed by a moderator says so in place of its words. */
const isShown = (comment: Comment) => !comment.is_deleted && !comment.is_moderated;

const search_posts = read({
  capability: 'posts.search',
  args: z.strictObject({
    /** A story with any of them. None: the newest of all. */
    tags: z.array(tag).max(10).default([]),
    /** Only stories that hold one of these in their title, text or address, whatever the case. */
    words: z.array(z.string().trim().min(1).max(100)).max(20).default([]),
    since: moment.optional(),
    cursor: pageCursor,
  }),
  async run(context, { tags, words, since, cursor }) {
    const feed = tags.length === 0 ? `${site}/newest` : `${site}/t/${tags.map(encodeURIComponent).join(',')}`;
    const from = since === undefined ? 0 : Date.parse(since);
    const { items, next } = await readPages<Story, number>({
      provider: 'lobsters',
      from: cursor,
      most_pages: mostPages,
      async page(given) {
        const page = given ?? 1;
        const { body } = await context.http.send({
          url:
            page === 1 ? `${tags.length === 0 ? `${site}/newest` : feed}.json` : `${feed}/page/${page}.json`,
          answer: z.array(storySchema),
        });
        return { items: body, next: body.length < pageSize ? null : page + 1 };
      },
      enough: (stories) => stories.some(({ created_at }) => Date.parse(created_at) < from),
    });
    const wanted = words.map((word) => word.toLowerCase());
    const posts = items
      .filter(({ created_at }) => Date.parse(created_at) >= from)
      .map(ofStory)
      .filter(({ title, text, links }) => {
        if (wanted.length === 0) return true;
        const all = [title, text, ...links].join('\n').toLowerCase();
        return wanted.some((word) => all.includes(word));
      });
    return { posts, next_cursor: nextPageCursor(next) };
  },
});

const post = read({
  capability: 'posts.read',
  args: z.strictObject({ ref }),
  async run(context, { ref: { story: id, comment } }): Promise<Seen> {
    let story: Awaited<ReturnType<typeof storyWithComments>>;
    try {
      story = await storyWithComments(context, id);
    } catch (error) {
      if (isConnectorError(error, 'not_found')) return gone;
      throw error;
    }
    if (comment === null) return { found: true, seen_by_others: true, post: ofStory(story) };
    const own = story.comments.find(({ short_id }) => short_id === comment);
    if (own === undefined) return gone;
    return { found: true, seen_by_others: isShown(own), post: ofComment(story, own) };
  },
});

const thread = read({
  capability: 'posts.read',
  args: z.strictObject({ ref, since: moment.optional() }),
  async run(context, { ref: { story: id, comment }, since }) {
    const story = await storyWithComments(context, id);
    const from = since === undefined ? 0 : Date.parse(since);
    // Under a comment: its answers, and theirs.
    const under = new Set(comment === null ? [] : [comment]);
    const answers = story.comments.filter((one) => {
      if (comment === null) return true;
      if (one.parent_comment === null || !under.has(one.parent_comment)) return false;
      under.add(one.short_id);
      return true;
    });
    const own = comment === null ? null : story.comments.find(({ short_id }) => short_id === comment);
    return {
      post: own === null ? ofStory(story) : own === undefined ? null : ofComment(story, own),
      replies: answers
        .filter((one) => isShown(one) && Date.parse(one.created_at) >= from)
        .map((one) => ofComment(story, one))
        .sort(oldestFirst),
    };
  },
});

export default defineConnector({
  provider,
  hosts: ['lobste.rs'],
  capabilities: ['posts.search', 'posts.read'],
  limits: [{ name: 'calls', scope: 'app', amount: 1, per_ms: 1_000, burst: 1 }],
  credential_place: 'none',
  connect: { kind: 'none' },
  async check(context) {
    await context.http.send({ url: `${site}/newest.json`, answer: z.array(storySchema) });
    return {
      capabilities: { 'posts.search': { state: 'works' }, 'posts.read': { state: 'works' } },
      quota_used: null,
    };
  },
  reads: { search_posts, post, thread },
  writes: {},
});
