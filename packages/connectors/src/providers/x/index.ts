/**
 * X. Chapter 04 section 4, chapter 13 sections 4.1 and 5.4.
 *
 * The customer's own app at X, with the customer's credit: recent search, the numbers of the account's own
 * posts, and original posts. An answer by API goes out only when the other author named the account, which
 * X itself checks. Whether an answer goes this way at all is the venue's route, and not this adapter's.
 */
import { type CapabilityState, type CheckResult, defineConnector } from '../../core/adapter.ts';
import { credentialSchema, readCredit, renewX, revokeX, writeScope, xConnect } from './connect.ts';
import { readXError } from './errors.ts';
import * as reads from './read.ts';
import * as writes from './write.ts';

const capabilities = ['posts.search', 'posts.read', 'numbers.read', 'posts.write', 'replies.write'] as const;
const monthBudget = 10_000_000;

const spent: CapabilityState = {
  state: 'refused',
  reason: 'The credit at X is used up. Add some in the developer console of X',
};
const works: CapabilityState = { state: 'works' };

export default defineConnector({
  provider: 'x',
  hosts: ['api.x.com'],
  connect: xConnect,
  public_fields: ['client_id'],
  capabilities,
  // Never more than 75 in 15 minutes, at once and one after another. That is the lowest of the limits that X
  // sets for one user on what is called here, `GET /2/users/me`; a post has 100, and a search 300.
  // https://docs.x.com/x-api/fundamentals/rate-limits
  limits: [{ name: 'calls', scope: 'connection', amount: 60, per_ms: 15 * 60_000, burst: 15 }],
  // Ten dollars a month, until somebody sets another budget. Chapter 04 section 4.
  month_budget_micros: monthBudget,

  authorize({ credential }, { headers }) {
    headers.set('authorization', `Bearer ${credentialSchema.parse(credential).access_token}`);
  },
  readError: readXError,
  renew: renewX,
  revoke: revokeX,

  async check(context): Promise<CheckResult> {
    // Throws when the account's token is refused. It is the only call, so that the check of every hour is free.
    const credit = await readCredit(context);
    if (credit !== null && credit <= 0) {
      return {
        capabilities: Object.fromEntries(capabilities.map((name) => [name, spent])),
        quota_used: 1,
      };
    }
    const canPost: CapabilityState = context.connection?.scopes.includes(writeScope)
      ? works
      : { state: 'refused', reason: 'The token was given without the permission to post' };
    return {
      capabilities: {
        'posts.search': works,
        'posts.read': works,
        'numbers.read': works,
        'posts.write': canPost,
        'replies.write': canPost,
      },
      // What is left, against a month of the budget: over 80% used is less than two dollars.
      quota_used: credit === null ? null : 1 - Math.min(1, (credit * 1_000_000) / monthBudget),
    };
  },

  reads: {
    search_posts: reads.search_posts,
    post: reads.post,
    post_numbers: reads.post_numbers,
    thread: reads.thread,
    account: reads.account,
    account_posts: reads.account_posts,
    mentions: reads.mentions,
  },
  writes: { send_post: writes.send_post, send_reply: writes.send_reply },
});
