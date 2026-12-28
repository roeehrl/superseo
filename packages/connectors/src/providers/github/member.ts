/**
 * What a maintainer sends under their own name: an answer or a new thread, with the authorization of that
 * member and never signed by the App. Chapter 12 section 5.5, chapter 04 section 4.
 *
 * GitHub lets such a token write only where the App is installed. In the repositories of other people a person
 * posts by hand, and that is said here before anything is sent.
 */
import { z } from 'zod';
import { type ConnectorContext, write } from '../../core/adapter.ts';
import {
  asMember,
  graphql,
  issueNumber,
  orNull,
  ownerAndName,
  ownRepository,
  problem,
  readList,
  repos,
  repositoryName,
  sameText,
  send,
} from './client.ts';
import { commentSchema, issueSchema } from './fields.ts';
import { isSince } from './pull-requests.ts';
import {
  addCommentMutation,
  categoryQuery,
  createDiscussionMutation,
  discussionIdQuery,
  ownCommentsQuery,
  ownDiscussionsQuery,
  ownRepliesQuery,
  replyTargetQuery,
} from './queries.ts';

const text = z.string().min(1).max(65_000);
const title = z.string().min(1).max(256);
const ofThread = z.strictObject({ repository: repositoryName, number: issueNumber, body: text });
/** `id` is what `reply_to` takes, and `url` is what `post` takes. */
const commentAnswer = z.strictObject({ id: z.string(), url: z.string() });
const threadAnswer = z.strictObject({ number: z.int(), url: z.string() });

const isLogin = (one: string | undefined, other: string): boolean =>
  one?.toLowerCase() === other.toLowerCase();

/** On an issue or a pull request. */
const replyToIssue = write({
  args: ofThread,
  answer: commentAnswer,
  capability: 'issues.post',
  slot: 'member',
  repeat: 'find',
  async find(context, { repository, number, body }, { since }) {
    const { login, headers: as } = asMember(context);
    const { items } = await readList(context, {
      url: `${repos(repository)}/issues/${number}/comments`,
      query: { since: new Date(since.getTime() - 120_000).toISOString() },
      answer: z.array(commentSchema),
      items: (found) => found,
      as,
    });
    const made = items.find(
      (one) =>
        isLogin(one.user?.login, login) && sameText(one.body ?? '', body) && isSince(one.created_at, since),
    );
    return made === undefined ? null : { id: String(made.id), url: made.html_url };
  },
  async run(context, { repository, number, body }) {
    ownRepository(context, repository, 'issues');
    const { body: made } = await send(context, {
      method: 'POST',
      url: `${repos(repository)}/issues/${number}/comments`,
      json: { body },
      as: asMember(context).headers,
      answer: commentSchema,
    });
    return { id: String(made.id), url: made.html_url };
  },
});

const openIssue = write({
  args: z.strictObject({ repository: repositoryName, title, body: text }),
  answer: threadAnswer,
  capability: 'issues.post',
  slot: 'member',
  repeat: 'find',
  async find(context, args, { since }) {
    const { login, headers: as } = asMember(context);
    const { items } = await readList(context, {
      url: `${repos(args.repository)}/issues`,
      query: { creator: login, state: 'all', sort: 'created', direction: 'desc' },
      answer: z.array(issueSchema),
      items: (found) => found,
      as,
      enough: (found) => found.some(({ created_at }) => !isSince(created_at, since)),
    });
    const made = items.find(
      (one) =>
        one.pull_request === undefined &&
        isSince(one.created_at, since) &&
        sameText(one.title, args.title) &&
        sameText(one.body ?? '', args.body),
    );
    return made === undefined ? null : { number: made.number, url: made.html_url };
  },
  async run(context, { repository, title: heading, body }) {
    ownRepository(context, repository, 'issues');
    const { body: made } = await send(context, {
      method: 'POST',
      url: `${repos(repository)}/issues`,
      json: { title: heading, body },
      as: asMember(context).headers,
      answer: issueSchema.pick({ number: true, html_url: true }),
    });
    return { number: made.number, url: made.html_url };
  },
});

// ----------------------------------------------------------------------------------------------- discussions

const idOf = z.object({ id: z.string() });
const inDiscussion = z.object({ repository: z.object({ discussion: idOf }) });
/** Where an answer goes. GitHub has one level of replies, so a reply is answered below the comment above it. */
async function targetOf(
  context: ConnectorContext,
  { repository, number, reply_to }: { repository: string; number: number; reply_to?: string | undefined },
): Promise<{ discussionId: string; replyToId?: string }> {
  const { headers: as } = asMember(context);
  const variables = { ...ownerAndName(repository), number };
  if (reply_to === undefined) {
    const found = await graphql(context, {
      query: discussionIdQuery,
      variables,
      data: inDiscussion,
      as,
      repeat: 'once',
    });
    return { discussionId: found.repository.discussion.id };
  }
  const { repository: found, node } = await graphql(context, {
    query: replyTargetQuery,
    variables: { ...variables, id: reply_to },
    data: inDiscussion.extend({ node: idOf.extend({ replyTo: idOf.nullable() }) }),
    as,
    repeat: 'once',
  });
  return { discussionId: found.discussion.id, replyToId: node.replyTo?.id ?? node.id };
}

const mineSchema = z.object({
  id: z.string(),
  url: z.string(),
  body: z.string(),
  createdAt: z.string(),
  viewerDidAuthor: z.boolean(),
});
const mineBelow = z.object({ replies: z.object({ nodes: z.array(mineSchema) }) });
const isMine = (one: z.infer<typeof mineSchema>, body: string, since: Date): boolean =>
  one.viewerDidAuthor && sameText(one.body, body) && isSince(one.createdAt, since);

const replyToDiscussion = write({
  args: ofThread.extend({
    /** The comment or the reply that is answered: its `id` from `discussion` or from a notice. */
    reply_to: z.string().min(1).max(200).optional(),
  }),
  answer: commentAnswer,
  capability: 'discussions.post',
  slot: 'member',
  repeat: 'find',
  async find(context, { repository, number, body, reply_to }, { since }) {
    const { headers: as } = asMember(context);
    const found = await orNull(
      reply_to === undefined
        ? graphql(context, {
            query: ownCommentsQuery,
            variables: { ...ownerAndName(repository), number },
            data: z.object({
              repository: z.object({
                discussion: z.object({ comments: z.object({ nodes: z.array(mineSchema) }) }),
              }),
            }),
            as,
          }).then((data) => data.repository.discussion.comments.nodes)
        : graphql(context, {
            query: ownRepliesQuery,
            variables: { id: reply_to },
            data: z.object({ node: mineBelow.extend({ replyTo: mineBelow.nullable() }) }),
            as,
          }).then(({ node }) => (node.replyTo ?? node).replies.nodes),
    );
    const made = found?.find((one) => isMine(one, body, since));
    return made === undefined ? null : { id: made.id, url: made.url };
  },
  async run(context, { repository, number, body, reply_to }) {
    ownRepository(context, repository, 'discussions');
    const target = await targetOf(context, { repository, number, reply_to });
    const { addDiscussionComment: added } = await graphql(context, {
      query: addCommentMutation,
      variables: { input: { ...target, body } },
      data: z.object({ addDiscussionComment: z.object({ comment: idOf.extend({ url: z.string() }) }) }),
      as: asMember(context).headers,
      repeat: 'once',
      writes_content: true,
    });
    return { id: added.comment.id, url: added.comment.url };
  },
});

const openDiscussion = write({
  args: z.strictObject({
    repository: repositoryName,
    /** The category as it stands in its address, such as `show-and-tell`. */
    category: z.string().regex(/^[\w-]{1,100}$/),
    title,
    body: text,
  }),
  answer: threadAnswer,
  capability: 'discussions.post',
  slot: 'member',
  repeat: 'find',
  async find(context, args, { since }) {
    const { repository } = await graphql(context, {
      query: ownDiscussionsQuery,
      variables: ownerAndName(args.repository),
      data: z.object({
        repository: z.object({
          discussions: z.object({
            nodes: z.array(mineSchema.extend({ number: z.int(), title: z.string() })),
          }),
        }),
      }),
      as: asMember(context).headers,
    });
    const made = repository.discussions.nodes.find(
      (one) => isMine(one, args.body, since) && sameText(one.title, args.title),
    );
    return made === undefined ? null : { number: made.number, url: made.url };
  },
  async run(context, { repository, category, title: heading, body }) {
    ownRepository(context, repository, 'discussions');
    const as = asMember(context).headers;
    const { repository: found } = await graphql(context, {
      query: categoryQuery,
      variables: { ...ownerAndName(repository), category },
      data: z.object({ repository: idOf.extend({ discussionCategory: idOf.nullable() }) }),
      as,
      repeat: 'once',
    });
    if (found.discussionCategory === null) {
      throw problem('invalid', `The discussions of ${repository} have no category ${category}`);
    }
    const { createDiscussion: made } = await graphql(context, {
      query: createDiscussionMutation,
      variables: {
        input: { repositoryId: found.id, categoryId: found.discussionCategory.id, title: heading, body },
      },
      data: z.object({ createDiscussion: z.object({ discussion: threadAnswer.loose() }) }),
      as,
      repeat: 'once',
      writes_content: true,
    });
    return { number: made.discussion.number, url: made.discussion.url };
  },
});

export const memberWrites = {
  reply_to_issue: replyToIssue,
  open_issue: openIssue,
  reply_to_discussion: replyToDiscussion,
  open_discussion: openDiscussion,
};
