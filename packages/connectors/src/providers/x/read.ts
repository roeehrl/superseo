/** The reads of X. Every one is paid: the prices are those of chapter 13 section 4 and X's price list. */
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { cursor, moment } from '../../core/fields.ts';
import { readPages } from '../../core/pages.ts';
import { api, credentialSchema } from './connect.ts';
import {
  idSchema,
  madeAt,
  ownPostFields,
  ownUserFields,
  postFields,
  postSchema,
  postsSchema,
  type RawPost,
  toPost,
  toUser,
  userFields,
  userSchema,
} from './post.ts';
import { longestPremiumText, longestText } from './text.ts';

/** In micros. X charges the same post once in 24 hours, so what is really paid can be less. */
const price = { post: 5_000, own_post: 1_000, user: 10_000 } as const;
/**
 * What a post of the account's own lists costs. X gives the low price only to the account that owns the app,
 * and says nowhere whether it does, so a person says it. Without that the ordinary price is counted.
 */
const listed = (context: ConnectorContext): number =>
  credentialSchema.parse(context.credential).owns_app ? price.own_post : price.post;

const minute = 60_000;
const day = 24 * 60 * minute;
/** Recent search reaches back seven days, and refuses to be asked for more. */
const searchReach = 7 * day - 10 * minute;
/** The private numbers of a post are there for 30 days. One hour less, so that a request is never late. */
const privateReach = 30 * day - 60 * minute;

/** X takes seconds, and no parts of them. */
const second = (ms: number) => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z');

/** Where a list begins: at the later of the two. X does not say what it does with both, so it is given one. */
const begin = (since_id: string | null | undefined, from: number | null) =>
  since_id != null && (from === null || Math.floor(from / 1000) * 1000 <= madeAt(since_id))
    ? { since_id }
    : from === null
      ? {}
      : { start_time: second(from) };

/** The account's own id, which every address of its posts needs. */
function ownId(context: ConnectorContext): string {
  const id = context.connection?.external_id;
  if (id == null) throw new ConnectorError('not_connected', 'X is not connected', { provider: 'x' });
  return id;
}

interface ListRequest {
  readonly path: string;
  readonly query: Readonly<Record<string, string | undefined>>;
  readonly most: number;
  /** The smallest page that the address takes. */
  readonly least: number;
  readonly cursor: string | null;
  readonly cursor_name: 'next_token' | 'pagination_token';
}

/** Never more than `most`: the last part stays for the next read when it is smaller than a page can be. */
async function readPosts(context: ConnectorContext, request: ListRequest) {
  const { most, least } = request;
  const users: z.infer<typeof userSchema>[] = [];
  let newest_id: string | null = null;
  let left = most;
  const { items: posts, next } = await readPages<RawPost, string>({
    provider: 'x',
    from: request.cursor,
    most_pages: Math.ceil(most / least),
    async page(at) {
      const { body } = await context.http.send({
        url: `${api}${request.path}`,
        query: { ...request.query, max_results: Math.min(100, left), [request.cursor_name]: at },
        answer: postsSchema,
      });
      const items = body.data ?? [];
      left -= items.length;
      users.push(...(body.includes?.users ?? []));
      // The pages go from the newest to the oldest.
      newest_id ??= body.meta.newest_id ?? null;
      return { items, next: body.meta.next_token ?? null, pause: left < least };
    },
  });
  return { posts, users, newest_id, next_cursor: next };
}

/** The author's id is a field of the post. The account behind it is another object, and is paid for. */
const asked = (authors: boolean) => ({
  'tweet.fields': postFields,
  ...(authors ? { expansions: 'author_id', 'user.fields': userFields } : {}),
});

export const search_posts = read({
  args: z.strictObject({
    /** In the language of X: `"screen notes" -is:retweet lang:en`, or `conversation_id:<id>`. */
    query: z.string().min(1).max(512),
    since_id: idSchema.nullish(),
    start_time: moment.nullish(),
    end_time: moment.nullish(),
    most: z.int().min(10).max(500).default(100),
    /** The name and the numbers of each author, for twice the price of the post. */
    authors: z.boolean().default(false),
    cursor,
  }),
  capability: 'posts.search',
  cost_micros: ({ most, authors }) => most * (price.post + (authors ? price.user : 0)),
  async run(context, { query, since_id, start_time, end_time, most, authors, cursor: after }) {
    const now = context.clock.now().getTime();
    const earliest = now - searchReach;
    const recent = since_id != null && madeAt(since_id) > earliest ? since_id : null;
    const isBounded = start_time != null || (since_id != null && recent === null);
    const from = isBounded
      ? Math.max(start_time == null ? earliest : Date.parse(start_time), earliest)
      : null;
    // X refuses an end that is not ten seconds gone.
    const until = end_time != null && Date.parse(end_time) < now - 30_000 ? Date.parse(end_time) : null;
    const { posts, users, newest_id, ...found } = await readPosts(context, {
      path: '/tweets/search/recent',
      query: {
        query,
        ...begin(recent, from),
        ...(until === null ? {} : { end_time: second(until) }),
        ...asked(authors),
      },
      most,
      least: 10,
      cursor: after,
      cursor_name: 'next_token',
    });
    context.cost(posts.length * price.post + users.length * price.user);
    return { posts: posts.map((post) => toPost(post, users)), next_cursor: found.next_cursor, newest_id };
  },
});

export const account = read({
  args: z.strictObject({}),
  capability: 'posts.read',
  cost_micros: () => price.user,
  async run(context) {
    const { body } = await context.http.send({
      url: `${api}/users/me`,
      query: { 'user.fields': ownUserFields },
      answer: z.object({ data: userSchema }),
    });
    context.cost(price.user);
    const { subscription_type: paid } = body.data;
    return {
      ...toUser(body.data),
      /** The characters of its longest post. Null: X did not say what it pays for. */
      longest_post: paid == null ? null : paid === 'None' ? longestText : longestPremiumText,
    };
  },
});

const listArgs = {
  since_id: idSchema.nullish(),
  start_time: moment.nullish(),
  end_time: moment.nullish(),
  most: z.int().min(5).max(500).default(100),
  cursor,
};
const window = (given: {
  since_id?: string | null | undefined;
  start_time?: string | null | undefined;
  end_time?: string | null | undefined;
}) => ({
  ...begin(given.since_id, given.start_time == null ? null : Date.parse(given.start_time)),
  ...(given.end_time == null ? {} : { end_time: second(Date.parse(given.end_time)) }),
});

export const account_posts = read({
  args: z.strictObject(listArgs),
  capability: 'posts.read',
  cost_micros: ({ most }) => most * price.post,
  async run(context, { most, cursor: after, ...given }) {
    const found = await readPosts(context, {
      path: `/users/${ownId(context)}/tweets`,
      query: { ...window(given), ...asked(false) },
      most,
      least: 5,
      cursor: after,
      cursor_name: 'pagination_token',
    });
    context.cost(found.posts.length * listed(context));
    return {
      posts: found.posts.map((post) => toPost(post, found.users)),
      next_cursor: found.next_cursor,
      newest_id: found.newest_id,
    };
  },
});

/** For a write that may have arrived. It says what it cost, as a read does. */
export async function ownTimeline(context: ConnectorContext, since: Date) {
  const found = await readPosts(context, {
    path: `/users/${ownId(context)}/tweets`,
    query: { start_time: second(since.getTime()), ...asked(false) },
    most: 100,
    least: 5,
    cursor: null,
    cursor_name: 'pagination_token',
  });
  context.cost(found.posts.length * listed(context));
  return found;
}

/** Who wrote it is what an answer is about, so the authors are left out only when they are not wanted. */
const mentionArgs = { ...listArgs, authors: z.boolean().default(true) };
const mentionCost = (most: number, authors: boolean) => most * (price.post + (authors ? price.user : 0));

/** Posts of others that name the account. Every answer to one of its posts does. */
async function readMentions(
  context: ConnectorContext,
  { most, cursor: after, authors, ...given }: z.infer<z.ZodObject<typeof mentionArgs>>,
) {
  const found = await readPosts(context, {
    path: `/users/${ownId(context)}/mentions`,
    query: { ...window(given), ...asked(authors) },
    most,
    least: 5,
    cursor: after,
    cursor_name: 'pagination_token',
  });
  context.cost(found.posts.length * listed(context) + found.users.length * price.user);
  return {
    posts: found.posts.map((post) => toPost(post, found.users)),
    next_cursor: found.next_cursor,
    newest_id: found.newest_id,
  };
}

export const mentions = read({
  args: z.strictObject(mentionArgs),
  capability: 'posts.read',
  cost_micros: ({ most, authors }) => mentionCost(most, authors),
  run: readMentions,
});

export const thread = read({
  args: z.strictObject({
    /** The post whose conversation it is: the first one of it. */
    post_id: idSchema,
    ...mentionArgs,
  }),
  capability: 'posts.read',
  cost_micros: ({ most, authors }) => mentionCost(most, authors),
  async run(context, { post_id, since_id, ...given }) {
    const found = await readMentions(context, { ...given, since_id: since_id ?? post_id });
    return {
      ...found,
      posts: found.posts.filter(
        ({ conversation_id, replied_to_id }) => conversation_id === post_id || replied_to_id === post_id,
      ),
    };
  },
});

/** One post by its id. X answers 200 for one that is gone, and names it among the errors. */
async function lookUp(context: ConnectorContext, post_id: string, authors: boolean) {
  const { body } = await context.http.send({
    url: `${api}/tweets`,
    query: { ids: post_id, ...asked(authors) },
    answer: z
      .object({
        data: z.array(postSchema).optional(),
        includes: z.object({ users: z.array(userSchema).optional() }).optional(),
        errors: z.array(z.object({ type: z.string().optional() })).optional(),
      })
      .refine(({ data, errors }) => data !== undefined || errors !== undefined, { path: ['data'] }),
  });
  const users = body.includes?.users ?? [];
  const found = body.data?.find(({ id }) => id === post_id);
  return { post: found === undefined ? null : toPost(found, users), users: users.length };
}

export const post = read({
  args: z.strictObject({ post_id: idSchema, authors: z.boolean().default(false) }),
  capability: 'posts.read',
  cost_micros: ({ authors }) => price.post + (authors ? price.user : 0),
  async run(context, { post_id, authors }) {
    const found = await lookUp(context, post_id, authors);
    context.cost((found.post === null ? 0 : price.post) + found.users * price.user);
    return found.post;
  },
});

export const post_numbers = read({
  args: z.strictObject({ post_id: idSchema }),
  capability: 'numbers.read',
  cost_micros: () => price.post,
  /**
   * Asked for in the account's own list, where a post can cost a fifth of what it costs by its id. The list
   * holds the newest 3,200, so a post that is not in it is looked up before it is called gone.
   */
  async run(context, { post_id }) {
    const isRecent = context.clock.now().getTime() - madeAt(post_id) < privateReach;
    const { body } = await context.http.send({
      url: `${api}/users/${ownId(context)}/tweets`,
      query: {
        since_id: String(BigInt(post_id) - 1n),
        until_id: String(BigInt(post_id) + 1n),
        max_results: 5,
        'tweet.fields': isRecent ? ownPostFields : postFields,
      },
      answer: postsSchema,
    });
    const own = body.data?.find(({ id }) => id === post_id);
    const elsewhere = own === undefined ? await lookUp(context, post_id, false) : null;
    context.cost(own !== undefined ? listed(context) : elsewhere?.post == null ? 0 : price.post);
    const found = own === undefined ? (elsewhere?.post ?? null) : toPost(own);
    if (found === null) return null;
    const hidden = own?.non_public_metrics;
    return {
      post_id,
      likes: found.likes,
      replies: found.replies,
      reposts: found.reposts,
      quotes: found.quotes,
      bookmarks: found.bookmarks,
      impressions: found.impressions,
      /** Null when X no longer gives them: the post is older than 30 days, or is not the account's. */
      private_numbers:
        hidden === undefined
          ? null
          : {
              impressions: hidden.impression_count ?? null,
              engagements: hidden.engagements ?? null,
              link_clicks: hidden.url_link_clicks ?? null,
              profile_clicks: hidden.user_profile_clicks ?? null,
            },
    };
  },
});
