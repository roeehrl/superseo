/**
 * Hacker News: the public search for stories and comments by keyword, and the public item API to follow a
 * discussion, read an account and see whether a post is there. No key. Chapter 13 sections 4.1 and 4.3.
 *
 * Nothing is written by API: a post is the maker's own, by hand (chapter 04 section 4).
 *
 * https://hn.algolia.com/api and https://github.com/HackerNews/API
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, read } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { moment } from '../../core/fields.ts';
import { readPages } from '../../core/pages.ts';
import {
  type Conversation,
  gone,
  isoOfSeconds,
  linksIn,
  oldestFirst,
  plainText,
  type Seen,
  secondsOf,
} from './conversation.ts';

const provider = 'hacker_news';
const search = 'https://hn.algolia.com/api/v1';
const items = 'https://hacker-news.firebaseio.com/v0';
const site = 'https://news.ycombinator.com';
const perPage = 100;
/** In one read. The search gives no more than 1,000 hits to a question, so older ones are asked by time. */
const mostPages = 5;

const itemRef = z
  .string()
  .trim()
  .transform(
    (given) => /^https:\/\/news\.ycombinator\.com\/item\?id=(\d+)(?:&.*)?$/.exec(given)?.[1] ?? given,
  )
  .refine((given) => /^\d{1,12}$/.test(given), 'This is no item of Hacker News');
const username = z.string().regex(/^[\w-]{2,15}$/, 'This is no name on Hacker News');

const itemUrl = (ref: string | number) => `${site}/item?id=${ref}`;
const authorOf = (name: string) => ({ handle: name, name: null, url: `${site}/user?id=${name}` });
const links = (html: string, url: string | null | undefined) => [
  ...new Set([...(url ? [url] : []), ...linksIn(html)]),
];

const hitSchema = z.object({
  objectID: z.string().min(1),
  _tags: z.array(z.string()),
  created_at_i: z.number(),
  author: z.string(),
  title: z.string().nullish(),
  url: z.string().nullish(),
  story_text: z.string().nullish(),
  comment_text: z.string().nullish(),
  story_id: z.number().nullish(),
  story_title: z.string().nullish(),
  parent_id: z.number().nullish(),
  points: z.number().nullish(),
  num_comments: z.number().nullish(),
});

function ofHit(hit: z.infer<typeof hitSchema>): Conversation {
  const isComment = hit._tags.includes('comment');
  const html = (isComment ? hit.comment_text : hit.story_text) ?? '';
  return {
    ref: hit.objectID,
    url: itemUrl(hit.objectID),
    kind: isComment ? 'comment' : 'post',
    conversation_ref: isComment ? (hit.story_id == null ? null : String(hit.story_id)) : hit.objectID,
    in_reply_to: hit.parent_id == null ? null : String(hit.parent_id),
    title: (isComment ? hit.story_title : hit.title) ?? null,
    text: plainText(html),
    author: authorOf(hit.author),
    posted_at: isoOfSeconds(hit.created_at_i),
    replies: hit.num_comments ?? null,
    score: hit.points ?? null,
    tags: hit._tags.filter((tag) => tag === 'ask_hn' || tag === 'show_hn'),
    links: links(html, isComment ? null : hit.url),
  };
}

interface Window {
  readonly query: string;
  readonly tags: string;
  readonly since?: string | undefined;
  readonly until?: string | undefined;
}

/** Newest first. `next_until` asks for what is older, and may give the last post again. */
async function searchByDate(context: ConnectorContext, { query, tags, since, until }: Window) {
  const filters = [
    ...(since === undefined ? [] : [`created_at_i>=${secondsOf(since)}`]),
    ...(until === undefined ? [] : [`created_at_i<=${secondsOf(until)}`]),
  ];
  const { items: hits, next } = await readPages<z.infer<typeof hitSchema>, number>({
    provider: 'hacker_news',
    most_pages: mostPages,
    async page(from) {
      const page = from ?? 0;
      const { body } = await context.http.send({
        url: `${search}/search_by_date`,
        query: {
          query,
          tags,
          numericFilters: filters.length === 0 ? null : filters.join(','),
          hitsPerPage: perPage,
          page,
          // The answer is by date and not by how well it fits, so words that are only alike would fill it.
          typoTolerance: false,
        },
        answer: z.object({ hits: z.array(hitSchema), page: z.number(), nbPages: z.number() }),
      });
      return { items: body.hits, next: page + 1 < body.nbPages ? page + 1 : null };
    },
  });
  const posts = hits.map(ofHit);
  const oldest = hits.at(-1)?.created_at_i;
  return { posts, next_until: next === null || oldest === undefined ? null : isoOfSeconds(oldest) };
}

const itemSchema = z
  .object({
    id: z.number(),
    type: z.enum(['story', 'comment', 'job', 'poll', 'pollopt']),
    by: z.string().optional(),
    time: z.number().optional(),
    title: z.string().optional(),
    text: z.string().optional(),
    url: z.string().optional(),
    parent: z.number().optional(),
    score: z.number().optional(),
    descendants: z.number().optional(),
    dead: z.boolean().optional(),
    deleted: z.boolean().optional(),
  })
  .nullable();

const post = read({
  capability: 'posts.read',
  args: z.strictObject({ ref: itemRef }),
  async run(context, { ref }): Promise<Seen> {
    const { body } = await context.http.send({ url: `${items}/item/${ref}.json`, answer: itemSchema });
    if (body === null || body.deleted === true || body.by === undefined || body.time === undefined)
      return gone;
    const isComment = body.type === 'comment';
    const html = body.text ?? '';
    return {
      found: true,
      // A dead item is shown to people who asked to see such, and to its author.
      seen_by_others: body.dead !== true,
      post: {
        ref,
        url: itemUrl(ref),
        kind: isComment ? 'comment' : 'post',
        conversation_ref: isComment ? null : ref,
        in_reply_to: body.parent === undefined ? null : String(body.parent),
        title: body.title === undefined ? null : plainText(body.title),
        text: plainText(html),
        author: authorOf(body.by),
        posted_at: isoOfSeconds(body.time),
        replies: body.descendants ?? null,
        score: body.score ?? null,
        tags: [],
        links: links(html, body.url),
      },
    };
  },
});

interface Node {
  readonly id: number;
  readonly type: string;
  readonly author: string | null;
  readonly created_at_i: number;
  readonly title?: string | null | undefined;
  readonly text?: string | null | undefined;
  readonly url?: string | null | undefined;
  readonly parent_id?: number | null | undefined;
  readonly story_id?: number | null | undefined;
  readonly points?: number | null | undefined;
  readonly children: readonly Node[];
}

const nodeSchema: z.ZodType<Node> = z.object({
  id: z.number(),
  type: z.string(),
  author: z.string().nullable(),
  created_at_i: z.number(),
  title: z.string().nullish(),
  text: z.string().nullish(),
  url: z.string().nullish(),
  parent_id: z.number().nullish(),
  story_id: z.number().nullish(),
  points: z.number().nullish(),
  get children() {
    return z.array(nodeSchema);
  },
});

/** A node that was deleted has no author. What answered it is still there. */
function ofNode(node: Node, title: string | null): Conversation | null {
  if (node.author === null) return null;
  const html = node.text ?? '';
  const isComment = node.type === 'comment';
  return {
    ref: String(node.id),
    url: itemUrl(node.id),
    kind: isComment ? 'comment' : 'post',
    conversation_ref: String(node.story_id ?? node.id),
    in_reply_to: node.parent_id == null ? null : String(node.parent_id),
    title: node.title ?? title,
    text: plainText(html),
    author: authorOf(node.author),
    posted_at: isoOfSeconds(node.created_at_i),
    replies: node.children.length,
    score: node.points ?? null,
    tags: [],
    links: links(html, node.url),
  };
}

const below = (node: Node, title: string | null): Conversation[] =>
  node.children.flatMap((child) => {
    const own = ofNode(child, title);
    return [...(own === null ? [] : [own]), ...below(child, title)];
  });

const thread = read({
  capability: 'posts.read',
  args: z.strictObject({
    ref: itemRef,
    /** Only the answers from this moment on. */
    since: moment.optional(),
  }),
  async run(context, { ref, since }) {
    const { body } = await context.http.send({ url: `${search}/items/${ref}`, answer: nodeSchema });
    const title = body.title ?? null;
    const from = since === undefined ? 0 : Date.parse(since);
    return {
      post: ofNode(body, title),
      /** Every answer under it, oldest first. */
      replies: below(body, title)
        .filter((reply) => Date.parse(reply.posted_at) >= from)
        .sort(oldestFirst),
    };
  },
});

const account = read({
  capability: 'posts.read',
  args: z.strictObject({ account: username }),
  async run(context, { account: name }) {
    const { body } = await context.http.send({
      url: `${items}/user/${name}.json`,
      answer: z
        .object({ id: z.string(), created: z.number(), karma: z.number(), about: z.string().optional() })
        .nullable(),
    });
    // The item API knows an account only once it has posted or commented in public.
    if (body === null) {
      throw new ConnectorError('not_found', `Hacker News shows nothing of an account named ${name}`, {
        provider,
      });
    }
    return {
      handle: body.id,
      url: authorOf(body.id).url,
      created_at: isoOfSeconds(body.created),
      karma: body.karma,
      description: plainText(body.about ?? ''),
    };
  },
});

export default defineConnector({
  provider,
  hosts: ['hn.algolia.com', 'hacker-news.firebaseio.com'],
  capabilities: ['posts.search', 'posts.read'],
  // The item API states that it has no limit. The search counts 10,000 calls an hour for one address.
  limits: [{ name: 'calls', scope: 'app', amount: 10_000, per_ms: 3_600_000, burst: 100 }],
  credential_place: 'none',
  connect: { kind: 'none' },
  async check(context) {
    await context.http.send({
      url: `${search}/search_by_date`,
      query: { tags: 'story', hitsPerPage: 1 },
      answer: z.object({ hits: z.array(z.unknown()) }),
    });
    await context.http.send({ url: `${items}/maxitem.json`, answer: z.number() });
    return {
      capabilities: { 'posts.search': { state: 'works' }, 'posts.read': { state: 'works' } },
      quota_used: null,
    };
  },
  reads: {
    search_posts: read({
      capability: 'posts.search',
      args: z.strictObject({
        /** Words, or `"a phrase"`. */
        query: z.string().trim().min(1).max(512),
        kind: z.enum(['story', 'comment', 'both']).default('both'),
        since: moment.optional(),
        until: moment.optional(),
      }),
      run: (context, { query, kind, since, until }) =>
        searchByDate(context, { query, tags: kind === 'both' ? '(story,comment)' : kind, since, until }),
    }),
    post,
    thread,
    account,
    /** Its stories and comments, newest first, for its standing and promotional share. */
    account_posts: read({
      capability: 'posts.read',
      args: z.strictObject({ account: username, since: moment.optional(), until: moment.optional() }),
      run: (context, { account: name, since, until }) =>
        searchByDate(context, { query: '', tags: `(story,comment),author_${name}`, since, until }),
    }),
  },
  writes: {},
});
