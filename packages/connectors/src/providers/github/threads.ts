/**
 * What people say on GitHub: issues, pull requests and discussions of the organization's repositories (chapter
 * 12 section 4.2), what is found in other public ones (chapter 13 section 4), and what became of one post.
 */
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { cursor } from '../../core/fields.ts';
import { readPages } from '../../core/pages.ts';
import {
  addressCursor,
  api,
  bearer,
  get,
  graphql,
  issueNumber,
  moment,
  onRepository,
  orNull,
  ownerAndName,
  problem,
  readList,
  repos,
  repositoryName,
  searchLimit,
  signIn,
  web,
} from './client.ts';
import {
  answersOf,
  type Comment,
  commentOf,
  commentSchema,
  cursorAfter,
  discussionCommentSchema,
  discussionOf,
  discussionSchema,
  issueSchema,
  pageInfo,
  pullOf,
  pullSchema,
  repliesSchema,
  reviewOf,
  reviewSchema,
  type Thread,
  threadOf,
} from './fields.ts';
import {
  discussionQuery,
  discussionsQuery,
  mergedQuery,
  pullQuery,
  repliesQuery,
  searchQuery,
} from './queries.ts';

const ofRepository = z.strictObject({ repository: repositoryName });

// ------------------------------------------------------------------------------- of the own repositories

/** Issues and pull requests that changed since a moment, the oldest change first, so that nothing slips by. */
const issues = onRepository(
  'issues.read',
  ofRepository.extend({
    since: moment.optional(),
    state: z.enum(['open', 'closed', 'all']).default('all'),
    labels: z.array(z.string().min(1)).max(20).default([]),
    cursor: addressCursor,
  }),
  async (context, { repository, since, state, labels, cursor }) => {
    const { items, next } = await readList(context, {
      url: `${repos(repository)}/issues`,
      query: {
        state,
        since,
        sort: 'updated',
        direction: 'asc',
        labels: labels.length === 0 ? undefined : labels.join(','),
      },
      answer: z.array(issueSchema),
      items: (found) => found,
      from: cursor,
    });
    return { threads: items.map(threadOf), next_cursor: next };
  },
);

/** The comments on all of them that are new or were changed since a moment. */
const comments = onRepository(
  'issues.read',
  ofRepository.extend({ since: moment.optional(), cursor: addressCursor }),
  async (context, { repository, since, cursor }) => {
    const { items, next } = await readList(context, {
      url: `${repos(repository)}/issues/comments`,
      query: { sort: 'updated', direction: 'asc', since },
      answer: z.array(commentSchema.extend({ issue_url: z.string() })),
      items: (found) => found,
      from: cursor,
    });
    return {
      comments: items.map((found) => ({
        /** Of the issue or the pull request that it stands on. */
        number: Number(found.issue_url.split('/').at(-1)),
        ...commentOf(found),
      })),
      next_cursor: next,
    };
  },
);

const discussionsData = z.object({
  repository: z.object({ discussions: z.object({ nodes: z.array(discussionSchema), pageInfo }) }),
});

/** REST has no discussions. GraphQL has no `since` for them, so they come newest first until one is older. */
const discussions = onRepository(
  'discussions.read',
  ofRepository.extend({ since: moment.optional(), cursor }),
  async (context, { repository, since, cursor }) => {
    const from = since === undefined ? null : Date.parse(since);
    const isOlder = ({ updated_at }: Thread) => from !== null && Date.parse(updated_at) < from;
    const { items, next } = await readPages<Thread, string>({
      provider: 'github',
      from: cursor,
      most_pages: 10,
      enough: (found) => found.some(isOlder),
      async page(after) {
        const data = await graphql(context, {
          query: discussionsQuery,
          variables: { ...ownerAndName(repository), after },
          data: discussionsData,
        });
        const { nodes, pageInfo: at } = data.repository.discussions;
        return { items: nodes.map(discussionOf), next: cursorAfter(at) };
      },
    });
    return { threads: items.filter((thread) => !isOlder(thread)), next_cursor: next };
  },
);

// ------------------------------------------------------------------------------------------- one of them

interface Whole {
  readonly thread: Thread;
  /** The oldest first. */
  readonly comments: Comment[];
  /** False when there are more comments than one read takes. */
  readonly is_whole: boolean;
}

const inOrder = (found: Comment[]): Comment[] =>
  found.sort((one, other) => Date.parse(one.created_at) - Date.parse(other.created_at));
const isFrom = ({ created_at }: Pick<Comment, 'created_at'>, since: string | undefined): boolean =>
  since === undefined || Date.parse(created_at) >= Date.parse(since);

const issueAt = (context: ConnectorContext, repository: string, number: number) =>
  orNull(get(context, `${repos(repository)}/issues/${number}`, issueSchema));

/** A list of comments. With `since`, GitHub leaves out what did not change since then. */
async function commentsAt<Found>(
  context: ConnectorContext,
  url: string,
  answer: z.ZodType<Found>,
  comment: (found: Found) => Comment | null,
  since?: string,
): Promise<{ items: Comment[]; next: string | null }> {
  const { items, next } = await readList(context, {
    url,
    query: { since },
    answer: z.array(answer),
    items: (found) => found.map(comment),
  });
  return { items: items.filter((one) => one !== null), next };
}
const lineOf = (found: z.infer<typeof commentSchema>) => commentOf(found, 'line');

/** Everything that was said on an issue or a pull request, or what was written on it since a moment. */
async function commentsOn(context: ConnectorContext, { kind, repository, number }: Thread, since?: string) {
  const at = repos(repository);
  const parts = [
    await commentsAt(
      context,
      `${at}/issues/${number}/comments`,
      commentSchema,
      (one) => commentOf(one),
      since,
    ),
  ];
  if (kind === 'pull_request') {
    // The reviews have no `since`.
    parts.push(await commentsAt(context, `${at}/pulls/${number}/reviews`, reviewSchema, reviewOf));
    parts.push(await commentsAt(context, `${at}/pulls/${number}/comments`, commentSchema, lineOf, since));
  }
  return {
    comments: inOrder(parts.flatMap(({ items }) => items.filter((one) => isFrom(one, since)))),
    is_whole: parts.every(({ next }) => next === null),
  };
}

async function wholeIssue(
  context: ConnectorContext,
  repository: string,
  number: number,
): Promise<Whole | null> {
  const issue = await issueAt(context, repository, number);
  if (issue === null) return null;
  const thread = threadOf(issue);
  return { thread, ...(await commentsOn(context, thread)) };
}

const discussionData = z.object({
  repository: z.object({
    discussion: discussionSchema.extend({
      thread: z.object({
        nodes: z.array(discussionCommentSchema),
        pageInfo: z.object({ hasPreviousPage: z.boolean(), startCursor: z.string().nullable() }),
      }),
    }),
  }),
});

/** A comment of a discussion with all that was answered below it. */
interface Talk {
  readonly comments: Comment[];
  readonly is_whole: boolean;
}

async function talkOf(
  context: ConnectorContext,
  found: z.infer<typeof discussionCommentSchema>,
): Promise<Talk> {
  const { replies } = found;
  const { items, next } = await readPages<z.infer<typeof repliesSchema>['nodes'][number], string>({
    provider: 'github',
    from: cursorAfter(replies.pageInfo),
    // Without a second page nothing is asked.
    most_pages: replies.pageInfo.hasNextPage ? 10 : 0,
    async page(after) {
      const data = await orNull(
        graphql(context, {
          query: repliesQuery,
          variables: { id: found.id, after },
          data: z.object({ node: z.object({ replies: repliesSchema }) }),
        }),
      );
      // Deleted while it was read. That says nothing about the discussion around it.
      if (data === null) return { items: [], next: null };
      const { nodes, pageInfo: at } = data.node.replies;
      return { items: nodes, next: cursorAfter(at) };
    },
  });
  return {
    comments: [...answersOf([found], null), ...answersOf([...replies.nodes, ...items], found.id)],
    is_whole: next === null,
  };
}

/** From the newest comment back to the oldest, or to the one that is looked for. */
async function talksOf(
  context: ConnectorContext,
  repository: string,
  number: number,
  most_pages: number,
  isIt?: (one: Comment) => boolean,
): Promise<{ thread: Thread; talks: Talk[]; is_whole: boolean } | null> {
  let thread: Thread | null = null;
  const found = await orNull(
    readPages<Talk, string>({
      provider: 'github',
      most_pages,
      ...(isIt === undefined ? {} : { enough: (talks) => talks.some(({ comments }) => comments.some(isIt)) }),
      async page(before) {
        const data = await graphql(context, {
          query: discussionQuery,
          variables: { ...ownerAndName(repository), number, before },
          data: discussionData,
        });
        const { discussion } = data.repository;
        thread ??= discussionOf(discussion);
        const { nodes, pageInfo: at } = discussion.thread;
        const talks: Talk[] = [];
        for (const node of nodes) talks.push(await talkOf(context, node));
        return { items: talks, next: at.hasPreviousPage ? at.startCursor : null };
      },
    }),
  );
  if (found === null || thread === null) return null;
  const { items: talks, next } = found;
  return { thread, talks, is_whole: next === null && talks.every((talk) => talk.is_whole) };
}

/** The newest 500 comments with their replies: where a discussion has more, the oldest are missing. */
async function wholeDiscussion(
  context: ConnectorContext,
  repository: string,
  number: number,
): Promise<Whole | null> {
  const found = await talksOf(context, repository, number, 10);
  if (found === null) return null;
  const { thread, talks, is_whole } = found;
  return { thread, comments: inOrder(talks.flatMap(({ comments }) => comments)), is_whole };
}

const ofOne = ofRepository.extend({ number: issueNumber });
/** An issue or a pull request with everything that was said on it: they share one list of numbers. */
const issue = onRepository('issues.read', ofOne, (context, { repository, number }) =>
  wholeIssue(context, repository, number),
);
const discussion = onRepository('discussions.read', ofOne, (context, { repository, number }) =>
  wholeDiscussion(context, repository, number),
);

// -------------------------------------------------------------------------------------------- pull requests

/** One pull request, also on a public repository of somebody else, such as a list. */
const pullRequest = onRepository('pull_requests.read', ofOne, async (context, { repository, number }) => {
  const found = await orNull(
    graphql(context, {
      query: pullQuery,
      variables: { ...ownerAndName(repository), number },
      data: z.object({
        repository: z.object({
          pullRequest: pullSchema.extend({
            mergeable: z.enum(['MERGEABLE', 'CONFLICTING', 'UNKNOWN']),
            totalCommentsCount: z.int().nullable(),
            comments: z.object({ totalCount: z.int() }),
          }),
        }),
      }),
    }),
  );
  if (found === null) return null;
  const { pullRequest: pull } = found.repository;
  return {
    ...pullOf(pull),
    /** With those at a line of the code. */
    comments: pull.totalCommentsCount ?? pull.comments.totalCount,
    /** Null while GitHub works it out. */
    is_mergeable: pull.mergeable === 'UNKNOWN' ? null : pull.mergeable === 'MERGEABLE',
  };
});

/** The pull requests of one author on a repository: how one that a person opened by hand is found. */
const pullRequestsBy = onRepository(
  'pull_requests.read',
  ofRepository.extend({
    author: z.string().regex(/^[\w-]{1,100}(?:\[bot\])?$/),
    since: moment.optional(),
  }),
  async (context, { repository, author, since }) => {
    const { items, next } = await readList(context, {
      url: `${repos(repository)}/issues`,
      query: { creator: author, state: 'all', since, sort: 'created', direction: 'desc' },
      answer: z.array(issueSchema),
      items: (found) => found,
    });
    return {
      pull_requests: items.map(threadOf).filter(({ kind }) => kind === 'pull_request'),
      is_whole: next === null,
    };
  },
);

const mergedData = z.object({
  repository: z.object({ pullRequests: z.object({ nodes: z.array(pullSchema), pageInfo }) }),
});
/** For the notes of a release: what was merged since the last tag. Chapter 12 section 5.3. */
const merged = onRepository(
  'pull_requests.read',
  ofRepository.extend({ since: moment, until: moment.optional(), base: z.string().min(1).optional() }),
  async (context, { repository, since, until, base }) => {
    const from = Date.parse(since);
    const to = until === undefined ? Number.POSITIVE_INFINITY : Date.parse(until);
    const { items, next } = await readPages<z.infer<typeof pullSchema>, string>({
      provider: 'github',
      most_pages: 10,
      // What was not touched since then was not merged since then either.
      enough: (found) => found.some(({ updatedAt }) => Date.parse(updatedAt) < from),
      async page(after) {
        const data = await graphql(context, {
          query: mergedQuery,
          variables: { ...ownerAndName(repository), base: base ?? null, after },
          data: mergedData,
        });
        const { nodes, pageInfo: at } = data.repository.pullRequests;
        return { items: nodes, next: cursorAfter(at) };
      },
    });
    const when = ({ mergedAt }: { mergedAt: string | null }) =>
      mergedAt === null ? Number.NaN : Date.parse(mergedAt);
    return {
      pull_requests: items
        .filter((one) => when(one) >= from && when(one) <= to)
        .sort((one, other) => when(one) - when(other))
        .map(pullOf),
      is_whole: next === null,
    };
  },
);

// --------------------------------------------------------------------------------------------- the search

const query = z.string().min(1).max(200);
const created_since = moment.optional();
/** Only what everybody can read: what a listener finds may be shown to people without access. */
const asked = (words: string, since: string | undefined, ...more: string[]): string =>
  [words, 'is:public', ...more, ...(since === undefined ? [] : [`created:>=${since}`])].join(' ');

const searchesLeft = z.object({
  resources: z.object({ search: z.object({ remaining: z.number(), reset: z.number() }) }),
});
/**
 * The searches of the minute are used up. It is said without a status, as our own pace says it, because the
 * connection has nothing wrong: traffic, pull requests and replies go on.
 */
const noSearchLeft = (retry_at: Date | null) =>
  problem('rate_limited', 'GitHub takes no more searches in this minute', {
    code: searchLimit,
    ...(retry_at === null ? {} : { retry_at }),
  });

/**
 * The newest first, 100 in each answer and 1,000 in all. GitHub takes 30 searches in a minute, so it is asked
 * before each how many are left, which costs none. A query has the words and the qualifiers of GitHub's own
 * search.
 */
const searchIssues = read({
  args: z.strictObject({
    query,
    kind: z.enum(['issue', 'pull_request']),
    created_since,
    cursor: addressCursor,
  }),
  capability: 'public.read',
  async run(context, { query: words, kind, created_since: since, cursor }) {
    await signIn(context);
    const { search } = (await get(context, '/rate_limit', searchesLeft)).resources;
    const again = new Date(search.reset * 1000);
    if (search.remaining <= 0 && again > context.clock.now()) throw noSearchLeft(again);
    let about = { total: 0, is_whole: true };
    const found = readList(context, {
      url: '/search/issues',
      query: {
        q: asked(words, since, kind === 'issue' ? 'is:issue' : 'is:pull-request'),
        sort: 'created',
        order: 'desc',
      },
      answer: z.object({
        total_count: z.int(),
        incomplete_results: z.boolean(),
        items: z.array(issueSchema),
      }),
      items: ({ total_count, incomplete_results, items }) => {
        about = { total: total_count, is_whole: !incomplete_results };
        return items;
      },
      from: cursor,
      most_pages: 1,
    });
    try {
      const { items, next } = await found;
      return { ...about, threads: items.map(threadOf), next_cursor: next };
    } catch (error) {
      // Another search came between the question and this one.
      if (isConnectorError(error, 'rate_limited') && error.code === searchLimit) {
        throw noSearchLeft(error.retry_at);
      }
      throw error;
    }
  },
});

const searchDiscussions = read({
  args: z.strictObject({ query, created_since, cursor }),
  capability: 'public.read',
  async run(context, { query: words, created_since: since, cursor }) {
    await signIn(context);
    const { search } = await graphql(context, {
      query: searchQuery,
      variables: { query: asked(words, since, 'sort:created-desc'), after: cursor },
      data: z.object({
        search: z.object({ discussionCount: z.int(), nodes: z.array(discussionSchema), pageInfo }),
      }),
    });
    return {
      total: search.discussionCount,
      threads: search.nodes.map(discussionOf),
      next_cursor: cursorAfter(search.pageInfo),
    };
  },
});

// ------------------------------------------------------------------------------ one post, and one account

const postAddress = new RegExp(
  `^${web}/([\\w-]+/[\\w.-]+)/(issues|pull|discussions)/(\\d+)/?(?:\\?[^#]*)?` +
    '(?:#(?:(issuecomment|discussioncomment|pullrequestreview)-|discussion_r)(\\d+))?$',
);

/** What GitHub knows of a post. It says `gone` only when GitHub has no such post any more. */
type Found = 'there' | 'hidden' | 'gone' | 'unknown';
interface PostNow {
  /** `hidden`: a moderator folded it away. `unknown`: it was not found, and not all could be looked through. */
  readonly state: Found;
  /** Null when it is gone or unknown. */
  readonly post: Pick<Comment, 'url' | 'author' | 'body' | 'created_at' | 'updated_at'> | null;
  readonly thread: Thread | null;
  readonly replies: Comment[];
  /** False when there are more replies than these. */
  readonly is_whole: boolean;
}
const goneFrom = (thread: Thread | null): PostNow => ({
  state: 'gone',
  post: null,
  thread,
  replies: [],
  is_whole: true,
});
const thereIs = (
  one: NonNullable<PostNow['post']> & { readonly is_hidden?: boolean | null },
  more: Pick<PostNow, 'thread' | 'replies' | 'is_whole'>,
): PostNow => ({
  state: one.is_hidden === true ? 'hidden' : 'there',
  post: {
    url: one.url,
    author: one.author,
    body: one.body,
    created_at: one.created_at,
    updated_at: one.updated_at,
  },
  ...more,
});
/** The later of two moments. */
const laterOf = (one: string, other: string | undefined): string =>
  other !== undefined && Date.parse(other) > Date.parse(one) ? other : one;

/** The post itself is asked for by its number, however long the thread is. */
async function commentWith(
  context: ConnectorContext,
  { repository, number }: Thread,
  kind: string | undefined,
  id: string,
): Promise<Comment | null> {
  const at = repos(repository);
  if (kind === 'pullrequestreview') {
    const review = await orNull(get(context, `${at}/pulls/${number}/reviews/${id}`, reviewSchema));
    return review === null ? null : reviewOf(review);
  }
  const isOn = (address: string) => address.endsWith(`/${number}`);
  if (kind === 'issuecomment') {
    const answer = commentSchema.extend({ issue_url: z.string() });
    const comment = await orNull(get(context, `${at}/issues/comments/${id}`, answer));
    return comment === null || !isOn(comment.issue_url) ? null : commentOf(comment);
  }
  const answer = commentSchema.extend({ pull_request_url: z.string() });
  const comment = await orNull(get(context, `${at}/pulls/comments/${id}`, answer));
  return comment === null || !isOn(comment.pull_request_url) ? null : lineOf(comment);
}

async function postOnIssue(
  context: ConnectorContext,
  repository: string,
  number: number,
  comment: { readonly kind: string | undefined; readonly id: string } | null,
  since: string | undefined,
): Promise<PostNow> {
  let issue: z.infer<typeof issueSchema> | null;
  try {
    issue = await issueAt(context, repository, number);
  } catch (error) {
    // One on a repository that has issues no longer.
    if (!isConnectorError(error, 'invalid') || error.status !== 410) throw error;
    issue = null;
  }
  if (issue === null) return goneFrom(null);
  const thread = threadOf(issue);
  if (comment === null) {
    const { comments: replies, is_whole } = await commentsOn(context, thread, since);
    return thereIs(thread, { thread, replies, is_whole });
  }
  const own = await commentWith(context, thread, comment.kind, comment.id);
  if (own === null) return goneFrom(thread);
  const from = laterOf(own.created_at, since);
  // Beside a line of code GitHub keeps who answers whom.
  if (own.kind === 'line') {
    const url = `${repos(thread.repository)}/pulls/${number}/comments`;
    const { items, next } = await commentsAt(context, url, commentSchema, lineOf, from);
    const top = own.reply_to ?? own.id;
    const replies = items.filter((one) => one.id !== own.id && one.reply_to === top && isFrom(one, from));
    return thereIs(own, { thread, replies: inOrder(replies), is_whole: next === null });
  }
  const { comments: later, is_whole } = await commentsOn(context, thread, from);
  const replies = later.filter((one) => one.kind !== own.kind || one.id !== own.id);
  return thereIs(own, { thread, replies, is_whole });
}

/** GraphQL finds a comment by an id that its address does not have, so it is looked for from the end. */
async function postInDiscussion(
  context: ConnectorContext,
  repository: string,
  number: number,
  comment: string | null,
  since: string | undefined,
): Promise<PostNow> {
  const isIt = ({ url }: Comment) => url.endsWith(`#discussioncomment-${comment}`);
  const found =
    comment === null
      ? await talksOf(context, repository, number, 10)
      : await talksOf(context, repository, number, 40, isIt);
  if (found === null) return goneFrom(null);
  const { thread, talks, is_whole } = found;
  if (comment === null) {
    const replies = talks.flatMap(({ comments }) => comments.filter((one) => isFrom(one, since)));
    return thereIs(thread, { thread, replies: inOrder(replies), is_whole });
  }
  for (const talk of talks) {
    const own = talk.comments.find(isIt);
    if (own === undefined) continue;
    const from = laterOf(own.created_at, since);
    const top = own.reply_to ?? own.id;
    const replies = talk.comments.filter((one) => one !== own && one.reply_to === top && isFrom(one, from));
    return thereIs(own, { thread, replies: inOrder(replies), is_whole: talk.is_whole });
  }
  return is_whole ? goneFrom(thread) : { ...goneFrom(thread), state: 'unknown', is_whole };
}

/**
 * What became of something that was posted, for `placement.check_live` and `placement.read_replies`: whether
 * it is still there, its text as it is now, and what was answered after it, or after `since` where that is
 * later.
 */
const post = read({
  args: z.strictObject({
    url: z.string().regex(postAddress, 'The address of an issue, a pull request, a discussion or a comment'),
    since: moment.optional(),
  }),
  target: ({ url }) => postAddress.exec(url)?.[1] ?? null,
  capability: 'public.read',
  async run(context, { url, since }): Promise<PostNow> {
    await signIn(context);
    const [, repository = '', place, number, kind, id] = postAddress.exec(url) ?? [];
    return place === 'discussions'
      ? postInDiscussion(context, repository, Number(number), id ?? null, since)
      : postOnIssue(context, repository, Number(number), id === undefined ? null : { kind, id }, since);
  },
});

const eventSchema = z.object({
  id: z.string(),
  type: z.string(),
  repo: z.object({ name: z.string() }),
  payload: z.record(z.string(), z.unknown()),
  created_at: z.string(),
});
/** What an event is about, or what was written with it. GitHub's forms differ, and leave out much. */
const partSchema = z
  .object({
    number: z.int(),
    html_url: z.string(),
    title: z.string(),
    name: z.string(),
    body: z.string(),
  })
  .partial()
  .catch({});
const partIn = (payload: Readonly<Record<string, unknown>>, name: string) => {
  const { [name]: found } = payload;
  if (typeof found !== 'object' || found === null) return null;
  // A field that is null is one that is not there.
  return partSchema.parse(Object.fromEntries(Object.entries(found).filter(([, value]) => value !== null)));
};
/** The actions by which an account writes a post, and does not only close, label or assign it. */
const writing = new Set(['opened', 'created', 'published']);
/** What an account took back, or a review that somebody set aside, is nothing that it wrote. */
const unwriting = new Set(['deleted', 'dismissed']);

interface Activity {
  readonly id: string;
  readonly kind: string;
  readonly action: string | null;
  readonly repository: string;
  /** Of the issue, the pull request or the discussion. */
  readonly number: number | null;
  readonly url: string | null;
  /** Of what it is about. Text from outside. */
  readonly title: string | null;
  /** Whether the account wrote something with it: a post, a comment, a review with words, the notes of a release. */
  readonly is_written: boolean;
  /** What it wrote, as text from outside. Null where it wrote nothing, or GitHub does not give it. */
  readonly text: string | null;
  readonly created_at: string;
}
function activityOf({ id, type, repo, payload, created_at }: z.infer<typeof eventSchema>): Activity {
  const action = typeof payload.action === 'string' ? payload.action : null;
  const said = partIn(payload, 'comment') ?? partIn(payload, 'review');
  const [pull, ...others] = ['pull_request', 'issue', 'discussion', 'release'].map((name) =>
    partIn(payload, name),
  );
  const about = pull ?? others.find((one) => one !== null) ?? null;
  const number = about?.number ?? null;
  const ofPull = pull == null || number === null ? null : `${web}/${repo.name}/pull/${number}`;
  const isPost = said === null && about !== null && action !== null && writing.has(action);
  const isSaid = said !== null && (said.body ?? '') !== '' && !unwriting.has(action ?? '');
  const text = (isSaid ? said.body : isPost ? about.body : null) ?? null;
  return {
    id,
    kind: kindOfEvent(type),
    action,
    repository: repo.name,
    number,
    url: said?.html_url ?? about?.html_url ?? ofPull,
    title: about?.title ?? about?.name ?? null,
    is_written: isPost || isSaid,
    text,
    created_at,
  };
}

/** `IssueCommentEvent` becomes `issue_comment`. */
const kindOfEvent = (type: string): string =>
  type
    .replace(/Event$/, '')
    .replace(/([a-z])([A-Z])/g, '$1_$2')
    .toLowerCase();

/** So many pull requests of one account are read for their words. Nobody opens more by hand in 30 days. */
const mostPulls = 30;

/**
 * What an account did in public. GitHub keeps 30 days and at most 300 events, and has no comment on a
 * discussion among them. The event of a pull request does not have its words, so these are read one by one.
 */
const activity = read({
  args: z.strictObject({ login: z.string().regex(/^[\w-]{1,100}$/), since: moment.optional() }),
  capability: 'public.read',
  async run(context, { login, since }) {
    const as = bearer(await signIn(context));
    const profile = await orNull(
      get(
        context,
        `/users/${login}`,
        z.object({
          login: z.string(),
          html_url: z.string(),
          name: z.string().nullable(),
          followers: z.int(),
          public_repos: z.int(),
          created_at: z.string(),
        }),
        { as, is_unkept: true },
      ),
    );
    if (profile === null) return null;
    const from = since === undefined ? null : Date.parse(since);
    const isOlder = ({ created_at }: { created_at: string }) =>
      from !== null && Date.parse(created_at) < from;
    const { items } = await readList(context, {
      url: `${api}/users/${login}/events/public`,
      answer: z.array(eventSchema),
      items: (found) => found,
      most_pages: 3,
      enough: (found) => found.some(isOlder),
    });
    const events: Activity[] = [];
    let pulls = 0;
    for (const event of items.filter((one) => !isOlder(one)).map(activityOf)) {
      const { is_written, text, title, repository, number } = event;
      if (event.kind !== 'pull_request' || !is_written || text !== null || number === null) {
        events.push(event);
        continue;
      }
      pulls += 1;
      const found = pulls > mostPulls ? null : await issueAt(context, repository, number);
      events.push(found === null ? event : { ...event, title: found.title ?? title, text: found.body ?? '' });
    }
    return {
      login: profile.login,
      url: profile.html_url,
      name: profile.name,
      followers: profile.followers,
      public_repositories: profile.public_repos,
      created_at: profile.created_at,
      events,
    };
  },
});

export const threadReads = {
  repository_issues: issues,
  repository_comments: comments,
  repository_discussions: discussions,
  issue: issue,
  discussion: discussion,
  pull_request: pullRequest,
  pull_requests_by_author: pullRequestsBy,
  pull_requests_merged: merged,
  search_issues: searchIssues,
  search_discussions: searchDiscussions,
  post: post,
  account_activity: activity,
};
