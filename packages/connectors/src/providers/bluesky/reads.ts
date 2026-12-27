/**
 * What is read from Bluesky: the search of public posts for the Listener, a post as a stranger sees it, the
 * conversation around it, an account with its posts, and what was said to the account. Chapter 13 sections
 * 4.1, 4.3 and 5.9. Direct messages are never read.
 *
 * Chapter 13 section 4.1 names the public stream for replies and mentions. It is a socket that carries the
 * posts of the whole network, and can be narrowed to those who write and not to those who are answered. So
 * they are asked for here, and what each question leaves out is part of its answer:
 *   mentions      the account's own list, without the people it muted or blocked (`leaves_out`)
 *   thread        the replies under one post, also those that the account hid and those of people whom it
 *                 muted. One behind a block is named in `behind_block`. Only what Bluesky holds for review
 *                 or never let into the conversation is missing. The replies to a placement are read here
 *   search_posts  with `mentions`, also those of people whom the account muted
 *
 * A post whose record cannot be read is left out of a list, because any stranger can write one.
 */
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { accountOf, problem, publicIndex, server } from './client.ts';
import {
  accountRef,
  labelsOf,
  labelsOfPost,
  type Post,
  postRef,
  profileUrl,
  textIfAny,
  toPost,
  toPosts,
  uriOf,
  type View,
  viewSchema,
} from './posts.ts';

const moment = z.iso.datetime({ offset: true });
const cursor = z.string().min(1).optional();
/** In one read. The answer says where the next one goes on. */
const mostPages = 5;
const nextOf = (next: string | undefined) => (next === undefined || next === '' ? null : next);
const isSince = (at: string, since: string | undefined) =>
  since === undefined || Date.parse(at) >= Date.parse(since);

const search_posts = read({
  capability: 'posts.search',
  args: z.strictObject({
    /** In Bluesky's words: `"two words"`, `from:`, `-not`. */
    query: z.string().trim().min(1).max(500),
    sort: z.enum(['latest', 'top']).default('latest'),
    since: moment.optional(),
    until: moment.optional(),
    /** Two letters, as in the post. */
    language: z.string().min(2).optional(),
    author: accountRef.optional(),
    mentions: accountRef.optional(),
    /** Posts with a link to this domain, or to this address. */
    domain: z.string().min(1).optional(),
    url: z.url().optional(),
    /** Without the #. A post has all of them. */
    tags: z.array(z.string().min(1).max(640)).max(8).optional(),
    cursor,
  }),
  async run(context, args) {
    const { items, next } = await readPages<View, string>({
      from: args.cursor ?? null,
      most_pages: mostPages,
      async page(from) {
        const { body } = await context.http.send({
          url: `${server}/app.bsky.feed.searchPosts`,
          query: {
            q: args.query,
            sort: args.sort,
            since: args.since,
            until: args.until,
            lang: args.language,
            author: args.author,
            mentions: args.mentions,
            domain: args.domain,
            url: args.url,
            tag: args.tags,
            limit: 100,
            cursor: from,
          },
          answer: z.object({ cursor: z.string().optional(), posts: z.array(viewSchema) }),
        });
        return { items: body.posts, next: nextOf(body.cursor) };
      },
    });
    return { posts: toPosts(items), next_cursor: next };
  },
});

const post = read({
  capability: 'posts.read',
  args: z.strictObject({ ref: postRef }),
  /** Without the sign-in: a post that only its author sees is not live. */
  async run(
    context,
    { ref },
  ): Promise<{ found: boolean; seen_by_others: boolean | null; post: Post | null }> {
    const gone = { found: false, seen_by_others: false, post: null };
    let uri: string;
    try {
      uri = await uriOf(context, ref);
    } catch (error) {
      // The handle leads to no account any more, and an address with it to no post.
      if (isConnectorError(error, 'not_found')) return gone;
      throw error;
    }
    const { body } = await context.http.send({
      url: `${publicIndex}/app.bsky.feed.getPosts`,
      query: { uris: [uri] },
      answer: z.object({ posts: z.array(viewSchema) }),
    });
    const [view] = body.posts;
    // One that was deleted or taken down is left out without a word.
    if (view === undefined) return gone;
    const labels = labelsOfPost(view);
    const isHidden = labels.includes('!hide') || labels.includes('!takedown');
    // Whoever chose it is shown to people who are signed in, and a stranger's look says nothing.
    const isForMembers = labels.includes('!no-unauthenticated');
    return {
      found: true,
      seen_by_others: isHidden ? false : isForMembers ? null : true,
      post: toPost(view),
    };
  },
});

// --------------------------------------------------------------------------------------------- conversation

const types = 'app.bsky.feed.defs';
const placeholders = [
  z.object({ $type: z.literal(`${types}#notFoundPost`) }),
  z.object({ $type: z.literal(`${types}#blockedPost`), uri: z.string().min(1) }),
] as const;
const nodeSchema = z.object({
  $type: z.literal(`${types}#threadViewPost`),
  post: viewSchema,
  get parent() {
    return z.optional(threadSchema);
  },
  get replies() {
    return z.optional(z.array(threadSchema));
  },
});
const threadSchema = z.discriminatedUnion('$type', [nodeSchema, ...placeholders]);
type Thread = z.infer<typeof threadSchema>;

const isNode = (thread: Thread | undefined): thread is z.infer<typeof nodeSchema> =>
  thread !== undefined && 'post' in thread;

/** Everything under a post. A reply that cannot be read may have others under it that can. */
const below = (thread: z.infer<typeof nodeSchema>): Thread[] =>
  (thread.replies ?? []).flatMap((reply) => [reply, ...(isNode(reply) ? below(reply) : [])]);

const thread = read({
  capability: 'posts.read',
  args: z.strictObject({
    ref: postRef,
    /** How many answers to answers. */
    depth: z.int().min(1).max(1000).default(10),
  }),
  async run(context, { ref, depth }) {
    const { body } = await context.http.send({
      url: `${server}/app.bsky.feed.getPostThread`,
      query: { uri: await uriOf(context, ref), depth, parentHeight: 80 },
      answer: z.object({ thread: threadSchema }),
    });
    if (!isNode(body.thread)) {
      throw body.thread.$type.endsWith('#blockedPost')
        ? problem('forbidden', 'One of the two accounts has blocked the other, so the post is not shown')
        : problem('not_found', 'The post is not there any more');
    }
    const ancestors: Post[] = [];
    for (let at = body.thread.parent; isNode(at); at = at.parent) {
      ancestors.unshift(...toPosts([at.post]));
    }
    const all = below(body.thread);
    const replies = toPosts(all.filter(isNode).map((reply) => reply.post));
    return {
      ancestors,
      replies: replies.sort((a, b) => a.posted_at.localeCompare(b.posted_at)),
      /** The refs of replies between which and the account there is a block: Bluesky shows it no more. */
      behind_block: all.flatMap((one) => ('uri' in one ? [one.uri] : [])),
    };
  },
});

// -------------------------------------------------------------------------------------------------- account

const account = read({
  capability: 'posts.read',
  args: z.strictObject({ /** The connected one when it is left out. */ account: accountRef.optional() }),
  async run(context, args) {
    const { body } = await context.http.send({
      url: `${server}/app.bsky.actor.getProfile`,
      query: { actor: args.account ?? accountOf(context).did },
      answer: z.object({
        did: z.string().min(1),
        handle: z.string().min(1),
        displayName: textIfAny,
        description: textIfAny,
        followersCount: z.number(),
        followsCount: z.number(),
        postsCount: z.number(),
        createdAt: moment.optional().catch(undefined),
        labels: viewSchema.shape.labels,
      }),
    });
    return {
      ref: body.did,
      handle: body.handle,
      name: body.displayName || null,
      description: body.description ?? '',
      url: profileUrl(body),
      created_at: body.createdAt === undefined ? null : new Date(body.createdAt).toISOString(),
      followers: body.followersCount,
      following: body.followsCount,
      posts: body.postsCount,
      /** What Bluesky's moderators put on the account, such as `spam`, and what its owner chose. */
      labels: labelsOf(body.labels),
    };
  },
});

const account_posts = read({
  capability: 'posts.read',
  args: z.strictObject({
    /** The connected one when it is left out. */
    account: accountRef.optional(),
    since: moment.optional(),
    cursor,
  }),
  async run(context, { account: actor, since, cursor: from = null }) {
    const { items, next } = await readPages<Post, string>({
      from,
      most_pages: mostPages,
      async page(at) {
        const { body } = await context.http.send({
          url: `${server}/app.bsky.feed.getAuthorFeed`,
          query: {
            actor: actor ?? accountOf(context).did,
            // Its own posts and replies, and nothing that it passed on.
            filter: 'posts_and_replies_only',
            includePins: false,
            limit: 100,
            cursor: at,
          },
          answer: z.object({
            cursor: z.string().optional(),
            feed: z.array(z.object({ post: viewSchema })),
          }),
        });
        return { items: toPosts(body.feed.map((entry) => entry.post)), next: nextOf(body.cursor) };
      },
      enough: (posts) => posts.some(({ posted_at }) => !isSince(posted_at, since)),
    });
    return { posts: items.filter(({ posted_at }) => isSince(posted_at, since)), next_cursor: next };
  },
});

const reasons = ['mention', 'reply', 'quote'] as const;
/** What Bluesky takes out of an account's own list without a word. */
const leaves_out = [
  'authors_muted',
  'authors_blocked',
  'replies_hidden_by_the_account',
  'posts_held_for_review',
] as const;

const mentions = read({
  capability: 'mentions.read',
  args: z.strictObject({ since: moment.optional(), cursor }),
  /** It does not mark them as read: that is the person's. The replies under a post are read by `thread`. */
  async run(context, { since, cursor: from = null }) {
    const { items, next } = await readPages<
      { kind: (typeof reasons)[number]; seen_at: string; post: Post | null },
      string
    >({
      from,
      most_pages: mostPages,
      async page(at) {
        const { body } = await context.http.send({
          url: `${server}/app.bsky.notification.listNotifications`,
          query: { reasons, limit: 100, cursor: at },
          answer: z.object({
            cursor: z.string().optional(),
            notifications: z.array(viewSchema.extend({ reason: z.enum(reasons) })),
          }),
        });
        return {
          items: body.notifications.map((one) => ({
            kind: one.reason,
            seen_at: new Date(one.indexedAt).toISOString(),
            post: toPost(one),
          })),
          next: nextOf(body.cursor),
        };
      },
      enough: (found) => found.some(({ seen_at }) => !isSince(seen_at, since)),
    });
    return {
      mentions: items.flatMap(({ post, ...one }) =>
        post !== null && isSince(one.seen_at, since) ? [{ ...one, post }] : [],
      ),
      next_cursor: next,
      leaves_out,
    };
  },
});

export const reads = { search_posts, post, thread, account, account_posts, mentions };

/** The cheapest question of each kind, for the check. */
export const probes: Readonly<Record<string, (context: ConnectorContext) => Promise<unknown>>> = {
  'posts.search': (context) =>
    context.http.send({
      url: `${server}/app.bsky.feed.searchPosts`,
      query: { q: 'hello', limit: 1 },
      answer: z.object({ posts: z.array(z.unknown()) }),
    }),
  'posts.read': (context) =>
    context.http.send({
      url: `${server}/app.bsky.actor.getProfile`,
      query: { actor: accountOf(context).did },
      answer: z.object({ did: z.string() }),
    }),
  'mentions.read': (context) =>
    context.http.send({
      url: `${server}/app.bsky.notification.listNotifications`,
      query: { reasons, limit: 1 },
      answer: z.object({ notifications: z.array(z.unknown()) }),
    }),
};
