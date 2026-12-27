/**
 * A post of Bluesky, as every read answers it, and the ways to name one. Chapter 13 sections 4 and 5.9.
 *
 * Its reference is its at-address, `at://<account>/app.bsky.feed.post/<key>`, which stays when the handle of
 * its author changes. Its web address has the handle, because that is the one that people copy.
 */
import { z } from 'zod';
import type { ConnectorContext } from '../../core/adapter.ts';
import { problem, publicIndex } from './client.ts';

export const collection = 'app.bsky.feed.post';

const strongRef = z.object({ uri: z.string().min(1), cid: z.string().min(1) });
export type StrongRef = z.infer<typeof strongRef>;

/** Undefined for everything that is no text, such as the null that some programs write. */
export const textIfAny = z.string().optional().catch(undefined);
/** What can be read of a list, and nothing of one that is no list. */
const listOf = <Item>(item: z.ZodType<Item>) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((given) =>
      given.flatMap((one) => {
        const read = item.safeParse(one);
        return read.success ? [read.data] : [];
      }),
    );
const card = z.object({ uri: textIfAny }).optional().catch(undefined);

/**
 * The record itself, as the program of its author wrote it. Bluesky hands it on without a promise about its
 * form, so whatever a post can do without may be missing, null or wrong here.
 */
const recordSchema = z.object({
  text: z.string(),
  createdAt: textIfAny,
  langs: listOf(z.string()),
  facets: listOf(z.object({ features: listOf(z.object({ uri: textIfAny, tag: textIfAny })) })),
  tags: listOf(z.string()),
  // Never guessed: a reply that were taken for a first post would be answered in the wrong conversation.
  reply: z.object({ root: strongRef, parent: strongRef }).nullish(),
  embed: z
    .object({
      external: card,
      media: z.object({ external: card }).optional().catch(undefined),
    })
    .optional()
    .catch(undefined),
});

/** Null for a record that cannot be read. That there is one is Bluesky's to say, and is not optional. */
export const outsideRecord = z.looseObject({}).transform((given) => {
  const read = recordSchema.safeParse(given);
  return read.success ? read.data : null;
});

const labels = z.array(z.object({ val: z.string(), neg: z.boolean().optional() })).optional();
const authorSchema = z.object({
  did: z.string().min(1),
  handle: z.string().min(1),
  displayName: textIfAny,
  labels,
});

export const viewSchema = z.object({
  uri: z.string().min(1),
  cid: z.string().min(1),
  author: authorSchema,
  record: outsideRecord,
  indexedAt: z.iso.datetime({ offset: true }),
  editedAt: z.iso.datetime({ offset: true }).optional(),
  replyCount: z.number().optional(),
  repostCount: z.number().optional(),
  likeCount: z.number().optional(),
  quoteCount: z.number().optional(),
  labels,
  viewer: z.object({ replyDisabled: z.boolean().optional() }).optional(),
});
export type View = z.infer<typeof viewSchema>;

/** A handle that does not lead back to its account is shown as this, and leads nowhere. */
const brokenHandle = 'handle.invalid';
export const profileUrl = ({ did, handle }: { did: string; handle: string }) =>
  `https://bsky.app/profile/${handle === brokenHandle ? did : handle}`;

const keyOf = (uri: string): string => uri.slice(uri.lastIndexOf('/') + 1);
export const postUrl = (author: { did: string; handle: string }, uri: string) =>
  `${profileUrl(author)}/post/${keyOf(uri)}`;

export const labelsOf = (given: z.infer<typeof labels>): string[] => [
  ...new Set((given ?? []).filter(({ neg }) => neg !== true).map(({ val }) => val)),
];

/** What Bluesky or its author put on a post, such as `!hide`, `spam` or `porn`. */
export const labelsOfPost = ({ labels: own = [], author }: View): string[] =>
  labelsOf([...own, ...(author.labels ?? [])]);

/** Null for a post whose record cannot be read: one of them does not end the read of all the others. */
export function toPost(view: View) {
  const { uri, author, record } = view;
  if (record === null) return null;
  const { reply, embed } = record;
  const features = record.facets.flatMap((one) => one.features);
  const links = [
    ...features.map((feature) => feature.uri),
    embed?.external?.uri,
    embed?.media?.external?.uri,
  ].filter((link) => link !== undefined);
  const tags = [...features.map(({ tag }) => tag), ...record.tags].filter((tag) => tag !== undefined);
  const written = Date.parse(record.createdAt ?? '');
  const seen = Date.parse(view.indexedAt);
  return {
    ref: uri,
    url: postUrl(author, uri),
    /** The first post of the conversation, which is this one when it answers nothing. */
    conversation_ref: reply?.root.uri ?? uri,
    in_reply_to: reply?.parent.uri ?? null,
    author: {
      ref: author.did,
      handle: author.handle,
      name: author.displayName || null,
      url: profileUrl(author),
    },
    text: record.text,
    languages: record.langs,
    /** What the author's program says, and never later than Bluesky saw it. */
    posted_at: new Date(Number.isFinite(written) ? Math.min(written, seen) : seen).toISOString(),
    edited_at: view.editedAt === undefined ? null : new Date(view.editedAt).toISOString(),
    links: [...new Set(links)],
    tags: [...new Set(tags)],
    /** Null where the read does not say it. */
    replies: view.replyCount ?? null,
    reposts: view.repostCount ?? null,
    likes: view.likeCount ?? null,
    quotes: view.quoteCount ?? null,
    /** False: its author takes replies from some people only, and this account is none of them. */
    can_reply: view.viewer?.replyDisabled !== true,
    labels: labelsOfPost(view),
  };
}
export type Post = NonNullable<ReturnType<typeof toPost>>;

export const toPosts = (views: readonly View[]): Post[] => views.map(toPost).filter((post) => post !== null);

// ------------------------------------------------------------------------------------------------ addresses

const atAddress = /^at:\/\/([^/]+)\/app\.bsky\.feed\.post\/([\w.~:-]+)$/;
const webAddress = /^https:\/\/bsky\.app\/profile\/([^/?#]+)\/post\/([\w.~:-]+)\/?(?:[?#].*)?$/;

/** A post, by its at-address or by its address on the web. */
export const postRef = z
  .string()
  .trim()
  .refine((given) => atAddress.test(given) || webAddress.test(given), 'This is no address of a Bluesky post');

/** An account, by its handle or by its id. */
export const accountRef = z
  .string()
  .trim()
  .transform((given) => given.replace(/^@/, ''))
  .refine(
    (given) => /^did:[a-z]+:[\w.:%-]+$/.test(given) || /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(given),
    'This is no handle of Bluesky',
  );

export async function didOf(context: ConnectorContext, account: string): Promise<string> {
  if (account.startsWith('did:')) return account;
  const { body } = await context.http.send({
    url: `${publicIndex}/com.atproto.identity.resolveHandle`,
    query: { handle: account.toLowerCase() },
    answer: z.object({ did: z.string().startsWith('did:') }),
  });
  return body.did;
}

/** The at-address with the id of the account, which is the only form that Bluesky's index takes. */
export async function uriOf(context: ConnectorContext, ref: string): Promise<string> {
  const [, account = '', key = ''] = atAddress.exec(ref) ?? webAddress.exec(ref) ?? [];
  if (key === '') throw problem('invalid', 'This is no address of a Bluesky post');
  return `at://${await didOf(context, decodeURIComponent(account))}/${collection}/${key}`;
}
