/**
 * How each network with an API shows a post of ours, the thread under it, and an account with what it posted
 * lately. Chapter 13 sections 4.3, 5.5, 5.9 and 5.10. Every network answers in the same few words, so that the jobs
 * know none of them. A place that is not here is read as its public page (`page.ts`, `thread-page.ts`,
 * `profile.ts`).
 */
import { isConnectorError } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import { UnreadableError } from '../collecting/index.ts';
import type { Asks } from '../github_jobs/reading.ts';

const moment = z.string().nullish();
const count = z.number().nullish();
const authorShape = z.union([
  z.string(),
  z.object({
    ref: z.string().nullish(),
    handle: z.string().nullish(),
    username: z.string().nullish(),
    name: z.string().nullish(),
    url: z.string().nullish(),
  }),
]);

/** A post, a comment or a thread of any of them. What one of them does not say is left out. */
const postShape = z
  .object({
    ref: z.string().nullish(),
    id: z.string().nullish(),
    url: z.string().nullish(),
    author: authorShape.nullish(),
    author_is_bot: z.boolean().nullish(),
    title: z.string().nullish(),
    text: z.string().nullish(),
    body: z.string().nullish(),
    in_reply_to: z.string().nullish(),
    replied_to_id: z.string().nullish(),
    posted_at: moment,
    created_at: moment,
    language: z.string().nullish(),
    languages: z.array(z.string()).nullish(),
    links: z.array(z.string()).nullish(),
    link: z.string().nullish(),
    is_whole: z.boolean().nullish(),
    is_hidden: z.boolean().nullish(),
    score: count,
    likes: count,
    replies: count,
    reposts: count,
    quotes: count,
    views: count,
    impressions: count,
  })
  .transform((post) => {
    const { author } = post;
    const who = typeof author === 'string' ? { handle: author } : (author ?? null);
    return {
      ref: post.ref ?? post.id ?? post.url ?? '',
      url: post.url ?? null,
      author: who === null ? null : authorOf(who),
      is_bot: post.author_is_bot === true,
      is_hidden: post.is_hidden === true,
      title: post.title ?? '',
      text: post.text ?? post.body ?? '',
      is_whole: post.is_whole !== false,
      /** The post that it answers. */
      in_reply_to: post.in_reply_to ?? post.replied_to_id ?? null,
      posted_at: post.posted_at ?? post.created_at ?? null,
      language: post.language ?? post.languages?.[0] ?? null,
      links: [...(post.links ?? []), ...(post.link == null ? [] : [post.link])],
      numbers: numbersOf(post),
    };
  });
export type Post = z.output<typeof postShape>;

export interface Author {
  /** As it is shown. */
  readonly handle: string;
  /** Every name that the network has for it. */
  readonly names: readonly string[];
}
function authorOf(who: {
  readonly ref?: string | null | undefined;
  readonly handle?: string | null | undefined;
  readonly username?: string | null | undefined;
  readonly name?: string | null | undefined;
  readonly url?: string | null | undefined;
}): Author | null {
  const last = who.url?.replace(/\/+$/, '').split('/').at(-1);
  const names = [who.handle, who.username, who.name, who.ref, last].flatMap((name) =>
    name == null || name === '' ? [] : [name],
  );
  const [handle] = names;
  return handle === undefined ? null : { handle, names };
}

/** `u/dana`, `@dana` and `dana` are one account, and so is `dana@social.example` on her own server. */
export const plainName = (name: string): string =>
  name
    .trim()
    .replace(/^\/?u\//i, '')
    .replace(/^@/, '')
    .toLowerCase();
export function isBy(author: Author | null, handle: string): boolean {
  if (author === null) return false;
  const wanted = plainName(handle);
  return author.names.some((name) => {
    const plain = plainName(name);
    return plain === wanted || plain.split('@')[0] === wanted || plain === wanted.split('@')[0];
  });
}

/** What the place counts, by the words of the metric `placement.reactions`: points, likes and comments. */
export type Numbers = Readonly<
  Partial<Record<'points' | 'likes' | 'comments' | 'reposts' | 'quotes' | 'views', number>>
>;
function numbersOf(post: {
  readonly score?: number | null | undefined;
  readonly likes?: number | null | undefined;
  readonly replies?: number | null | undefined;
  readonly reposts?: number | null | undefined;
  readonly quotes?: number | null | undefined;
  readonly views?: number | null | undefined;
  readonly impressions?: number | null | undefined;
}): Numbers {
  const all = {
    points: post.score,
    likes: post.likes,
    comments: post.replies,
    reposts: post.reposts,
    quotes: post.quotes,
    views: post.views ?? post.impressions,
  };
  // What a network does not show is left out, and never written as a zero.
  return Object.fromEntries(Object.entries(all).filter(([, value]) => value != null)) as Numbers;
}

/** `seen_by_others` null: the network cannot say it, so the page is looked at without a sign-in. */
export type Seen =
  | { readonly found: true; readonly seen_by_others: boolean | null; readonly post: Post }
  | { readonly found: false }
  | { readonly unknown: string };
export interface ThreadRead {
  readonly replies: readonly Post[];
  /** Everything under it was read, so what is not in it any more was taken away. */
  readonly is_whole: boolean;
}

export interface Where {
  readonly ask: Asks['ask'];
  readonly url: string;
  readonly provider_ref: string | null;
  readonly handle: string | null;
  /** The connection is that of the account itself, and not another one of the organization. */
  readonly is_own: boolean;
}
export interface AccountRead {
  readonly created_at: string | null;
  /** The network's own score, where it has one. */
  readonly karma: number | null;
  /** The network shows or says that it holds the account back. */
  readonly held: 'limited' | 'restricted' | null;
}
export interface PostsRead {
  readonly posts: readonly Post[];
  /** Posts and comments alike are among them, back to the moment that was asked for. No share stands on less. */
  readonly is_whole: boolean;
}
export interface Warning {
  readonly warned_at: string;
  readonly held: 'limited' | 'restricted' | null;
}

export interface Network {
  /**
   * Whose connection reads it: nobody's, only that of the account, or any one that the organization has for the
   * same provider.
   */
  readonly reads_as: 'nobody' | 'account' | 'anyone';
  look?(at: Where): Promise<Seen | null>;
  /**
   * `after`: the newest reply that is known. A network that is paid by the post answers only what is newer, and is
   * not whole then.
   */
  thread?(at: Where, after: string | null): Promise<ThreadRead | null>;
  account?(at: Where): Promise<AccountRead | null>;
  posts?(at: Where, since: Date): Promise<PostsRead | null>;
  warnings?(at: Where, since: Date): Promise<readonly Warning[]>;
}

const seenShape = z
  .object({ found: z.boolean(), seen_by_others: z.boolean().nullable(), post: postShape.nullable() })
  .transform(
    ({ found, seen_by_others, post }): Seen =>
      found && post !== null ? { found: true, seen_by_others, post } : { found: false },
  );
const refOf = ({ provider_ref, url }: Where): string => provider_ref ?? url;
const looksBy =
  (ref: (at: Where) => string) =>
  (at: Where): Promise<Seen> =>
    at.ask('post', { ref: ref(at) }, seenShape);

const listShape = z.object({
  posts: z.array(postShape),
  next_cursor: z.string().nullish(),
});
const mostPages = 10;

/** Reads the pages of a list to their end, or as far as anybody reads. */
async function pages(
  read: (cursor: string | null) => Promise<{ posts: readonly Post[]; next: string | null }>,
): Promise<{ posts: Post[]; is_whole: boolean }> {
  const posts: Post[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < mostPages; page += 1) {
    const { posts: more, next } = await read(cursor);
    posts.push(...more);
    if (next === null) return { posts, is_whole: true };
    cursor = next;
  }
  return { posts, is_whole: false };
}
/** `has_comments`: the network lists what the account answered too. */
const postsSince =
  (args: (at: Where, since: Date) => object | null, has_comments = true) =>
  async (at: Where, since: Date): Promise<PostsRead | null> => {
    const given = args(at, since);
    if (given === null) return null;
    const { posts, is_whole } = await pages(async (cursor) => {
      const read = await at.ask(
        'account_posts',
        { ...given, ...(cursor === null ? {} : { cursor }) },
        listShape,
      );
      return { posts: read.posts, next: read.next_cursor ?? null };
    });
    return { posts, is_whole: is_whole && has_comments };
  };

const accountShape = z.object({
  created_at: moment,
  karma: count,
  labels: z.array(z.string()).nullish(),
  is_limited: z.boolean().nullish(),
  is_suspended: z.boolean().nullish(),
});
const heldOf = ({ labels, is_limited, is_suspended }: z.infer<typeof accountShape>): AccountRead['held'] =>
  is_suspended === true || labels?.some((label) => label === '!takedown' || label === '!suspend') === true
    ? 'restricted'
    : is_limited === true || labels?.some((label) => label === 'spam' || label === '!hide') === true
      ? 'limited'
      : null;
const readsAccount =
  (args: (at: Where) => object | null) =>
  async (at: Where): Promise<AccountRead | null> => {
    const given = args(at);
    if (given === null) return null;
    const read = await at.ask('account', given, accountShape);
    return { created_at: read.created_at ?? null, karma: read.karma ?? null, held: heldOf(read) };
  };
/** Only the account's own connection knows who it is when it is not named. */
const own = (at: Where): object | null => (at.is_own ? {} : null);
const named = (at: Where): object | null => (at.handle === null ? null : { account: plainName(at.handle) });
const since = (from: Date) => ({ since: from.toISOString() });

/** A list of replies that a network gives whole, or with what is missing in it. */
const wholeThread = (args: (at: Where) => object, missing: readonly string[] = []) => {
  const shape = z.looseObject({ replies: z.array(postShape) });
  return async (at: Where): Promise<ThreadRead> => {
    const read = await at.ask('thread', args(at), shape);
    const isMissing = missing.some((name) => {
      const value = read[name];
      return Array.isArray(value) ? value.length > 0 : Boolean(value);
    });
    return { replies: read.replies, is_whole: !isMissing };
  };
};
const pagedShape = z.object({
  replies: z.array(postShape).nullish(),
  posts: z.array(postShape).nullish(),
  next_cursor: z.string().nullish(),
  more_under: z.array(z.unknown()).nullish(),
});
/** `more_under`: the posts that have more answers than came with them. */
async function pagedReplies(at: Where, list: 'replies' | 'posts', given: object) {
  const more_under: unknown[] = [];
  const { posts, is_whole } = await pages(async (cursor) => {
    const read = await at.ask('thread', { ...given, ...(cursor === null ? {} : { cursor }) }, pagedShape);
    const { [list]: found } = read;
    if (found == null) throw new UnreadableError(`The answer has no ${list}`);
    more_under.push(...(read.more_under ?? []));
    return { posts: found, next: read.next_cursor ?? null };
  });
  return { posts, is_whole, more_under };
}
const pagedThread =
  (list: 'replies' | 'posts', args: (at: Where) => object | null) =>
  async (at: Where): Promise<ThreadRead | null> => {
    const given = args(at);
    if (given === null) return null;
    const { posts, is_whole, more_under } = await pagedReplies(at, list, given);
    return { replies: posts, is_whole: is_whole && more_under.length === 0 };
  };

const statusOf = ({ provider_ref, url }: Where): string | null =>
  provider_ref ?? /\/status(?:es)?\/(\d+)/.exec(url)?.[1] ?? null;

const bluesky: Network = {
  reads_as: 'anyone',
  look: looksBy(refOf),
  thread: wholeThread((at) => ({ ref: refOf(at) }), ['behind_block']),
  account: readsAccount((at) => (at.is_own ? {} : named(at))),
  posts: postsSince((at, from) => ({ ...(at.is_own ? {} : named(at)), ...since(from) })),
};

const mastodon: Network = {
  reads_as: 'account',
  look: looksBy(refOf),
  thread: wholeThread((at) => ({ ref: refOf(at) })),
  account: readsAccount(own),
  posts: postsSince((_at, from) => since(from)),
  async warnings(at, from) {
    const { warnings } = await at.ask(
      'warnings',
      since(from),
      z.object({ warnings: z.array(z.object({ warned_at: z.string(), action: z.string() })) }),
    );
    return warnings.map(({ warned_at, action }) => ({
      warned_at,
      held:
        action === 'disable' || action === 'suspend'
          ? 'restricted'
          : action === 'silence' || action === 'sensitive'
            ? 'limited'
            : null,
    }));
  },
};

const x: Network = {
  reads_as: 'account',
  /** X names the author for a price of its own, so it is asked for only where somebody typed the address. */
  async look(at) {
    const post_id = statusOf(at);
    if (post_id === null) return null;
    const args = { post_id, ...(at.provider_ref === null ? { authors: true } : {}) };
    const post = await at.ask('post', args, postShape.nullable());
    return post === null ? { found: false } : { found: true, seen_by_others: null, post };
  },
  async thread(at, after) {
    const read = await pagedThread('posts', () => {
      const post_id = statusOf(at);
      if (post_id === null) return null;
      return { post_id, authors: true, ...(after === null ? {} : { since_id: after }) };
    })(at);
    return read === null || after === null ? read : { ...read, is_whole: false };
  },
  account: readsAccount(own),
  posts: postsSince((_at, from) => ({ start_time: from.toISOString(), most: 100 })),
};

const threads: Network = {
  reads_as: 'account',
  async look(at) {
    if (at.provider_ref === null) return null;
    const post = await at.ask('post', { post_id: at.provider_ref }, postShape.nullable());
    return post === null ? { found: false } : { found: true, seen_by_others: null, post };
  },
  thread: pagedThread('posts', (at) => (at.provider_ref === null ? null : { post_id: at.provider_ref })),
  // Threads says nothing of an account but its name, and lists its posts without what it answered.
  posts: postsSince((_at, from) => since(from), false),
};

const dev_to: Network = {
  reads_as: 'anyone',
  look: looksBy(refOf),
  thread: wholeThread((at) => ({ ref: refOf(at) })),
  account: readsAccount(own),
  posts: postsSince((at, from) => (at.is_own ? since(from) : null), false),
};

const youtube: Network = {
  reads_as: 'anyone',
  // The whole address keeps the video that a comment is under.
  look: looksBy(({ url }) => url),
  thread: pagedThread('replies', ({ url }) => ({ ref: url })),
  account: readsAccount(own),
  posts: postsSince((at, from) => (at.is_own ? since(from) : null), false),
};

const hacker_news: Network = {
  reads_as: 'nobody',
  look: looksBy(refOf),
  thread: wholeThread((at) => ({ ref: refOf(at) })),
  account: readsAccount(named),
  async posts(at, from) {
    const account = named(at);
    if (account === null) return null;
    const shape = z.object({ posts: z.array(postShape), next_until: z.string().nullish() });
    const { posts, is_whole } = await pages(async (until) => {
      const read = await at.ask(
        'account_posts',
        { ...account, ...since(from), ...(until === null ? {} : { until }) },
        shape,
      );
      return { posts: read.posts, next: read.next_until ?? null };
    });
    return { posts, is_whole };
  },
};

const lobsters: Network = {
  reads_as: 'nobody',
  look: looksBy(({ url }) => url),
  thread: wholeThread(({ url }) => ({ ref: url })),
};

const stack_exchange: Network = {
  reads_as: 'nobody',
  look: looksBy(({ url }) => url),
  thread: wholeThread(({ url }) => ({ ref: url }), ['truncated']),
};

/** So many comments of one launch are opened for the answers under them in one reading. */
const mostOpened = 60;
const product_hunt: Network = {
  reads_as: 'nobody',
  look: looksBy(({ url }) => url),
  /** A page of comments holds the newest three answers of each, so the others are asked for comment by comment. */
  async thread(at) {
    const first = await pagedReplies(at, 'replies', { ref: at.url });
    const found = new Map(first.posts.map((post) => [post.ref, post]));
    const wanted = new Set(z.array(z.string()).parse(first.more_under));
    let { is_whole } = first;
    let opened = 0;
    // What is added while it is walked is walked too.
    for (const ref of wanted) {
      if (opened === mostOpened) {
        is_whole = false;
        break;
      }
      opened += 1;
      try {
        const under = await pagedReplies(at, 'replies', { ref });
        for (const post of under.posts) if (!found.has(post.ref)) found.set(post.ref, post);
        for (const more of z.array(z.string()).parse(under.more_under)) wanted.add(more);
        is_whole &&= under.is_whole;
      } catch (error) {
        // It was taken away between the two questions, and its answers with it.
        if (!isConnectorError(error) || error.kind !== 'not_found') throw error;
      }
    }
    return { replies: [...found.values()], is_whole };
  },
  account: readsAccount(named),
  // It lists the launches of an account and not its comments, so no share can be worked out of them.
};

const onGitHub = z.object({
  state: z.enum(['there', 'hidden', 'gone', 'unknown']),
  post: postShape.nullable(),
  thread: z.object({ title: z.string() }).nullish(),
  replies: z.array(postShape),
  is_whole: z.boolean(),
});
const github: Network = {
  reads_as: 'anyone',
  async look({ ask, url }) {
    const { state, post } = await ask('post', { url }, onGitHub);
    if (state === 'unknown') return { unknown: 'GitHub shows a part of the discussion only' };
    if (state === 'gone' || post === null) return { found: false };
    return { found: true, seen_by_others: state !== 'hidden', post };
  },
  async thread({ ask, url }) {
    const { replies, is_whole, state } = await ask('post', { url }, onGitHub);
    return { replies: replies.filter((one) => !one.is_hidden), is_whole: is_whole && state !== 'unknown' };
  },
  async account({ ask, handle }) {
    if (handle === null) return null;
    const read = await ask(
      'account_activity',
      { login: plainName(handle) },
      z.object({ created_at: moment }).nullable(),
    );
    return read === null ? null : { created_at: read.created_at ?? null, karma: null, held: null };
  },
  async posts({ ask, handle }, from) {
    if (handle === null) return null;
    const read = await ask(
      'account_activity',
      { login: plainName(handle), ...since(from) },
      z.object({ events: z.array(z.looseObject({ is_written: z.boolean() })) }).nullable(),
    );
    if (read === null) return null;
    const written = read.events.filter(({ is_written }) => is_written);
    // GitHub keeps 300 of them.
    return { posts: z.array(postShape).parse(written), is_whole: read.events.length < 300 };
  },
};

export const networks: Readonly<Record<string, Network>> = {
  bluesky,
  mastodon,
  x,
  threads,
  dev_to,
  youtube,
  hacker_news,
  lobsters,
  stack_exchange,
  product_hunt,
  github,
};

export interface Reader {
  readonly network: Network;
  readonly provider: string;
  readonly connection_id: string | null;
  readonly is_own: boolean;
}

/** Who reads the network for this account. Null: nobody can, and what is public is read as a page. */
export async function readerFor(
  trx: Trx,
  orgId: string,
  provider: string,
  accountId: string | null,
): Promise<Reader | null> {
  const network = networks[provider];
  if (network === undefined) return null;
  if (network.reads_as === 'nobody') return { network, provider, connection_id: null, is_own: false };
  const works = trx
    .selectFrom('connections')
    .select('connections.id')
    .where('connections.org_id', '=', orgId)
    .where('connections.provider', '=', provider)
    .where('connections.state', 'in', ['healthy', 'degraded']);
  const mine =
    accountId === null
      ? undefined
      : await works
          .innerJoin('accounts', (join) =>
            join
              .onRef('accounts.org_id', '=', 'connections.org_id')
              .onRef('accounts.connection_id', '=', 'connections.id'),
          )
          .where('accounts.id', '=', accountId)
          .executeTakeFirst();
  if (mine !== undefined) return { network, provider, connection_id: mine.id, is_own: true };
  if (network.reads_as === 'account') return null;
  const other = await works
    .orderBy('connections.created_at')
    .orderBy('connections.id')
    .limit(1)
    .executeTakeFirst();
  return other === undefined ? null : { network, provider, connection_id: other.id, is_own: false };
}
