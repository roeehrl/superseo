/** A post of Threads, and the reads. */
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { api } from './connect.ts';

export const idSchema = z.string().regex(/^\d+$/);
const related = z.object({ id: idSchema }).nullish();

/** `2027-01-11T15:00:00+0000`, which is not quite how the standard writes it. */
const momentSchema = z
  .string()
  .refine((given) => Number.isFinite(Date.parse(given)))
  .transform((given) => new Date(given).toISOString());

const postSchema = z.object({
  id: idSchema,
  /** Left out for a picture alone. */
  text: z.string().optional(),
  username: z.string().optional(),
  /** Left out when Threads has flagged the post. */
  permalink: z.url().optional(),
  timestamp: momentSchema,
  media_type: z.string(),
  link_attachment_url: z.string().nullish(),
  topic_tag: z.string().nullish(),
  has_replies: z.boolean().optional(),
  is_reply: z.boolean().optional(),
  is_quote_post: z.boolean().optional(),
  is_reply_owned_by_me: z.boolean().optional(),
  root_post: related,
  replied_to: related,
});
type RawPost = z.infer<typeof postSchema>;

const shared =
  'id,text,username,permalink,timestamp,media_type,link_attachment_url,topic_tag,has_replies,is_quote_post';
/** The list of a member's own posts has none that answer another, and does not know the last three. */
export const topFields = shared;
export const allFields = `${shared},is_reply,root_post,replied_to`;
/** The lists of answers know no page behind the preview. */
const replyFields = allFields.replace('link_attachment_url,', '');

export const toPost = (post: RawPost) => ({
  id: post.id,
  url: post.permalink ?? null,
  text: post.text ?? '',
  author: post.username ?? null,
  created_at: post.timestamp,
  media: post.media_type.toLowerCase(),
  link: post.link_attachment_url ?? null,
  topic: post.topic_tag ?? null,
  has_replies: post.has_replies ?? null,
  is_reply: post.is_reply ?? false,
  is_quote: post.is_quote_post ?? false,
  root_id: post.root_post?.id ?? null,
  replied_to_id: post.replied_to?.id ?? null,
});

const listSchema = z.object({
  data: z.array(postSchema),
  paging: z.object({ cursors: z.object({ after: z.string().optional() }).optional() }).optional(),
});

/** Threads began on this day, and refuses to be asked about any earlier one. */
const begin = 1_688_540_400;
const seconds = (moment: string | Date) => Math.max(begin, Math.floor(new Date(moment).getTime() / 1000));

export function memberId(context: ConnectorContext): string {
  const id = context.connection?.external_id;
  if (id == null) {
    throw new ConnectorError('not_connected', 'Threads is not connected', { provider: 'threads' });
  }
  return id;
}

interface ListRequest {
  readonly list: 'threads' | 'replies';
  readonly since?: string | Date | null | undefined;
  readonly until?: string | Date | null | undefined;
  readonly most: number;
  readonly next?: string | null | undefined;
}

const pageSize = 100;

/** The member's own posts, or their answers, the newest first. */
export async function readOwn(context: ConnectorContext, { list, since, until, most, next }: ListRequest) {
  const limit = Math.min(pageSize, most);
  const { items, next: rest } = await readPages<RawPost, string>({
    from: next ?? null,
    // The page after the last one is empty: Threads gives a cursor on the last one too.
    most_pages: Math.ceil(most / limit),
    page: async (after) => {
      const { body } = await context.http.send({
        url: `${api}/${memberId(context)}/${list}`,
        query: {
          fields: list === 'threads' ? topFields : replyFields,
          since: since == null ? null : seconds(since),
          until: until == null ? null : seconds(until),
          limit,
          after,
        },
        answer: listSchema,
      });
      return {
        items: body.data,
        next: body.data.length === 0 ? null : (body.paging?.cursors?.after ?? null),
      };
    },
  });
  return { posts: items.map(toPost), next: rest };
}

const dateSchema = z.iso.datetime({ offset: true }).nullish();

export const search = read({
  args: z.strictObject({
    query: z.string().trim().min(1),
    /** `tag`: posts under this topic, and not posts with this word. */
    by: z.enum(['keyword', 'tag']).default('keyword'),
    order: z.enum(['recent', 'top']).default('recent'),
    since: dateSchema,
    until: dateSchema,
    /** The posts of one account, by its name without the sign before it. */
    author: z
      .string()
      .regex(/^[\w.]+$/)
      .nullish(),
    /** It has no pages. For more, ask again until the moment of the oldest that came. */
    most: z.int().min(1).max(100).default(100),
  }),
  capability: 'posts.search',
  async run(context, { query, by, order, since, until, author, most }) {
    const { body } = await context.http.send({
      url: `${api}/keyword_search`,
      query: {
        q: query,
        search_mode: by.toUpperCase(),
        search_type: order.toUpperCase(),
        fields: allFields,
        since: since == null ? null : seconds(since),
        until: until == null ? null : seconds(until),
        author_username: author,
        limit: most,
      },
      answer: listSchema,
    });
    return { posts: body.data.map(toPost) };
  },
});

export const account_posts = read({
  args: z.strictObject({
    since: dateSchema,
    until: dateSchema,
    /** In whole pages of up to 100. */
    most: z.int().min(1).max(1_000).default(100),
    next: z.string().min(1).nullish(),
  }),
  capability: 'posts.read',
  run: (context, given) => readOwn(context, { list: 'threads', ...given }),
});

export const read_post = read({
  args: z.strictObject({ post_id: idSchema }),
  capability: 'posts.read',
  async run(context, { post_id }) {
    try {
      const { body } = await context.http.send({
        url: `${api}/${post_id}`,
        query: { fields: allFields },
        answer: postSchema,
      });
      return toPost(body);
    } catch (error) {
      if (isConnectorError(error, 'not_found')) return null;
      throw error;
    }
  },
});

/**
 * What others answered to a post or to an answer. Chapter 13 section 5.10. Where the conversation begins,
 * Threads gives the answers at every depth, and under an answer it gives those right below it.
 * https://developers.facebook.com/documentation/threads/retrieve-and-manage-replies/replies-and-conversations
 */
export const replies = read({
  args: z.strictObject({
    post_id: idSchema,
    since: dateSchema,
    /** In whole pages, whose size Threads chooses, so there can be some more. */
    most: z.int().min(1).max(1_000).default(100),
    next: z.string().min(1).nullish(),
  }),
  capability: 'replies.read',
  async run(context, { post_id, since, most, next }) {
    const { body: post } = await context.http.send({
      url: `${api}/${post_id}`,
      query: { fields: 'id,is_reply' },
      answer: z.object({ id: idSchema, is_reply: z.boolean().optional() }),
    });
    const from = since == null ? Number.NEGATIVE_INFINITY : Date.parse(since);
    const isOld = ({ timestamp }: RawPost) => Date.parse(timestamp) < from;
    const items: RawPost[] = [];
    let after = next ?? null;
    do {
      const { body } = await context.http.send({
        url: `${api}/${post_id}/${post.is_reply === true ? 'replies' : 'conversation'}`,
        query: { fields: `${replyFields},is_reply_owned_by_me`, reverse: true, after },
        answer: listSchema,
      });
      items.push(...body.data);
      const more = body.paging?.cursors?.after ?? null;
      if (more !== null && more === after) {
        throw new ConnectorError('unexpected_answer', 'Threads gave the same page again', {
          provider: 'threads',
        });
      }
      // The newest come first, and the page after the last one is empty.
      after = body.data.length === 0 || body.data.some(isOld) ? null : more;
    } while (after !== null && items.length < most);
    const others = items.filter((item) => !isOld(item) && item.is_reply_owned_by_me !== true);
    return { posts: others.map(toPost), next: after };
  },
});

const postPath = /^\/(?:@([\w.]+)\/post|t)\/([\w-]+)\/?$/;

/** The account and the short name of a post in an address: `/@jane.reads/post/DAb1` or `/t/DAb1`. */
export function readAddress(address: string): { author: string | null; code: string } | null {
  const url = URL.parse(address.trim());
  if (url === null || !/^(?:www\.)?threads\.(?:com|net)$/.test(url.hostname)) return null;
  const [, author, code] = postPath.exec(url.pathname) ?? [];
  return code === undefined ? null : { author: author ?? null, code };
}

/** The longer a search is the less it finds, and a sign in it is no word. */
const searchWords = 6;

/**
 * The post behind an address that a person pasted, for an answer to it. Threads has no way from an address to
 * an id, but the search takes the account and some words, and says the address of all it finds. An answer to
 * the post of somebody else is taken only after such a search, so it is the first step of every answer.
 */
export const find_post = read({
  args: z.strictObject({
    url: z.string().refine((address) => readAddress(address) !== null, {
      error: 'This is not the address of a post on Threads',
    }),
    /** The words of the post, or how it begins. */
    text: z
      .string()
      .max(10_000)
      .regex(/[\p{L}\p{N}]/u, 'Some words of the post are needed to find it'),
  }),
  capability: 'posts.search',
  async run(context, { url, text }) {
    const wanted = readAddress(url);
    const words = text.match(/[\p{L}\p{N}\p{M}'’]+/gu) ?? [];
    const { body } = await context.http.send({
      url: `${api}/keyword_search`,
      query: {
        q: words.slice(0, searchWords).join(' '),
        search_mode: 'KEYWORD',
        search_type: 'RECENT',
        fields: allFields,
        author_username: wanted?.author,
        limit: 100,
      },
      answer: listSchema,
    });
    const found = body.data.find(
      ({ permalink }) => permalink !== undefined && readAddress(permalink)?.code === wanted?.code,
    );
    if (found === undefined) {
      throw new ConnectorError(
        'not_found',
        'Threads does not show this post to applications, so it can only be answered by hand',
        { provider: 'threads' },
      );
    }
    return toPost(found);
  },
});
