/** The records of GitHub that more than one operation answers, and how each is made of what GitHub says. */
import { z } from 'zod';
import { userSchema, writer } from './client.ts';

const label = z.union([z.string(), z.object({ name: z.string().nullish() })]);
export const labelNames = (labels: readonly z.infer<typeof label>[]): string[] =>
  labels.flatMap((one) => (typeof one === 'string' ? [one] : (one.name ?? [])));

/** An issue, or a pull request as the list of issues has it. */
export const issueSchema = z.object({
  number: z.int(),
  html_url: z.string(),
  repository_url: z.string(),
  title: z.string(),
  body: z.string().nullish(),
  state: z.enum(['open', 'closed']),
  state_reason: z.string().nullish(),
  locked: z.boolean().optional(),
  draft: z.boolean().optional(),
  user: userSchema,
  author_association: z.string(),
  labels: z.array(label),
  comments: z.int(),
  created_at: z.string(),
  updated_at: z.string(),
  closed_at: z.string().nullish(),
  pull_request: z.object({ merged_at: z.string().nullish() }).optional(),
});

/** An issue, a pull request or a discussion, in one form for everything that reads or listens. */
export interface Thread extends ReturnType<typeof writer> {
  readonly kind: 'issue' | 'pull_request' | 'discussion';
  readonly repository: string;
  readonly number: number;
  readonly url: string;
  readonly title: string;
  readonly body: string;
  readonly state: 'open' | 'closed' | 'merged';
  readonly state_reason: string | null;
  readonly is_locked: boolean;
  readonly is_draft: boolean;
  /** Of a discussion in a category for questions. Null elsewhere. */
  readonly is_answered: boolean | null;
  readonly category: string | null;
  readonly labels: string[];
  readonly comments: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly closed_at: string | null;
  readonly merged_at: string | null;
}

export function threadOf(issue: z.infer<typeof issueSchema>): Thread {
  const merged_at = issue.pull_request?.merged_at ?? null;
  return {
    kind: issue.pull_request === undefined ? 'issue' : 'pull_request',
    repository: issue.repository_url.split('/').slice(-2).join('/'),
    number: issue.number,
    url: issue.html_url,
    title: issue.title,
    body: issue.body ?? '',
    state: merged_at === null ? issue.state : 'merged',
    state_reason: issue.state_reason ?? null,
    is_locked: issue.locked ?? false,
    is_draft: issue.draft ?? false,
    is_answered: null,
    category: null,
    labels: labelNames(issue.labels),
    comments: issue.comments,
    created_at: issue.created_at,
    updated_at: issue.updated_at,
    closed_at: issue.closed_at ?? null,
    merged_at,
    ...writer(issue.user, issue.author_association),
  };
}

// ----------------------------------------------------------------------------------------------- discussions

const actorSchema = z
  .object({ __typename: z.string(), login: z.string() })
  .nullable()
  .transform((actor) => {
    if (actor === null) return null;
    const { login, __typename: type } = actor;
    // GraphQL leaves out what REST writes behind the name of an App.
    return { login: type === 'Bot' && !login.endsWith('[bot]') ? `${login}[bot]` : login, type };
  });

export const discussionSchema = z.object({
  number: z.int(),
  url: z.string(),
  title: z.string(),
  body: z.string(),
  closed: z.boolean(),
  stateReason: z.string().nullable(),
  locked: z.boolean(),
  isAnswered: z.boolean().nullable(),
  authorAssociation: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  closedAt: z.string().nullable(),
  author: actorSchema,
  category: z.object({ name: z.string() }),
  labels: z.object({ nodes: z.array(z.object({ name: z.string() })) }).nullable(),
  comments: z.object({ totalCount: z.int() }),
  repository: z.object({ nameWithOwner: z.string() }),
});

export const discussionOf = (found: z.infer<typeof discussionSchema>): Thread => ({
  kind: 'discussion',
  repository: found.repository.nameWithOwner,
  number: found.number,
  url: found.url,
  title: found.title,
  body: found.body,
  state: found.closed ? 'closed' : 'open',
  state_reason: found.stateReason?.toLowerCase() ?? null,
  is_locked: found.locked,
  is_draft: false,
  is_answered: found.isAnswered,
  category: found.category.name,
  labels: labelNames(found.labels?.nodes ?? []),
  comments: found.comments.totalCount,
  created_at: found.createdAt,
  updated_at: found.updatedAt,
  closed_at: found.closedAt,
  merged_at: null,
  ...writer(found.author, found.authorAssociation),
});

export const pageInfo = z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() });
export const cursorAfter = ({ hasNextPage, endCursor }: z.infer<typeof pageInfo>): string | null =>
  hasNextPage ? endCursor : null;
/** Where the next read of a list of discussions goes on: what an earlier one answered as `next`. */
export const nextCursor = z.string().min(1).max(500).nullable().default(null);

// --------------------------------------------------------------------------------------------- pull requests

export const pullSchema = z.object({
  number: z.int(),
  url: z.string(),
  title: z.string(),
  body: z.string(),
  state: z.enum(['OPEN', 'CLOSED', 'MERGED']),
  isDraft: z.boolean(),
  locked: z.boolean(),
  author: actorSchema,
  authorAssociation: z.string(),
  labels: z.object({ nodes: z.array(z.object({ name: z.string() })) }).nullable(),
  headRefName: z.string(),
  headRefOid: z.string(),
  baseRefName: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  closedAt: z.string().nullable(),
  mergedAt: z.string().nullable(),
});
export const pullOf = (found: z.infer<typeof pullSchema>) => ({
  number: found.number,
  url: found.url,
  title: found.title,
  body: found.body,
  /** The words of `placements.pr_state`. */
  state: found.state.toLowerCase() as 'open' | 'closed' | 'merged',
  is_draft: found.isDraft,
  is_locked: found.locked,
  branch: found.headRefName,
  head_sha: found.headRefOid,
  base: found.baseRefName,
  labels: labelNames(found.labels?.nodes ?? []),
  created_at: found.createdAt,
  updated_at: found.updatedAt,
  closed_at: found.closedAt,
  merged_at: found.mergedAt,
  ...writer(found.author, found.authorAssociation),
});

// -------------------------------------------------------------------------------------------------- comments

export interface Comment extends ReturnType<typeof writer> {
  /** The words of a review as a whole, a remark at a line of the code, or an ordinary comment. */
  readonly kind: 'comment' | 'review' | 'line';
  readonly id: string;
  readonly url: string;
  readonly body: string;
  /** What a review decided, such as `approved` or `changes_requested`. */
  readonly decision: string | null;
  /** The comment that this one answers, where GitHub keeps that. */
  readonly reply_to: string | null;
  /** True when a moderator hid it. Null where GitHub does not say, as of a review or a line of the code. */
  readonly is_hidden: boolean | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export const commentSchema = z.object({
  id: z.int(),
  html_url: z.string(),
  body: z.string().nullish(),
  user: userSchema,
  author_association: z.string(),
  created_at: z.string(),
  updated_at: z.string(),
  /** Of a comment at a line of the code. */
  in_reply_to_id: z.int().nullish(),
  /** Of an ordinary comment: why it was hidden, or null. */
  minimized: z.object({ reason: z.string().nullish() }).nullish(),
});
export const commentOf = (
  found: z.infer<typeof commentSchema>,
  kind: 'comment' | 'line' = 'comment',
): Comment => ({
  kind,
  id: String(found.id),
  url: found.html_url,
  body: found.body ?? '',
  decision: null,
  reply_to: found.in_reply_to_id == null ? null : String(found.in_reply_to_id),
  is_hidden: kind === 'line' || found.minimized === undefined ? null : found.minimized !== null,
  created_at: found.created_at,
  updated_at: found.updated_at,
  ...writer(found.user, found.author_association),
});

export const reviewSchema = z.object({
  id: z.int(),
  html_url: z.string(),
  body: z.string().nullish(),
  state: z.string(),
  user: userSchema,
  author_association: z.string(),
  /** Left out while its author has not sent it. */
  submitted_at: z.string().nullish(),
});
export const reviewOf = (found: z.infer<typeof reviewSchema>): Comment | null =>
  found.submitted_at == null
    ? null
    : {
        kind: 'review',
        id: String(found.id),
        url: found.html_url,
        body: found.body ?? '',
        decision: found.state.toLowerCase(),
        reply_to: null,
        is_hidden: null,
        created_at: found.submitted_at,
        updated_at: found.submitted_at,
        ...writer(found.user, found.author_association),
      };

const answerSchema = z.object({
  id: z.string(),
  url: z.string(),
  body: z.string(),
  authorAssociation: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().nullable(),
  isMinimized: z.boolean(),
  author: actorSchema,
});
export const repliesSchema = z.object({ nodes: z.array(answerSchema), pageInfo });
export const discussionCommentSchema = answerSchema.extend({ replies: repliesSchema });

const answerOf = (found: z.infer<typeof answerSchema>, reply_to: string | null): Comment => ({
  kind: 'comment',
  id: found.id,
  url: found.url,
  body: found.body,
  decision: null,
  reply_to,
  is_hidden: found.isMinimized,
  created_at: found.createdAt,
  updated_at: found.updatedAt,
  ...writer(found.author, found.authorAssociation),
});
/** Comments of a discussion, or the replies below one. What was deleted is gone, though GitHub keeps its place. */
export const answersOf = (
  found: readonly z.infer<typeof answerSchema>[],
  reply_to: string | null,
): Comment[] => found.filter(({ deletedAt }) => deletedAt === null).map((one) => answerOf(one, reply_to));
