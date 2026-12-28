/** Issues, pull requests and discussions, in the form that the adapter answers. Chapter 12 section 4.2. */
import { z } from 'zod';
import type { Asks } from './reading.ts';

const writer = {
  author: z.string().nullable(),
  author_is_bot: z.boolean(),
  is_outside: z.boolean(),
};

export const threadShape = z.object({
  kind: z.enum(['issue', 'pull_request', 'discussion']),
  number: z.int(),
  url: z.string(),
  title: z.string(),
  body: z.string(),
  state: z.enum(['open', 'closed', 'merged']),
  is_answered: z.boolean().nullable(),
  is_mergeable: z.boolean().nullable().optional(),
  comments: z.number(),
  created_at: z.string(),
  closed_at: z.string().nullable(),
  merged_at: z.string().nullable(),
  association: z.string(),
  ...writer,
});
export type Thread = z.infer<typeof threadShape>;

export const threadsShape = z.object({ threads: z.array(threadShape), next_cursor: z.string().nullable() });

const commentShape = z.object({
  /** An ordinary comment, a review as a whole, or a remark at a line of the code. */
  kind: z.enum(['comment', 'review', 'line']),
  url: z.string(),
  body: z.string(),
  decision: z.string().nullable(),
  created_at: z.string(),
  ...writer,
});
export type Comment = z.infer<typeof commentShape>;

/** One thread with what was said on it, the oldest first. Null: GitHub does not show it. */
export const wholeShape = z.object({ thread: threadShape, comments: z.array(commentShape) }).nullable();

/** What the people of the repository wrote themselves: no bot, and nobody from outside. */
export const byItsPeople = (comments: readonly Comment[]): Comment[] =>
  comments.filter(({ is_outside, author_is_bot }) => !is_outside && !author_is_bot);

/** `owner/name` and the number, from the address of a pull request. Null: it is another address. */
export function pullRequestAt(url: string): { readonly repository: string; readonly number: number } | null {
  const [, repository, number] = /github\.com\/([^/]+\/[^/]+)\/pull\/(\d+)/i.exec(url) ?? [];
  return repository === undefined ? null : { repository, number: Number(number) };
}

export type LookAt = (thread: Pick<Thread, 'kind' | 'number'>) => Promise<z.infer<typeof wholeShape>>;

/** Reads a thread with all that was said on it, once in a run however many of its parts ask for it. */
export function wholeThreads({ ask, repository }: Asks & { readonly repository: string }): LookAt {
  const read = new Map<string, ReturnType<LookAt>>();
  return ({ kind, number }) => {
    const method = kind === 'discussion' ? 'discussion' : 'issue';
    const key = `${method} ${number}`;
    const known = read.get(key) ?? ask(method, { repository, number }, wholeShape);
    read.set(key, known);
    return known;
  };
}

const isSaid = ({ body }: Pick<Comment, 'body'>): boolean => body.trim() !== '';
/** GitHub gives a remark at a line the moment of its review, or a little more. */
const togetherMs = 60_000;

/** The remarks at the lines of the code that were sent with a review: those of its author since their review before. */
function linesOf(review: Comment, said: readonly Comment[]): Comment[] {
  const at = Date.parse(review.created_at);
  const before = said
    .filter(({ kind, author, url }) => kind === 'review' && author === review.author && url !== review.url)
    .map(({ created_at }) => Date.parse(created_at))
    .filter((moment) => moment <= at)
    .reduce((latest, moment) => Math.max(latest, moment), Number.NEGATIVE_INFINITY);
  return said.filter(({ kind, author, created_at }) => {
    const moment = Date.parse(created_at);
    return kind === 'line' && author === review.author && moment > before && moment <= at + togetherMs;
  });
}

export interface Words {
  readonly text: string;
  readonly author: string | null;
  readonly url: string;
}

/**
 * The newest words among `news`. A review is one thing with its remarks at the lines, and GitHub gives it an empty body
 * where all was said there. Null: an approval without a word, or nothing. `said`: all that they wrote, the oldest first.
 */
export function newestWords(news: readonly Comment[], said: readonly Comment[]): Words | null {
  for (const one of news.toReversed()) {
    const review =
      one.kind === 'review'
        ? one
        : said.find((other) => other.kind === 'review' && linesOf(other, said).includes(one));
    const parts = review === undefined ? [one] : [review, ...linesOf(review, said)];
    const text = parts
      .filter(isSaid)
      .map(({ body }) => body.trim())
      .join('\n\n');
    if (text !== '') return { text, author: one.author, url: (review ?? one).url };
  }
  return null;
}
