/**
 * GitHub, through the platform's App: chapter 12 section 4. Reading works on what a person picked at the
 * installation and on what is public. The App writes on a branch of its own, in drafts and in labels; what is
 * said to people goes out as the member who says it. Never `administration` for writing.
 */
import { defineConnector } from '../../core/adapter.ts';
import { authorize, provider, readError } from './client.ts';
import { capabilities, check, connect, githubApp, memberConnect, renew, revoke } from './connect.ts';
import { listPull } from './list.ts';
import { memberWrites } from './member.ts';
import { metadata } from './metadata.ts';
import { ownWrites } from './pull-requests.ts';
import { repositoryReads } from './repository.ts';
import { threadReads } from './threads.ts';
import { workflowReads } from './workflows.ts';

export { memberConnect } from './connect.ts';

export default defineConnector({
  provider,
  hosts: ['api.github.com', 'github.com'],
  // Where the log of a job is fetched from. The address in the redirect ends after a minute.
  downloads: ['*.actions.githubusercontent.com', '*.blob.core.windows.net'],
  app: provider,
  connect,
  /** The second consent: a member's own, for the slot `member`. */
  member_connect: memberConnect,
  platform_app: githubApp,
  app_quotas: [
    { name: 'REST API', unit: 'calls this hour, the busiest installation', of: 'connection', limit: 5_000 },
  ],
  resources: {
    arg: 'repository',
    none: ['repositories', 'search_issues', 'search_discussions', 'account_activity'],
    // Whatever is public is read with any installation, and answered at by the member themselves.
    are_public: true,
  },
  public_fields: ['installation_id', 'login', 'app_id', 'slug', 'external_id', 'account'],
  capabilities,
  // https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api
  limits: [
    { name: 'hour', scope: 'connection', amount: 5_000, per_ms: 3_600_000, burst: 500 },
    // 900 points in a minute, where a read is one of them and a change is five.
    { name: 'minute', scope: 'connection', amount: 180, per_ms: 60_000 },
    // Content creation caps are 80/min and 500/hr; stay well below both without throttling reads.
    { name: 'content_minute', scope: 'connection', amount: 40, per_ms: 60_000, burst: 10, writes_only: true },
    {
      name: 'content_hour',
      scope: 'connection',
      amount: 250,
      per_ms: 3_600_000,
      burst: 25,
      writes_only: true,
    },
    // The 30 searches of a minute are GitHub's own count, which `search_issues` asks for before each of them.
  ],
  authorize,
  readError,
  renew,
  check,
  revoke,
  reads: { ...repositoryReads, ...threadReads, ...workflowReads },
  writes: { open_list_entry: listPull, ...ownWrites, ...memberWrites, set_repository_metadata: metadata },
});
