/**
 * The GraphQL questions that are put to Product Hunt, what each costs, and the forms of their answers. The
 * token has 6,250 points in 15 minutes, and a question counts by the fields it asks for, so each asks for few
 * objects at a time: none may cost more than `dearest`.
 */
import { z } from 'zod';

const user = 'user { name username url }';
const postFields = `id slug name tagline description url website createdAt featuredAt votesCount commentsCount ${user} topics(first: 5) { edges { node { slug } } }`;
const commentFields = `id body url createdAt votesCount parentId ${user}`;
const page = 'pageInfo { hasNextPage endCursor }';
/** Whether something stands under a comment that is not asked for itself, and since when. */
const newestUnder = 'replies(first: 1, order: NEWEST) { edges { node { createdAt } } }';

export const queries = {
  topics: `query Topics($query: String) { topics(query: $query, first: 10) { edges { node { slug name followersCount postsCount } } } }`,
  posts: `query Posts($topic: String, $postedAfter: DateTime, $postedBefore: DateTime, $after: String) { posts(topic: $topic, postedAfter: $postedAfter, postedBefore: $postedBefore, after: $after, first: 15, order: NEWEST) { edges { node { ${postFields} } } ${page} } }`,
  post: `query Post($id: ID, $slug: String) { post(id: $id, slug: $slug) { ${postFields} } }`,
  comment: `query Comment($id: ID!) { comment(id: $id) { ${commentFields} } }`,
  thread: `query Thread($id: ID, $slug: String, $after: String) { post(id: $id, slug: $slug) { ${postFields} comments(first: 7, after: $after, order: NEWEST) { edges { node { ${commentFields} replies(first: 3, order: NEWEST) { edges { node { ${commentFields} ${newestUnder} } } pageInfo { hasNextPage } } } } ${page} } } }`,
  commentThread: `query CommentThread($id: ID!, $after: String) { comment(id: $id) { ${commentFields} replies(first: 20, after: $after, order: NEWEST) { edges { node { ${commentFields} ${newestUnder} } } ${page} } } }`,
  account: `query Account($username: String!) { user(username: $username) { name username url headline createdAt isMaker } }`,
  accountPosts: `query AccountPosts($username: String!) { user(username: $username) { submittedPosts(first: 7) { edges { node { ${postFields} } } ${page} } madePosts(first: 7) { edges { node { ${postFields} } } ${page} } } }`,
} as const;

/** https://api.producthunt.com/v2/docs/rate_limits/headers */
export const quota = { points: 6_250, per_ms: 900_000 } as const;
/** The most that one question may cost. */
export const dearest = 520;

/**
 * What a question costs, as the library behind such an API counts it when nothing else is set: one point for
 * each field, and for a list the fields of one entry times the entries that are asked for.
 * https://graphql-ruby.org/guides/queries/complexity_and_depth_md.html
 * Product Hunt says only that it counts by the fields. What it leaves is read from its answers.
 */
export function costOf(query: string): number {
  const words = query.slice(query.indexOf('{')).match(/\([^)]*\)|[{}]|\w+/g) ?? [];
  let at = 1;
  const fields = (): { entries: number; page: number } => {
    const sum = { entries: 0, page: 0 };
    while (at < words.length && words[at] !== '}') {
      const name = words[at];
      at += 1;
      const args = words[at]?.startsWith('(') === true ? words[at] : undefined;
      if (args !== undefined) at += 1;
      let own = 1;
      if (words[at] === '{') {
        at += 1;
        const inner = fields();
        at += 1;
        const first = Number(/first: (\d+)/.exec(args ?? '')?.[1] ?? 1);
        own += inner.entries * first + inner.page;
      }
      if (name === 'pageInfo') sum.page += own;
      else sum.entries += own;
    }
    return sum;
  };
  const { entries, page: rest } = fields();
  return entries + rest;
}

const moment = z.iso.datetime({ offset: true });
const userSchema = z.object({ name: z.string(), username: z.string(), url: z.string() });

export const postSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string(),
  tagline: z.string(),
  description: z.string().nullable(),
  url: z.string(),
  website: z.string(),
  createdAt: moment,
  featuredAt: moment.nullable(),
  votesCount: z.number(),
  commentsCount: z.number(),
  user: userSchema,
  topics: z.object({ edges: z.array(z.object({ node: z.object({ slug: z.string() }) })) }),
});
export type ProductPost = z.infer<typeof postSchema>;

export const commentSchema = z.object({
  id: z.string().min(1),
  body: z.string(),
  url: z.string(),
  createdAt: moment,
  votesCount: z.number(),
  parentId: z.string().nullable(),
  user: userSchema,
});
export type ProductComment = z.infer<typeof commentSchema>;

const pageInfo = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() });
export const connectionOf = <Node extends z.ZodType>(node: Node) =>
  z.object({ edges: z.array(z.object({ node })), pageInfo });

/** A comment under another one, with the newest that stands under it in turn. */
export const replySchema = commentSchema.extend({
  replies: z.object({ edges: z.array(z.object({ node: z.object({ createdAt: moment }) })) }),
});
export type ProductReply = z.infer<typeof replySchema>;
