/**
 * Where the conversations of each network are read from, and how one place of it is asked. Chapter 13 section 4,
 * chapter 04. A place that its source cannot ask for apart answers null: the finds of a whole network are not
 * passed off as those of one community.
 */
import { type ProviderKey, provider } from '@superseo/api-contract/manifest/providers';
import { refuse } from '@superseo/api-contract/ops';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import type { Entry } from './entry.ts';

export interface Asked {
  readonly community: string | null;
  readonly query: string;
  readonly since: Date | null;
  readonly language: string | null;
  readonly limit: number;
}

export interface Conversation {
  readonly url: string;
  readonly kind: 'post' | 'comment';
  readonly title: string;
  readonly text: string;
  readonly author: string | null;
  readonly posted_at: string | null;
  readonly replies: number | null;
  readonly score: number | null;
}

/** One read of a provider. */
type Read = (method: string, args: Record<string, unknown>) => Promise<unknown>;

interface Source {
  readonly provider: ProviderKey;
  /** Read with a connection of the organization. The others are public, or read with the platform's own app. */
  readonly needs_connection: boolean;
  /** Each read costs money, out of the month's budget of the connection. */
  readonly is_paid: boolean;
  /** Null: this place cannot be asked for apart. */
  search(read: Read, asked: Asked): Promise<readonly Conversation[]> | null;
}

/* ------------------------------------------------------------------------------------- what they answer */

const text = z.string().nullish();
const number = z.number().nullish();
const authorSchema = z
  .union([z.string(), z.object({ handle: text, name: text })])
  .nullish()
  .transform((author) => (typeof author === 'string' ? author : (author?.handle ?? author?.name ?? null)));

const postSchema = z
  .object({
    url: z.string(),
    kind: text,
    in_reply_to: z.unknown().optional(),
    title: text,
    text,
    body: text,
    author: authorSchema,
    posted_at: text,
    created_at: text,
    replies: number,
    comments: number,
    score: number,
    likes: number,
    community: text,
  })
  .transform((post) => ({
    url: post.url,
    kind: post.kind === 'comment' || post.in_reply_to != null ? ('comment' as const) : ('post' as const),
    title: post.title ?? '',
    text: post.text ?? post.body ?? '',
    author: post.author,
    posted_at: post.posted_at ?? post.created_at ?? null,
    replies: post.replies ?? post.comments ?? null,
    score: post.score ?? post.likes ?? null,
    community: post.community ?? null,
  }));
type Post = z.infer<typeof postSchema>;

const postsSchema = z.object({ posts: z.array(postSchema) }).transform(({ posts }) => posts);
const threadsSchema = z.object({ threads: z.array(postSchema) }).transform(({ threads }) => threads);
const topicsSchema = z.array(z.object({ slug: z.string() }));

const wordsOf = (query: string): string[] => query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const textOf = (post: Post): string => `${post.title}\n${post.text}`.toLowerCase();
/** For a source that has no search of its own for several words. */
const holdsAll = (query: string) => (post: Post) =>
  wordsOf(query).every((word) => textOf(post).includes(word));

const since = (at: Date | null, name = 'since') => (at === null ? {} : { [name]: at.toISOString() });
const newestFirst = (posts: readonly Post[]): Post[] =>
  [...posts].sort((a, b) => (b.posted_at ?? '').localeCompare(a.posted_at ?? ''));

/** A community that is a tag, as the networks with tags write it. */
const tagOf = (community: string): string | null => /^#([\p{L}\p{N}_]+)$/u.exec(community)?.[1] ?? null;
/** The words, with the tag of the place behind them. Null: the place is no tag. */
function withTag({ query, community }: Asked): string | null {
  if (community === null) return query;
  return tagOf(community) === null ? null : `${query} ${community}`;
}

/* -------------------------------------------------------------------------------------------- the table */

const sources: Readonly<Record<string, Source>> = {
  hacker_news: {
    provider: 'hacker_news',
    needs_connection: false,
    is_paid: false,
    search: (read, asked) =>
      asked.community === null
        ? read('search_posts', { query: asked.query, ...since(asked.since) }).then(postsSchema.parse)
        : null,
  },
  lobsters: {
    provider: 'lobsters',
    needs_connection: false,
    is_paid: false,
    search: (read, asked) =>
      read('search_posts', {
        tags: asked.community === null ? [] : [asked.community.replace(/^#/, '')],
        // The source takes a story with any of the words. Only one with all of them is an answer.
        words: wordsOf(asked.query).slice(0, 20),
        ...since(asked.since),
      })
        .then(postsSchema.parse)
        .then((posts) => posts.filter(holdsAll(asked.query))),
  },
  stack_exchange: {
    provider: 'stack_exchange',
    needs_connection: false,
    is_paid: false,
    search: (read, asked) =>
      read('search_posts', {
        ...(asked.community === null ? {} : { site: asked.community }),
        query: asked.query,
        ...since(asked.since),
      }).then(postsSchema.parse),
  },
  product_hunt: {
    provider: 'product_hunt',
    needs_connection: false,
    is_paid: false,
    // It searches topics and no launches, so the words are looked for in the launches of the nearest topic.
    async search(read, asked) {
      const topic =
        asked.community ??
        topicsSchema.parse(await read('topics', { query: asked.query.slice(0, 100) }))[0]?.slug;
      if (topic === undefined) return [];
      const posts = postsSchema.parse(await read('search_posts', { topic, ...since(asked.since) }));
      return posts.filter((post) => wordsOf(asked.query).some((word) => textOf(post).includes(word)));
    },
  },
  bluesky: {
    provider: 'bluesky',
    needs_connection: true,
    is_paid: false,
    search(read, asked) {
      const query = withTag(asked);
      if (query === null) return null;
      const language = asked.language === null ? {} : { language: asked.language };
      return read('search_posts', { query, ...since(asked.since), ...language }).then(postsSchema.parse);
    },
  },
  mastodon: {
    provider: 'mastodon',
    needs_connection: true,
    is_paid: false,
    search(read, asked) {
      const query = withTag(asked);
      return query === null
        ? null
        : read('search_posts', { query, ...since(asked.since) }).then(postsSchema.parse);
    },
  },
  youtube: {
    provider: 'youtube',
    needs_connection: true,
    is_paid: false,
    search: (read, asked) =>
      asked.community === null
        ? read('search_posts', {
            query: asked.query,
            most: 50,
            ...since(asked.since),
            ...(asked.language === null ? {} : { language: asked.language }),
          }).then(postsSchema.parse)
        : null,
  },
  dev_to: {
    provider: 'dev_to',
    needs_connection: true,
    is_paid: false,
    search(read, asked) {
      if (asked.community === null) {
        return read('search_posts', { query: asked.query, ...since(asked.since) }).then(postsSchema.parse);
      }
      // It takes words or a tag, and never both.
      return read('search_posts', {
        tag: asked.community.replace(/^#/, ''),
        most: 1000,
        ...since(asked.since),
      })
        .then(postsSchema.parse)
        .then((posts) => posts.filter(holdsAll(asked.query)));
    },
  },
  x: {
    provider: 'x',
    needs_connection: true,
    is_paid: true,
    search(read, asked) {
      const query = withTag(asked);
      if (query === null) return null;
      const language = asked.language === null ? '' : ` lang:${asked.language}`;
      return read('search_posts', {
        query: `${query} -is:retweet${language}`,
        // Each post is paid for, so no more are asked for than are shown. Ten is the least that X gives.
        most: Math.max(10, asked.limit),
        ...since(asked.since, 'start_time'),
      }).then(postsSchema.parse);
    },
  },
  threads: {
    provider: 'threads',
    needs_connection: true,
    is_paid: false,
    search: (read, asked) =>
      asked.community === null
        ? read('search_posts', { query: asked.query, ...since(asked.since) }).then(postsSchema.parse)
        : null,
  },
  github: {
    provider: 'github',
    needs_connection: true,
    is_paid: false,
    search(read, asked) {
      const { community } = asked;
      if (community !== null && !/^[\w-]+\/[\w.-]+$/.test(community)) return null;
      const args = {
        query: community === null ? asked.query : `${asked.query} repo:${community}`,
        ...since(asked.since, 'created_since'),
      };
      return Promise.all([
        read('search_issues', { ...args, kind: 'issue' }),
        read('search_discussions', args),
      ]).then((answers) => newestFirst(answers.flatMap((answer) => threadsSchema.parse(answer))));
    },
  },
  reddit: {
    provider: 'reddit_alert_service',
    needs_connection: true,
    is_paid: false,
    // Its feed holds what the organization's own keywords matched, and is looked through here.
    search: (read, asked) =>
      read('search_posts', since(asked.since))
        .then(postsSchema.parse)
        .then((posts) =>
          posts.filter(
            (post) =>
              (asked.community === null || sameCommunity(post.community, asked.community)) &&
              holdsAll(asked.query)(post),
          ),
        ),
  },
};

const plain = (name: string): string => name.toLowerCase().replace(/^\/?r\//, '');
const sameCommunity = (a: string | null, b: string): boolean => a !== null && plain(a) === plain(b);

export const sourceOf = ({ network }: Pick<Entry, 'network'>): Source | undefined =>
  Object.hasOwn(sources, network) ? sources[network] : undefined;

/* --------------------------------------------------------------------------------------- the connection */

export type SourceState = 'healthy' | 'degraded' | 'lost' | 'paused' | 'needs_connection';

const order: readonly string[] = ['healthy', 'degraded', 'lost', 'paused'];

/** The connection that is read through: one that works before one that does not, and the caller's own first. */
export async function connectionFor(ctx: ReadContext, { provider: key }: Pick<Source, 'provider'>) {
  const rows = await ctx.trx
    .selectFrom('connections')
    .select(['id', 'state', 'state_reason', 'owner_id', 'quota', 'last_checked_at', 'last_ok_at'])
    .where('org_id', '=', ctx.orgId)
    .where('provider', '=', key)
    .where('state', 'in', [...order])
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  // Then the organization's, and last the one of somebody else.
  const own = ({ owner_id }: { owner_id: string | null }) =>
    owner_id === null ? 1 : owner_id === ctx.who.membership_id ? 0 : 2;
  return rows.sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || own(a) - own(b))[0];
}

/** A connection that can be read through. */
export const works = (state: string): boolean => state === 'healthy' || state === 'degraded';

/** The connection that a read goes through, or the refusal that says what is missing. */
async function readyConnection(ctx: ReadContext, source: Source): Promise<string | null> {
  if (!source.needs_connection) return null;
  const { name } = provider(source.provider);
  const found = await connectionFor(ctx, source);
  if (found === undefined) {
    throw refuse.state(
      'not connected',
      source.provider === 'reddit_alert_service'
        ? `Reddit is searched through ${name}, or by a person who is signed in there.`
        : `Connect ${name} to search there.`,
      'connection.connect',
    );
  }
  if (works(found.state)) return found.id;
  throw found.state === 'paused'
    ? refuse.state('paused', `Somebody paused the connection to ${name}.`, 'connection.resume')
    : refuse.state('lost', `The connection to ${name} has to be made again.`, 'connection.reconnect');
}

export interface Found {
  readonly provider: ProviderKey;
  readonly conversations: readonly Conversation[];
}

/** Asks the network of a place. The month's budget and the pace of a provider are kept by its connector. */
export async function searchNetwork(ctx: ReadContext, entry: Entry, asked: Asked): Promise<Found> {
  const source = sourceOf(entry);
  if (source === undefined) {
    throw refuse.state(
      'not searchable',
      `The platform has no search of ${entry.name}. Add a conversation by its address.`,
      'venue.opportunity_add',
    );
  }
  const connection_id = await readyConnection(ctx, source);
  const found = source.search(
    (method, args) =>
      ctx.connectors.call(ctx.port, { provider: source.provider, connection_id, method, args }),
    asked,
  );
  if (found === null) {
    throw refuse.state(
      'not searchable',
      `The search of ${provider(source.provider).name} covers all of it, and not ${entry.name} alone.`,
      'venue.opportunity_add',
    );
  }
  return { provider: source.provider, conversations: await found };
}
