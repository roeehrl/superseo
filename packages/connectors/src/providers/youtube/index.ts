/**
 * YouTube: videos by keyword, the comments under the organization's own videos, and what goes out from its
 * channel by the API. Chapter 04 section 4, chapter 13 sections 4 and 5.
 */
import { type CheckResult, type ConnectorContext, defineConnector } from '../../core/adapter.ts';
import { authorize, connect, hosts, provider, readChannel, readError, renew, scope } from './client.ts';
import { reads } from './reads.ts';
import { writes } from './writes.ts';

/**
 * One unit of the day. A search is not tried: there are 100 a day for all organizations, and it needs nothing
 * that this call does not. Google says nowhere in an answer how much of the quota is used.
 */
async function check(context: ConnectorContext): Promise<CheckResult> {
  await readChannel(context);
  const held = context.connection?.scopes ?? [];
  const works = { state: 'works' } as const;
  return {
    capabilities: {
      'posts.search': works,
      'posts.read': works,
      ...(context.connection?.can_write === true
        ? {
            'posts.write': held.includes(scope.upload)
              ? works
              : {
                  state: 'refused',
                  reason: 'The permission to upload was not given on Google’s consent page',
                },
            'replies.write': works,
          }
        : {}),
    },
    quota_used: null,
  };
}

export default defineConnector({
  provider,
  app: 'google',
  hosts,
  capabilities: ['posts.search', 'posts.read', 'posts.write', 'replies.write'],
  /**
   * 10,000 units a day for the platform's project, of which most calls take one and a comment 50. `day` counts
   * requests, and YouTube itself says when the units are used up. It counts the 100 searches and the 100
   * uploads a day apart from them, and one that is used up holds back nothing else (`withQuotaOfItsOwn`).
   * https://developers.google.com/youtube/v3/determine_quota_cost
   */
  limits: [
    { name: 'calls', scope: 'connection', amount: 120, per_ms: 60_000, burst: 30 },
    { name: 'day', scope: 'app', amount: 9_000, per_ms: 24 * 3_600_000, burst: 1_000 },
  ],
  connect,
  authorize,
  readError,
  renew,
  check,
  reads,
  writes,
});
