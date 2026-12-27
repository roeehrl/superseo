/**
 * An article and a comment of dev.to, as every read answers them, and the ways to name one. Chapter 13
 * sections 4 and 5.
 *
 * The reference of an article is its number, and that of a comment is `comment:` with its code. Both can be
 * given by the address that a person copies too.
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { api, site } from './client.ts';
import { linksInHtml, linksInMarkdown, textOf } from './text.ts';

const moment = z.iso.datetime({ offset: true });
const count = z.int().nonnegative();
const iso = (given: string) => new Date(given).toISOString();

const authorSchema = z.object({
  username: z.string().min(1),
  name: z.string(),
  user_id: z.int().optional(),
});
const authorOf = ({ username, name, user_id }: z.infer<typeof authorSchema>) => ({
  ref: user_id === undefined ? username : String(user_id),
  handle: username,
  name: name || null,
  url: `${site}/${username}`,
});

/** One article alone has its tags as text in `tag_list`, and a list of them has the two the other way round. */
const tagsSchema = z.union([z.array(z.string()), z.string()]);

export const articleSchema = z.object({
  id: z.int(),
  title: z.string(),
  description: z.string().nullish(),
  url: z.url(),
  canonical_url: z.string().nullish(),
  published_timestamp: moment,
  /** What dev.to sorts and counts back by. The other one is later for an article from a feed. */
  published_at: moment.nullish(),
  edited_at: moment.nullish(),
  comments_count: count,
  public_reactions_count: count,
  tag_list: tagsSchema,
  tags: tagsSchema.optional(),
  language: z.string().nullish(),
  ai_disclosure_level: z.string().optional(),
  /** The whole text. A list of other people's articles does not have it. */
  body_markdown: z.string().nullish(),
  /** Only for the author. */
  page_views_count: count.nullish(),
  user: authorSchema,
});

export function toArticle(given: z.infer<typeof articleSchema>) {
  const text = given.body_markdown ?? null;
  const tags = [given.tag_list, given.tags].find((list) => Array.isArray(list)) ?? [];
  return {
    kind: 'article' as const,
    ref: String(given.id),
    url: given.url,
    conversation_ref: String(given.id),
    in_reply_to: null,
    author: authorOf(given.user),
    title: given.title,
    /** In Markdown when it is whole, and the first words of it otherwise. */
    text: text ?? given.description ?? '',
    is_whole: text !== null,
    language: given.language ?? null,
    posted_at: iso(given.published_timestamp),
    edited_at: given.edited_at == null ? null : iso(given.edited_at),
    /** Where the article was first, when that is another site. */
    canonical_url:
      given.canonical_url != null && given.canonical_url !== given.url ? given.canonical_url : null,
    links: text === null ? [] : linksInMarkdown(text),
    tags: [...tags],
    replies: given.comments_count,
    likes: given.public_reactions_count,
    views: given.page_views_count ?? null,
    /** `not_disclosed`, `no_ai`, `some_ai` or `fully_autonomous`. Null where the read does not say it. */
    ai_disclosure: given.ai_disclosure_level ?? null,
  };
}
export type Article = ReturnType<typeof toArticle>;

export const commentSchema = z.object({
  id_code: z.string().min(1),
  created_at: moment,
  body_html: z.string(),
  ai_disclosure_level: z.string().optional(),
  /** With nothing in it for a comment that was deleted, or hidden by the author of the article. */
  user: z.union([authorSchema, z.strictObject({})]),
  get children() {
    return z.array(commentSchema);
  },
});
type RawComment = z.infer<typeof commentSchema>;

const refOf = (code: string) => `comment:${code}`;

/** Null for one that is deleted or hidden: what stands there is dev.to's own words. */
export function toComment(given: RawComment, at: { article: string | null; parent: string | null }) {
  const user = authorSchema.safeParse(given.user);
  if (!user.success) return null;
  const author = authorOf(user.data);
  return {
    kind: 'comment' as const,
    ref: refOf(given.id_code),
    url: `${author.url}/comment/${given.id_code}`,
    /** The article. Null for a comment that was asked for alone: dev.to does not say where it stands. */
    conversation_ref: at.article,
    in_reply_to: at.parent,
    author,
    text: textOf(given.body_html),
    posted_at: iso(given.created_at),
    links: linksInHtml(given.body_html),
    ai_disclosure: given.ai_disclosure_level ?? null,
  };
}
export type Comment = NonNullable<ReturnType<typeof toComment>>;

/** All that is said below, also below a comment that is gone, from the oldest to the newest. */
export function flatten(
  given: readonly RawComment[],
  at: { article: string | null; parent: string | null },
): Comment[] {
  const below = (comments: readonly RawComment[], parent: string | null): Comment[] =>
    comments.flatMap((one) => {
      const comment = toComment(one, { ...at, parent });
      return [...(comment === null ? [] : [comment]), ...below(one.children, refOf(one.id_code))];
    });
  return below(given, at.parent).sort((a, b) => a.posted_at.localeCompare(b.posted_at));
}

// ------------------------------------------------------------------------------------------------ addresses

export type Named =
  | { readonly kind: 'article'; readonly id: string }
  | { readonly kind: 'article_at'; readonly path: string }
  | { readonly kind: 'comment'; readonly code: string };

function readRef(given: string): Named | null {
  if (/^\d+$/.test(given)) return { kind: 'article', id: given };
  const [, named] = /^comment:([a-z0-9]+)$/.exec(given) ?? [];
  if (named !== undefined) return { kind: 'comment', code: named };
  const url = URL.canParse(given) ? new URL(given) : null;
  if (url === null || !/^https?:$/.test(url.protocol) || url.host !== 'dev.to') return null;
  const [, below] = /^#comment-([a-z0-9]+)$/.exec(url.hash) ?? [];
  if (below !== undefined) return { kind: 'comment', code: below };
  const [, comment] = /^\/[\w-]+\/comment\/([a-z0-9]+)\/?$/.exec(url.pathname) ?? [];
  if (comment !== undefined) return { kind: 'comment', code: comment };
  const [, path] = /^\/([\w-]+\/[\w-]+)\/?$/.exec(url.pathname) ?? [];
  return path === undefined ? null : { kind: 'article_at', path };
}

/** An article or a comment, by its reference or by its address on the web. */
export const postRef = z
  .string()
  .trim()
  .refine((given) => readRef(given) !== null, {
    error: 'This is no article or comment of dev.to',
  });
export const articleRef = postRef.refine((given) => readRef(given)?.kind !== 'comment', {
  error: 'This is a comment, and no article',
});

export function named(ref: string): Named {
  const found = readRef(ref);
  if (found === null) throw new Error('The reference was not checked');
  return found;
}

/** An article that is public. dev.to says "not found" of a draft, and of one that was taken down. */
export async function readArticle(context: ConnectorContext, at: Exclude<Named, { kind: 'comment' }>) {
  const { body } = await context.http.send({
    url: `${api}/articles/${at.kind === 'article' ? at.id : at.path}`,
    answer: articleSchema,
  });
  return body;
}

export async function readComment(context: ConnectorContext, code: string) {
  const { body } = await context.http.send({ url: `${api}/comments/${code}`, answer: commentSchema });
  return body;
}

export const articleId = async (context: ConnectorContext, at: Exclude<Named, { kind: 'comment' }>) =>
  at.kind === 'article' ? at.id : String((await readArticle(context, at)).id);
