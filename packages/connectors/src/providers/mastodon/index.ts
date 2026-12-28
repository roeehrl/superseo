/**
 * Mastodon: hashtags and conversations on the member's own server, and the posts and replies of their
 * account. Chapter 04 section 3, chapter 13 sections 4 and 5.
 */

import { z } from 'zod';
import {
  type CapabilityState,
  type CheckResult,
  type ConnectorContext,
  defineConnector,
} from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { quotaUsed } from '../../core/pace.ts';
import {
  at,
  authorize,
  connect,
  mastodonApp,
  mayWrite,
  provider,
  readError,
  readHost,
  registerApp,
  revoke,
} from './client.ts';
import { probes, reads } from './reads.ts';
import { writes } from './writes.ts';

async function check(context: ConnectorContext): Promise<CheckResult> {
  const { connection } = context;
  const capabilities: Record<string, CapabilityState> = {};
  let quota_used: number | null = null;
  const attempt = async (name: string, ask: () => Promise<unknown>) => {
    try {
      await ask();
      capabilities[name] = { state: 'works' };
    } catch (error) {
      // The sign-in is good, and the server lets this account do nothing or not this.
      if (!isConnectorError(error, 'forbidden')) throw error;
      capabilities[name] = { state: 'refused', reason: error.message };
    }
  };
  await attempt('posts.read', async () => {
    const { headers } = await context.http.send({
      url: at(context, '/api/v1/accounts/verify_credentials'),
      answer: z.object({ id: z.string().min(1) }),
    });
    quota_used = quotaUsed(headers, 'x-ratelimit');
  });
  for (const [name, probe] of Object.entries(probes)) await attempt(name, () => probe(context));
  if (connection?.can_write === true) {
    // Only a post would prove more, and nobody asked for one. An account that may not read may not post.
    capabilities['posts.write'] = mayWrite(connection.scopes)
      ? (capabilities['posts.read'] ?? { state: 'works' })
      : { state: 'refused', reason: 'The server was not asked to let us post. Connect it again' };
  }
  return { capabilities, quota_used };
}

export default defineConnector({
  provider,
  app: 'mastodon',
  platform_app: mastodonApp,
  app_quotas: [
    { name: 'Mastodon', unit: 'calls in 5 minutes, the busiest account', of: 'connection', limit: 300 },
  ],
  hosts: (host) => [host],
  readHost,
  registerApp,
  capabilities: ['posts.search', 'posts.read', 'mentions.read', 'posts.write'],
  // Each server counts the account, and the address that the calls come from, which its members share.
  // https://docs.joinmastodon.org/api/rate-limits/
  limits: [
    { name: 'account', scope: 'connection', amount: 300, per_ms: 300_000, burst: 30 },
    { name: 'server', scope: 'host', amount: 300, per_ms: 300_000, burst: 60 },
  ],
  connect,
  authorize,
  readError,
  revoke,
  check,
  reads,
  writes,
});
