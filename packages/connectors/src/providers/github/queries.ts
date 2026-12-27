/**
 * What GitHub is asked over GraphQL, because REST does not have it: discussions above all.
 * https://docs.github.com/en/graphql/guides/using-the-graphql-api-for-discussions
 */

const discussionFields = `
  number url title body closed stateReason locked isAnswered authorAssociation createdAt updatedAt closedAt
  author { __typename login }
  category { name }
  labels(first: 20) { nodes { name } }
  comments { totalCount }
  repository { nameWithOwner }`;

/** A comment that was deleted while others stand below it stays, with `deletedAt` and without its words. */
const answerFields =
  'id url body authorAssociation createdAt updatedAt deletedAt isMinimized author { __typename login }';

const repliesFields = `nodes { ${answerFields} } pageInfo { hasNextPage endCursor }`;
const discussionCommentFields = `${answerFields} replies(first: 100) { ${repliesFields} }`;

const pullFields = `
  number url title body state isDraft locked authorAssociation createdAt updatedAt closedAt mergedAt
  headRefName headRefOid baseRefName
  author { __typename login }
  labels(first: 100) { nodes { name } }`;

const mineFields = 'id url body createdAt viewerDidAuthor';

/** What is counted, and whether a social preview was uploaded, which REST does not say. */
export const countsQuery = `query ($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    stargazerCount
    forkCount
    watchers { totalCount }
    usesCustomOpenGraphImage
    openGraphImageUrl
  }
}`;

export const repositoriesQuery = `query ($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Repository { nameWithOwner url description isPrivate isArchived isFork stargazerCount }
  }
}`;

/** REST answers a pull request with its whole repository, and a credential to clone it. */
export const pullQuery = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) { ${pullFields} mergeable totalCommentsCount comments { totalCount } }
  }
}`;

export const mergedQuery = `query ($owner: String!, $name: String!, $base: String, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(
      states: MERGED, baseRefName: $base, first: 100, after: $after
      orderBy: { field: UPDATED_AT, direction: DESC }
    ) {
      nodes { ${pullFields} }
      pageInfo { hasNextPage endCursor }
    }
  }
}`;

/** What the community profile leaves out. */
export const communityQuery = `query ($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    isSecurityPolicyEnabled
    securityPolicyUrl
    issueTemplates { filename }
  }
}`;

export const discussionsQuery = `query ($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    discussions(first: 50, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
      nodes { ${discussionFields} }
      pageInfo { hasNextPage endCursor }
    }
  }
}`;

/** From the end, so that what is new is there however long the discussion is. */
export const discussionQuery = `query ($owner: String!, $name: String!, $number: Int!, $before: String) {
  repository(owner: $owner, name: $name) {
    discussion(number: $number) {
      ${discussionFields}
      thread: comments(last: 50, before: $before) {
        nodes { ${discussionCommentFields} }
        pageInfo { hasPreviousPage startCursor }
      }
    }
  }
}`;

/** The replies to one comment after the first hundred. */
export const repliesQuery = `query ($id: ID!, $after: String) {
  node(id: $id) { ... on DiscussionComment { replies(first: 100, after: $after) { ${repliesFields} } } }
}`;

export const searchQuery = `query ($query: String!, $after: String) {
  search(type: DISCUSSION, query: $query, first: 50, after: $after) {
    discussionCount
    nodes { ... on Discussion { ${discussionFields} } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export const discussionIdQuery = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) { discussion(number: $number) { id } }
}`;

/** The same, with the comment that is answered, and the one above it where it is a reply itself. */
export const replyTargetQuery = `query ($owner: String!, $name: String!, $number: Int!, $id: ID!) {
  repository(owner: $owner, name: $name) { discussion(number: $number) { id } }
  node(id: $id) { ... on DiscussionComment { id replyTo { id } } }
}`;

export const ownCommentsQuery = `query ($owner: String!, $name: String!, $number: Int!) {
  repository(owner: $owner, name: $name) {
    discussion(number: $number) { comments(last: 100) { nodes { ${mineFields} } } }
  }
}`;

export const ownRepliesQuery = `query ($id: ID!) {
  node(id: $id) {
    ... on DiscussionComment {
      replies(last: 100) { nodes { ${mineFields} } }
      replyTo { replies(last: 100) { nodes { ${mineFields} } } }
    }
  }
}`;

export const addCommentMutation = `mutation ($input: AddDiscussionCommentInput!) {
  addDiscussionComment(input: $input) { comment { id url } }
}`;

export const ownDiscussionsQuery = `query ($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    discussions(first: 100, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes { number title ${mineFields} }
    }
  }
}`;

export const categoryQuery = `query ($owner: String!, $name: String!, $category: String!) {
  repository(owner: $owner, name: $name) { id discussionCategory(slug: $category) { id } }
}`;

export const createDiscussionMutation = `mutation ($input: CreateDiscussionInput!) {
  createDiscussion(input: $input) { discussion { number url } }
}`;

/** The files of some folders as they are at a commit: `e0`, `e1` and so on, each `<commit>:<folder>`. */
export function entriesQuery(folders: number): string {
  const names = Array.from({ length: folders }, (_, index) => `e${index}`);
  const variables = names.map((name) => `$${name}: String!`).join(', ');
  const objects = names.map(
    (name) => `${name}: object(expression: $${name}) { ... on Tree { entries { name mode oid } } }`,
  );
  return `query ($owner: String!, $name: String!, ${variables}) {
  repository(owner: $owner, name: $name) {
    ${objects.join('\n    ')}
  }
}`;
}
