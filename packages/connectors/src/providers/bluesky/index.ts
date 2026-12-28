/**
 * Bluesky: the public conversations, and the posts and replies of a member's account. Chapter 04 section 3,
 * chapter 13 sections 4 and 5.
 *
 * It is connected with an app password, which reaches the posts and no private message. An account whose
 * data is on a server outside Bluesky's own signs in there and not here.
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
  authorize,
  connect,
  provider,
  publicFields,
  publicHost,
  readError,
  renew,
  revoke,
  server,
  serverHost,
} from './client.ts';
import { probes, reads } from './reads.ts';
import { writes } from './writes.ts';

async function check(context: ConnectorContext): Promise<CheckResult> {
  const { headers, body } = await context.http.send({
    url: `${server}/com.atproto.server.getSession`,
    answer: z.object({
      did: z.string().min(1),
      active: z.boolean().optional(),
      status: z.string().optional(),
    }),
  });
  const capabilities: Record<string, CapabilityState> = {};
  for (const [name, probe] of Object.entries(probes)) {
    try {
      await probe(context);
      capabilities[name] = { state: 'works' };
    } catch (error) {
      if (!isConnectorError(error, 'forbidden')) throw error;
      capabilities[name] = { state: 'refused', reason: error.message };
    }
  }
  if (context.connection?.can_write === true) {
    // Only a post would prove more, and nobody asked for one.
    capabilities['posts.write'] =
      body.active === false
        ? { state: 'refused', reason: `The account is ${body.status ?? 'not active'} at Bluesky` }
        : { state: 'works' };
  }
  return { capabilities, quota_used: quotaUsed(headers, 'ratelimit') };
}

export default defineConnector({
  provider,
  hosts: [serverHost, publicHost],
  capabilities: ['posts.search', 'posts.read', 'mentions.read', 'posts.write'],
  /**
   * `calls` is counted for the address that they come from, which all organizations share.
   *
   * `account` is the account's own: 5,000 points an hour, at 3 for a post (chapter 13 section 4.1). A limit
   * here counts calls and does not know a post from a read, so every call is taken for a post. That leaves
   * an account 27 calls a minute. Bluesky also has 35,000 points a day, which are 11,666 posts. Held in the
   * same way they would leave the reads 8 calls a minute, for a number that the pacing of the venues never
   * comes near (section 5.5). When they are spent Bluesky says so, and until when.
   * https://docs.bsky.app/docs/advanced-guides/rate-limits
   */
  limits: [
    { name: 'calls', scope: 'app', amount: 3_000, per_ms: 300_000, burst: 100 },
    { name: 'account', scope: 'connection', amount: 1_666, per_ms: 3_600_000, burst: 100 },
  ],
  public_fields: publicFields,
  connect,
  authorize,
  readError,
  renew,
  revoke,
  revoke_ends: 'less',
  check,
  reads,
  writes,
});
