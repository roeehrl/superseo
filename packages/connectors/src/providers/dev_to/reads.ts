/**
 * What is read from dev.to: articles by tag and by search for the Listener, one article or comment as a
 * stranger sees it, the comments under it, and the author's own account and articles. Chapter 13 sections
 * 4.1 and 4.3.
 *
 * dev.to has no list of the comments that a person wrote, so an account's activity is its articles.
 */
import { z } from 'zod';
import { read } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { api, readMe } from './client.ts';
import {
  type Article,
  articleId,
  articleSchema,
  type Comment,
  commentSchema,
  flatten,
  named,
  postRef,
  readArticle,
  readComment,
  toArticle,
  toComment,
} from './posts.ts';

const moment = z.iso.datetime({ offset: true });
/** The number of a page, as an earlier read gave it. */
const cursor = z
  .string()
  .regex(/^[1-9]\d{0,6}$/)
  .optional();
const day = 24 * 3_600_000;
/** dev.to looks back two years at most. */
const longestReach = 730;
/** The clocks of the two may differ. */
const slack = 3_600_000;

const search_posts = read({
  capability: 'posts.search',
  args: z
    .strictObject({
      /** Words that are looked for in the title, the tags and the text. */
      query: z.string().trim().min(1).max(500).optional(),
      /** Without the #. */
      tag: z
        .string()
        .regex(/^[\p{L}\p{N}]+$/u)
        .optional(),
      /** With it the best-liked of that time come first, and without it those that are talked about now. */
      since: moment.optional(),
      most: z.int().min(1).max(1000).default(100),
      cursor,
    })
    .refine(({ query, tag }) => (query === undefined) !== (tag === undefined), {
      error: 'Give either words or a tag',
      path: ['query'],
    }),
  async run(context, { query, tag, since, most, cursor: from = '1' }) {
    const page = Number(from);
    const past = since === undefined ? null : context.clock.now().getTime() - Date.parse(since);
    const top = past === null ? null : Math.min(longestReach, Math.max(1, Math.ceil(past / day)));
    const { body } = await context.http.send({
      url: query === undefined ? `${api}/articles` : `${api}/articles/search`,
      query: { q: query, tag, top, page, per_page: most },
      answer: z.array(articleSchema),
    });
    const posts = body.map(toArticle);
    const last = body.at(-1);
    // For a tag whose articles are approved one by one, dev.to leaves `top` out and gives them all, the
    // newest first. Then an article from before that time says that only older ones follow.
    const isPast =
      last !== undefined &&
      since !== undefined &&
      top !== null &&
      Date.parse(last.published_at ?? last.published_timestamp) <
        Math.min(Date.parse(since), context.clock.now().getTime() - top * day) - slack;
    return {
      // dev.to counts back in whole days.
      posts:
        since === undefined ? posts : posts.filter((one) => Date.parse(one.posted_at) >= Date.parse(since)),
      next_cursor: body.length < most || isPast ? null : String(page + 1),
    };
  },
});

const post = read({
  capability: 'posts.read',
  args: z.strictObject({ ref: postRef }),
  /** The API shows what everyone sees, and nothing more to the author. So what is found is seen by others. */
  async run(
    context,
    { ref },
  ): Promise<{ found: boolean; seen_by_others: boolean; post: Article | Comment | null }> {
    const at = named(ref);
    let found: Article | Comment | null;
    try {
      found =
        at.kind === 'comment'
          ? toComment(await readComment(context, at.code), { article: null, parent: null })
          : toArticle(await readArticle(context, at));
    } catch (error) {
      if (!isConnectorError(error, 'not_found')) throw error;
      found = null;
    }
    return { found: found !== null, seen_by_others: found !== null, post: found };
  },
});

const thread = read({
  capability: 'posts.read',
  args: z.strictObject({ ref: postRef }),
  /** Everything below the article or the comment. Of a comment, dev.to does not say what it answers. */
  async run(context, { ref }): Promise<{ replies: Comment[] }> {
    const at = named(ref);
    if (at.kind === 'comment') {
      const { id_code, children } = await readComment(context, at.code);
      return { replies: flatten(children, { article: null, parent: `comment:${id_code}` }) };
    }
    const article = await articleId(context, at);
    const { body } = await context.http.send({
      url: `${api}/comments`,
      // Without a page it answers all of them at once.
      query: { a_id: article },
      answer: z.array(commentSchema),
    });
    return { replies: flatten(body, { article, parent: article }) };
  },
});

const account = read({ capability: 'posts.read', args: z.strictObject({}), run: readMe });

/** The texts come along, so a page is kept small. */
const ownPage = 100;
const mostPages = 5;

export const ownArticles = (
  context: Parameters<typeof readMe>[0],
  given: { since?: string | undefined; from?: number },
) =>
  readPages<Article, number>({
    from: given.from ?? 1,
    most_pages: mostPages,
    async page(at) {
      const page = at ?? 1;
      const { body } = await context.http.send({
        url: `${api}/articles/me/published`,
        query: { page, per_page: ownPage },
        answer: z.array(articleSchema),
      });
      return { items: body.map(toArticle), next: body.length < ownPage ? null : page + 1 };
    },
    // They come from the newest to the oldest.
    enough: (found) =>
      given.since !== undefined &&
      found.some(({ posted_at }) => Date.parse(posted_at) < Date.parse(given.since ?? '')),
  });

const account_posts = read({
  capability: 'posts.read',
  args: z.strictObject({ since: moment.optional(), cursor }),
  async run(context, { since, cursor: from = '1' }) {
    const { items, next } = await ownArticles(context, { since, from: Number(from) });
    return {
      posts: items.filter(
        ({ posted_at }) => since === undefined || Date.parse(posted_at) >= Date.parse(since),
      ),
      next_cursor: next === null ? null : String(next),
    };
  },
});

export const reads = { search_posts, post, thread, account, account_posts };
