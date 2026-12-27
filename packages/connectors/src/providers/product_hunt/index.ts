/**
 * Product Hunt: the new launches in a product's topics and their comments, over the read API with the
 * platform's developer token. Chapter 13 sections 4.1 and 4.3. A launch and a comment are written by hand,
 * and nothing is written by API.
 *
 * The API is for non-commercial use unless Product Hunt agrees otherwise, so the connector stays without a
 * token until the owner has asked (chapter 13 section 4.1). It has no search by words. It blanks the names
 * of people, which then read as nobody.
 *
 * https://api.producthunt.com/v2/docs and https://api.producthunt.com/v2/docs/rate_limits/headers
 */
import { z } from 'zod';
import {
  type AppQuota,
  type ConnectorContext,
  type Credential,
  defineConnector,
  oneKey,
  type PlatformApp,
  read,
} from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import type { FailedAnswer, OutgoingRequest, ReadError } from '../../core/http.ts';
import {
  type Conversation,
  gone,
  linksIn,
  oldestFirst,
  plainText,
  type Seen,
} from '../hacker_news/conversation.ts';
import {
  commentSchema,
  connectionOf,
  costOf,
  type ProductComment,
  type ProductPost,
  type ProductReply,
  postSchema,
  queries,
  quota,
  replySchema,
} from './queries.ts';

const provider = 'product_hunt';
const api = 'https://api.producthunt.com/v2/api/graphql';
const mostPages = 3;

/** `provider_apps` holds `{"developer_token": ...}`, or the token alone. */
const tokenOf = (app: Credential): string =>
  z
    .string()
    .min(1)
    .parse(app.developer_token ?? app.secret);

const moment = z.iso.datetime({ offset: true });
const cursor = z.string().min(1).optional();
const slug = z.string().regex(/^[a-z0-9-]{1,100}$/, 'This is no slug of Product Hunt');
const username = z
  .string()
  .trim()
  .transform((given) => given.replace(/^@/, ''))
  .pipe(z.string().regex(/^\w{1,40}$/, 'This is no name on Product Hunt'));

interface Place {
  readonly id?: string;
  readonly slug?: string;
  readonly comment?: string;
  /** Only the page of a product is known, which may have several launches. */
  readonly product?: string;
}
const named = /^[a-z0-9-]{1,100}$/;

/**
 * What an address leads to. A launch was at `/posts/<launch>`, and is now on the page of its product:
 * `/products/<product>`, `/products/<product>/launches/<launch>` or `/products/<product>?launch=<launch>`.
 */
function placeAt(url: URL): Place | null {
  if (url.protocol !== 'https:' || !/^(?:www\.)?producthunt\.com$/.test(url.host)) return null;
  const [, kind, name = '', under, launch, ...more] = url.pathname.replace(/\/$/, '').split('/');
  if (!named.test(name) || more.length > 0 || (kind !== 'posts' && kind !== 'products')) return null;
  const comment = url.searchParams.get('comment') ?? /^#comment-(\d+)$/.exec(url.hash)?.[1];
  if (comment !== undefined) return /^\d+$/.test(comment) ? { comment } : null;
  if (kind === 'posts') return under === undefined ? { slug: name } : null;
  const slug = under === 'launches' ? launch : (url.searchParams.get('launch') ?? undefined);
  if (slug !== undefined) return named.test(slug) ? { slug } : null;
  return under === undefined ? { product: name } : null;
}

/** A launch by its id, slug or address, or a comment as `comment:123` or by its address. */
const ref = z
  .string()
  .trim()
  .transform((given, check): Place => {
    if (URL.canParse(given) && given.includes('/')) {
      const place = placeAt(new URL(given));
      if (place !== null) return place;
    }
    const comment = /^comment:(\d+)$/.exec(given)?.[1];
    if (comment !== undefined) return { comment };
    if (/^\d+$/.test(given)) return { id: given };
    if (named.test(given)) return { slug: given };
    check.addIssue({ code: 'custom', message: 'This is no launch or comment of Product Hunt' });
    return z.NEVER;
  });

const errorSchema = z.object({
  message: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

function kindOf(errors: readonly z.infer<typeof errorSchema>[]): ReadError {
  const [first = {}] = errors;
  const message = first.error_description ?? first.message ?? first.error ?? 'The request was refused';
  const code = first.error;
  const kind =
    code === 'invalid_oauth_token'
      ? ('app_refused' as const)
      : /rate.?limit/i.test(`${code ?? ''} ${message}`)
        ? ('rate_limited' as const)
        : code === 'invalid_scope' || code === 'forbidden'
          ? ('forbidden' as const)
          : undefined;
  return { message, ...(code === undefined ? {} : { code }), ...(kind === undefined ? {} : { kind }) };
}

/** When the 15 minutes are over: seconds, counted from the clock of the provider. */
function resetOf(headers: Headers): { retry_at?: Date } {
  const reset = Number(headers.get('x-rate-limit-reset') ?? Number.NaN);
  const sent = Date.parse(headers.get('date') ?? '');
  return Number.isFinite(reset) && !Number.isNaN(sent) ? { retry_at: new Date(sent + reset * 1000) } : {};
}

function readError({ status, headers, body }: FailedAnswer): ReadError | null {
  const parsed = z.object({ errors: z.array(errorSchema).min(1) }).safeParse(body);
  const read = parsed.success ? kindOf(parsed.data.errors) : {};
  if (status !== 429) return parsed.success ? read : null;
  return { ...read, kind: 'rate_limited', ...resetOf(headers) };
}

const pointsOf = (headers: Headers) => ({
  limit: Number(headers.get('x-rate-limit-limit') ?? Number.NaN),
  left: Number(headers.get('x-rate-limit-remaining') ?? Number.NaN),
});

/** A question of GraphQL answers 200 also when it failed, and says so in `errors`. */
async function ask<Data extends z.ZodType>(
  context: ConnectorContext,
  query: string,
  variables: Record<string, unknown>,
  data: Data,
  token?: string,
): Promise<{ data: z.infer<Data>; quota_used: number | null; may_go_on: boolean; headers: Headers }> {
  const { body, headers, status } = await context.http.send({
    method: 'POST',
    url: api,
    json: { query, variables },
    repeat: 'safe',
    ...(token === undefined ? {} : { headers: { authorization: `Bearer ${token}` }, authorize: false }),
    answer: z.object({ data: z.unknown().optional(), errors: z.array(errorSchema).optional() }),
  });
  if (body.errors !== undefined && body.errors.length > 0) {
    const { kind = 'invalid', code, message = '' } = kindOf(body.errors);
    throw new ConnectorError(kind, `Product Hunt refused: ${message}`.slice(0, 500), {
      provider,
      status,
      ...(code === undefined ? {} : { code }),
      ...(kind === 'rate_limited' ? resetOf(headers) : {}),
    });
  }
  const parsed = data.safeParse(body.data);
  if (!parsed.success) {
    const places = parsed.error.issues.slice(0, 3).map(({ path }) => ['data', ...path].join('.'));
    throw new ConnectorError(
      'unexpected_answer',
      `The answer of Product Hunt is not as expected: ${places.join(', ')}`,
      { provider, status },
    );
  }
  const { limit, left } = pointsOf(headers);
  const used = limit > 0 && Number.isFinite(left) ? Math.min(1, Math.max(0, 1 - left / limit)) : null;
  // The points that are left have to pay for the same question once more.
  return { data: parsed.data, quota_used: used, may_go_on: !(left < costOf(query)), headers };
}

/**
 * Pages of a list. It ends before the points of the token do, and `next` says where the next read goes on:
 * null means that everything was read.
 */
async function readWhilePaid<Item>(
  from: string | null,
  page: (after: string | null) => Promise<{ items: Item[]; next: string | null; may_go_on: boolean }>,
): Promise<{ items: Item[]; next: string | null }> {
  const items: Item[] = [];
  let after = from;
  for (let count = 1; ; count += 1) {
    const found = await page(after);
    items.push(...found.items);
    if (found.next === null || !found.may_go_on || count >= mostPages) return { items, next: found.next };
    if (found.next === after) throw new Error('Product Hunt gave the same page again');
    after = found.next;
  }
}

/** What the API blanks reads as nobody. */
function authorOf(user: ProductPost['user']) {
  if (user.username === '[REDACTED]' || user.username === '') return null;
  return { handle: user.username, name: user.name === '[REDACTED]' ? null : user.name, url: user.url };
}

export type Launch = Conversation & { readonly website: string; readonly featured_at: string | null };

function ofPost(post: ProductPost): Launch {
  return {
    ref: post.id,
    url: post.url,
    kind: 'post',
    conversation_ref: post.id,
    in_reply_to: null,
    title: `${post.name}: ${post.tagline}`,
    text: plainText(post.description ?? post.tagline),
    author: authorOf(post.user),
    posted_at: new Date(post.createdAt).toISOString(),
    replies: post.commentsCount,
    score: post.votesCount,
    tags: post.topics.edges.map(({ node }) => node.slug),
    links: post.website === '' ? [] : [post.website],
    website: post.website,
    featured_at: post.featuredAt === null ? null : new Date(post.featuredAt).toISOString(),
  };
}

function ofComment(comment: ProductComment, launch: Launch | null): Conversation {
  return {
    ref: `comment:${comment.id}`,
    url: comment.url,
    kind: 'comment',
    conversation_ref: launch?.ref ?? null,
    in_reply_to: comment.parentId === null ? (launch?.ref ?? null) : `comment:${comment.parentId}`,
    title: launch?.title ?? null,
    text: plainText(comment.body),
    author: authorOf(comment.user),
    posted_at: new Date(comment.createdAt).toISOString(),
    replies: null,
    score: comment.votesCount,
    tags: launch?.tags ?? [],
    links: linksIn(comment.body),
  };
}

const threadSchema = z.object({
  post: postSchema
    .extend({
      comments: connectionOf(
        commentSchema.extend({
          replies: z.object({
            edges: z.array(z.object({ node: replySchema })),
            pageInfo: z.object({ hasNextPage: z.boolean() }),
          }),
        }),
      ),
    })
    .nullable(),
});

const commentThreadSchema = z.object({
  comment: commentSchema.extend({ replies: connectionOf(replySchema) }).nullable(),
});

/**
 * The launch that was asked for. The page of a product is looked for by its name, which its first launch
 * usually has too. When that finds nothing, or a launch of another product, the launch may well be there under
 * a name that nobody here knows, so it is not said to be gone.
 */
function launchAt<Post extends ProductPost>({ product }: Place, post: Post | null): Post | null {
  if (product === undefined) return post;
  // `/products/<product>...`, or `/posts/<launch>` where the launch has the name that was asked for.
  const own = post !== null && URL.canParse(post.url) ? new URL(post.url).pathname.split('/')[2] : null;
  if (own === product) return post;
  throw new ConnectorError(
    'invalid',
    'This is the address of a product, and Product Hunt has no launch of that name. The address of the launch itself is needed',
    { provider },
  );
}
const launchOf = ({ id, slug, product }: Place) => ({ id, slug: slug ?? product });

/** What the thread of a launch or of a comment is read into. */
interface ThreadPage {
  readonly items: Conversation[];
  /** Comments with more answers than came with them. */
  readonly more_under: string[];
}

function repliesOf(replies: readonly ProductReply[], launch: Launch | null, start: number): ThreadPage {
  return {
    items: replies.map((reply) => ofComment(reply, launch)),
    more_under: replies
      .filter(({ replies: under }) => under.edges.some(({ node }) => Date.parse(node.createdAt) >= start))
      .map(({ id }) => `comment:${id}`),
  };
}

async function launchPage(context: ConnectorContext, at: Place, after: string | null, start: number) {
  const { data, may_go_on } = await ask(
    context,
    queries.thread,
    { ...launchOf(at), after: after ?? undefined },
    threadSchema,
  );
  const post = launchAt(at, data.post);
  if (post === null) throw new ConnectorError('not_found', 'The launch is not there any more', { provider });
  const launch = ofPost(post);
  const { edges, pageInfo } = post.comments;
  const read = edges.map(({ node }) => {
    const under = node.replies.edges.map((reply) => reply.node);
    const own = `comment:${node.id}`;
    const { items, more_under } = repliesOf(under, launch, start);
    return {
      items: [ofComment(node, launch), ...items],
      more_under: [...(node.replies.pageInfo.hasNextPage ? [own] : []), ...more_under],
    };
  });
  return {
    top: launch as Conversation,
    items: read.flatMap(({ items }) => items),
    more_under: read.flatMap((one) => one.more_under),
    next: pageInfo.hasNextPage ? pageInfo.endCursor : null,
    may_go_on,
  };
}

async function commentPage(context: ConnectorContext, id: string, after: string | null, start: number) {
  const { data, may_go_on } = await ask(
    context,
    queries.commentThread,
    { id, after: after ?? undefined },
    commentThreadSchema,
  );
  if (data.comment === null) {
    throw new ConnectorError('not_found', 'The comment is not there any more', { provider });
  }
  const { edges, pageInfo } = data.comment.replies;
  const under = edges.map(({ node }) => node);
  return {
    top: ofComment(data.comment, null),
    ...repliesOf(under, null, start),
    next: pageInfo.hasNextPage ? pageInfo.endCursor : null,
    may_go_on,
  };
}

const account = read({
  capability: 'posts.read',
  args: z.strictObject({ account: username }),
  async run(context, { account: name }) {
    const { data } = await ask(
      context,
      queries.account,
      { username: name },
      z.object({
        user: z
          .object({
            username: z.string(),
            name: z.string(),
            url: z.string(),
            headline: z.string().nullable(),
            createdAt: moment.nullable(),
            isMaker: z.boolean(),
          })
          .nullable(),
      }),
    );
    if (data.user === null) {
      throw new ConnectorError('not_found', `There is no account named ${name} on Product Hunt`, {
        provider,
      });
    }
    const { user } = data;
    const hidden = user.username === '[REDACTED]';
    return {
      handle: name,
      url: hidden ? `https://www.producthunt.com/@${name}` : user.url,
      created_at: hidden || user.createdAt === null ? null : new Date(user.createdAt).toISOString(),
      description: hidden ? '' : (user.headline ?? ''),
      is_maker: hidden ? null : user.isMaker,
      /** True: Product Hunt tells nothing of an account that is not the token's own. */
      is_hidden: hidden,
    };
  },
});

const limits = [{ name: 'questions', scope: 'app', amount: 8, per_ms: quota.per_ms, burst: 4 }] as const;
const authorize = (context: ConnectorContext, { headers }: OutgoingRequest) =>
  headers.set('authorization', `Bearer ${tokenOf(context.app)}`);

/** The smallest question there is. */
const askLeast = (context: ConnectorContext) =>
  ask(context, queries.topics, {}, z.object({ topics: z.object({ edges: z.array(z.unknown()) }) }));

const questionSchema = z.object({ query: z.string() });
/** The points are Product Hunt's own count for the token, and the host adds up which organization asked for them. */
const points: AppQuota = {
  name: 'Product Hunt',
  unit: 'points in 15 minutes',
  of: 'app',
  limit: quota.points,
  ends: (now) => new Date((Math.floor(now.getTime() / quota.per_ms) + 1) * quota.per_ms),
  weigh: ({ json }) => costOf(questionSchema.parse(json).query),
};

const productHuntApp: PlatformApp = {
  key: provider,
  hosts: ['api.producthunt.com'],
  limits,
  credential: { text: oneKey, parts: [{ name: 'developer_token', required: true }] },
  authorize,
  readError,
  async check(context) {
    const { headers } = await askLeast(context);
    const { limit, left } = pointsOf(headers);
    if (!(limit > 0) || Number.isNaN(left)) return { quotas: [] };
    const { name, unit } = points;
    const used = Math.min(limit, Math.max(0, limit - left));
    return { quotas: [{ name, unit, used, limit, resets_at: resetOf(headers).retry_at ?? null }] };
  },
};

export default defineConnector({
  provider,
  app: provider,
  platform_app: productHuntApp,
  app_quotas: [points],
  hosts: ['api.producthunt.com'],
  capabilities: ['posts.search', 'posts.read'],
  // 6,250 points in 15 minutes for the one token. Not even 12 of the dearest question use them up, and 12 is
  // the most that a burst of 4 and the 8 that follow can be in that time.
  limits,
  credential_place: 'provider_apps',
  connect: {
    kind: 'key',
    fields: [{ name: 'developer_token', label: 'Developer token', secret: true, required: true }],
    /** Tries a token. It is kept as the platform's own (`connector.key_set`), and in no connection. */
    async accept(context, { values }) {
      try {
        await ask(
          context,
          queries.topics,
          {},
          z.object({ topics: z.object({ edges: z.array(z.unknown()) }) }),
          String(values.developer_token),
        );
      } catch (error) {
        if (error instanceof ConnectorError && error.kind === 'app_refused') {
          throw new ConnectorError('credential_refused', error.message, { provider });
        }
        throw error;
      }
      return {
        credential: null,
        expires_at: null,
        ends_at: null,
        external_id: provider,
        external_name: 'Product Hunt',
        scopes: [],
        can_write: false,
        resources: [],
      };
    },
  },
  authorize,
  readError,
  async check(context) {
    const { quota_used } = await askLeast(context);
    return {
      capabilities: { 'posts.search': { state: 'works' }, 'posts.read': { state: 'works' } },
      quota_used,
    };
  },
  reads: {
    /** The topics to listen in, for a product's words. */
    topics: read({
      capability: 'posts.search',
      args: z.strictObject({ query: z.string().trim().min(1).max(100) }),
      async run(context, { query }) {
        const { data } = await ask(
          context,
          queries.topics,
          { query },
          z.object({
            topics: z.object({
              edges: z.array(
                z.object({
                  node: z.object({
                    slug: z.string(),
                    name: z.string(),
                    followersCount: z.number(),
                    postsCount: z.number(),
                  }),
                }),
              ),
            }),
          }),
        );
        return data.topics.edges.map(({ node }) => ({
          slug: node.slug,
          name: node.name,
          followers: node.followersCount,
          posts: node.postsCount,
        }));
      },
    }),
    /** Launches of one topic, newest first. */
    search_posts: read({
      capability: 'posts.search',
      args: z.strictObject({ topic: slug, since: moment.optional(), until: moment.optional(), cursor }),
      async run(context, { topic, since, until, cursor: from = null }) {
        const { items, next } = await readWhilePaid<Launch>(from, async (after) => {
          const { data, may_go_on } = await ask(
            context,
            queries.posts,
            { topic, postedAfter: since, postedBefore: until, after: after ?? undefined },
            z.object({ posts: connectionOf(postSchema) }),
          );
          const { edges, pageInfo } = data.posts;
          return {
            items: edges.map(({ node }) => ofPost(node)),
            next: pageInfo.hasNextPage ? pageInfo.endCursor : null,
            may_go_on,
          };
        });
        return { posts: items, next_cursor: next };
      },
    }),
    post: read({
      capability: 'posts.read',
      args: z.strictObject({ ref }),
      async run(context, { ref: at }): Promise<Seen> {
        if (at.comment !== undefined) {
          const { data } = await ask(
            context,
            queries.comment,
            { id: at.comment },
            z.object({ comment: commentSchema.nullable() }),
          );
          return data.comment === null
            ? gone
            : { found: true, seen_by_others: true, post: ofComment(data.comment, null) };
        }
        const { data } = await ask(
          context,
          queries.post,
          launchOf(at),
          z.object({ post: postSchema.nullable() }),
        );
        const found = launchAt(at, data.post);
        return found === null ? gone : { found: true, seen_by_others: true, post: ofPost(found) };
      },
    }),
    /** A launch with its comments and their answers, or a comment with its answers. */
    thread: read({
      capability: 'posts.read',
      args: z.strictObject({ ref, since: moment.optional(), cursor }),
      async run(context, { ref: at, since, cursor: from = null }) {
        const start = since === undefined ? 0 : Date.parse(since);
        const more_under: string[] = [];
        let top: Conversation | null = null;
        // Every page is read, also when it holds only old comments: a new answer may stand under one of them.
        const { items, next } = await readWhilePaid<Conversation>(from, async (after) => {
          const read =
            at.comment === undefined
              ? await launchPage(context, at, after, start)
              : await commentPage(context, at.comment, after, start);
          top = read.top;
          more_under.push(...read.more_under);
          return read;
        });
        return {
          post: top as Conversation | null,
          replies: items.filter(({ posted_at }) => Date.parse(posted_at) >= start).sort(oldestFirst),
          /** Not null: there are more pages, and what is new may be on them. */
          next_cursor: next,
          /** Comments with more answers, new ones maybe among them. `thread` reads each by its reference. */
          more_under,
        };
      },
    }),
    account,
    /** What the account launched. Product Hunt has no list of a person's comments. */
    account_posts: read({
      capability: 'posts.read',
      args: z.strictObject({ account: username, since: moment.optional() }),
      async run(context, { account: name, since }) {
        const { data } = await ask(
          context,
          queries.accountPosts,
          { username: name },
          z.object({
            user: z
              .object({
                submittedPosts: connectionOf(postSchema),
                madePosts: connectionOf(postSchema),
              })
              .nullable(),
          }),
        );
        if (data.user === null) {
          throw new ConnectorError('not_found', `There is no account named ${name} on Product Hunt`, {
            provider,
          });
        }
        const { submittedPosts, madePosts } = data.user;
        const all = new Map(
          [...submittedPosts.edges, ...madePosts.edges].map(({ node }) => [node.id, ofPost(node)]),
        );
        const start = since === undefined ? 0 : Date.parse(since);
        return {
          posts: [...all.values()]
            .filter(({ posted_at }) => Date.parse(posted_at) >= start)
            .sort((a, b) => b.posted_at.localeCompare(a.posted_at)),
          /** Comments cannot be listed, so a promotional share from this is not whole. */
          comments_listed: false,
          truncated: submittedPosts.pageInfo.hasNextPage || madePosts.pageInfo.hasNextPage,
        };
      },
    }),
  },
  writes: {},
});
