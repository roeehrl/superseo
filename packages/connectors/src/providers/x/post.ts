/** A post and an account of X, as the API answers them and as the reads of this adapter do. */
import { z } from 'zod';

/** The API's own ids are numbers of up to 19 digits, and always text. */
export const idSchema = z.string().regex(/^\d{1,19}$/);
const count = z.number().int().nonnegative();

/**
 * X's guides say `retweet_count`, `tweet_count`, `referenced_tweets` and `note_tweet`, and the machine
 * description of the same API says `repost_count`, `post_count`, `referenced_posts` and `note_post`. The
 * requests follow the guides, and an answer is read in the words of either.
 */
const publicMetrics = z
  .object({
    like_count: count,
    reply_count: count,
    quote_count: count,
    bookmark_count: count.optional(),
    impression_count: count.optional(),
    repost_count: count.optional(),
    retweet_count: count.optional(),
  })
  .refine((given) => given.repost_count !== undefined || given.retweet_count !== undefined, {
    path: ['repost_count'],
  });
const entities = z
  .object({
    urls: z.array(z.object({ url: z.string().nullish(), expanded_url: z.string().nullish() })).nullish(),
  })
  .nullish();
const note = z.object({ text: z.string(), entities }).optional();
const reference = z.object({ type: z.string(), id: idSchema });

export const postSchema = z.object({
  id: idSchema,
  text: z.string(),
  created_at: z.iso.datetime({ offset: true }),
  author_id: idSchema.optional(),
  conversation_id: idSchema.optional(),
  in_reply_to_user_id: idSchema.nullish(),
  lang: z.string().nullish(),
  referenced_posts: z.array(reference).nullish(),
  referenced_tweets: z.array(reference).nullish(),
  entities,
  note_post: note,
  note_tweet: note,
  public_metrics: publicMetrics,
  non_public_metrics: z
    .object({
      impression_count: count.optional(),
      engagements: count.optional(),
      url_link_clicks: count.optional(),
      user_profile_clicks: count.optional(),
    })
    .optional(),
});
export type RawPost = z.infer<typeof postSchema>;

export const userSchema = z.object({
  id: idSchema,
  username: z.string().min(1),
  name: z.string().optional(),
  created_at: z.iso.datetime({ offset: true }).optional(),
  description: z.string().nullish(),
  protected: z.boolean().optional(),
  verified: z.boolean().optional(),
  /** `Basic`, `Premium`, `PremiumPlus` or `None`. X says it of the account's own user alone. */
  subscription_type: z.string().nullish(),
  public_metrics: z
    .object({
      followers_count: count,
      following_count: count,
      post_count: count.optional(),
      tweet_count: count.optional(),
    })
    .optional(),
});
export type RawUser = z.infer<typeof userSchema>;

/** A list of posts. X leaves `data` out when there is none, and `result_count` says so. */
export const postsSchema = z
  .object({
    data: z.array(postSchema).optional(),
    includes: z.object({ users: z.array(userSchema).optional() }).optional(),
    meta: z.object({
      result_count: count,
      newest_id: idSchema.optional(),
      next_token: z.string().optional(),
    }),
  })
  .refine(({ data, meta }) => data !== undefined || meta.result_count === 0, { path: ['data'] });

const shared = [
  'author_id',
  'conversation_id',
  'created_at',
  'entities',
  'in_reply_to_user_id',
  'lang',
  'note_tweet',
  'public_metrics',
  'referenced_tweets',
];
export const postFields = shared.join(',');
/** Only for the account's own posts, and only for those of the last 30 days. */
export const ownPostFields = [...shared, 'non_public_metrics'].join(',');
export const userFields = 'created_at,description,protected,public_metrics,verified';
export const ownUserFields = 'created_at,description,protected,public_metrics,subscription_type,verified';

/** Milliseconds between the years 1970 and the first moment of an id at X. */
const epoch = 1_288_834_974_657n;
/** When a post was made is in its id. */
export const madeAt = (id: string): number => Number((BigInt(id) >> 22n) + epoch);

export const urlOf = (id: string, username: string | null): string =>
  username === null ? `https://x.com/i/web/status/${id}` : `https://x.com/${username}/status/${id}`;

/** X escapes three signs in the text of a post. */
const unescaped = (text: string): string =>
  text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');

/** The whole text of a post, also of a long one, with the addresses that stand behind the short ones. */
export function textOf(post: RawPost): string {
  const long = post.note_post ?? post.note_tweet;
  const { text, entities: found } = long ?? post;
  const urls = found?.urls ?? [];
  const whole = urls.reduce(
    (left, { url, expanded_url }) => (url && expanded_url ? left.replaceAll(url, expanded_url) : left),
    text,
  );
  return unescaped(whole);
}

export function toUser(user: RawUser) {
  const numbers = user.public_metrics;
  return {
    id: user.id,
    username: user.username,
    name: user.name ?? null,
    url: `https://x.com/${user.username}`,
    description: user.description ?? null,
    created_at: user.created_at ?? null,
    is_protected: user.protected ?? null,
    is_verified: user.verified ?? null,
    followers: numbers?.followers_count ?? null,
    following: numbers?.following_count ?? null,
    posts: numbers?.post_count ?? numbers?.tweet_count ?? null,
  };
}

export function toPost(post: RawPost, users: readonly RawUser[] = []) {
  const author = users.find(({ id }) => id === post.author_id);
  const references = post.referenced_posts ?? post.referenced_tweets ?? [];
  const refersTo = (type: string) => references.find((given) => given.type === type)?.id ?? null;
  const { public_metrics: seen } = post;
  return {
    id: post.id,
    url: urlOf(post.id, author?.username ?? null),
    text: textOf(post),
    created_at: post.created_at,
    language: post.lang ?? null,
    author_id: post.author_id ?? null,
    author: author === undefined ? null : toUser(author),
    conversation_id: post.conversation_id ?? null,
    in_reply_to_user_id: post.in_reply_to_user_id ?? null,
    replied_to_id: refersTo('replied_to'),
    quoted_id: refersTo('quoted'),
    reposted_id: refersTo('retweeted') ?? refersTo('reposted'),
    likes: seen.like_count,
    replies: seen.reply_count,
    reposts: seen.repost_count ?? seen.retweet_count ?? 0,
    quotes: seen.quote_count,
    bookmarks: seen.bookmark_count ?? null,
    impressions: seen.impression_count ?? null,
  };
}
