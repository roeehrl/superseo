import { createHash, createHmac, createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { createTestClock, createTestIds } from '@superseo/testing';
import { describe, expect, test } from 'vitest';
import type { ConnectionFacts, ConnectorContext } from '../src/core/adapter.ts';
import { createContext, createMintCache } from '../src/core/context.ts';
import type { ConnectorError } from '../src/core/errors.ts';
import type { Exchange } from '../src/core/exchange.ts';
import { isAboutConnection } from '../src/core/health.ts';
import { replay } from '../src/core/recording.ts';
import { describeConnector, drive } from '../src/core/suite.ts';
import connector, { memberConnect } from '../src/providers/github/index.ts';
import { isSigned, readNotice } from '../src/providers/github/notices.ts';
import * as queries from '../src/providers/github/queries.ts';
import * as given from './github.recordings.ts';
import {
  api,
  asked,
  at,
  call,
  comment,
  discussion,
  got,
  hidden,
  issue,
  list,
  next,
  pad,
  page,
  pull,
  recorded,
  said,
  token,
  user,
} from './github.recordings.ts';

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
});
const app = {
  app_id: '1001',
  client_id: 'Iv23liExample',
  client_secret: 'the-secret-of-the-app',
  slug: 'superseo-example',
  private_key: privateKey,
  webhook_secret: 'the-secret-of-the-notices',
};
const installed = { installation_id: '4711' };
const member = {
  access_token: 'the-token-of-mona-0001',
  refresh_token: 'the-refresh-token-of-mona-0001',
  login: 'mona',
};
const names = { owner: 'codonic', name: 'pad' };
const connection = {
  external_id: '4711',
  external_name: 'codonic',
  scopes: given.scopes,
  granted_resources: [
    { ref: 'mona/list-fork', name: 'mona/list-fork', kind: 'repository' },
    { ref: pad, name: pad, kind: 'repository' },
    { ref: 'codonic/site', name: 'codonic/site', kind: 'repository' },
  ],
  selected_resources: [pad],
};

const thread = {
  kind: 'issue',
  repository: pad,
  number: 12,
  url: given.issueUrl,
  title: 'It stops on a long page',
  body: 'Version 1.4, on a tablet',
  state: 'open',
  state_reason: null,
  is_locked: false,
  is_draft: false,
  is_answered: null,
  category: null,
  labels: ['bug'],
  comments: 1,
  created_at: '2027-01-10T08:00:00Z',
  updated_at: '2027-01-11T08:00:00Z',
  closed_at: null,
  merged_at: null,
  author: 'jane',
  author_is_bot: false,
  association: 'none',
  is_outside: true,
};
const pullThread = {
  ...thread,
  kind: 'pull_request',
  number: 13,
  url: `${page}/pull/13`,
  title: 'Mend the zoom',
  body: '',
  labels: [],
};
const talk = {
  ...thread,
  kind: 'discussion',
  number: 21,
  url: `${page}/discussions/21`,
  title: 'How do you use it in class?',
  body: 'I teach drawing',
  is_answered: false,
  category: 'Q&A',
  labels: ['teaching'],
  comments: 2,
  created_at: '2027-01-09T08:00:00Z',
};
const monas = {
  kind: 'comment',
  id: '101',
  url: `${given.issueUrl}#issuecomment-101`,
  body: 'Thank you, that helps',
  decision: null,
  reply_to: null,
  is_hidden: false,
  created_at: '2027-01-11T08:00:00Z',
  updated_at: '2027-01-11T08:00:00Z',
  author: 'mona',
  author_is_bot: false,
  association: 'member',
  is_outside: false,
};
const pullAnswer = {
  number: 40,
  url: `${page}/pull/40`,
  title: 'Say how it is installed',
  body: 'One line for each system',
  state: 'open',
  is_draft: false,
  is_locked: false,
  branch: 'superseo/install',
  head_sha: 'd'.repeat(40),
  base: 'main',
  labels: ['docs'],
  created_at: '2027-01-12T09:00:00Z',
  updated_at: '2027-01-12T09:00:00Z',
  closed_at: null,
  merged_at: null,
  author: 'superseo-example[bot]',
  author_is_bot: true,
  association: 'none',
  is_outside: true,
};
const releaseAnswer = {
  id: 301,
  tag: 'v1.4.0',
  name: 'Pad 1.4',
  body: 'It zooms.',
  url: `${page}/releases/tag/v1.4.0`,
  is_draft: false,
  is_prerelease: false,
  author: 'mona',
  created_at: '2027-01-05T09:00:00Z',
  published_at: '2027-01-05T10:00:00Z',
  downloads: 200,
  assets: [
    { name: 'pad.dmg', downloads: 120, size: 4096, created_at: '2027-01-05T09:30:00Z' },
    { name: 'pad.exe', downloads: 80, size: 2048, created_at: '2027-01-05T09:31:00Z' },
  ],
};
const jobAnswer = {
  id: 901,
  name: 'windows',
  status: 'completed',
  conclusion: 'failure',
  runs_on: ['windows-latest'],
  failed_steps: ['Install'],
  url: `${page}/actions/runs/900/job/901`,
  started_at: '2027-01-05T10:00:10Z',
  completed_at: '2027-01-05T10:06:00Z',
};

// ------------------------------------------------------------------------------------- one pull request

const install = '# Pad\n\nbrew install pad\n';
const script = 'echo pad\n';
const picture = Buffer.from('a picture').toString('base64');
const files = [
  { path: 'README.md', text: install, expected_sha: 'a'.repeat(40) },
  { path: 'scripts/install.sh', text: script },
  { path: 'docs/pad.png', base64: picture },
  { path: 'INSTALL.txt', is_deleted: true },
];
const pullArgs = {
  repository: pad,
  title: 'Say how it is installed',
  body: 'One line for each system',
  branch: 'superseo/install',
  commit_message: 'Say how it is installed',
  files,
};
const head = 'b'.repeat(40);
const made = 'd'.repeat(40);
const pullsOf = `${at}/pulls?head=${encodeURIComponent('codonic:superseo/install')}&state=all&per_page=100`;
const before = [
  got(at, given.facts),
  given.missing(`${at}/git/ref/heads/superseo/install`),
  got(`${at}/git/ref/heads/main`, { ref: 'refs/heads/main', object: { type: 'commit', sha: head } }),
  got(`${at}/git/commits/${head}`, { sha: head, message: 'Zoom', tree: { sha: 'e'.repeat(40) } }),
];
const entries = (found: Record<string, unknown>) =>
  asked(
    queries.entriesQuery(3),
    { ...names, e0: `${head}:`, e1: `${head}:scripts`, e2: `${head}:docs` },
    { repository: found },
  );
const standing = {
  e0: {
    entries: [
      { name: 'README.md', mode: 0o100644, oid: 'a'.repeat(40) },
      { name: 'INSTALL.txt', mode: 0o100644, oid: 'f'.repeat(40) },
      { name: 'scripts', mode: 0o040000, oid: '1'.repeat(40) },
    ],
  },
  e1: { entries: [{ name: 'install.sh', mode: 0o100755, oid: '2'.repeat(40) }] },
  e2: null,
};
const openPull = call(
  'POST',
  `${at}/pulls`,
  { title: pullArgs.title, body: pullArgs.body, head: pullArgs.branch, base: 'main' },
  pull(40),
  201,
);
const committed = [
  call('POST', `${at}/git/blobs`, { content: picture, encoding: 'base64' }, { sha: '3'.repeat(40) }, 201),
  call(
    'POST',
    `${at}/git/trees`,
    {
      base_tree: 'e'.repeat(40),
      tree: [
        { path: 'README.md', mode: '100644', type: 'blob', content: install },
        { path: 'scripts/install.sh', mode: '100755', type: 'blob', content: script },
        { path: 'docs/pad.png', mode: '100644', type: 'blob', sha: '3'.repeat(40) },
        { path: 'INSTALL.txt', mode: '100644', type: 'blob', sha: null },
      ],
    },
    { sha: '4'.repeat(40) },
    201,
  ),
  call(
    'POST',
    `${at}/git/commits`,
    { message: pullArgs.commit_message, tree: '4'.repeat(40), parents: [head] },
    { sha: made },
    201,
  ),
  call(
    'POST',
    `${at}/git/refs`,
    { ref: 'refs/heads/superseo/install', sha: made },
    { ref: 'refs/heads/superseo/install', object: { sha: made } },
    201,
  ),
];

const note = 'Nobody took this up, so it is closed. The branch stays.';
const draft = given.release('v1.5.0', {
  id: 302,
  draft: true,
  name: 'Pad 1.5',
  body: 'New pens.',
  html_url: `${page}/releases/tag/untagged-1`,
  published_at: null,
  assets: [],
  author: user('superseo-example[bot]', 'Bot'),
});
const draftArgs = { repository: pad, tag: 'v1.5.0', name: 'Pad 1.5', body: 'New pens.', target: 'main' };
const releasesUrl = `${at}/releases?per_page=100`;
const thanks = 'Thank you, it is mended in 1.4.';
const commentsSince = `${at}/issues/12/comments?since=2027-01-12T08:58:00.000Z&per_page=100`;
const mineUrl = `${page}/discussions/21#discussioncomment-9`;
const issuesOfMona = `${at}/issues?creator=mona&state=all&sort=created&direction=desc&per_page=100`;
const now = '2027-01-12T09:00:00Z';
const post = { title: 'Pens for left hands', body: 'What do you need?' };
const file = (path: string, answer: unknown, ref = '') => got(`${at}/contents/${path}${ref}`, answer);

const listTarget = 'iCHAIT/awesome-macOS';
const listFork = 'mona/list-fork';
const listUrl = `${api}/repos/${listTarget}`;
const forkUrl = `${api}/repos/${listFork}`;
const listHead = 'a'.repeat(40);
const fileId = 'b'.repeat(40);
const listBranch = 'superseo-list-one';
const listed = {
  number: 17,
  html_url: 'https://github.com/iCHAIT/awesome-macOS/pull/17',
  title: 'Add Pad',
  body: 'Add Pad.',
  head: { ref: listBranch },
};
const listFind = `${listUrl}/pulls?state=all&head=mona%3A${listBranch}`;
describeConnector(connector, {
  credential: { ...installed, ...member },
  app,
  connection,
  check: {
    recording: recorded(
      'an installation with every permission',
      got(`${api}/app/installations/4711`, given.installation()),
      token,
      ...given.repositories,
      given.rateLimit,
    ),
    works: [...connector.capabilities],
  },
  connect: {
    given: { code: 'the-code', installation_id: '4711', setup_action: 'install', state: 'x' },
    keep: { can_write: true },
    recording: recorded(
      'a person who installed the App',
      given.exchanged({ code: 'the-code' }, given.tokens),
      got(`${api}/user/installations?per_page=100`, {
        total_count: 2,
        installations: [given.installation({ id: 4000, account: { login: 'jane' } }), given.installation()],
      }),
      given.ended,
      token,
      ...given.repositories,
    ),
    grant: {
      external_id: '4711',
      external_name: 'codonic',
      credential: installed,
      expires_at: null,
      ends_at: null,
      can_write: true,
      resources: connection.granted_resources.filter(({ ref }) => ref !== listFork),
      scopes: given.scopes,
    },
  },
  renew: {
    recording: recorded(
      'the token of a member',
      given.exchanged({ grant_type: 'refresh_token', refresh_token: hidden }, given.tokens),
    ),
    renewal: {
      credential: { ...installed, access_token: hidden, refresh_token: hidden, login: 'mona' },
      expires_at: new Date('2027-01-12T17:00:00Z'),
      ends_at: new Date(Date.parse(now) + 15_897_600_000),
    },
  },
  reads: {
    repositories: {
      args: {},
      recording: recorded(
        'two pages of repositories',
        token,
        ...given.repositories,
        asked(
          queries.repositoriesQuery,
          { ids: ['R_pad', 'R_site'] },
          {
            nodes: [
              given.listed(pad),
              given.listed('codonic/site', { isPrivate: true, description: null, stargazerCount: 0 }),
            ],
          },
        ),
      ),
      answer: {
        repositories: [
          {
            repository: pad,
            url: page,
            description: 'Notes beside every page',
            is_private: false,
            is_archived: false,
            is_fork: false,
            stars: 412,
          },
          {
            repository: 'codonic/site',
            url: 'https://github.com/codonic/site',
            description: null,
            is_private: true,
            is_archived: false,
            is_fork: false,
            stars: 0,
          },
        ],
        next_cursor: null,
      },
      needs: ['data.nodes.0.nameWithOwner', 'data.nodes.0.isPrivate', 'data.nodes.0.stargazerCount'],
    },
    repository: {
      args: { repository: pad },
      recording: recorded(
        'the facts of a repository',
        token,
        got(at, given.facts),
        asked(queries.countsQuery, names, { repository: given.counts }),
      ),
      answer: {
        repository: pad,
        url: page,
        description: 'Notes beside every page',
        homepage: 'https://codonic.example.com',
        topics: ['drawing', 'browser-extension'],
        licence: 'MIT',
        language: 'TypeScript',
        default_branch: 'main',
        is_private: false,
        is_fork: false,
        is_archived: false,
        has_issues: true,
        has_discussions: true,
        stars: 412,
        forks: 31,
        watchers: 9,
        open_issues_and_pull_requests: 14,
        social_preview: {
          is_custom: true,
          url: 'https://repository-images.githubusercontent.com/1/pad.png',
        },
        created_at: '2024-03-01T08:00:00Z',
        pushed_at: '2027-01-11T18:00:00Z',
      },
      needs: ['data.repository.usesCustomOpenGraphImage', 'data.repository.stargazerCount'],
    },
    repository_tree: {
      args: { repository: pad },
      recording: recorded(
        'every file',
        token,
        got(`${at}/git/trees/HEAD?recursive=1`, {
          sha: head,
          truncated: false,
          tree: [
            { path: 'README.md', mode: '100644', type: 'blob', size: 25, sha: 'a'.repeat(40) },
            { path: 'scripts', mode: '040000', type: 'tree', sha: '1'.repeat(40) },
            { path: 'vendor/pens', mode: '160000', type: 'commit', sha: '5'.repeat(40) },
          ],
        }),
      ),
      answer: {
        sha: head,
        is_whole: true,
        entries: [
          { path: 'README.md', kind: 'file', sha: 'a'.repeat(40), size: 25 },
          { path: 'scripts', kind: 'folder', sha: '1'.repeat(40), size: null },
          { path: 'vendor/pens', kind: 'submodule', sha: '5'.repeat(40), size: null },
        ],
      },
      needs: ['truncated', 'tree.0.path'],
    },
    repository_file: {
      args: { repository: pad, path: 'docs/Größe & more.md', ref: 'v1.4.0' },
      recording: recorded(
        'a file of a tag',
        token,
        file(
          'docs/Gr%C3%B6%C3%9Fe%20%26%20more.md',
          given.contentOf('docs/Größe & more.md', 'Größe: 4'),
          '?ref=v1.4.0',
        ),
        given.blobOf('Größe: 4'),
      ),
      answer: {
        path: 'docs/Größe & more.md',
        url: `${page}/blob/main/docs/Größe & more.md`,
        sha: 'a'.repeat(40),
        size: 10,
        text: 'Größe: 4',
      },
      needs: ['content', 'encoding'],
    },
    repository_readme: {
      args: { repository: pad },
      recording: recorded(
        'the README',
        token,
        got(`${at}/readme`, given.contentOf('README.md', install)),
        given.blobOf(install),
      ),
      answer: {
        path: 'README.md',
        url: `${page}/blob/main/README.md`,
        sha: 'a'.repeat(40),
        size: 24,
        text: install,
      },
      needs: ['content'],
    },
    repository_community_profile: {
      args: { repository: pad },
      recording: recorded(
        'the community files',
        token,
        got(`${at}/community/profile`, {
          health_percentage: 71,
          description: 'Notes beside every page',
          documentation: null,
          files: {
            code_of_conduct: null,
            code_of_conduct_file: null,
            contributing: { url: 'x', html_url: `${page}/blob/main/CONTRIBUTING.md` },
            issue_template: null,
            pull_request_template: null,
            license: { key: 'mit', html_url: `${page}/blob/main/LICENSE` },
            readme: { url: 'x', html_url: `${page}/blob/main/README.md` },
          },
          updated_at: '2027-01-02T08:00:00Z',
        }),
        asked(queries.communityQuery, names, {
          repository: {
            isSecurityPolicyEnabled: true,
            securityPolicyUrl: `${page}/security/policy`,
            issueTemplates: [{ filename: 'bug.yml' }],
          },
        }),
      ),
      answer: {
        health_percentage: 71,
        updated_at: '2027-01-02T08:00:00Z',
        files: {
          readme: { is_there: true, url: `${page}/blob/main/README.md` },
          licence: { is_there: true, url: `${page}/blob/main/LICENSE` },
          contributing: { is_there: true, url: `${page}/blob/main/CONTRIBUTING.md` },
          code_of_conduct: { is_there: false, url: null },
          issue_template: { is_there: true, url: null },
          pull_request_template: { is_there: false, url: null },
          security_policy: { is_there: true, url: `${page}/security/policy` },
        },
        issue_templates: ['bug.yml'],
      },
      needs: ['data.repository.isSecurityPolicyEnabled', 'data.repository.issueTemplates'],
    },
    repository_traffic: {
      args: { repository: pad },
      recording: recorded(
        'two weeks of traffic',
        token,
        got(`${at}/traffic/views`, {
          count: 30,
          uniques: 12,
          views: [
            { timestamp: '2027-01-10T00:00:00Z', count: 10, uniques: 5 },
            { timestamp: '2027-01-11T00:00:00Z', count: 20, uniques: 8 },
          ],
        }),
        got(`${at}/traffic/clones`, {
          count: 4,
          uniques: 3,
          clones: [{ timestamp: '2027-01-11T00:00:00Z', count: 4, uniques: 3 }],
        }),
        got(`${at}/traffic/popular/referrers`, [{ referrer: 'news.example', count: 9, uniques: 4 }]),
        got(`${at}/traffic/popular/paths`, [{ path: '/codonic/pad', title: 'Pad', count: 18, uniques: 9 }]),
      ),
      answer: {
        views: {
          count: 30,
          uniques: 12,
          days: [
            { day: '2027-01-10', count: 10, uniques: 5 },
            { day: '2027-01-11', count: 20, uniques: 8 },
          ],
        },
        clones: { count: 4, uniques: 3, days: [{ day: '2027-01-11', count: 4, uniques: 3 }] },
        referrers: [{ referrer: 'news.example', count: 9, uniques: 4 }],
        paths: [{ path: '/codonic/pad', title: 'Pad', count: 18, uniques: 9 }],
      },
      needs: ['0.count', '0.uniques', '0.path'],
    },
    repository_star_history: {
      args: { repository: pad, since: '2027-01-08' },
      recording: recorded(
        'the stars of two weeks',
        token,
        // From Sunday 10 January, and from the one before. The next page is not asked for.
        got(
          `${at}/stargazers/history?per_page=30`,
          [
            { week: 1_799_539_200, total: 6, days: [1, 3, 2, 0, 0, 0, 0] },
            { week: 1_798_934_400, total: 5, days: [0, 0, 0, 0, 1, 4, 0] },
          ],
          next(`${at}/stargazers/history?per_page=30&page=2`),
        ),
      ),
      answer: {
        days: [
          { day: '2027-01-08', stars: 4 },
          { day: '2027-01-09', stars: 0 },
          { day: '2027-01-10', stars: 1 },
          { day: '2027-01-11', stars: 3 },
          { day: '2027-01-12', stars: 2 },
        ],
        next_cursor: null,
      },
      needs: ['0.week', '0.days'],
    },
    repository_releases: {
      args: { repository: pad },
      recording: recorded(
        'two pages of releases',
        token,
        got(releasesUrl, [draft], next(`${releasesUrl}&page=2`)),
        got(`${releasesUrl}&page=2`, [given.release('v1.4.0')]),
      ),
      answer: {
        releases: [
          {
            ...releaseAnswer,
            id: 302,
            tag: 'v1.5.0',
            name: 'Pad 1.5',
            body: 'New pens.',
            url: `${page}/releases/tag/untagged-1`,
            is_draft: true,
            published_at: null,
            author: 'superseo-example[bot]',
            downloads: 0,
            assets: [],
          },
          releaseAnswer,
        ],
        next_cursor: null,
      },
      needs: ['0.tag_name', '0.draft', '0.assets.0.download_count'],
    },
    repository_release: {
      args: { repository: pad, tag: 'v1.4.0' },
      recording: recorded(
        'a release by its tag',
        token,
        got(`${at}/releases/tags/v1.4.0`, given.release('v1.4.0')),
      ),
      answer: releaseAnswer,
      needs: ['published_at', 'prerelease'],
    },
    repository_issues: {
      args: { repository: pad, since: '2027-01-11T00:00:00Z' },
      recording: recorded(
        'two pages of issues',
        token,
        got(
          `${at}/issues?state=all&since=2027-01-11T00:00:00Z&sort=updated&direction=asc&per_page=100`,
          [issue(12)],
          next(`${at}/issues?state=all&page=2`),
        ),
        got(`${at}/issues?state=all&page=2`, [
          given.pullIssue(13, {
            state: 'closed',
            pull_request: { merged_at: '2027-01-11T09:00:00Z' },
            closed_at: '2027-01-11T09:00:00Z',
          }),
        ]),
      ),
      answer: {
        threads: [
          thread,
          {
            ...pullThread,
            state: 'merged',
            closed_at: '2027-01-11T09:00:00Z',
            merged_at: '2027-01-11T09:00:00Z',
          },
        ],
        next_cursor: null,
      },
      needs: ['0.number', '0.state', '0.author_association', '0.updated_at'],
    },
    repository_comments: {
      args: { repository: pad, since: '2027-01-11T00:00:00Z' },
      recording: recorded(
        'the new comments',
        token,
        got(`${at}/issues/comments?sort=updated&direction=asc&since=2027-01-11T00:00:00Z&per_page=100`, [
          comment(101),
        ]),
      ),
      answer: { comments: [{ number: 12, ...monas }], next_cursor: null },
      needs: ['0.issue_url', '0.id', '0.created_at'],
    },
    repository_discussions: {
      args: { repository: pad, since: '2027-01-11T00:00:00Z' },
      recording: recorded(
        'discussions until one is older',
        token,
        asked(
          queries.discussionsQuery,
          { ...names, after: null },
          {
            repository: {
              discussions: {
                nodes: [discussion(22, { isAnswered: null, category: { name: 'Ideas' } })],
                pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
              },
            },
          },
        ),
        asked(
          queries.discussionsQuery,
          { ...names, after: 'cursor-1' },
          {
            repository: {
              discussions: {
                nodes: [discussion(21), discussion(20, { updatedAt: '2027-01-02T08:00:00Z' })],
                pageInfo: { hasNextPage: true, endCursor: 'cursor-2' },
              },
            },
          },
        ),
      ),
      answer: {
        threads: [
          { ...talk, number: 22, url: `${page}/discussions/22`, category: 'Ideas', is_answered: null },
          talk,
        ],
        next_cursor: null,
      },
      needs: ['data.repository.discussions.nodes.0.url', 'data.repository.discussions.pageInfo'],
    },
    issue: {
      args: { repository: pad, number: 13 },
      recording: recorded(
        'a pull request with a review',
        token,
        got(`${at}/issues/13`, given.pullIssue(13)),
        got(`${at}/pulls/13/reviews?per_page=100`, [
          given.review,
          { ...given.review, id: 81, state: 'PENDING', submitted_at: undefined },
        ]),
        got(`${at}/pulls/13/comments?per_page=100`, [
          comment(91, {
            html_url: `${page}/pull/13#discussion_r91`,
            in_reply_to_id: 90,
            body: 'Here',
            created_at: '2027-01-11T09:00:00Z',
          }),
        ]),
        got(`${at}/issues/13/comments?per_page=100`, [comment(101)]),
      ),
      answer: {
        thread: pullThread,
        comments: [
          {
            ...monas,
            kind: 'review',
            id: '80',
            url: `${page}/pull/13#pullrequestreview-80`,
            body: 'One small thing',
            decision: 'changes_requested',
            is_hidden: null,
            created_at: '2027-01-11T07:00:00Z',
            updated_at: '2027-01-11T07:00:00Z',
          },
          monas,
          {
            ...monas,
            kind: 'line',
            id: '91',
            url: `${page}/pull/13#discussion_r91`,
            body: 'Here',
            reply_to: '90',
            is_hidden: null,
            created_at: '2027-01-11T09:00:00Z',
          },
        ],
        is_whole: true,
      },
      needs: ['0.html_url', '0.user'],
    },
    discussion: {
      args: { repository: pad, number: 21 },
      recording: recorded(
        'a discussion with an answer and a reply to it',
        token,
        asked(
          queries.discussionQuery,
          { ...names, number: 21, before: null },
          {
            repository: {
              discussion: {
                ...discussion(21),
                thread: {
                  nodes: [
                    given.above(
                      said('DC_1', 7),
                      said('DC_2', 8, { body: 'Me too', createdAt: '2027-01-11T08:00:00Z' }),
                    ),
                  ],
                  pageInfo: given.firstPage,
                },
              },
            },
          },
        ),
      ),
      answer: {
        thread: talk,
        comments: [
          {
            ...monas,
            id: 'DC_1',
            url: `${page}/discussions/21#discussioncomment-7`,
            body: 'Every morning',
            created_at: '2027-01-10T08:00:00Z',
            updated_at: '2027-01-10T08:00:00Z',
          },
          {
            ...monas,
            id: 'DC_2',
            url: `${page}/discussions/21#discussioncomment-8`,
            body: 'Me too',
            reply_to: 'DC_1',
            created_at: '2027-01-11T08:00:00Z',
            updated_at: '2027-01-10T08:00:00Z',
          },
        ],
        is_whole: true,
      },
      needs: ['data.repository.discussion.title', 'data.repository.discussion.thread.nodes.0.replies'],
    },
    pull_request: {
      args: { repository: list, number: 40 },
      recording: recorded(
        'a pull request on a list',
        token,
        asked(
          queries.pullQuery,
          { owner: 'awesome', name: 'awesome-drawing', number: 40 },
          {
            repository: {
              pullRequest: given.pulled(40, {
                state: 'MERGED',
                mergedAt: '2027-01-12T08:30:00Z',
                closedAt: '2027-01-12T08:30:00Z',
                mergeable: 'UNKNOWN',
                totalCommentsCount: 3,
                comments: { totalCount: 2 },
              }),
            },
          },
        ),
      ),
      answer: {
        ...pullAnswer,
        state: 'merged',
        merged_at: '2027-01-12T08:30:00Z',
        closed_at: '2027-01-12T08:30:00Z',
        comments: 3,
        is_mergeable: null,
      },
      needs: ['data.repository.pullRequest.mergedAt', 'data.repository.pullRequest.state'],
    },
    pull_requests_by_author: {
      args: { repository: pad, author: 'jane' },
      recording: recorded(
        'what one person proposed',
        token,
        got(`${at}/issues?creator=jane&state=all&sort=created&direction=desc&per_page=100`, [
          given.pullIssue(13),
          issue(12),
        ]),
      ),
      answer: { pull_requests: [pullThread], is_whole: true },
      needs: ['0.html_url'],
    },
    pull_requests_merged: {
      args: { repository: pad, since: '2027-01-05T10:00:00Z' },
      recording: recorded(
        'what was merged since the last release',
        token,
        asked(
          queries.mergedQuery,
          { ...names, base: null, after: null },
          {
            repository: {
              pullRequests: {
                nodes: [
                  given.pulled(41, { state: 'MERGED', mergedAt: '2027-01-11T09:00:00Z' }),
                  given.pulled(38, { state: 'MERGED', mergedAt: '2027-01-08T09:00:00Z' }),
                  given.pulled(30, {
                    state: 'MERGED',
                    mergedAt: '2027-01-04T09:00:00Z',
                    updatedAt: '2027-01-04T09:00:00Z',
                  }),
                ],
                pageInfo: { hasNextPage: true, endCursor: 'cursor-1' },
              },
            },
          },
        ),
      ),
      answer: {
        pull_requests: [
          {
            ...pullAnswer,
            number: 38,
            url: `${page}/pull/38`,
            state: 'merged',
            merged_at: '2027-01-08T09:00:00Z',
          },
          {
            ...pullAnswer,
            number: 41,
            url: `${page}/pull/41`,
            state: 'merged',
            merged_at: '2027-01-11T09:00:00Z',
          },
        ],
        is_whole: true,
      },
      needs: ['data.repository.pullRequests.nodes.0.mergedAt', 'data.repository.pullRequests.nodes.0.title'],
    },
    search_issues: {
      args: { query: 'draw "on a page"', kind: 'issue', created_since: '2027-01-11T00:00:00Z' },
      recording: recorded(
        'issues of others',
        token,
        given.rateLimit,
        got(
          `${api}/search/issues?q=${encodeURIComponent('draw "on a page" is:public is:issue created:>=2027-01-11T00:00:00Z')}&sort=created&order=desc&per_page=100`,
          { total_count: 101, incomplete_results: true, items: [issue(12)] },
          next(`${api}/search/issues?q=x&page=2`),
        ),
      ),
      answer: {
        total: 101,
        is_whole: false,
        threads: [thread],
        next_cursor: `${api}/search/issues?q=x&page=2`,
      },
      needs: ['total_count', 'items.0.repository_url'],
    },
    search_discussions: {
      args: { query: 'draw', created_since: '2027-01-11T00:00:00Z', cursor: 'cursor-1' },
      recording: recorded(
        'discussions of others',
        token,
        asked(
          queries.searchQuery,
          { query: 'draw is:public sort:created-desc created:>=2027-01-11T00:00:00Z', after: 'cursor-1' },
          {
            search: {
              discussionCount: 60,
              nodes: [discussion(21)],
              pageInfo: { hasNextPage: true, endCursor: 'cursor-2' },
            },
          },
        ),
      ),
      answer: { total: 60, threads: [talk], next_cursor: 'cursor-2' },
      needs: ['data.search.discussionCount', 'data.search.nodes.0.category'],
    },
    post: {
      args: { url: `${given.issueUrl}#issuecomment-101` },
      recording: recorded(
        'a reply and what came after it',
        token,
        got(`${at}/issues/12`, issue(12)),
        got(`${at}/issues/comments/101`, comment(101)),
        // The one before it was changed since, so GitHub sends it too.
        got(`${at}/issues/12/comments?since=2027-01-11T08:00:00Z&per_page=100`, [
          comment(100, { created_at: '2027-01-10T09:00:00Z' }),
          comment(101),
          comment(102, {
            user: user('jane'),
            author_association: 'NONE',
            created_at: '2027-01-12T08:00:00Z',
          }),
        ]),
      ),
      answer: {
        state: 'there',
        post: {
          url: monas.url,
          author: 'mona',
          body: monas.body,
          created_at: monas.created_at,
          updated_at: monas.updated_at,
        },
        thread,
        replies: [
          {
            ...monas,
            id: '102',
            url: `${given.issueUrl}#issuecomment-102`,
            created_at: '2027-01-12T08:00:00Z',
            author: 'jane',
            association: 'none',
            is_outside: true,
          },
        ],
        is_whole: true,
      },
      needs: ['1.html_url', '1.created_at'],
    },
    account_activity: {
      args: { login: 'mona', since: '2027-01-10T00:00:00Z' },
      recording: recorded(
        'what mona did in public',
        token,
        got(`${api}/users/mona`, {
          ...user('mona'),
          html_url: 'https://github.com/mona',
          name: 'Mona Lisa',
          email: 'mona@example.com',
          followers: 20,
          public_repos: 8,
          created_at: '2020-01-14T04:33:35Z',
        }),
        got(
          `${api}/users/mona/events/public?per_page=100`,
          [
            {
              id: '9003',
              type: 'IssueCommentEvent',
              repo: { id: 1, name: pad },
              payload: { action: 'created', issue: issue(12), comment: comment(101) },
              public: true,
              created_at: '2027-01-11T08:00:00Z',
            },
            {
              id: '9004',
              type: 'PullRequestEvent',
              repo: { id: 1, name: pad },
              payload: {
                action: 'opened',
                number: 13,
                pull_request: {
                  id: 7013,
                  number: 13,
                  url: `${at}/pulls/13`,
                  head: { ref: 'zoom', sha: made, repo: { id: 1, name: 'pad', url: at } },
                  base: { ref: 'main', sha: head, repo: { id: 1, name: 'pad', url: at } },
                },
              },
              public: true,
              created_at: '2027-01-11T07:00:00Z',
            },
            {
              id: '9002',
              type: 'PushEvent',
              repo: { id: 1, name: pad },
              payload: { ref: 'refs/heads/main', head: made, before: head },
              public: true,
              created_at: '2027-01-10T08:00:00Z',
            },
            {
              id: '9001',
              type: 'WatchEvent',
              repo: { id: 2, name: list },
              payload: { action: 'started' },
              public: true,
              created_at: '2027-01-01T08:00:00Z',
            },
          ],
          next(`${api}/users/mona/events/public?page=2`),
        ),
        got(`${at}/issues/13`, given.pullIssue(13, { body: 'Pad stops no more' })),
      ),
      answer: {
        login: 'mona',
        url: 'https://github.com/mona',
        name: 'Mona Lisa',
        followers: 20,
        public_repositories: 8,
        created_at: '2020-01-14T04:33:35Z',
        events: [
          {
            id: '9003',
            kind: 'issue_comment',
            action: 'created',
            repository: pad,
            number: 12,
            url: monas.url,
            title: thread.title,
            is_written: true,
            text: monas.body,
            created_at: '2027-01-11T08:00:00Z',
          },
          {
            id: '9004',
            kind: 'pull_request',
            action: 'opened',
            repository: pad,
            number: 13,
            url: `${page}/pull/13`,
            title: 'Mend the zoom',
            is_written: true,
            text: 'Pad stops no more',
            created_at: '2027-01-11T07:00:00Z',
          },
          {
            id: '9002',
            kind: 'push',
            action: null,
            repository: pad,
            number: null,
            url: null,
            title: null,
            is_written: false,
            text: null,
            created_at: '2027-01-10T08:00:00Z',
          },
        ],
      },
      needs: ['title', 'number'],
    },
    workflow_runs: {
      args: { repository: pad, workflow: 'install-test.yml' },
      recording: recorded(
        'the runs of the install test',
        token,
        got(`${at}/actions/workflows/install-test.yml/runs?per_page=100`, {
          total_count: 1,
          workflow_runs: [given.run],
        }),
      ),
      answer: {
        runs: [
          {
            id: 900,
            number: 7,
            status: 'completed',
            conclusion: 'failure',
            event: 'release',
            branch: 'v1.4.0',
            head_sha: made,
            url: `${page}/actions/runs/900`,
            created_at: '2027-01-05T10:00:00Z',
            updated_at: '2027-01-05T10:06:00Z',
          },
        ],
        next_cursor: null,
      },
      needs: ['workflow_runs.0.conclusion', 'workflow_runs.0.id'],
    },
    workflow_jobs: {
      args: { repository: pad, run_id: 900 },
      recording: recorded(
        'one job for each system',
        token,
        got(`${at}/actions/runs/900/jobs?filter=latest&per_page=100`, { total_count: 1, jobs: [given.job] }),
      ),
      answer: { jobs: [jobAnswer] },
      needs: ['jobs.0.conclusion', 'jobs.0.labels'],
    },
    workflow_log: {
      args: { repository: pad, job_id: 901 },
      recording: recorded(
        'why it failed',
        token,
        {
          request: { method: 'GET', url: `${at}/actions/jobs/901/logs` },
          response: {
            status: 302,
            headers: { location: 'https://results.blob.core.windows.net/logs/901.txt' },
          },
        },
        {
          request: { method: 'GET', url: 'https://results.blob.core.windows.net/logs/901.txt' },
          response: { status: 200, headers: { 'content-type': 'text/plain' }, text: 'pad: not found' },
        },
        got(`${at}/actions/jobs/901`, given.job),
      ),
      answer: { ...jobAnswer, log: 'pad: not found', is_cut: false },
      needs: ['name', 'conclusion'],
    },
  },
  writes: {
    open_pull_request: {
      args: pullArgs,
      recording: recorded(
        'four files in one pull request',
        token,
        ...before,
        entries(standing),
        ...committed,
        openPull,
      ),
      answer: {
        number: 40,
        url: `${page}/pull/40`,
        branch: 'superseo/install',
        base: 'main',
        head_sha: made,
      },
      found: recorded('it is there', token, got(pullsOf, [pull(40)])),
      not_found: recorded(
        'an old one of that branch',
        token,
        got(pullsOf, [pull(3, { created_at: '2026-11-01T09:00:00Z' })]),
      ),
    },
    close_pull_request: {
      args: { repository: pad, number: 40, comment: note },
      recording: recorded(
        'a note, and closed',
        token,
        got(`${at}/pulls/40`, pull(40)),
        got(`${at}/issues/40/comments?per_page=100`, [comment(101)]),
        call(
          'POST',
          `${at}/issues/40/comments`,
          { body: note },
          comment(110, { body: note, user: user('superseo-example[bot]', 'Bot') }),
          201,
        ),
        call('PATCH', `${at}/pulls/40`, { state: 'closed' }, pull(40, { state: 'closed', closed_at: now })),
      ),
      answer: { number: 40, url: `${page}/pull/40`, closed_at: now },
      found: recorded(
        'it is closed',
        token,
        got(`${at}/pulls/40`, pull(40, { state: 'closed', closed_at: now })),
      ),
      not_found: recorded('it is open', token, got(`${at}/pulls/40`, pull(40))),
    },
    save_release_draft: {
      args: draftArgs,
      recording: recorded(
        'a first draft',
        token,
        got(releasesUrl, [given.release('v1.4.0')]),
        call(
          'POST',
          `${at}/releases`,
          {
            tag_name: 'v1.5.0',
            name: 'Pad 1.5',
            body: 'New pens.',
            draft: true,
            target_commitish: 'main',
          },
          draft,
          201,
        ),
      ),
      answer: { id: 302, url: `${page}/releases/tag/untagged-1`, tag: 'v1.5.0' },
      found: recorded('the draft is there', token, got(releasesUrl, [{ ...draft, body: 'New pens.\r\n' }])),
      not_found: recorded(
        'the draft has the text of before',
        token,
        got(releasesUrl, [{ ...draft, body: 'Pens.' }]),
      ),
    },
    open_list_entry: {
      args: {
        repository: listFork,
        upstream: listTarget,
        base_sha: listHead,
        branch: listBranch,
        title: listed.title,
        body: listed.body,
        files: [{ path: 'README.md', before_sha: fileId, before_line: '- Zebra', insertion: '- Pad' }],
      },
      recording: recorded(
        'append an approved list entry from a member fork',
        got(forkUrl, { full_name: listFork, private: false, parent: { full_name: listTarget } }),
        got(listUrl, { default_branch: 'main' }),
        got(`${listUrl}/commits/main`, { sha: listHead, commit: { tree: { sha: listHead } } }),
        got(`${listUrl}/git/trees/${listHead}`, {
          truncated: false,
          tree: [{ path: 'README.md', mode: '100644', sha: fileId }],
        }),
        got(`${listUrl}/git/blobs/${fileId}`, {
          encoding: 'base64',
          content: Buffer.from('- Zebra').toString('base64'),
        }),
        call(
          'POST',
          `${forkUrl}/git/trees`,
          {
            base_tree: listHead,
            tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: '- Pad\n- Zebra' }],
          },
          { sha: fileId },
          201,
        ),
        call(
          'POST',
          `${forkUrl}/git/commits`,
          { message: listed.title, tree: fileId, parents: [listHead] },
          { sha: fileId },
          201,
        ),
        call(
          'POST',
          `${forkUrl}/git/refs`,
          { ref: `refs/heads/${listBranch}`, sha: fileId },
          { ref: `refs/heads/${listBranch}` },
          201,
        ),
        call(
          'POST',
          `${listUrl}/pulls`,
          { head: `mona:${listBranch}`, base: 'main', title: listed.title, body: listed.body },
          listed,
          201,
        ),
      ),
      answer: { number: 17, url: listed.html_url },
      found: recorded('already opened', got(listFind, [listed])),
      not_found: recorded('not yet opened', got(listFind, [])),
    },
    set_repository_metadata: {
      args: { repository: pad, homepage: 'https://pad.dev', description: 'Notes', topics: ['swift'] },
      recording: recorded(
        'update only public metadata',
        token,
        got(at, {
          full_name: pad,
          archived: false,
          private: false,
          homepage: null,
          description: null,
          topics: ['macos'],
        }),
        call('PATCH', at, { description: 'Notes', homepage: 'https://pad.dev' }, { full_name: pad }),
        call('PUT', `${at}/topics`, { names: ['macos', 'swift'] }, { names: ['macos', 'swift'] }),
        got(at, {
          full_name: pad,
          archived: false,
          private: false,
          homepage: 'https://pad.dev',
          description: 'Notes',
          topics: ['macos', 'swift'],
        }),
      ),
      answer: { repository: pad },
      found: recorded(
        'settings already applied',
        token,
        got(at, {
          full_name: pad,
          archived: false,
          private: false,
          homepage: 'https://pad.dev',
          description: 'Notes',
          topics: ['macos', 'swift'],
        }),
      ),
      not_found: recorded(
        'settings did not change',
        token,
        got(at, {
          full_name: pad,
          archived: false,
          private: false,
          homepage: null,
          description: null,
          topics: [],
        }),
      ),
    },
    set_issue_labels: {
      args: { repository: pad, number: 12, add: ['good first issue'], remove: ['bug', 'old'] },
      recording: recorded(
        'one label on, two off',
        token,
        got(`${at}/labels?per_page=100`, [{ name: 'Good first issue' }, { name: 'bug' }]),
        call('DELETE', `${at}/issues/12/labels/bug`, null, []),
        call('DELETE', `${at}/issues/12/labels/old`, null, { message: 'Label does not exist' }, 404),
        call('POST', `${at}/issues/12/labels`, { labels: ['good first issue'] }, [
          { name: 'Good first issue' },
        ]),
        got(`${at}/issues/12/labels?per_page=100`, [{ name: 'Good first issue' }]),
      ),
      answer: { labels: ['Good first issue'] },
    },
    reply_to_issue: {
      args: { repository: pad, number: 12, body: thanks },
      recording: recorded(
        'a reply of mona',
        call('POST', `${at}/issues/12/comments`, { body: thanks }, comment(120, { body: thanks }), 201),
      ),
      answer: { id: '120', url: `${given.issueUrl}#issuecomment-120` },
      found: recorded(
        'it is there',
        got(commentsSince, [
          comment(119, { body: thanks, user: user('jane'), created_at: now }),
          comment(120, { body: `${thanks}\r\n`, user: user('Mona'), created_at: now }),
        ]),
      ),
      not_found: recorded(
        'only an old one',
        got(commentsSince, [comment(90, { body: thanks, created_at: '2027-01-01T08:00:00Z' })]),
      ),
    },
    open_issue: {
      args: { repository: pad, ...post },
      recording: recorded(
        'an issue of mona',
        call('POST', `${at}/issues`, post, issue(50, { ...post, user: user('mona'), created_at: now }), 201),
      ),
      answer: { number: 50, url: `${page}/issues/50` },
      found: recorded(
        'it is there',
        got(issuesOfMona, [issue(50, { ...post, user: user('mona'), created_at: now }), issue(12)]),
      ),
      not_found: recorded('it is not there', got(issuesOfMona, [issue(12, post)])),
    },
    reply_to_discussion: {
      args: { repository: pad, number: 21, body: thanks, reply_to: 'DC_1' },
      recording: recorded(
        'a reply below a comment',
        asked(
          queries.replyTargetQuery,
          { ...names, number: 21, id: 'DC_1' },
          { repository: { discussion: { id: 'D_21' } }, node: { id: 'DC_1', replyTo: null } },
        ),
        asked(
          queries.addCommentMutation,
          { input: { discussionId: 'D_21', body: thanks, replyToId: 'DC_1' } },
          { addDiscussionComment: { comment: { id: 'DC_9', url: mineUrl } } },
        ),
      ),
      answer: { id: 'DC_9', url: mineUrl },
      found: recorded(
        'it is there',
        asked(
          queries.ownRepliesQuery,
          { id: 'DC_1' },
          {
            node: { replies: { nodes: [given.mine('DC_9', thanks)] }, replyTo: null },
          },
        ),
      ),
      not_found: recorded(
        'somebody else said the same',
        asked(
          queries.ownRepliesQuery,
          { id: 'DC_1' },
          {
            node: {
              replies: { nodes: [given.mine('DC_9', thanks, { viewerDidAuthor: false })] },
              replyTo: null,
            },
          },
        ),
      ),
    },
    open_discussion: {
      args: { repository: pad, category: 'ideas', ...post },
      recording: recorded(
        'a discussion of mona',
        asked(
          queries.categoryQuery,
          { ...names, category: 'ideas' },
          { repository: { id: 'R_1', discussionCategory: { id: 'DIC_1' } } },
        ),
        asked(
          queries.createDiscussionMutation,
          { input: { repositoryId: 'R_1', categoryId: 'DIC_1', ...post } },
          { createDiscussion: { discussion: { number: 23, url: `${page}/discussions/23` } } },
        ),
      ),
      answer: { number: 23, url: `${page}/discussions/23` },
      found: recorded(
        'it is there',
        asked(queries.ownDiscussionsQuery, names, {
          repository: {
            discussions: {
              nodes: [
                given.mine('D_23', post.body, {
                  number: 23,
                  title: post.title,
                  url: `${page}/discussions/23`,
                }),
              ],
            },
          },
        }),
      ),
      not_found: recorded(
        'it is not there',
        asked(queries.ownDiscussionsQuery, names, { repository: { discussions: { nodes: [] } } }),
      ),
    },
  },
});

// ----------------------------------------------------------------------------------- what the suite leaves

interface Of {
  readonly credential?: Record<string, unknown>;
  readonly app?: Record<string, unknown>;
  readonly connection?: Partial<ConnectionFacts> | null;
}
function setUp(exchanges: readonly Exchange[], of: Of = {}) {
  const clock = createTestClock();
  const played = replay({ name: 'a case', exchanges: [...exchanges] });
  const kept: Exchange[] = [];
  const { context } = createContext(
    {
      fetch: played.fetch,
      rates: { take: async () => ({ ok: true }) },
      clock,
      ids: createTestIds(),
      mints: createMintCache(),
    },
    connector,
    {
      orgId: 'a0000000-0000-4000-8000-000000000000',
      connection:
        of.connection === null
          ? null
          : {
              id: 'a0000000-0000-4000-8000-000000000001',
              host: '',
              can_write: true,
              ...connection,
              ...of.connection,
            },
      credential: of.credential ?? installed,
      app: of.app ?? app,
      capture: {
        keep: async (exchange) => {
          kept.push(exchange);
        },
        finish: async () => null,
      },
    },
  );
  const run = <Result>(work: (context: ConnectorContext) => Promise<Result>) => drive(clock, work(context));
  return { run, played, kept };
}
/** Runs one operation the way the host does, over the answers in this order. */
async function doing(name: string, args: unknown, exchanges: readonly Exchange[], of: Of = {}) {
  const reads: Record<string, (typeof connector.reads)[keyof typeof connector.reads]> = connector.reads;
  const writes: Record<string, (typeof connector.writes)[keyof typeof connector.writes]> = connector.writes;
  const operation = (reads[name] ?? writes[name]) as unknown as {
    args: { parse(args: unknown): unknown };
    run(context: ConnectorContext, args: unknown, write: { key: string }): Promise<unknown>;
  };
  const { run, played } = setUp(exchanges, of);
  const answer = await run((context) => operation.run(context, operation.args.parse(args), { key: 'key-1' }));
  expect(played.left()).toEqual([]);
  return answer;
}
const refused = (message: string, status = 403, headers = {}) =>
  call('GET', at, null, { message, documentation_url: 'https://docs.github.com/rest' }, status, headers);
const readFacts = (answer: Exchange) => doing('repository', { repository: pad }, [token, answer]);

describe('who calls GitHub', () => {
  test('the App signs for itself, and the installation token goes with everything else', async () => {
    const { run, played } = setUp([
      token,
      got(`${at}/readme`, given.contentOf('README.md', install)),
      given.blobOf(install),
    ]);
    await run((context) =>
      connector.reads.repository_readme.run(context, { repository: pad, ref: undefined }),
    );
    const [first, second] = played.asked;
    const [, jwt = ''] = /^Bearer (.+)$/.exec(first?.headers.get('authorization') ?? '') ?? [];
    const [header = '', claims = '', signature = ''] = jwt.split('.');
    const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString()) as unknown;
    const seconds = Date.parse(now) / 1000;
    expect(read(claims)).toEqual({ iss: 'Iv23liExample', iat: seconds - 60, exp: seconds + 540 });
    expect(read(header)).toMatchObject({ alg: 'RS256' });
    const signed = Buffer.from(`${header}.${claims}`);
    const key = createPublicKey(publicKey);
    expect(verify('sha256', signed, key, Buffer.from(signature, 'base64url'))).toBe(true);
    expect(second?.headers.get('authorization')).toBe(`Bearer ${hidden}`);
    expect(second?.headers.get('x-github-api-version')).toBe('2026-03-10');
    expect(second?.headers.get('accept')).toBe('application/vnd.github+json');
  });

  test('what a member says goes out with the token of that member', async () => {
    const { run, played } = setUp(
      [call('POST', `${at}/issues/12/comments`, { body: thanks }, comment(120), 201)],
      { credential: member },
    );
    const { reply_to_issue: reply } = connector.writes;
    await run((context) => reply.run(context, { repository: pad, number: 12, body: thanks }, { key: 'k' }));
    expect(played.asked[0]?.headers.get('authorization')).toBe(`Bearer ${member.access_token}`);
  });

  test('a member who did not authorize the App says nothing, and no App speaks instead', async () => {
    const args = { repository: pad, number: 12, body: thanks };
    await expect(doing('reply_to_issue', args, [])).rejects.toMatchObject({ kind: 'not_connected' });
    const more = { ...args, number: 21 };
    await expect(doing('reply_to_discussion', more, [])).rejects.toMatchObject({ kind: 'not_connected' });
  });

  test("the platform's own App that is not whole is no fault of the connection", async () => {
    const { private_key: _, ...without } = app;
    const args = { repository: pad };
    const partial = doing('repository', args, [], { app: without });
    await expect(partial).rejects.toMatchObject({ kind: 'app_refused' });
    const broken = doing('repository', args, [], { app: { ...app, private_key: 'no key at all' } });
    await expect(broken).rejects.toMatchObject({
      kind: 'app_refused',
      message: expect.not.stringContaining('no key at all'),
    });
    const wrong = call(
      'POST',
      `${api}/app/installations/4711/access_tokens`,
      null,
      { message: 'A JSON web token could not be decoded' },
      401,
    );
    await expect(doing('repository', args, [wrong])).rejects.toMatchObject({ kind: 'app_refused' });
  });

  test('an installation that is gone or suspended is a refused credential', async () => {
    const url = `${api}/app/installations/4711/access_tokens`;
    const answered = (status: number, message: string) =>
      doing('repository', { repository: pad }, [call('POST', url, null, { message }, status)]);
    await expect(answered(404, 'Not Found')).rejects.toMatchObject({
      kind: 'credential_refused',
      message: expect.stringContaining('Install it again'),
    });
    await expect(answered(403, 'This installation has been suspended')).rejects.toMatchObject({
      kind: 'credential_refused',
      message: expect.stringContaining('suspended'),
    });
  });
});

describe('what GitHub refuses', () => {
  test('the wrong key', async () => {
    await expect(readFacts(refused('Bad credentials', 401))).rejects.toMatchObject({
      kind: 'credential_refused',
    });
  });

  test('the limit of the hour says when it is over', async () => {
    const headers = {
      'x-ratelimit-remaining': '0',
      'x-ratelimit-reset': String(Date.parse(now) / 1000 + 900),
    };
    const limited = readFacts(refused('API rate limit exceeded for installation ID 4711.', 403, headers));
    await expect(limited).rejects.toMatchObject({
      kind: 'rate_limited',
      retry_at: new Date('2027-01-12T09:15:00Z'),
    });
  });

  test('the second limit without a time is given a minute, and GraphQL says it with 200', async () => {
    const minute = new Date('2027-01-12T09:01:00Z');
    const second = readFacts(refused('You have exceeded a secondary rate limit'));
    await expect(second).rejects.toMatchObject({ kind: 'rate_limited', retry_at: minute });
    const inside = call(
      'POST',
      `${api}/graphql`,
      { query: queries.discussionsQuery, variables: { ...names, after: null } },
      { errors: [{ type: 'RATE_LIMITED', message: 'API rate limit exceeded' }] },
    );
    const args = { repository: pad };
    await expect(doing('repository_discussions', args, [token, inside])).rejects.toMatchObject({
      kind: 'rate_limited',
      retry_at: minute,
    });
  });

  test('the searches of a minute that are used up slow nothing else down', async () => {
    const args = { query: 'draw', kind: 'issue' };
    const reset = Date.parse(now) / 1000 + 45;
    const retry_at = new Date('2027-01-12T09:00:45Z');
    const left = (remaining: number) =>
      got(`${api}/rate_limit`, { resources: { search: { limit: 30, remaining, reset } } });
    // Not one more is sent. Without a status it is no news about the connection.
    const none = await doing('search_issues', args, [token, left(0)]).catch((error: unknown) => error);
    expect(none).toMatchObject({ kind: 'rate_limited', retry_at, status: null });
    expect(isAboutConnection(none as ConnectorError)).toBe(false);
    const answer = (message: string, resource: string) =>
      call(
        'GET',
        `${api}/search/issues?q=${encodeURIComponent('draw is:public is:issue')}&sort=created&order=desc&per_page=100`,
        null,
        { message },
        403,
        {
          'x-ratelimit-resource': resource,
          'x-ratelimit-remaining': '0',
          'x-ratelimit-reset': String(reset),
        },
      );
    const search = (message: string, resource: string) =>
      doing('search_issues', args, [token, left(1), answer(message, resource)]).catch(
        (error: unknown) => error,
      );
    const late = await search('API rate limit exceeded for installation ID 4711.', 'search');
    expect(late).toMatchObject({ kind: 'rate_limited', retry_at, status: null });
    // The second limit is one of everything.
    const second = await search('You have exceeded a secondary rate limit', 'search');
    expect(isAboutConnection(second as ConnectorError)).toBe(true);
  });

  test.each([
    ['NOT_FOUND', 'not_found'],
    ['FORBIDDEN', 'forbidden'],
    ['SOMETHING_NEW', 'invalid'],
  ])('GraphQL: %s', async (type, kind) => {
    const query = 'draw';
    const answer = call(
      'POST',
      `${api}/graphql`,
      {
        query: queries.searchQuery,
        variables: { query: 'draw is:public sort:created-desc', after: null },
      },
      { data: null, errors: [{ type, message: 'No' }] },
    );
    await expect(doing('search_discussions', { query }, [token, answer])).rejects.toMatchObject({ kind });
  });

  test('a permission that is missing is told apart from a repository of others', async () => {
    const message = 'Resource not accessible by integration';
    const own = [
      token,
      ...['views'].map((one) => call('GET', `${at}/traffic/${one}`, null, { message }, 403)),
    ];
    await expect(doing('repository_traffic', { repository: pad }, own)).rejects.toMatchObject({
      kind: 'forbidden',
    });
    const others = [token, call('GET', `${api}/repos/${list}/traffic/views`, null, { message }, 403)];
    await expect(doing('repository_traffic', { repository: list }, others)).rejects.toMatchObject({
      kind: 'invalid',
    });
  });

  test('a thread that is locked and a repository that is archived are no fault of the connection', async () => {
    const reply = (message: string, status: number) =>
      doing(
        'reply_to_issue',
        { repository: pad, number: 12, body: thanks },
        [call('POST', `${at}/issues/12/comments`, { body: thanks }, { message }, status)],
        { credential: member },
      );
    const locked = reply('Unable to create comment because issue is locked.', 403);
    await expect(locked).rejects.toMatchObject({ kind: 'invalid' });
    const archived = reply('Repository was archived so is read-only.', 403);
    await expect(archived).rejects.toMatchObject({ kind: 'invalid' });
  });
});

describe('the check and the installation', () => {
  const checked = async (more: object) => {
    const { run } = setUp([
      got(`${api}/app/installations/4711`, given.installation(more)),
      token,
      got(`${api}/installation/repositories?per_page=100`, { repositories: [given.minimal(pad)] }),
      given.rateLimit,
    ]);
    return run((context) => connector.check(context));
  };

  test('says how much of the hour is used and which repositories there are now', async () => {
    expect(await checked({})).toMatchObject({
      quota_used: 0.25,
      scopes: given.scopes,
      resources: [{ ref: pad, name: pad, kind: 'repository' }],
    });
  });

  test('names a permission that is missing, and is silent on what nobody asked for yet', async () => {
    const { capabilities } = await checked({
      permissions: { contents: 'write', issues: 'read', metadata: 'read', pull_requests: 'write' },
    });
    expect(capabilities['traffic.read']).toEqual({
      state: 'refused',
      reason: 'The GitHub App was not given the permission administration (read)',
    });
    expect(capabilities['discussions.read']).toMatchObject({ state: 'refused' });
    expect(capabilities['pull_requests.write']).toEqual({ state: 'works' });
    for (const key of ['labels.write', 'issues.post', 'discussions.post', 'workflows.read']) {
      expect(capabilities).not.toHaveProperty([key]);
    }
  });

  test('a suspended installation is a refused credential', async () => {
    await expect(checked({ suspended_at: '2027-01-11T09:00:00Z' })).rejects.toMatchObject({
      kind: 'credential_refused',
    });
  });

  const { connect } = connector;
  const back = (
    params: Record<string, string>,
    exchanges: Exchange[],
    keep: Record<string, unknown> = { can_write: false },
  ) =>
    setUp(exchanges, { connection: null, credential: keep }).run((context) =>
      connect.finish(context, { params, redirect_uri: 'https://app.superseo.example/back' }),
    );
  const theirs = (...installations: object[]) => [
    given.exchanged({ code: 'the-code' }, given.tokens),
    got(`${api}/user/installations?per_page=100`, { installations }),
    given.ended,
  ];

  test('the person is sent to install the App, with the state', async () => {
    const started = await setUp([], { connection: null }).run((context) =>
      connect.start(context, { redirect_uri: 'https://x.example', state: 'the state', can_write: true }),
    );
    expect(started).toEqual({
      url: 'https://github.com/apps/superseo-example/installations/new?state=the+state',
      keep: { can_write: true },
    });
  });

  test('where the App is installed already, the person authorizes it and is sent back', async () => {
    const start = (installed: { external_id: string | null; account?: string }) =>
      setUp([], { connection: null }).run((context) =>
        connect.start(context, {
          redirect_uri: 'https://app.superseo.example/back',
          state: 'the state',
          can_write: true,
          installed,
        }),
      );
    const { url, keep } = await start({ external_id: '4711' });
    const { origin, pathname, searchParams } = new URL(url);
    expect(`${origin}${pathname}`).toBe('https://github.com/login/oauth/authorize');
    const { verifier } = keep as { verifier: string };
    expect(Object.fromEntries(searchParams)).toEqual({
      client_id: 'Iv23liExample',
      redirect_uri: 'https://app.superseo.example/back',
      state: 'the state',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
    expect(keep).toEqual({ can_write: true, verifier, external_id: '4711' });

    const jane = given.installation({ id: 2, account: { login: 'jane' } });
    const listed = (...installations: object[]) => [
      given.exchanged(
        { code: 'the-code', redirect_uri: 'https://app.superseo.example/back', code_verifier: hidden },
        given.tokens,
      ),
      got(`${api}/user/installations?per_page=100`, { installations }),
      given.ended,
    ];
    const made = [token, got(`${api}/installation/repositories?per_page=100`, { repositories: [] })];
    // GitHub names no installation here, and this person can reach two.
    const code = { code: 'the-code', state: 'the state' };
    const repaired = await back(code, [...listed(jane, given.installation()), ...made], keep);
    expect(repaired).toMatchObject({ external_id: '4711', external_name: 'codonic', can_write: true });
    await expect(back(code, listed(jane), keep)).rejects.toMatchObject({
      kind: 'forbidden',
      message: expect.stringContaining('not installed there any more'),
    });
    const named = (await start({ external_id: null, account: 'Codonic' })).keep;
    const picked = await back(code, [...listed(jane, given.installation()), ...made], named);
    expect(picked).toMatchObject({ external_id: '4711' });
    const any = (await start({ external_id: null })).keep;
    await expect(back(code, listed(jane, given.installation()), any)).rejects.toMatchObject({
      kind: 'invalid',
      message: expect.stringContaining('jane, codonic'),
    });
  });

  test('an installation of somebody else is not taken, though the address names it', async () => {
    const params = { code: 'the-code', installation_id: '9999' };
    await expect(back(params, theirs(given.installation()))).rejects.toMatchObject({
      kind: 'forbidden',
      message: 'GitHub does not say that this installation of the App is yours',
    });
    await expect(back({ installation_id: '4711' }, [])).rejects.toMatchObject({ kind: 'forbidden' });
  });

  test('without an id the only installation is taken, and none or several are said', async () => {
    const code = { code: 'the-code' };
    const one = await back(code, [
      ...theirs(given.installation()),
      token,
      got(`${api}/installation/repositories?per_page=100`, { repositories: [] }),
    ]);
    expect(one).toMatchObject({ external_id: '4711', can_write: false, resources: [] });
    await expect(back(code, theirs())).rejects.toMatchObject({ kind: 'forbidden' });
    const two = theirs(given.installation(), given.installation({ id: 2, account: { login: 'jane' } }));
    await expect(back(code, two)).rejects.toMatchObject({
      kind: 'invalid',
      message: expect.stringContaining('codonic, jane'),
    });
  });

  test('an owner who has to approve, a person who said no, and a code that ended', async () => {
    await expect(back({ setup_action: 'request' }, [])).rejects.toMatchObject({
      kind: 'forbidden',
      message: expect.stringContaining('approve'),
    });
    const denied = { error: 'access_denied', error_description: 'The user has denied access' };
    await expect(back(denied, [])).rejects.toMatchObject({ kind: 'forbidden', message: /denied/ });
    const answered = (error: string) =>
      back({ code: 'the-code' }, [
        given.exchanged({ code: 'the-code' }, { error, error_description: 'No.' }),
      ]);
    await expect(answered('bad_verification_code')).rejects.toMatchObject({ kind: 'credential_refused' });
    await expect(answered('incorrect_client_credentials')).rejects.toMatchObject({ kind: 'app_refused' });
  });

  test('the credential of an installation stays, and a new token shows that it is there', async () => {
    const { run, played } = setUp([token]);
    const renewal = await run((context) => connector.renew(context, { ends_at: null }));
    expect(renewal).toEqual({ credential: installed, expires_at: null, ends_at: null });
    expect(played.left()).toEqual([]);
  });

  test('the App is taken off when a person disconnects, and may be gone already', async () => {
    const url = `${api}/app/installations/4711`;
    for (const answer of [
      given.empty('DELETE', url),
      call('DELETE', url, null, { message: 'Not Found' }, 404),
    ]) {
      const { run, played } = setUp([answer]);
      expect(await run((context) => connector.revoke(context))).toBe(true);
      expect(played.left()).toEqual([]);
    }
  });
});

describe('the authorization of a member', () => {
  test('is offered by the connector', () => {
    expect(connector.member_connect).toBe(memberConnect);
  });

  test('asks for nothing but the person, and keeps the verifier', async () => {
    const { url, keep } = await setUp([], { connection: null }).run((context) =>
      memberConnect.start(context, { redirect_uri: 'https://x.example/back', state: 's', can_write: true }),
    );
    const { searchParams, origin, pathname } = new URL(url);
    expect(`${origin}${pathname}`).toBe('https://github.com/login/oauth/authorize');
    const verifier = String(keep.verifier);
    expect(Object.fromEntries(searchParams)).toEqual({
      client_id: 'Iv23liExample',
      redirect_uri: 'https://x.example/back',
      state: 's',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
  });

  test('gives a credential for the slot of the member', async () => {
    const grant = await setUp(
      [
        given.exchanged(
          { code: 'the-code', redirect_uri: 'https://x.example/back', code_verifier: hidden },
          given.tokens,
        ),
        got(`${api}/user`, { ...user('mona'), email: 'mona@example.com' }),
      ],
      { connection: null, credential: { verifier: 'the-verifier-of-this-consent' } },
    ).run((context) =>
      memberConnect.finish(context, {
        params: { code: 'the-code', state: 's' },
        redirect_uri: 'https://x.example/back',
      }),
    );
    expect(grant).toMatchObject({
      credential: { access_token: hidden, refresh_token: hidden, login: 'mona' },
      expires_at: new Date('2027-01-12T17:00:00Z'),
      external_id: 'mona',
      can_write: true,
    });
  });

  test('that ended for good is asked of the member again', async () => {
    const renew = (credential: Record<string, unknown>, exchanges: Exchange[]) =>
      setUp(exchanges, { credential }).run((context) => connector.renew(context, { ends_at: null }));
    const no = {
      error: 'bad_refresh_token',
      error_description: 'The refresh token is incorrect or expired.',
    };
    const form = { grant_type: 'refresh_token', refresh_token: hidden };
    await expect(renew(member, [given.exchanged(form, no)])).rejects.toMatchObject({
      kind: 'credential_refused',
    });
    await expect(renew({ access_token: 'only-this-one', login: 'mona' }, [])).rejects.toMatchObject({
      kind: 'credential_refused',
    });
  });
});

describe('reading a repository', () => {
  const read = (path: string, answers: Exchange[]) =>
    doing('repository_file', { repository: pad, path }, [token, ...answers]);

  test('what is no file is null, and what is no text has none', async () => {
    expect(await read('gone.md', [given.missing(`${at}/contents/gone.md`)])).toBeNull();
    expect(await read('docs', [file('docs', [given.contentOf('docs/a.md', 'a')])])).toBeNull();
    const module = { ...given.contentOf('pens', ''), submodule_git_url: 'https://x.example/pens.git' };
    expect(await read('pens', [file('pens', module)])).toBeNull();
    const link = { type: 'symlink', target: '../out', path: 'link', sha: head, size: 6 };
    expect(await read('link', [file('link', link)])).toBeNull();
    const binary = given.contentOf('pad.png', '', { content: Buffer.from([0x89, 0, 1]).toString('base64') });
    const bytes = given.blobOf(new Uint8Array([0x89, 0, 1]));
    expect(await read('pad.png', [file('pad.png', binary), bytes])).toMatchObject({
      path: 'pad.png',
      text: null,
    });
  });

  test('over 1 MB a file is taken from its blob, and over 10 MB not at all', async () => {
    const large = (size: number) =>
      file('list.md', given.contentOf('list.md', '', { size, encoding: 'none', content: '' }));
    expect(await read('list.md', [large(2_000_000), given.blobOf('a long list')])).toMatchObject({
      text: 'a long list',
    });
    expect(await read('list.md', [large(20_000_000)])).toMatchObject({ size: 20_000_000, text: null });
  });

  test('no raw file has what GitHub gives to clone a repository or to fetch a file', async () => {
    const clone = 'ABTLWHOULUVAXGTRYU7OC2876QJ2O';
    const fetchable = `https://raw.githubusercontent.com/${pad}/main/a.md?token=ANOTHERTOKEN01`;
    const secret = given.minimal(pad, { private: true, temp_clone_token: clone });
    const content = given.contentOf('a.md', 'a', { download_url: fetchable });
    const cases: [string, object, Exchange[]][] = [
      [
        'repositories',
        {},
        [
          got(`${api}/installation/repositories?per_page=100`, { repositories: [secret] }),
          asked(queries.repositoriesQuery, { ids: ['R_pad'] }, { nodes: [given.listed(pad)] }),
        ],
      ],
      [
        'repository',
        { repository: pad },
        [
          got(at, { ...given.facts, private: true, temp_clone_token: clone, parent: secret }),
          asked(queries.countsQuery, names, { repository: given.counts }),
        ],
      ],
      ['repository_file', { repository: pad, path: 'a.md' }, [file('a.md', content), given.blobOf('a')]],
      ['repository_readme', { repository: pad }, [got(`${at}/readme`, content), given.blobOf('a')]],
    ];
    for (const [name, args, answers] of cases) {
      const { run, kept, played } = setUp([token, ...answers]);
      const { [name]: operation } = connector.reads as unknown as Record<
        string,
        { args: { parse(args: unknown): unknown }; run(context: ConnectorContext, args: unknown): unknown }
      >;
      await run(async (context) => operation?.run(context, operation.args.parse(args)));
      expect(played.left()).toEqual([]);
      // What the answer is made of can still be traced.
      expect(kept).toHaveLength(1);
      expect(JSON.stringify(kept)).not.toMatch(/ABTLWHOUL|ANOTHERTOKEN|temp_clone_token|download_url/);
    }
  });

  test('a path stays inside of the repository', () => {
    const { args } = connector.reads.repository_file;
    for (const path of ['../secrets', '/etc', 'a//b', 'a/./b', '']) {
      expect(args.safeParse({ repository: pad, path }).success).toBe(false);
    }
    for (const repository of ['codonic', 'codonic/..', 'codonic/pad/x', 'co donic/pad']) {
      expect(args.safeParse({ repository, path: 'a' }).success).toBe(false);
    }
  });

  test('a repository, a release and a thread that are not there are null', async () => {
    expect(await readFacts(given.missing(at))).toBeNull();
    const release = { repository: pad, tag: 'v9' };
    const none = [token, given.missing(`${at}/releases/tags/v9`)];
    expect(await doing('repository_release', release, none)).toBeNull();
    const deleted = call('GET', `${at}/issues/12`, null, { message: 'This issue was deleted' }, 410);
    const number = { repository: pad, number: 12 };
    expect(await doing('issue', number, [token, deleted])).toBeNull();
    expect(await doing('post', { url: given.issueUrl }, [token, deleted])).toEqual({
      state: 'gone',
      post: null,
      thread: null,
      replies: [],
      is_whole: true,
    });
    const runs = `${at}/actions/workflows/install-test.yml/runs?per_page=100`;
    const workflow = { repository: pad, workflow: 'install-test.yml' };
    expect(await doing('workflow_runs', workflow, [token, given.missing(runs)])).toBeNull();
  });

  const postAt = (anchor: string, answers: Exchange[], more: object = {}) =>
    doing('post', { url: `${page}/${anchor}`, ...more }, [token, ...answers]);
  const since = (from: string) => `?since=${from}&per_page=100`;

  test('a comment that was deleted is gone, though its thread is there', async () => {
    const answer = await postAt('issues/12#issuecomment-101', [
      got(`${at}/issues/12`, issue(12)),
      given.missing(`${at}/issues/comments/101`),
    ]);
    expect(answer).toMatchObject({ state: 'gone', post: null, thread: { number: 12 }, replies: [] });
    const elsewhere = comment(101, { issue_url: `${at}/issues/112` });
    const other = await postAt('issues/12#issuecomment-101', [
      got(`${at}/issues/12`, issue(12)),
      got(`${at}/issues/comments/101`, elsewhere),
    ]);
    expect(other).toMatchObject({ state: 'gone' });
  });

  test('a new comment on a long issue is found by its number, with what came after it', async () => {
    const late = { created_at: '2027-01-12T07:00:00Z', updated_at: '2027-01-12T07:00:00Z' };
    const url = `${at}/issues/12/comments${since(late.created_at)}`;
    const own = comment(999_999, late);
    const reply = comment(1_000_000, { user: user('jane'), created_at: now });
    const answer = await postAt('issues/12#issuecomment-999999', [
      got(`${at}/issues/12`, issue(12, { comments: 4_000 })),
      got(`${at}/issues/comments/999999`, own),
      got(url, [own, reply]),
    ]);
    expect(answer).toMatchObject({ state: 'there', is_whole: true, replies: [{ id: '1000000' }] });
    // Only what is newer than the last reading.
    const newer = await postAt(
      'issues/12#issuecomment-999999',
      [
        got(`${at}/issues/12`, issue(12)),
        got(`${at}/issues/comments/999999`, own),
        got(`${at}/issues/12/comments${since('2027-01-12T08:59:00Z')}`, [own, reply]),
      ],
      { since: '2027-01-12T08:59:00Z' },
    );
    expect(newer).toMatchObject({ state: 'there', replies: [{ id: '1000000' }] });
  });

  test('a comment that a moderator hid is told from one that stands', async () => {
    const hiddenOne = comment(101, { minimized: { reason: 'spam' } });
    const answer = await postAt('issues/12#issuecomment-101', [
      got(`${at}/issues/12`, issue(12)),
      got(`${at}/issues/comments/101`, hiddenOne),
      got(`${at}/issues/12/comments${since('2027-01-11T08:00:00Z')}`, [hiddenOne]),
    ]);
    expect(answer).toMatchObject({ state: 'hidden', post: { body: monas.body } });
  });

  test('a review and a line of the code are found by their numbers', async () => {
    const at13 = got(`${at}/issues/13`, given.pullIssue(13));
    const line = (id: number, more: object = {}) =>
      comment(id, {
        html_url: `${page}/pull/13#discussion_r${id}`,
        pull_request_url: `${at}/pulls/13`,
        in_reply_to_id: 90,
        ...more,
      });
    const lines = `${at}/pulls/13/comments`;
    const beside = await postAt('pull/13#discussion_r91', [
      at13,
      got(`${at}/pulls/comments/91`, line(91)),
      got(`${lines}${since('2027-01-11T08:00:00Z')}`, [line(91), line(92), line(93, { in_reply_to_id: 80 })]),
    ]);
    expect(beside).toMatchObject({ state: 'there', replies: [{ id: '92' }], is_whole: true });
    const from = since('2027-01-11T07:00:00Z');
    const review = await postAt('pull/13#pullrequestreview-80', [
      at13,
      got(`${at}/pulls/13/reviews/80`, given.review),
      got(`${at}/issues/13/comments${from}`, [comment(101)]),
      got(`${at}/pulls/13/reviews?per_page=100`, [given.review]),
      got(`${lines}${from}`, []),
    ]);
    expect(review).toMatchObject({ state: 'there', replies: [{ id: '101' }] });
  });

  const talked = (nodes: object[], before: string | null = null, more: object = given.firstPage) =>
    asked(
      queries.discussionQuery,
      { ...names, number: 21, before },
      { repository: { discussion: { ...discussion(21), thread: { nodes, pageInfo: more } } } },
    );
  const { above } = given;

  test('below a comment of a discussion only its own replies count', async () => {
    const answer = await postAt('discussions/21#discussioncomment-7', [
      talked([above(said('DC_1', 7), said('DC_2', 8)), above(said('DC_3', 9))]),
    ]);
    expect(answer).toMatchObject({
      state: 'there',
      post: { body: 'Every morning' },
      replies: [{ id: 'DC_2' }],
    });
  });

  test('a discussion is read from its end, and what was not looked through is no comment that is gone', async () => {
    const older = (cursor: string) => ({ hasPreviousPage: true, startCursor: cursor });
    const found = await postAt('discussions/21#discussioncomment-7', [
      talked([above(said('DC_9', 99))], null, older('c1')),
      // The page before this one is not asked for.
      talked([above(said('DC_1', 7))], 'c1', older('c2')),
    ]);
    expect(found).toMatchObject({ state: 'there', is_whole: true });
    const pages = Array.from({ length: 40 }, (_, index) =>
      talked(
        [above(said(`DC_${index}`, 100 + index))],
        index === 0 ? null : `c${index}`,
        older(`c${index + 1}`),
      ),
    );
    expect(await postAt('discussions/21#discussioncomment-7', pages)).toMatchObject({
      state: 'unknown',
      post: null,
      is_whole: false,
    });
    expect(await postAt('discussions/21#discussioncomment-7', [talked([])])).toMatchObject({
      state: 'gone',
      is_whole: true,
    });
  });

  test('a comment of a discussion that was deleted is gone, and one that was hidden is said to be', async () => {
    const nodes = [
      above(said('DC_1', 7, { deletedAt: now, body: '', author: null }), said('DC_2', 8)),
      above(said('DC_3', 9, { isMinimized: true })),
    ];
    expect(await postAt('discussions/21#discussioncomment-7', [talked(nodes)])).toMatchObject({
      state: 'gone',
      post: null,
    });
    expect(await postAt('discussions/21#discussioncomment-9', [talked(nodes)])).toMatchObject({
      state: 'hidden',
      post: { author: 'mona' },
    });
    const whole = await doing('discussion', { repository: pad, number: 21 }, [token, talked(nodes)]);
    expect(whole).toMatchObject({
      comments: [
        { id: 'DC_2', reply_to: 'DC_1', is_hidden: false },
        { id: 'DC_3', is_hidden: true },
      ],
    });
  });

  test('the replies after the first hundred are read too, or are said to be missing', async () => {
    const hundred = (from: number) =>
      Array.from({ length: 100 }, (_, index) => said(`DR_${from + index}`, from + index));
    const on = (endCursor: string) => ({ hasNextPage: true, endCursor });
    const long = {
      ...said('DC_1', 7),
      replies: { nodes: hundred(1_000), pageInfo: on('r1') },
    };
    const more = (after: string, nodes: object[], pageInfo: object) =>
      asked(queries.repliesQuery, { id: 'DC_1', after }, { node: { replies: { nodes, pageInfo } } });
    const args = { repository: pad, number: 21 };
    const all = (await doing('discussion', args, [
      token,
      talked([long]),
      more('r1', hundred(2_000), on('r2')),
      more('r2', [said('DR_3000', 3_000)], given.lastPage),
    ])) as { comments: object[]; is_whole: boolean };
    expect(all.comments).toHaveLength(202);
    expect(all.is_whole).toBe(true);

    const endless = Array.from({ length: 10 }, (_, index) => more(`r${index + 1}`, [], on(`r${index + 2}`)));
    expect(await doing('discussion', args, [token, talked([long]), ...endless])).toMatchObject({
      is_whole: false,
    });
    const vanished = call(
      'POST',
      `${api}/graphql`,
      { query: queries.repliesQuery, variables: { id: 'DC_1', after: 'r1' } },
      { data: { node: null }, errors: [{ type: 'NOT_FOUND', message: 'Could not resolve to a node' }] },
    );
    expect(await doing('discussion', args, [token, talked([long]), vanished])).toMatchObject({
      thread: { number: 21 },
    });
    const last = 'discussions/21#discussioncomment-9000';
    expect(await postAt(last, [talked([long]), ...endless])).toMatchObject({ state: 'unknown' });
  });

  test('an account wrote what it opened and said, and not what it closed or labelled', async () => {
    const event = (id: number, type: string, payload: object) => ({
      id: String(id),
      type,
      repo: { id: 1, name: pad },
      payload,
      created_at: now,
    });
    const minimal = (number: number) => ({ number, pull_request: { id: number, number, url: 'x' } });
    const review = { ...given.review, body: null };
    const { events } = (await doing('account_activity', { login: 'mona' }, [
      token,
      got(`${api}/users/mona`, {
        ...user('mona'),
        html_url: `${given.web}/mona`,
        name: null,
        followers: 0,
        public_repos: 0,
        created_at: now,
      }),
      got(`${api}/users/mona/events/public?per_page=100`, [
        event(1, 'IssuesEvent', { action: 'opened', issue: issue(12) }),
        event(2, 'IssuesEvent', { action: 'closed', issue: issue(12) }),
        event(3, 'PullRequestEvent', { action: 'closed', ...minimal(13) }),
        event(4, 'PullRequestReviewEvent', { action: 'created', review, ...minimal(13) }),
        event(5, 'PullRequestEvent', { action: 'opened', ...minimal(14) }),
        event(6, 'IssueCommentEvent', { action: 'deleted', issue: issue(12), comment: comment(101) }),
      ]),
      given.missing(`${at}/issues/14`),
    ])) as { events: object[] };
    expect(events).toMatchObject([
      { is_written: true, text: thread.body, title: thread.title, number: 12, url: given.issueUrl },
      { is_written: false, text: null, title: thread.title },
      { is_written: false, text: null, number: 13, url: `${page}/pull/13` },
      { is_written: false, text: null, number: 13, url: given.review.html_url },
      // It wrote something, and GitHub does not say what any more.
      { is_written: true, text: null, number: 14, url: `${page}/pull/14` },
      { is_written: false, text: null, number: 12 },
    ]);
  });

  test('a log that GitHub dropped is null, and a long one keeps its end', async () => {
    const logs = `${at}/actions/jobs/901/logs`;
    const args = { repository: pad, job_id: 901 };
    const job = got(`${at}/actions/jobs/901`, given.job);
    const gone = call('GET', logs, null, { message: 'Gone' }, 410);
    expect(await doing('workflow_log', args, [token, gone, job])).toMatchObject({ log: null });
    const long: Exchange = {
      request: { method: 'GET', url: logs },
      response: {
        status: 200,
        headers: { 'content-type': 'text/plain' },
        text: `${'.'.repeat(200_000)}the end`,
      },
    };
    const cut = (await doing('workflow_log', args, [token, long, job])) as { log: string };
    expect(cut).toMatchObject({ is_cut: true });
    expect(cut.log).toHaveLength(200_000);
    expect(cut.log.endsWith('the end')).toBe(true);
  });
});

describe('changing a repository', () => {
  test('nothing is changed where the App was not installed, or without the permission', async () => {
    const elsewhere = doing('open_pull_request', { ...pullArgs, repository: list }, []);
    await expect(elsewhere).rejects.toMatchObject({ kind: 'invalid' });
    const reply = { repository: list, number: 1, body: thanks };
    await expect(doing('reply_to_issue', reply, [], { credential: member })).rejects.toMatchObject({
      kind: 'invalid',
    });
    const workflow = {
      ...pullArgs,
      files: [{ path: '.github/workflows/install-test.yml', text: 'on: push' }],
    };
    const scopes = given.scopes.filter((one) => one !== 'workflows:write');
    await expect(doing('open_pull_request', workflow, [], { connection: { scopes } })).rejects.toMatchObject({
      kind: 'read_only',
      message: expect.stringContaining('workflows'),
    });
  });

  const pulling = (args: object, exchanges: Exchange[]) =>
    doing('open_pull_request', { ...pullArgs, ...args }, [token, ...exchanges]);

  test('a file that changed since it was read, or is a link, is left alone', async () => {
    const [readme] = standing.e0.entries;
    const other = { ...standing, e0: { entries: [{ ...readme, oid: '9'.repeat(40) }] } };
    await expect(pulling({}, [...before, entries(other)])).rejects.toMatchObject({
      kind: 'invalid',
      message: 'README.md has changed since it was read. Read it again',
    });
    const link = { ...standing, e1: { entries: [{ name: 'install.sh', mode: 0o120000, oid: head }] } };
    await expect(pulling({}, [...before, entries(link)])).rejects.toMatchObject({ kind: 'invalid' });
  });

  test('files that are so already make no pull request', async () => {
    const oid = createHash('sha1').update(`blob ${script.length}\0${script}`).digest('hex');
    const same = asked(
      queries.entriesQuery(1),
      { ...names, e0: `${head}:` },
      { repository: { e0: { entries: [{ name: 'run.sh', mode: 0o100755, oid }] } } },
    );
    const args = {
      files: [
        { path: 'run.sh', text: script },
        { path: 'gone.txt', is_deleted: true },
      ],
    };
    await expect(pulling(args, [...before, same])).rejects.toMatchObject({
      kind: 'invalid',
      message: 'These files are as they should be already',
    });
  });

  const compared = `${at}/compare/main...superseo/install`;
  const branch = (sha = made) => got(`${at}/git/ref/heads/superseo/install`, { object: { sha } });
  const mine = { sha: made, author: user('superseo-example[bot]', 'Bot') };
  const leftover = (commits: object[], pulls: object[] = []) => [
    got(at, given.facts),
    branch(),
    got(pullsOf, pulls),
    ...(pulls.length > 0 ? [] : [got(compared, { total_commits: commits.length, commits })]),
  ];

  test('a branch that an earlier try left gets the files as they are now', async () => {
    const [facts, , ...onMain] = before;
    expect(facts).toBeDefined();
    const again = 'c'.repeat(40);
    const [blob, tree, commit] = committed;
    const asWas = (tree?.request.body ?? { tree: [] }) as { tree: object[] };
    const corrected = {
      ...tree,
      request: {
        ...tree?.request,
        body: {
          base_tree: 'e'.repeat(40),
          tree: [
            { path: 'README.md', mode: '100644', type: 'blob', content: 'CORRECTED' },
            ...asWas.tree.slice(1),
          ],
        },
      },
    } as Exchange;
    const moved = call(
      'PATCH',
      `${at}/git/refs/heads/superseo/install`,
      { sha: again, force: true },
      { ref: 'refs/heads/superseo/install', object: { sha: again } },
    );
    const newFiles = [{ ...files[0], text: 'CORRECTED' }, ...files.slice(1)];
    const steps = [
      ...leftover([mine]),
      ...onMain,
      entries(standing),
      blob,
      corrected,
      { ...commit, response: { ...commit?.response, json: { sha: again } } },
    ] as Exchange[];
    const opened = await pulling({ files: newFiles }, [...steps, branch(), moved, openPull]);
    expect(opened).toMatchObject({ number: 40 });
    // Somebody wrote on it in the meantime.
    await expect(pulling({ files: newFiles }, [...steps, branch('9'.repeat(40))])).rejects.toMatchObject({
      kind: 'invalid',
      message: 'codonic/pad has a branch superseo/install already',
    });
    // What was read before is held against the base here too.
    const [readme] = standing.e0.entries;
    const other = { ...standing, e0: { entries: [{ ...readme, oid: '9'.repeat(40) }] } };
    await expect(pulling({}, [...leftover([mine]), ...onMain, entries(other)])).rejects.toMatchObject({
      message: 'README.md has changed since it was read. Read it again',
    });
  });

  test('a branch of somebody else is not touched', async () => {
    const janes = { sha: made, author: user('jane') };
    for (const commits of [[], [janes], [mine, janes], [{ ...mine, author: null }]]) {
      await expect(pulling({}, leftover(commits))).rejects.toMatchObject({
        kind: 'invalid',
        message: 'codonic/pad has a branch superseo/install already',
      });
    }
    // One that a pull request came from has been seen by people.
    await expect(pulling({}, leftover([mine], [pull(3, { state: 'closed' })]))).rejects.toMatchObject({
      kind: 'invalid',
    });
    await expect(pulling({ branch: 'main' }, [got(at, given.facts)])).rejects.toMatchObject({
      kind: 'invalid',
    });
  });

  test('names of branches and files that git does not take are refused before', () => {
    const { args } = connector.writes.open_pull_request;
    const takes = (more: object) => args.safeParse({ ...pullArgs, ...more }).success;
    expect(takes({})).toBe(true);
    for (const branch of ['-x', 'a..b', 'a b', '/a', 'a/', 'a.lock', 'a/.b']) {
      expect(takes({ branch })).toBe(false);
    }
    expect(takes({ files: [{ path: '.git/config', text: 'x' }] })).toBe(false);
    expect(takes({ files: [files[0], files[0]] })).toBe(false);
  });

  const closing = (exchanges: Exchange[]) =>
    doing('close_pull_request', { repository: pad, number: 40, comment: note }, [token, ...exchanges]);

  test('the note is written once, and only on what the platform opened', async () => {
    const own = user('superseo-example[bot]', 'Bot');
    const patch = call(
      'PATCH',
      `${at}/pulls/40`,
      { state: 'closed' },
      pull(40, { state: 'closed', closed_at: now }),
    );
    const told = got(`${at}/issues/40/comments?per_page=100`, [comment(110, { body: note, user: own })]);
    expect(await closing([got(`${at}/pulls/40`, pull(40)), told, patch])).toMatchObject({ closed_at: now });
    for (const more of [
      { user: user('jane') },
      { user: user('dependabot[bot]', 'Bot') },
      { state: 'closed', merged_at: now },
    ]) {
      await expect(closing([got(`${at}/pulls/40`, pull(40, more))])).rejects.toMatchObject({
        kind: 'invalid',
      });
    }
  });

  test('a draft is changed in its place, and a published release never', async () => {
    const json = {
      tag_name: 'v1.5.0',
      name: 'Pad 1.5',
      body: 'New pens.',
      draft: true,
      target_commitish: 'main',
    };
    const changed = call('PATCH', `${at}/releases/302`, json, draft);
    const held = got(releasesUrl, [{ ...draft, body: 'Pens.\r\n' }]);
    const args = { ...draftArgs, replaces: { name: 'Pad 1.5', body: 'Pens.' } };
    expect(await doing('save_release_draft', args, [token, held, changed])).toMatchObject({ id: 302 });
    const published = got(releasesUrl, [given.release('v1.5.0')]);
    await expect(doing('save_release_draft', draftArgs, [token, published])).rejects.toMatchObject({
      kind: 'invalid',
    });
  });

  test('a draft that the maintainer wrote or edited is left alone', async () => {
    const save = (there: object, more: object = {}) =>
      doing('save_release_draft', { ...draftArgs, ...more }, [token, got(releasesUrl, [there])]);
    const last = { replaces: { name: 'Pad 1.5', body: 'Pens.' } };
    // Her own, also with the very words.
    for (const body of ['Her own words', 'Pens.', 'New pens.']) {
      await expect(save({ ...draft, author: user('mona'), body }, last)).rejects.toMatchObject({
        kind: 'invalid',
        message: expect.stringContaining('The maintainer has a draft for v1.5.0'),
      });
    }
    for (const edited of [{ body: 'Pens, and thanks to Jane.' }, { name: 'Pad 1.5: pens', body: 'Pens.' }]) {
      await expect(save({ ...draft, ...edited }, last)).rejects.toMatchObject({
        kind: 'invalid',
        message: expect.stringContaining('left as it is'),
      });
    }
    await expect(save({ ...draft, body: 'Pens.' })).rejects.toMatchObject({ kind: 'invalid' });
  });

  test('a label that the repository does not have is not made', async () => {
    const args = { repository: pad, number: 12, add: ['new'] };
    const labels = got(`${at}/labels?per_page=100`, [{ name: 'bug' }]);
    await expect(doing('set_issue_labels', args, [token, labels])).rejects.toMatchObject({
      kind: 'invalid',
      message: 'codonic/pad has no label new',
    });
    const none = { repository: pad, number: 12 };
    expect(connector.writes.set_issue_labels.args.safeParse(none).success).toBe(false);
  });

  test('an answer on a discussion itself, and a category that is not there', async () => {
    const as = { credential: member };
    const reply = { repository: pad, number: 21, body: thanks };
    const exchanges = [
      asked(
        queries.discussionIdQuery,
        { ...names, number: 21 },
        { repository: { discussion: { id: 'D_21' } } },
      ),
      asked(
        queries.addCommentMutation,
        { input: { discussionId: 'D_21', body: thanks } },
        { addDiscussionComment: { comment: { id: 'DC_9', url: mineUrl } } },
      ),
    ];
    expect(await doing('reply_to_discussion', reply, exchanges, as)).toEqual({ id: 'DC_9', url: mineUrl });
    const found = asked(
      queries.ownCommentsQuery,
      { ...names, number: 21 },
      { repository: { discussion: { comments: { nodes: [given.mine('DC_9', thanks)] } } } },
    );
    const { reply_to_discussion: write } = connector.writes;
    const again = await setUp([found], as).run(async (context) =>
      write.find?.(context, reply, { key: 'k', since: context.clock.now() }),
    );
    expect(again).toEqual({ id: 'DC_9', url: mineUrl });
    // A reply is answered below the comment that it stands under itself.
    const below = [
      asked(
        queries.replyTargetQuery,
        { ...names, number: 21, id: 'DC_2' },
        { repository: { discussion: { id: 'D_21' } }, node: { id: 'DC_2', replyTo: { id: 'DC_1' } } },
      ),
      asked(
        queries.addCommentMutation,
        { input: { discussionId: 'D_21', body: thanks, replyToId: 'DC_1' } },
        { addDiscussionComment: { comment: { id: 'DC_9', url: mineUrl } } },
      ),
    ];
    const toReply = { ...reply, reply_to: 'DC_2' };
    expect(await doing('reply_to_discussion', toReply, below, as)).toEqual({ id: 'DC_9', url: mineUrl });
    const beside = asked(
      queries.ownRepliesQuery,
      { id: 'DC_2' },
      {
        node: {
          replies: { nodes: [] },
          replyTo: { replies: { nodes: [given.mine('DC_9', thanks)] } },
        },
      },
    );
    const sentBefore = await setUp([beside], as).run(async (context) =>
      write.find?.(context, toReply, { key: 'k', since: context.clock.now() }),
    );
    expect(sentBefore).toEqual({ id: 'DC_9', url: mineUrl });
    const none = asked(
      queries.categoryQuery,
      { ...names, category: 'nothing' },
      { repository: { id: 'R_1', discussionCategory: null } },
    );
    const args = { repository: pad, category: 'nothing', ...post };
    await expect(doing('open_discussion', args, [none], as)).rejects.toMatchObject({ kind: 'invalid' });
  });
});

describe('a notice of GitHub', () => {
  const signed = (body: string, secret = app.webhook_secret) =>
    `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  const sent = (event: string, payload: object, more: Record<string, string> = {}) => {
    const text = JSON.stringify(payload);
    const headers = new Headers({
      'x-github-event': event,
      'x-github-delivery': 'delivery-1',
      'x-hub-signature-256': signed(text),
      ...more,
    });
    return readNotice({ headers, body: Buffer.from(text), app });
  };
  const envelope = {
    installation: { id: 4711 },
    repository: { full_name: pad, stargazers_count: 413 },
    sender: user('jane'),
  };
  const about = { delivery_id: 'delivery-1', installation_id: '4711', repository: pad };

  test("GitHub's own example of a signature is right", () => {
    const signature = 'sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17';
    const body = Buffer.from('Hello, World!');
    expect(isSigned(body, signature, "It's a Secret to Everybody")).toBe(true);
    expect(isSigned(Buffer.from('Hello, World'), signature, "It's a Secret to Everybody")).toBe(false);
    expect(isSigned(body, signature, 'another')).toBe(false);
    expect(isSigned(body, null, 'another')).toBe(false);
  });

  test('without the right signature nothing of it is read', () => {
    const wrong = { 'x-hub-signature-256': signed('{}', 'another secret') };
    expect(sent('ping', {}, wrong)).toMatchObject({ ok: false, reason: 'unsigned' });
    const none = readNotice({
      headers: new Headers({ 'x-hub-signature-256': signed('{}', '') }),
      body: Buffer.from('{}'),
      app: {},
    });
    expect(none).toMatchObject({ ok: false, reason: 'unsigned' });
  });

  test.each<[string, string, object, object]>([
    ['ping', 'ping', { zen: 'Keep it logically awesome.', hook_id: 1 }, { kind: 'ping' }],
    [
      'installation',
      'an installation that is suspended',
      { action: 'suspend', installation: given.installation() },
      { kind: 'installation', change: 'suspended', scopes: given.scopes },
    ],
    [
      'installation',
      'an installation that is gone',
      { action: 'deleted', installation: given.installation() },
      { kind: 'installation', change: 'removed' },
    ],
    [
      'installation_repositories',
      'another repository',
      { action: 'added', repositories_added: [{ full_name: 'codonic/pens' }], repositories_removed: [] },
      { kind: 'installation_repositories', added: ['codonic/pens'], removed: [] },
    ],
    [
      'repository',
      'another name',
      { action: 'renamed', changes: { repository: { name: { from: 'notes' } } } },
      { kind: 'repository', change: 'renamed', before: 'codonic/notes' },
    ],
    [
      'repository',
      'another owner',
      { action: 'transferred', changes: { owner: { from: { user: { login: 'jane' } } } } },
      { kind: 'repository', change: 'transferred', before: 'jane/pad' },
    ],
    [
      'star',
      'a star',
      { action: 'created', starred_at: now },
      { kind: 'star', change: 'given', stars: 413, at: now },
    ],
    [
      'release',
      'a release',
      { action: 'published', release: given.release('v1.4.0') },
      { kind: 'release', change: 'published', tag: 'v1.4.0', is_draft: false },
    ],
    [
      'issues',
      'an issue',
      { action: 'opened', issue: issue(12) },
      { kind: 'thread', change: 'opened', thread },
    ],
    [
      'pull_request',
      'a pull request that is merged',
      { action: 'closed', pull_request: { ...pull(40, { merged_at: now, state: 'closed' }), comments: 3 } },
      {
        kind: 'thread',
        change: 'closed',
        thread: { kind: 'pull_request', repository: pad, number: 40, state: 'merged', comments: 3 },
      },
    ],
    [
      'issue_comment',
      'a comment on a pull request',
      { action: 'created', issue: given.pullIssue(13), comment: comment(101) },
      { kind: 'comment', change: 'created', on: 'pull_request', number: 13, comment: monas },
    ],
    [
      'discussion',
      'a discussion',
      {
        action: 'created',
        discussion: {
          ...issue(21, { html_url: `${page}/discussions/21` }),
          category: { name: 'Q&A', is_answerable: true },
          answer_html_url: null,
        },
      },
      {
        kind: 'thread',
        change: 'created',
        thread: { kind: 'discussion', number: 21, category: 'Q&A', is_answered: false },
      },
    ],
    [
      'discussion_comment',
      'a comment on a discussion',
      {
        action: 'created',
        discussion: { number: 21 },
        comment: { ...comment(7), node_id: 'DC_7', parent_id: null },
      },
      {
        kind: 'comment',
        on: 'discussion',
        number: 21,
        comment: { id: 'DC_7', author: 'mona', reply_to: null },
        parent_id: null,
      },
    ],
    [
      'discussion_comment',
      'a reply below a comment',
      {
        action: 'created',
        discussion: { number: 21 },
        comment: { ...comment(8), node_id: 'DC_8', parent_id: 7 },
      },
      { kind: 'comment', on: 'discussion', number: 21, comment: { id: 'DC_8' }, parent_id: '7' },
    ],
    [
      'workflow_run',
      'a run that ended',
      { action: 'completed', workflow_run: given.run },
      {
        kind: 'workflow_run',
        change: 'completed',
        run_id: 900,
        workflow: '.github/workflows/install-test.yml',
        conclusion: 'failure',
      },
    ],
    [
      'push',
      'commits on a branch',
      { ref: 'refs/heads/docs/new', after: made, before: head, deleted: false },
      { kind: 'push', branch: 'docs/new', head_sha: made },
    ],
    ['push', 'a tag', { ref: 'refs/tags/v1', after: made, deleted: false }, { kind: 'other' }],
    ['installation_target', 'what nobody acts on', { action: 'renamed' }, { kind: 'other' }],
  ])('%s: %s', (event, _, payload, notice) => {
    const read = sent(event, { ...envelope, ...payload });
    expect(read).toMatchObject({ ok: true, notice: { ...about, event, ...notice } });
  });

  test('a member who took the authorization back is named, with no installation', () => {
    const read = sent('github_app_authorization', { action: 'revoked', sender: user('mona') });
    expect(read).toMatchObject({
      ok: true,
      notice: { kind: 'authorization_revoked', login: 'mona', installation_id: null, repository: null },
    });
  });

  test('who gave a star is not in what comes out', () => {
    const read = sent('star', { ...envelope, action: 'deleted', starred_at: null });
    expect(read).toMatchObject({ notice: { change: 'taken_back', at: null } });
    expect(JSON.stringify(read)).not.toContain('jane');
  });

  test('one of another form is said, with the name of the field and nothing it holds', () => {
    const read = sent('issues', { ...envelope, action: 'opened', issue: issue(12, { title: 7 }) });
    expect(read).toMatchObject({
      ok: false,
      reason: 'unreadable',
      message: expect.stringContaining('issue.title'),
    });
    expect(JSON.stringify(read)).not.toContain('tablet');
    const text = '{"action":';
    const broken = readNotice({
      headers: new Headers({
        'x-github-event': 'issues',
        'x-github-delivery': 'delivery-1',
        'x-hub-signature-256': signed(text),
      }),
      body: Buffer.from(text),
      app,
    });
    expect(broken).toMatchObject({ ok: false, reason: 'unreadable' });
  });
});

describe('content-creation rate limits', () => {
  test('declares separate write-only caps well below GitHub 80/min and 500/hr limits and consumes them on writes only', async () => {
    const minute = connector.limits.find((limit) => limit.name === 'content_minute');
    const hour = connector.limits.find((limit) => limit.name === 'content_hour');
    expect(minute).toMatchObject({ scope: 'connection', per_ms: 60_000, writes_only: true });
    expect(hour).toMatchObject({ scope: 'connection', per_ms: 3_600_000, writes_only: true });
    expect(minute?.amount ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(40);
    expect(hour?.amount ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(250);

    const taken: string[] = [];
    const clock = createTestClock('2027-01-12T09:00:00Z');
    const readRec = replay(recorded('read repo', token, got(at, given.facts)));
    const readCtx = createContext(
      {
        fetch: readRec.fetch,
        rates: {
          take: async (limit) => {
            taken.push(limit.name);
            return { ok: true };
          },
        },
        clock,
        ids: createTestIds(),
        mints: createMintCache(),
      },
      connector,
      {
        orgId: 'a0000000-0000-4000-8000-000000000000',
        credential: { ...installed, ...member },
        app,
        connection: { id: 'conn-1', host: '', can_write: true, ...connection },
      },
    );
    await drive(
      clock,
      readCtx.context.http.send({ url: `${api}${at}`, answer: 'nothing' }).catch(() => undefined),
    );
    expect(taken).not.toContain('github.content_minute');
    expect(taken).not.toContain('github.content_hour');

    taken.length = 0;
    const writeRec = replay(
      recorded(
        'reply to issue',
        call('POST', `${at}/issues/12/comments`, { body: thanks }, comment(101), 201),
      ),
    );
    const writeCtx = createContext(
      {
        fetch: writeRec.fetch,
        rates: {
          take: async (limit) => {
            taken.push(limit.name);
            return { ok: true };
          },
        },
        clock,
        ids: createTestIds(),
        mints: createMintCache(),
      },
      connector,
      {
        orgId: 'a0000000-0000-4000-8000-000000000000',
        credential: { ...installed, ...member },
        app,
        connection: { id: 'conn-1', host: '', can_write: true, ...connection },
      },
    );
    await drive(
      clock,
      connector.writes.reply_to_issue?.run(
        writeCtx.context,
        { repository: pad, number: 12, body: thanks },
        { key: 'reply-1' },
      ) ?? Promise.reject(new Error('missing reply_to_issue')),
    );
    expect(taken).toContain('github.content_minute');
    expect(taken).toContain('github.content_hour');
  });
});

test('metadata never writes through a read-only or unselected repository grant', async () => {
  const args = { repository: pad, description: 'Notes', homepage: 'https://pad.dev', topics: ['notes'] };
  const scopes = given.scopes.filter((s) => s !== 'administration:write');
  await expect(
    doing('set_repository_metadata', args, [], { connection: { ...connection, scopes } }),
  ).rejects.toMatchObject({ kind: 'read_only' });
  await expect(
    doing('set_repository_metadata', { ...args, repository: 'unrelated/app' }, []),
  ).rejects.toMatchObject({ kind: 'invalid' });
});

test('list insertions require approved paths and refuse a changed upstream commit', async () => {
  const fields = {
    repository: listFork,
    upstream: listTarget,
    base_sha: listHead,
    branch: listBranch,
    title: listed.title,
    body: listed.body,
  };
  expect(
    connector.writes.open_list_entry.args.safeParse({
      ...fields,
      files: [{ path: '.github/workflows/ci.yml', before_sha: fileId, before_line: 'a', insertion: 'b' }],
    }).success,
  ).toBe(false);
  await expect(
    doing(
      'open_list_entry',
      {
        ...fields,
        files: [{ path: 'README.md', before_sha: fileId, before_line: '- Zebra', insertion: '- Pad' }],
      },
      [
        got(forkUrl, { full_name: listFork, private: false, parent: { full_name: listTarget } }),
        got(listUrl, { default_branch: 'main' }),
        got(`${listUrl}/commits/main`, { sha: fileId, commit: { tree: { sha: listHead } } }),
      ],
      { credential: member },
    ),
  ).rejects.toMatchObject({ kind: 'invalid' });
});
