/**
 * What is read from a Mastodon server: hashtags and the search for the Listener, a post and whether a
 * stranger sees it, the conversation around it, the account with its posts, what was said to it, what the
 * moderators said, and the rules of the server for the rulebook. Chapter 13 sections 4, 5.9 and 5.12.
 *
 * Everything is asked for: the design uses no stream and no push here. Direct messages are left out wherever
 * Mastodon mixes them in.
 */
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { at, problem } from './client.ts';
import { textOf } from './html.ts';
import { handleOf, idOf, isPublic, type Post, postRef, type Status, statusSchema, toPost } from './posts.ts';

const moment = z.iso.datetime({ offset: true });
const id = z.string().regex(/^\d+$/, 'This is no id of Mastodon');
/** In one read. The answer says where the next one goes on. */
const mostPages = 5;
const isSince = (given: string, since: string | undefined) =>
  since === undefined || Date.parse(given) >= Date.parse(since);

/** Mastodon gives the next page as an address, of which only the place is ours to use. */
function nextOf(headers: Headers): string | null {
  const next = /<([^>]+)>;\s*rel="next"/.exec(headers.get('link') ?? '')?.[1];
  return next === undefined || !URL.canParse(next) ? null : new URL(next).searchParams.get('max_id');
}

interface Listing {
  readonly path: string;
  readonly query: Readonly<Record<string, string | number | boolean | readonly string[] | undefined>>;
  readonly from: string | undefined;
  readonly since: string | undefined;
}

/** Posts from the newest back, until one is older than `since`. */
async function statusesOf(context: ConnectorContext, { path, query, from, since }: Listing) {
  const { items, next } = await readPages<Status, string>({
    from: from ?? null,
    most_pages: mostPages,
    async page(max_id) {
      const { headers, body } = await context.http.send({
        url: at(context, path),
        query: { ...query, limit: 40, max_id },
        answer: z.array(statusSchema),
      });
      return { items: body, next: nextOf(headers) };
    },
    enough: (statuses) => statuses.some(({ created_at }) => !isSince(created_at, since)),
  });
  const posts = items
    .filter((status) => isPublic(status) && isSince(status.created_at, since))
    .map((status) => toPost(context, status));
  return { posts, next_cursor: next };
}

const tag = z
  .string()
  .trim()
  .transform((given) => given.replace(/^#/, ''))
  .pipe(z.string().regex(/^[\p{L}\p{M}\p{N}_·]+$/u, 'A hashtag has letters and numbers alone'));

/** Mastodon reads four names of each kind and leaves out the rest without a word (`TagFeed` in its source). */
const mostTags = 4;
const tagsUpTo = (most: number) =>
  z
    .array(tag)
    .max(most, `Mastodon reads ${most} of these and ignores the rest. Ask twice for more`)
    .optional();

const hashtag_posts = read({
  capability: 'posts.read',
  args: z.strictObject({
    tag,
    /** Posts with any of these too, only those with all of these, and none with one of these. */
    // The hashtag itself is one of the four.
    any: tagsUpTo(mostTags - 1),
    all: tagsUpTo(mostTags),
    none: tagsUpTo(mostTags),
    since: moment.optional(),
    /** The newest post that is known already, by its `ref`. */
    newer_than: id.optional(),
    cursor: id.optional(),
  }),
  run: (context, args) =>
    statusesOf(context, {
      path: `/api/v1/timelines/tag/${encodeURIComponent(args.tag)}`,
      query: {
        'any[]': args.any,
        'all[]': args.all,
        'none[]': args.none,
        since_id: args.newer_than,
      },
      from: args.cursor,
      since: args.since,
    }),
});

const search_posts = read({
  capability: 'posts.search',
  args: z.strictObject({
    query: z.string().trim().min(1).max(500),
    since: moment.optional(),
    /** How many are known already, as the last answer said it. */
    cursor: z.string().regex(/^\d+$/).optional(),
  }),
  /**
   * Only where the server offers it, and only posts whose authors agreed to be found. A server without it
   * answers with an empty list and does not say why.
   */
  async run(context, { query, since, cursor }) {
    const pageSize = 40;
    const { items, next } = await readPages<Status, number>({
      from: cursor === undefined ? null : Number(cursor),
      most_pages: mostPages,
      async page(offset) {
        const { body } = await context.http.send({
          url: at(context, '/api/v2/search'),
          query: { q: query, type: 'statuses', limit: pageSize, offset },
          answer: z.object({ statuses: z.array(statusSchema) }),
        });
        // A page may be short because the server left out what this account does not want to see.
        return { items: body.statuses, next: body.statuses.length === 0 ? null : (offset ?? 0) + pageSize };
      },
      enough: (statuses) => statuses.some(({ created_at }) => !isSince(created_at, since)),
    });
    return {
      posts: items
        .filter((status) => isPublic(status) && isSince(status.created_at, since))
        .map((status) => toPost(context, status)),
      next_cursor: next === null ? null : String(next),
    };
  },
});

const post = read({
  capability: 'posts.read',
  args: z.strictObject({ ref: postRef }),
  /** Asks twice: once as a stranger, and once as the member, who may be the only one that sees it. */
  async run(
    context,
    { ref },
  ): Promise<{ found: boolean; seen_by_others: boolean | null; post: Post | null }> {
    try {
      const url = at(context, `/api/v1/statuses/${await idOf(context, ref)}`);
      const { status } = await context.http.send({
        url,
        authorize: false,
        also_ok: [401, 403, 404],
        answer: 'nothing',
      });
      const { body } = await context.http.send({ url, answer: statusSchema });
      if (!isPublic(body)) throw problem('forbidden', 'This is a direct message, which is not read');
      return {
        found: true,
        // A server may show nothing at all to strangers, and then nobody can say.
        seen_by_others: status === 404 ? false : status === 401 || status === 403 ? null : true,
        post: toPost(context, body),
      };
    } catch (error) {
      if (!isConnectorError(error, 'not_found')) throw error;
      return { found: false, seen_by_others: false, post: null };
    }
  },
});

const thread = read({
  capability: 'posts.read',
  args: z.strictObject({ ref: postRef }),
  async run(context, { ref }) {
    const { body } = await context.http.send({
      url: at(context, `/api/v1/statuses/${await idOf(context, ref)}/context`),
      answer: z.object({ ancestors: z.array(statusSchema), descendants: z.array(statusSchema) }),
    });
    const posts = (statuses: readonly Status[]) =>
      statuses.filter(isPublic).map((status) => toPost(context, status));
    return {
      ancestors: posts(body.ancestors),
      replies: posts(body.descendants).sort((a, b) => a.posted_at.localeCompare(b.posted_at)),
    };
  },
});

// -------------------------------------------------------------------------------------------------- account

/** The connected account's own id. */
export function ownId({ connection }: ConnectorContext): string {
  if (connection?.external_id == null) throw problem('not_connected', 'This connection names no account');
  return connection.external_id;
}

const account = read({
  capability: 'posts.read',
  args: z.strictObject({
    /** `name`, or `name@social.example` for another server's. The connected one when it is left out. */
    account: z
      .string()
      .trim()
      .transform((given) => given.replace(/^@/, ''))
      .pipe(z.string().regex(/^[\w.-]+(?:@[\w.-]+)?$/, 'This is no handle of Mastodon'))
      .optional(),
  }),
  async run(context, args) {
    const { body } = await context.http.send({
      url: at(
        context,
        args.account === undefined ? '/api/v1/accounts/verify_credentials' : '/api/v1/accounts/lookup',
      ),
      query: { acct: args.account },
      answer: z.object({
        id: z.string().min(1),
        acct: z.string().min(1),
        display_name: z.string(),
        note: z.string(),
        url: z.string(),
        created_at: moment,
        followers_count: z.number(),
        following_count: z.number(),
        statuses_count: z.number(),
        last_status_at: z.string().nullish(),
        locked: z.boolean().optional(),
        bot: z.boolean().optional(),
        limited: z.boolean().optional(),
        suspended: z.boolean().optional(),
        moved: z.object({ url: z.string() }).nullish(),
      }),
    });
    return {
      ref: body.id,
      handle: handleOf(context, body.acct),
      name: body.display_name || null,
      description: textOf(body.note),
      url: body.url,
      created_at: new Date(body.created_at).toISOString(),
      followers: body.followers_count,
      following: body.following_count,
      posts: body.statuses_count,
      last_posted_on: body.last_status_at?.slice(0, 10) ?? null,
      is_bot: body.bot === true,
      /** People ask before they follow it. */
      is_locked: body.locked === true,
      /** What the server's moderators did to it. */
      is_limited: body.limited === true,
      is_suspended: body.suspended === true,
      moved_to: body.moved?.url ?? null,
    };
  },
});

const account_posts = read({
  capability: 'posts.read',
  args: z.strictObject({
    /** The `ref` of an account. The connected one when it is left out. */
    account_ref: id.optional(),
    since: moment.optional(),
    cursor: id.optional(),
  }),
  run: (context, { account_ref, since, cursor }) =>
    statusesOf(context, {
      path: `/api/v1/accounts/${account_ref ?? ownId(context)}/statuses`,
      // Its own posts and replies, and nothing that it passed on.
      query: { exclude_reblogs: true },
      from: cursor,
      since,
    }),
});

// -------------------------------------------------------------------------------------------- notifications

const noticeSchema = z.object({
  id: z.string().min(1),
  type: z.string(),
  created_at: moment,
  status: statusSchema.nullish(),
  moderation_warning: z
    .object({
      action: z.string(),
      text: z.string(),
      status_ids: z.array(z.string()).nullish(),
    })
    .nullish(),
});
type Notice = z.infer<typeof noticeSchema>;

const noticeArgs = z.strictObject({
  since: moment.optional(),
  /** The newest notice that is known already, by its `notice_ref`. */
  newer_than: id.optional(),
  cursor: id.optional(),
});

/** It does not mark them as read: that is the person's. */
async function noticesOf(context: ConnectorContext, type: string, args: z.infer<typeof noticeArgs>) {
  const { items, next } = await readPages<Notice, string>({
    from: args.cursor ?? null,
    most_pages: mostPages,
    async page(max_id) {
      const { headers, body } = await context.http.send({
        url: at(context, '/api/v1/notifications'),
        query: {
          'types[]': type,
          // Those that the person's own filter sets aside too: somebody asked them something.
          include_filtered: true,
          since_id: args.newer_than,
          limit: 80,
          max_id,
        },
        answer: z.array(noticeSchema),
      });
      return { items: body, next: nextOf(headers) };
    },
    enough: (notices) => notices.some(({ created_at }) => !isSince(created_at, args.since)),
  });
  // A server that does not know the type may answer with all of them.
  const notices = items.filter((one) => one.type === type && isSince(one.created_at, args.since));
  return { notices, next_cursor: next };
}

const mentions = read({
  capability: 'mentions.read',
  args: noticeArgs,
  async run(context, args) {
    const { notices, next_cursor } = await noticesOf(context, 'mention', args);
    return {
      mentions: notices.flatMap(({ id: notice_ref, created_at, status }) =>
        status == null || !isPublic(status)
          ? []
          : [
              {
                notice_ref,
                // Mastodon has one word for both.
                kind: status.in_reply_to_id === null ? ('mention' as const) : ('reply' as const),
                seen_at: new Date(created_at).toISOString(),
                post: toPost(context, status),
              },
            ],
      ),
      next_cursor,
    };
  },
});

const warnings = read({
  capability: 'mentions.read',
  args: noticeArgs,
  /** From version 4.3 of the server on. An older one sends them by email alone, and this list is empty. */
  async run(context, args) {
    const { notices, next_cursor } = await noticesOf(context, 'moderation_warning', args);
    return {
      warnings: notices.flatMap(({ id: notice_ref, created_at, moderation_warning: warning }) =>
        warning == null
          ? []
          : [
              {
                notice_ref,
                warned_at: new Date(created_at).toISOString(),
                /** `none`, `disable`, `mark_statuses_as_sensitive`, `delete_statuses`, `sensitive`, `silence`, `suspend`. */
                action: warning.action,
                text: warning.text,
                /** The posts that it is about. */
                post_refs: warning.status_ids ?? [],
              },
            ],
      ),
      next_cursor,
    };
  },
});

// --------------------------------------------------------------------------------------------------- server

const server = read({
  capability: 'posts.read',
  args: z.strictObject({}),
  async run(context) {
    const { body } = await context.http.send({
      url: at(context, '/api/v2/instance'),
      answer: z.object({
        domain: z.string().min(1),
        title: z.string(),
        version: z.string(),
        languages: z.array(z.string()),
        configuration: z.object({
          statuses: z.object({ max_characters: z.number(), characters_reserved_per_url: z.number() }),
        }),
        rules: z.array(z.object({ id: z.string(), text: z.string(), hint: z.string().optional() })),
      }),
    });
    const { max_characters, characters_reserved_per_url } = body.configuration.statuses;
    return {
      domain: body.domain,
      title: body.title,
      version: body.version,
      languages: body.languages,
      /** What a post may have. A link counts as `characters_per_link`, however long it is. */
      max_characters,
      characters_per_link: characters_reserved_per_url,
      rules: body.rules.map(({ id: ref, text, hint = '' }) => ({ ref, text, hint })),
    };
  },
});

export const reads = {
  hashtag_posts,
  search_posts,
  post,
  thread,
  account,
  account_posts,
  mentions,
  warnings,
  server,
};

/** The cheapest question of each kind, for the check. */
export const probes: Readonly<Record<string, (context: ConnectorContext) => Promise<unknown>>> = {
  'posts.search': (context) =>
    context.http.send({
      url: at(context, '/api/v2/search'),
      query: { q: 'hello', type: 'statuses', limit: 1 },
      answer: z.object({ statuses: z.array(z.unknown()) }),
    }),
  'mentions.read': (context) =>
    context.http.send({
      url: at(context, '/api/v1/notifications'),
      query: { 'types[]': 'mention', limit: 1 },
      answer: z.array(z.unknown()),
    }),
};
