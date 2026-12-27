/** Issues, pull requests and discussions, in the form that the adapter answers. Chapter 12 section 4.2. */
import { z } from 'zod';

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
  comments: z.number(),
  created_at: z.string(),
  closed_at: z.string().nullable(),
  merged_at: z.string().nullable(),
  association: z.string(),
  ...writer,
});
export type Thread = z.infer<typeof threadShape>;

export const threadsShape = z.object({ threads: z.array(threadShape), next: z.string().nullable() });

const commentShape = z.object({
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
