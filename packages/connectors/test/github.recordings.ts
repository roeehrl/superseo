/**
 * What GitHub answers, written from its documentation with values that were made up: nobody could record a
 * real installation yet. Tokens are hidden, as in every recording.
 */
import type { Exchange } from '../src/core/exchange.ts';
import type { Recording } from '../src/core/recording.ts';

export const hidden = '[hidden]';
export const pad = 'codonic/pad';
export const list = 'awesome/awesome-drawing';
export const api = 'https://api.github.com';
export const web = 'https://github.com';
export const at = `${api}/repos/${pad}`;
export const page = `${web}/${pad}`;

const date = 'Tue, 12 Jan 2027 09:00:00 GMT';
const json = { 'content-type': 'application/json; charset=utf-8', date };

export const call = (
  method: string,
  url: string,
  body: unknown,
  answer: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Exchange => ({
  request: { method, url, ...(body === null ? {} : { body }) },
  response: { status, headers: { ...json, ...headers }, json: answer },
});
export const got = (url: string, answer: unknown, headers?: Record<string, string>): Exchange =>
  call('GET', url, null, answer, 200, headers);
export const missing = (url: string): Exchange =>
  call('GET', url, null, { message: 'Not Found', documentation_url: 'https://docs.github.com/rest' }, 404);
export const empty = (method: string, url: string, body: unknown = null, status = 204): Exchange => ({
  request: { method, url, ...(body === null ? {} : { body }) },
  response: { status, headers: { date } },
});
export const asked = (query: string, variables: unknown, data: unknown): Exchange =>
  call('POST', `${api}/graphql`, { query, variables }, { data });
export const next = (url: string): Record<string, string> => ({ link: `<${url}>; rel="next"` });

export const recorded = (name: string, ...exchanges: Exchange[]): Recording => ({
  provider: 'github',
  name,
  origin: 'written',
  recorded_at: null,
  source: 'https://docs.github.com/en/rest?apiVersion=2026-03-10',
  exchanges,
});

// ---------------------------------------------------------------------------------------------- signing in

export const permissions = {
  actions: 'read',
  administration: 'write',
  contents: 'write',
  discussions: 'write',
  issues: 'write',
  metadata: 'read',
  pull_requests: 'write',
  workflows: 'write',
};
export const scopes = Object.entries(permissions).map(([name, level]) => `${name}:${level}`);

export const token: Exchange = call(
  'POST',
  `${api}/app/installations/4711/access_tokens`,
  null,
  {
    token: hidden,
    expires_at: '2027-01-12T10:00:00Z',
    permissions,
    repository_selection: 'selected',
  },
  201,
);
export const installation = (more: object = {}) => ({
  id: 4711,
  account: { login: 'codonic', id: 91, type: 'Organization' },
  repository_selection: 'selected',
  html_url: `${web}/organizations/codonic/settings/installations/4711`,
  app_id: 1001,
  app_slug: 'superseo-example',
  permissions,
  events: ['star', 'release'],
  created_at: '2027-01-04T09:00:00Z',
  updated_at: '2027-01-04T09:00:00Z',
  suspended_at: null,
  ...more,
});
export const tokens = {
  access_token: hidden,
  expires_in: 28_800,
  refresh_token: hidden,
  refresh_token_expires_in: 15_897_600,
  scope: '',
  token_type: 'bearer',
};
export const exchanged = (form: Record<string, string>, answer: unknown): Exchange =>
  call(
    'POST',
    `${web}/login/oauth/access_token`,
    { client_id: 'Iv23liExample', client_secret: hidden, ...form },
    answer,
  );
export const ended = empty('DELETE', `${api}/applications/Iv23liExample/token`, { access_token: hidden });

export const minimal = (full_name: string, more: object = {}) => ({
  id: 1296269,
  node_id: `R_${full_name.split('/')[1]}`,
  // GitHub gives this to whoever reads a private repository: it clones it, for five minutes.
  temp_clone_token: '',
  name: full_name.split('/')[1],
  full_name,
  private: false,
  html_url: `${web}/${full_name}`,
  description: 'Notes beside every page',
  fork: false,
  archived: false,
  stargazers_count: 412,
  ...more,
});
const repositoriesUrl = `${api}/installation/repositories?per_page=100`;
export const repositories = [
  got(
    repositoriesUrl,
    { total_count: 2, repositories: [minimal(pad)] },
    next(`${api}/installation/repositories?per_page=100&page=2`),
  ),
  got(`${api}/installation/repositories?per_page=100&page=2`, {
    total_count: 2,
    repositories: [minimal('codonic/site', { private: true, temp_clone_token: hidden })],
  }),
];
export const listed = (nameWithOwner: string, more: object = {}) => ({
  nameWithOwner,
  url: `${web}/${nameWithOwner}`,
  description: 'Notes beside every page',
  isPrivate: false,
  isArchived: false,
  isFork: false,
  stargazerCount: 412,
  ...more,
});
export const counts = {
  stargazerCount: 412,
  forkCount: 31,
  watchers: { totalCount: 9 },
  usesCustomOpenGraphImage: true,
  openGraphImageUrl: 'https://repository-images.githubusercontent.com/1/pad.png',
};
export const rateLimit = got(`${api}/rate_limit`, {
  resources: {
    core: { limit: 5000, used: 1250, remaining: 3750, reset: 1_799_748_000 },
    search: { limit: 30, used: 12, remaining: 18, reset: 1_799_744_460 },
    graphql: { limit: 5000, used: 7, remaining: 4993, reset: 1_799_748_000 },
  },
});

// ------------------------------------------------------------------------------------------- people's words

export const user = (login: string, type = 'User') => ({ login, id: login.length, type, site_admin: false });
export const issue = (number: number, more: object = {}) => ({
  id: 5000 + number,
  number,
  url: `${at}/issues/${number}`,
  repository_url: at,
  html_url: `${page}/issues/${number}`,
  title: 'It stops on a long page',
  body: 'Version 1.4, on a tablet',
  state: 'open',
  state_reason: null,
  locked: false,
  user: user('jane'),
  author_association: 'NONE',
  labels: [{ id: 1, name: 'bug', color: 'f29513' }],
  comments: 1,
  created_at: '2027-01-10T08:00:00Z',
  updated_at: '2027-01-11T08:00:00Z',
  closed_at: null,
  ...more,
});
export const issueUrl = `${page}/issues/12`;
export const pullIssue = (number: number, more: object = {}) =>
  issue(number, {
    html_url: `${page}/pull/${number}`,
    title: 'Mend the zoom',
    body: null,
    user: user('jane'),
    labels: [],
    draft: false,
    pull_request: { url: `${at}/pulls/${number}`, merged_at: null },
    ...more,
  });
export const comment = (id: number, more: object = {}) => ({
  id,
  url: `${at}/issues/comments/${id}`,
  html_url: `${issueUrl}#issuecomment-${id}`,
  issue_url: `${at}/issues/12`,
  body: 'Thank you, that helps',
  user: user('mona'),
  author_association: 'MEMBER',
  minimized: null,
  created_at: '2027-01-11T08:00:00Z',
  updated_at: '2027-01-11T08:00:00Z',
  ...more,
});
export const review = {
  id: 80,
  user: user('mona'),
  body: 'One small thing',
  state: 'CHANGES_REQUESTED',
  html_url: `${page}/pull/13#pullrequestreview-80`,
  submitted_at: '2027-01-11T07:00:00Z',
  commit_id: 'c'.repeat(40),
  author_association: 'MEMBER',
};
export const pull = (number: number, more: object = {}) => ({
  id: 7000 + number,
  number,
  url: `${at}/pulls/${number}`,
  html_url: `${page}/pull/${number}`,
  title: 'Say how it is installed',
  body: 'One line for each system',
  state: 'open',
  draft: false,
  locked: false,
  user: user('superseo-example[bot]', 'Bot'),
  author_association: 'NONE',
  labels: [{ id: 2, name: 'docs' }],
  head: { label: 'codonic:superseo/install', ref: 'superseo/install', sha: 'd'.repeat(40) },
  base: { label: 'codonic:main', ref: 'main', sha: 'b'.repeat(40) },
  created_at: '2027-01-12T09:00:00Z',
  updated_at: '2027-01-12T09:00:00Z',
  closed_at: null,
  merged_at: null,
  ...more,
});

const actor = (login: string, type = 'User') => ({ __typename: type, login });
/** A pull request as GraphQL has it, which leaves out the end of an App's name. */
export const pulled = (number: number, more: object = {}) => ({
  number,
  url: `${page}/pull/${number}`,
  title: 'Say how it is installed',
  body: 'One line for each system',
  state: 'OPEN',
  isDraft: false,
  locked: false,
  author: actor('superseo-example', 'Bot'),
  authorAssociation: 'NONE',
  labels: { nodes: [{ name: 'docs' }] },
  headRefName: 'superseo/install',
  headRefOid: 'd'.repeat(40),
  baseRefName: 'main',
  createdAt: '2027-01-12T09:00:00Z',
  updatedAt: '2027-01-12T09:00:00Z',
  closedAt: null,
  mergedAt: null,
  ...more,
});
export const discussion = (number: number, more: object = {}) => ({
  number,
  url: `${page}/discussions/${number}`,
  title: 'How do you use it in class?',
  body: 'I teach drawing',
  closed: false,
  stateReason: null,
  locked: false,
  isAnswered: false,
  authorAssociation: 'NONE',
  createdAt: '2027-01-09T08:00:00Z',
  updatedAt: '2027-01-11T08:00:00Z',
  closedAt: null,
  author: actor('jane'),
  category: { name: 'Q&A' },
  labels: { nodes: [{ name: 'teaching' }] },
  comments: { totalCount: 2 },
  repository: { nameWithOwner: pad },
  ...more,
});
export const said = (id: string, number: number, more: object = {}) => ({
  id,
  url: `${page}/discussions/21#discussioncomment-${number}`,
  body: 'Every morning',
  authorAssociation: 'MEMBER',
  createdAt: '2027-01-10T08:00:00Z',
  updatedAt: '2027-01-10T08:00:00Z',
  deletedAt: null,
  isMinimized: false,
  author: actor('mona'),
  ...more,
});
export const mine = (id: string, body: string, more: object = {}) => ({
  id,
  url: `${page}/discussions/21#discussioncomment-9`,
  body,
  createdAt: '2027-01-12T09:00:00Z',
  viewerDidAuthor: true,
  ...more,
});
export const lastPage = { hasNextPage: false, endCursor: 'last' };
/** A list that was read from its end, down to its beginning. */
export const firstPage = { hasPreviousPage: false, startCursor: 'first' };
/** A comment of a discussion with what stands below it. */
export const above = (comment: object, ...replies: object[]) => ({
  ...comment,
  replies: { nodes: replies, pageInfo: lastPage },
});

// ------------------------------------------------------------------------------------------------ the rest

export const facts = {
  ...minimal(pad),
  homepage: 'https://codonic.example.com',
  topics: ['drawing', 'browser-extension'],
  license: { key: 'mit', name: 'MIT License', spdx_id: 'MIT' },
  language: 'TypeScript',
  default_branch: 'main',
  has_issues: true,
  has_discussions: true,
  forks_count: 31,
  subscribers_count: 9,
  open_issues_count: 14,
  created_at: '2024-03-01T08:00:00Z',
  pushed_at: '2027-01-11T18:00:00Z',
};
export const contentOf = (path: string, content: string, more: object = {}) => ({
  type: 'file',
  encoding: 'base64',
  size: Buffer.byteLength(content),
  name: path.split('/').at(-1),
  path,
  // GitHub breaks the lines of it.
  content: `${Buffer.from(content).toString('base64')}\n`,
  sha: 'a'.repeat(40),
  html_url: `${page}/blob/main/${path}`,
  // It opens a file of a private repository to whoever has it.
  download_url: `https://raw.githubusercontent.com/${pad}/main/${encodeURI(path)}?token=${hidden}`,
  ...more,
});
export const blobOf = (content: string | Uint8Array, sha = 'a'.repeat(40)): Exchange =>
  got(`${at}/git/blobs/${sha}`, {
    sha,
    node_id: 'B_1',
    size: Buffer.from(content).length,
    encoding: 'base64',
    content: `${Buffer.from(content).toString('base64')}\n`,
  });
export const release = (tag: string, more: object = {}) => ({
  id: 301,
  tag_name: tag,
  target_commitish: 'main',
  name: 'Pad 1.4',
  body: 'It zooms.',
  html_url: `${page}/releases/tag/${tag}`,
  draft: false,
  prerelease: false,
  author: user('mona'),
  created_at: '2027-01-05T09:00:00Z',
  published_at: '2027-01-05T10:00:00Z',
  assets: [
    { id: 1, name: 'pad.dmg', download_count: 120, size: 4096, created_at: '2027-01-05T09:30:00Z' },
    { id: 2, name: 'pad.exe', download_count: 80, size: 2048, created_at: '2027-01-05T09:31:00Z' },
  ],
  ...more,
});
export const run = {
  id: 900,
  name: 'Install test',
  run_number: 7,
  status: 'completed',
  conclusion: 'failure',
  event: 'release',
  head_branch: 'v1.4.0',
  head_sha: 'd'.repeat(40),
  path: '.github/workflows/install-test.yml',
  html_url: `${page}/actions/runs/900`,
  created_at: '2027-01-05T10:00:00Z',
  updated_at: '2027-01-05T10:06:00Z',
};
export const job = {
  id: 901,
  run_id: 900,
  name: 'windows',
  status: 'completed',
  conclusion: 'failure',
  html_url: `${page}/actions/runs/900/job/901`,
  labels: ['windows-latest'],
  started_at: '2027-01-05T10:00:10Z',
  completed_at: '2027-01-05T10:06:00Z',
  steps: [
    { name: 'Set up job', status: 'completed', conclusion: 'success', number: 1 },
    { name: 'Install', status: 'completed', conclusion: 'failure', number: 2 },
  ],
};
