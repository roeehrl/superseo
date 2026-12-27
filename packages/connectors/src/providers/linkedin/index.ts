/**
 * LinkedIn. Chapter 04 section 4, chapter 13 sections 4.1, 5.4 and 5.10.
 *
 * It writes and reads nothing: LinkedIn lets no application listen, nor read the comments on the member's
 * own posts. A person brings those in by their address.
 */
import { z } from 'zod';
import { type CapabilityState, type CheckResult, defineConnector } from '../../core/adapter.ts';
import { nextUtcMidnight } from '../../core/use.ts';
import { commentScope, linkedInApp, linkedInConnect, oauth, readMember, writeScope } from './connect.ts';
import { readLinkedInError } from './errors.ts';
import { send_post, send_reply } from './write.ts';

const day = 24 * 3_600_000;

export default defineConnector({
  provider: 'linkedin',
  app: 'linkedin',
  platform_app: linkedInApp,
  app_quotas: [{ name: 'LinkedIn', unit: 'calls today', of: 'app', limit: 100_000, ends: nextUtcMidnight }],
  hosts: ['api.linkedin.com', 'www.linkedin.com'],
  connect: linkedInConnect,
  // Two, because LinkedIn can refuse the comments of an application whose posts it takes.
  capabilities: ['posts.write', 'replies.write'],
  /**
   * What LinkedIn says of the product that gives `w_member_social`: 100,000 requests a day for the application,
   * and 150 for a member. An application that is still being tested has 100 for a member, so that is what is
   * held. The hourly check takes 24 of them, and takes nothing from another member.
   * https://learn.microsoft.com/en-us/linkedin/consumer/integrations/self-serve/share-on-linkedin#rate-limits
   * https://learn.microsoft.com/en-us/linkedin/marketing/increasing-access
   */
  limits: [
    { name: 'member', scope: 'connection', amount: 80, per_ms: day, burst: 20 },
    { name: 'day', scope: 'app', amount: 90_000, per_ms: day, burst: 10_000 },
  ],
  public_fields: ['more_scopes'],

  authorize({ credential }, { headers }) {
    const { access_token } = z.object({ access_token: z.string() }).parse(credential);
    headers.set('authorization', `Bearer ${access_token}`);
  },
  readError: readLinkedInError,
  renew: oauth.renew,

  async check(context): Promise<CheckResult> {
    await readMember(context);
    const held = context.connection?.scopes ?? [];
    const no: CapabilityState = {
      state: 'refused',
      reason: 'The member did not agree to posts in their name',
    };
    const canPost = held.includes(writeScope);
    return {
      capabilities: {
        'posts.write': canPost ? { state: 'works' } : no,
        // LinkedIn's pages disagree on whether the scope of the posts is enough for a comment. Then nothing is
        // said, and what the last answer found stays: a refusal of LinkedIn is not taken back every hour.
        ...(held.includes(commentScope)
          ? { 'replies.write': { state: 'works' } as const }
          : canPost
            ? {}
            : { 'replies.write': no }),
      },
      quota_used: null,
    };
  },

  reads: {},
  writes: { send_post, send_reply },
});
