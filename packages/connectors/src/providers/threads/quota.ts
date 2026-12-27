/**
 * What a member may publish in 24 hours: 250 posts and 1,000 answers. Threads counts them itself, those of other
 * applications included, and asks an application to look before it publishes.
 * https://developers.facebook.com/documentation/threads/overview#rate-limiting
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { api } from './connect.ts';

const total = z.object({ quota_total: z.number() });
const answers = {
  posts: z.object({ quota_usage: z.number(), config: total }),
  replies: z.object({ reply_quota_usage: z.number(), reply_config: total }),
};
const fields = { posts: 'quota_usage,config', replies: 'reply_quota_usage,reply_config' };

const part = (used: number, most: number) => (most > 0 ? Math.min(1, used / most) : 1);

/** How much of it is used, from 0 to 1, of each that is asked for. Null: Threads says nothing. */
export async function readUse(
  context: ConnectorContext,
  member: string,
  of: readonly ('posts' | 'replies')[],
): Promise<number | null> {
  const ofPosts = of.includes('posts');
  const ofReplies = of.includes('replies');
  const { body } = await context.http.send({
    url: `${api}/${member}/threads_publishing_limit`,
    query: { fields: of.map((what) => fields[what]).join(',') },
    answer: z.object({
      data: z.array(
        z.object({
          ...(ofPosts ? answers.posts.shape : {}),
          ...(ofReplies ? answers.replies.shape : {}),
        }),
      ),
    }),
  });
  const [now] = body.data;
  if (now === undefined) return null;
  const posts = ofPosts ? answers.posts.parse(now) : null;
  const replies = ofReplies ? answers.replies.parse(now) : null;
  return Math.max(
    posts === null ? 0 : part(posts.quota_usage, posts.config.quota_total),
    replies === null ? 0 : part(replies.reply_quota_usage, replies.reply_config.quota_total),
  );
}

/** Before anything is made: a post over the number would leave a container that cannot be published. */
export async function needRoom(
  context: ConnectorContext,
  member: string,
  of: 'posts' | 'replies',
): Promise<void> {
  if ((await readUse(context, member, [of])) !== 1) return;
  const what = of === 'posts' ? 'posts' : 'answers';
  throw new ConnectorError('quota_spent', `The ${what} that Threads takes in 24 hours are used up`, {
    provider: 'threads',
  });
}
