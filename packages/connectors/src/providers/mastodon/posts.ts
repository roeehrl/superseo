/**
 * A post of Mastodon, as every read answers it, and the ways to name one. Chapter 13 sections 4 and 5.9.
 *
 * Its reference is its id on the member's own server. A post of another server has another id there, so what
 * leads to it from anywhere is its address.
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { at, problem } from './client.ts';
import { linksOf, textOf } from './html.ts';

const moment = z.iso.datetime({ offset: true });
const count = z.number();

const accountOfPost = z.object({
  id: z.string().min(1),
  username: z.string(),
  acct: z.string().min(1),
  display_name: z.string(),
  url: z.string(),
  bot: z.boolean().optional(),
  limited: z.boolean().optional(),
});

export const statusSchema = z.object({
  id: z.string().min(1),
  created_at: moment,
  edited_at: moment.nullish(),
  url: z.string().nullable(),
  uri: z.string().min(1),
  visibility: z.string(),
  content: z.string(),
  spoiler_text: z.string(),
  language: z.string().nullish(),
  in_reply_to_id: z.string().nullable(),
  account: accountOfPost,
  tags: z.array(z.object({ name: z.string() })),
  replies_count: count,
  reblogs_count: count,
  favourites_count: count,
  quotes_count: count.optional(),
});
export type Status = z.infer<typeof statusSchema>;

/** Somebody of the same server is only `name` there. */
export const handleOf = ({ host }: ConnectorContext, acct: string): string =>
  acct.includes('@') ? acct : `${acct}@${host}`;

export function toPost(context: ConnectorContext, status: Status) {
  const { account } = status;
  return {
    ref: status.id,
    url: status.url ?? status.uri,
    /** The first post of the conversation, where this is it. A reply does not say it: `thread` does. */
    conversation_ref: status.in_reply_to_id === null ? status.id : null,
    in_reply_to: status.in_reply_to_id,
    author: {
      ref: account.id,
      handle: handleOf(context, account.acct),
      name: account.display_name || null,
      url: account.url,
      is_bot: account.bot === true,
      /** The server's moderators show its posts only to those who follow it. */
      is_limited: account.limited === true,
    },
    text: textOf(status.content),
    /** What stands before the text is opened: Mastodon's content warning. Empty when there is none. */
    content_note: status.spoiler_text,
    languages: status.language == null ? [] : [status.language],
    /** `public`, `unlisted`, `private` or `direct`. */
    visibility: status.visibility,
    posted_at: new Date(status.created_at).toISOString(),
    edited_at: status.edited_at == null ? null : new Date(status.edited_at).toISOString(),
    links: linksOf(status.content),
    tags: status.tags.map(({ name }) => name),
    replies: status.replies_count,
    reposts: status.reblogs_count,
    likes: status.favourites_count,
    quotes: status.quotes_count ?? null,
  };
}
export type Post = ReturnType<typeof toPost>;

/** A direct message is nobody's to read here, wherever Mastodon mixes one in. */
export const isPublic = ({ visibility }: { visibility: string }): boolean => visibility !== 'direct';

// ------------------------------------------------------------------------------------------------ addresses

const id = /^\d+$/;
/** `https://social.example/@name/1234`, also for the server's own page of somebody else's post. */
const ownAddress = /^\/(?:@[^/]+|users\/[^/]+\/statuses)\/(\d+)\/?$/;

/** A post, by its id on the member's server or by its address on any. */
export const postRef = z
  .string()
  .trim()
  .refine(
    (given) => id.test(given) || (URL.canParse(given) && new URL(given).protocol === 'https:'),
    'This is no id and no address of a post',
  );

/** The id on the member's server, which fetches a post of another one when it is asked for its address. */
export async function idOf(context: ConnectorContext, ref: string): Promise<string> {
  if (id.test(ref)) return ref;
  const url = new URL(ref);
  const own = url.host === context.host ? ownAddress.exec(url.pathname)?.[1] : undefined;
  if (own !== undefined) return own;
  const { body } = await context.http.send({
    url: at(context, '/api/v2/search'),
    query: { q: ref, type: 'statuses', resolve: true, limit: 1 },
    answer: z.object({ statuses: z.array(z.object({ id: z.string().min(1) })) }),
  });
  const [found] = body.statuses;
  if (found === undefined) throw problem('not_found', `${context.host} finds no post at this address`);
  return found.id;
}
