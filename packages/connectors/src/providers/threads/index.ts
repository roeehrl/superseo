/**
 * Threads. Chapter 13 sections 4.1, 5.4 and 5.14.
 *
 * It posts and answers by the API. There is no listening at first: until Threads has reviewed the platform's
 * application, the search finds the member's own posts alone, and the check says so.
 */
import {
  type CapabilityState,
  type CheckResult,
  type ConnectorContext,
  defineConnector,
} from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import {
  api,
  credentialSchema,
  memberSchema,
  renewThreads,
  scope,
  threadsApp,
  threadsConnect,
} from './connect.ts';
import { readThreadsError } from './errors.ts';
import { account_posts, find_post, post, search_posts, thread } from './post.ts';
import { readUse } from './quota.ts';
import { send_post, send_reply } from './write.ts';

const day = 24 * 3_600_000;

const ownPostsAlone: CapabilityState = {
  state: 'refused',
  reason:
    'Threads has not approved the application for the search yet, so it finds the member’s own posts alone',
};
const works: CapabilityState = { state: 'works' };

/**
 * Whether the search finds posts of others, which it does once Threads has approved the platform's application.
 * Threads says so nowhere, and there is always a post of somebody else with this word.
 * https://developers.facebook.com/documentation/threads/keyword-search#permissions
 */
async function searchesAll(context: ConnectorContext, username: string): Promise<boolean> {
  const { posts } = await search_posts.run(context, search_posts.args.parse({ query: 'today', most: 10 }));
  return posts.some(({ author }) => author !== null && author !== username);
}

export default defineConnector({
  provider: 'threads',
  app: 'threads',
  platform_app: threadsApp,
  app_quotas: [
    {
      name: 'Publishing',
      unit: '% of the posts or answers of 24 hours, the busiest member',
      of: 'connection',
      limit: 100,
    },
  ],
  hosts: ['graph.threads.com'],
  connect: threadsConnect,
  capabilities: ['posts.search', 'posts.read', 'replies.read', 'posts.write', 'replies.write'],
  // Never more than 2,200 in 24 hours, which is what a member may search. All calls together may be 48,000 and
  // more. The posts and the answers of a day are counted by Threads, and are asked for before each (./quota.ts).
  limits: [{ name: 'calls', scope: 'connection', amount: 2_000, per_ms: day, burst: 200 }],

  /** Threads takes its token as a parameter, and documents no header for it. */
  authorize({ credential }, { url }) {
    url.searchParams.set('access_token', credentialSchema.parse(credential).access_token);
  },
  readError: readThreadsError,
  renew: renewThreads,

  async check(context): Promise<CheckResult> {
    const { body: member } = await context.http.send({
      url: `${api}/me`,
      query: { fields: 'id,username' },
      answer: memberSchema,
    });
    const held = context.connection?.scopes ?? [];
    const given = (needed: string): CapabilityState =>
      held.includes(needed) ? works : { state: 'refused', reason: `The member did not agree to ${needed}` };
    let publish = given(scope.publish);
    let reply = given(scope.reply);
    let quota_used: number | null = null;
    if (publish.state === 'works') {
      try {
        const of = reply.state === 'works' ? (['posts', 'replies'] as const) : (['posts'] as const);
        quota_used = await readUse(context, member.id, of);
      } catch (error) {
        if (!isConnectorError(error, 'forbidden')) throw error;
        publish = { state: 'refused', reason: 'Threads refuses posts in the name of this member' };
        reply = publish;
      }
    }
    let listening = given(scope.search);
    if (listening.state === 'works') {
      try {
        if (!(await searchesAll(context, member.username))) listening = ownPostsAlone;
      } catch (error) {
        if (!isConnectorError(error, 'forbidden')) throw error;
        listening = { state: 'refused', reason: error.message };
      }
    }
    return {
      capabilities: {
        'posts.search': listening,
        'posts.read': works,
        'replies.read': given(scope.readReplies),
        'posts.write': publish,
        'replies.write': reply,
      },
      quota_used,
    };
  },

  reads: { search_posts, post, find_post, thread, account_posts },
  writes: { send_post, send_reply },
});
