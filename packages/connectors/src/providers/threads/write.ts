/**
 * The writes of Threads: a post, and an answer to one. Each takes two steps, a container that nobody sees and
 * its publishing. Publishing the same container again answers with the post that is there, so only a lost
 * answer to the first step leaves a doubt, and a container that was never published harms nobody.
 */
import { z } from 'zod';
import { type ConnectorContext, write } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { api } from './connect.ts';
import { idSchema, memberId, readOwn } from './post.ts';
import { needRoom } from './quota.ts';
import { lengthOf, linksOf, longestText, mostLinks } from './text.ts';

const answer = z.strictObject({
  id: idSchema,
  /** Null when Threads gives no address for it. */
  url: z.url().nullable(),
});
const madeSchema = z.object({ id: idSchema });

/** A container of text is ready at once or in some seconds. Together they stay below the lease of a write. */
const waits = [2_000, 5_000, 10_000, 15_000, 15_000];

/** Returns when the container can be published. */
async function untilReady(context: ConnectorContext, container: string): Promise<void> {
  for (const wait of [...waits, null]) {
    const { body } = await context.http.send({
      url: `${api}/${container}`,
      query: { fields: 'status,error_message' },
      answer: z.object({ status: z.string(), error_message: z.string().optional() }),
    });
    if (body.status === 'FINISHED' || body.status === 'PUBLISHED') return;
    if (body.status !== 'IN_PROGRESS') {
      const why = body.error_message ?? body.status;
      throw new ConnectorError('invalid', `Threads could not prepare the post: ${why}`, {
        provider: 'threads',
        code: body.status,
      });
    }
    if (wait !== null) await context.clock.wait(wait, context.signal);
  }
  throw new ConnectorError('unavailable', 'Threads is still preparing the post', {
    provider: 'threads',
    happened: 'unknown',
  });
}

interface Wanted {
  readonly text: string;
  readonly link?: string | null | undefined;
  readonly post_id?: string;
}

async function send(context: ConnectorContext, { text, link, post_id }: Wanted) {
  const member = memberId(context);
  await needRoom(context, member, post_id === undefined ? 'posts' : 'replies');
  const { body: container } = await context.http.send({
    method: 'POST',
    url: `${api}/${member}/threads`,
    form: {
      media_type: 'TEXT',
      text,
      ...(link == null ? {} : { link_attachment: link }),
      ...(post_id === undefined ? {} : { reply_to_id: post_id }),
    },
    answer: madeSchema,
  });
  await untilReady(context, container.id);
  const { body: made } = await context.http.send({
    method: 'POST',
    url: `${api}/${member}/threads_publish`,
    form: { creation_id: container.id },
    repeat: 'safe',
    answer: madeSchema,
  });
  const { body: post } = await context.http.send({
    url: `${api}/${made.id}`,
    query: { fields: 'id,permalink' },
    answer: z.object({ permalink: z.url().optional() }),
  });
  return { id: made.id, url: post.permalink ?? null };
}

/**
 * Threads makes a topic of the first tag in a text and keeps the text without its `#`, so the sign is no part of
 * what is compared. https://developers.facebook.com/documentation/threads/posts#using-an-in-text-topic-tag
 */
const bare = (text: string): string => text.normalize('NFC').replaceAll('#', '').replace(/\s+/g, ' ').trim();

/** The member's own posts since the write began, with a minute to spare for two clocks that differ. */
async function find(context: ConnectorContext, { text, post_id }: Wanted, since: Date) {
  const { posts } = await readOwn(context, {
    list: post_id === undefined ? 'threads' : 'replies',
    since: new Date(since.getTime() - 60_000),
    most: 100,
  });
  const found = posts.find(
    (post) => bare(post.text) === bare(text) && (post_id === undefined || post.replied_to_id === post_id),
  );
  return found === undefined ? null : { id: found.id, url: found.url };
}

const text = z
  .string()
  .trim()
  .min(1)
  .refine((given) => lengthOf(given) <= longestText, {
    error: `Threads takes ${longestText} characters, and counts an emoji by its bytes`,
  });
const fewLinks = ({ text: words, link }: Wanted) => linksOf(words, link) <= mostLinks;
const tooMany = { path: ['text'], error: `Threads takes ${mostLinks} different links in a post` };

export const send_post = write({
  args: z
    .strictObject({
      text,
      /** The page of the preview. Without it Threads takes the first address in the text. */
      link: z.url().nullish(),
    })
    .refine(fewLinks, tooMany),
  answer,
  capability: 'posts.write',
  repeat: 'find',
  find: (context, args, { since }) => find(context, args, since),
  run: (context, args) => send(context, args),
});

export const send_reply = write({
  args: z
    .strictObject({
      /** The id that `search_posts` and `thread` give, and `find_post` for an address. */
      post_id: idSchema,
      text,
    })
    .refine(fewLinks, tooMany),
  answer,
  capability: 'replies.write',
  repeat: 'find',
  find: (context, args, { since }) => find(context, args, since),
  run: (context, args) => send(context, args),
});
