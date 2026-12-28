/** The writes of X: a post of its own, and an answer to a post that names the account. */
import { z } from 'zod';
import { type ConnectorContext, write } from '../../core/adapter.ts';
import { ConnectorError, isConnectorError } from '../../core/errors.ts';
import { api } from './connect.ts';
import { idSchema, type RawPost, textOf, urlOf } from './post.ts';
import { ownTimeline } from './read.ts';
import { address, lengthOf, longestPremiumText, longestText } from './text.ts';

const answer = z.strictObject({
  id: idSchema,
  url: z.url(),
  /** What X charges for it, by its price list. */
  cost_micros: z.int(),
});

const costOf = (text: string, isReply: boolean): number =>
  text.search(address) >= 0 ? 200_000 : isReply ? 10_000 : 15_000;

const username = (context: ConnectorContext) => context.connection?.external_name?.replace(/^@/, '') ?? null;

/** X writes addresses in its own way, folds spaces, and puts the names that are answered at the front. */
const bare = (text: string): string =>
  text
    .normalize('NFC')
    .replace(/^(?:@\w+\s+)+/, '')
    .replace(address, (found) => found.replace(/^https?:\/\//i, '').replace(/\/$/, ''))
    .replace(/\s+/g, ' ')
    .trim();

interface Wanted {
  readonly text: string;
  readonly post_id: string | null;
}

const answerOf = (context: ConnectorContext, id: string, { text, post_id }: Wanted) => ({
  id,
  url: urlOf(id, username(context)),
  cost_micros: costOf(text, post_id !== null),
});

async function send(context: ConnectorContext, wanted: Wanted, key: string) {
  const { text, post_id } = wanted;
  try {
    const { body } = await context.http.send({
      method: 'POST',
      url: `${api}/tweets`,
      // X keeps it for a day, and only for some apps: it helps, and `find` is what a repeat rests on.
      headers: { 'idempotency-key': key },
      json: { text, ...(post_id === null ? {} : { reply: { in_reply_to_tweet_id: post_id } }) },
      answer: z.object({ data: z.object({ id: idSchema }) }),
    });
    return answerOf(context, body.data.id, wanted);
  } catch (error) {
    if (
      isConnectorError(error) &&
      ['idempotency-conflict', 'idempotency-response-unavailable'].includes(error.code ?? '')
    ) {
      // X has had this key before and does not say what came of it.
      throw new ConnectorError('unknown_outcome', error.message, {
        provider: 'x',
        happened: 'unknown',
        ...(error.status === null ? {} : { status: error.status }),
        ...(error.code === null ? {} : { code: error.code }),
      });
    }
    throw error;
  }
}

/** The account's own posts since the write began are few, and are asked for with a minute to spare. */
async function find(context: ConnectorContext, wanted: Wanted, since: Date) {
  const { posts } = await ownTimeline(context, new Date(since.getTime() - 60_000));
  const answers = (post: RawPost) =>
    (post.referenced_tweets ?? post.referenced_posts ?? []).find(({ type }) => type === 'replied_to')?.id ??
    null;
  const found = posts.find(
    (post) => answers(post) === wanted.post_id && bare(textOf(post)) === bare(wanted.text),
  );
  return found === undefined ? null : answerOf(context, found.id, wanted);
}

const text = z.string().trim().min(1);
/** True for an account with X Premium, as `longest_post` of the read `account` says. */
const long = z.boolean().default(false);
const fits = (given: { readonly text: string; readonly long: boolean }) =>
  lengthOf(given.text) <= (given.long ? longestPremiumText : longestText);
const tooLong = {
  path: ['text'],
  error: `X takes ${longestText} characters, and up to ${longestPremiumText.toLocaleString('en-US')} from an account with X Premium`,
};

export const send_post = write({
  args: z.strictObject({ text, long }).refine(fits, tooLong),
  answer,
  capability: 'posts.write',
  repeat: 'find',
  find: (context, args, { since }) => find(context, { text: args.text, post_id: null }, since),
  run: (context, args, { key }) => send(context, { text: args.text, post_id: null }, key),
});

export const send_reply = write({
  args: z.strictObject({ post_id: idSchema, text, long }).refine(fits, tooLong),
  answer,
  capability: 'replies.write',
  repeat: 'find',
  find: (context, args, { since }) => find(context, args, since),
  run: (context, args, { key }) => send(context, args, key),
});
