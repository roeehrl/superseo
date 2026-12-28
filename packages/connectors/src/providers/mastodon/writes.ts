/**
 * What is written to Mastodon: a post and a reply. Chapter 13 sections 5 and 5.10. Follows, favourites,
 * boosts and direct messages are written by nobody here, and files need a scope that we do not ask for.
 *
 * Mastodon takes a key against a second write and forgets it after an hour, which is shorter than a job may
 * wait. So the key goes along, and before anything is sent again the account's own posts are looked through.
 *
 * https://docs.joinmastodon.org/methods/statuses/#create
 */
import { z } from 'zod';
import { type ConnectorContext, write } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { at, problem } from './client.ts';
import { idOf, isPublic, postRef, type Status, statusSchema } from './posts.ts';
import { ownId } from './reads.ts';

const answer = z.object({ ref: z.string(), url: z.string() });
type Answer = z.infer<typeof answer>;

const visibility = z.enum(['public', 'unlisted']);
const args = z.strictObject({
  /** How long it may be is the server's to say (`server`), and it refuses what is longer. */
  text: z.string().refine((given) => given.trim() !== '', 'A post has a text'),
  /** What stands before the text is opened, where the rules of the server ask for it. */
  content_note: z.string().min(1).optional(),
  /** Two letters, such as `en`. */
  language: z.string().min(2).optional(),
});
type Given = z.infer<typeof args>;

interface To {
  readonly visibility: string;
  readonly in_reply_to_id: string | null;
}

async function create(context: ConnectorContext, given: Given, to: To, key: string): Promise<Answer> {
  const { body } = await context.http.send({
    method: 'POST',
    url: at(context, '/api/v1/statuses'),
    headers: { 'idempotency-key': key },
    json: {
      status: given.text,
      visibility: to.visibility,
      ...(to.in_reply_to_id === null ? {} : { in_reply_to_id: to.in_reply_to_id }),
      ...(given.content_note === undefined ? {} : { spoiler_text: given.content_note }),
      ...(given.language === undefined ? {} : { language: given.language }),
    },
    answer: z.object({ id: z.string().min(1), url: z.string().min(1) }),
  });
  return { ref: body.id, url: body.url };
}

/** The clocks of the two may differ by this. */
const slack = 5 * 60_000;

/** The text as it was typed. The one in a post is HTML, in which it cannot be compared. */
async function sourceOf(context: ConnectorContext, id: string) {
  try {
    const { body } = await context.http.send({
      url: at(context, `/api/v1/statuses/${id}/source`),
      answer: z.object({ text: z.string(), spoiler_text: z.string() }),
    });
    return body;
  } catch (error) {
    // Deleted since the list was read.
    if (isConnectorError(error, 'not_found')) return null;
    throw error;
  }
}

/** Mastodon takes the white space off both ends of what it stores. */
const isSame = (stored: string, given: string): boolean => stored.trim() === given.trim();

async function isGone(context: ConnectorContext, id: string): Promise<boolean> {
  try {
    await context.http.send({ url: at(context, `/api/v1/statuses/${id}`), answer: 'nothing' });
    return false;
  } catch (error) {
    if (isConnectorError(error, 'not_found')) return true;
    throw error;
  }
}

/** `parent` is the id of what our post answers, and null for a post that answers nothing. */
async function findPost(
  context: ConnectorContext,
  given: Given,
  parent: string | null,
  since: Date,
): Promise<Answer | null> {
  const from = since.getTime() - slack;
  const isNew = ({ created_at }: Status) => Date.parse(created_at) >= from;
  const { items } = await readPages<Status, string>({
    provider: 'mastodon',
    most_pages: 20,
    async page(max_id) {
      const { body } = await context.http.send({
        url: at(context, `/api/v1/accounts/${ownId(context)}/statuses`),
        query: { exclude_reblogs: true, limit: 40, max_id },
        answer: z.array(statusSchema),
      });
      return { items: body, next: body.at(-1)?.id ?? null };
    },
    enough: (statuses) => !statuses.every(isNew),
  });
  for (const status of items) {
    // When a post is deleted, Mastodon empties this field in the replies to it.
    const mayBeOrphan = parent !== null && status.in_reply_to_id === null;
    if (!isNew(status) || (status.in_reply_to_id !== parent && !mayBeOrphan)) continue;
    const source = await sourceOf(context, status.id);
    if (source === null || !isSame(source.text, given.text)) continue;
    if (!isSame(source.spoiler_text, given.content_note ?? '')) continue;
    if (mayBeOrphan && !(await isGone(context, parent))) continue;
    return { ref: status.id, url: status.url ?? status.uri };
  }
  return null;
}

const send_post = write({
  capability: 'posts.write',
  args: args.extend({ visibility: visibility.default('public') }),
  answer,
  repeat: 'find',
  find: (context, given, { since }) => findPost(context, given, null, since),
  run: (context, given, { key }) =>
    create(context, given, { visibility: given.visibility, in_reply_to_id: null }, key),
});

const send_reply = write({
  capability: 'posts.write',
  /** The author is told of it only where the text names them: `@name@social.example`. */
  args: args.extend({
    to: postRef,
    /** As the post that it answers, when it is left out. */
    visibility: visibility.optional(),
  }),
  answer,
  repeat: 'find',
  async find(context, given, { since }) {
    try {
      return await findPost(context, given, await idOf(context, given.to), since);
    } catch (error) {
      // The address leads nowhere any more. A reply that arrived before that has lost its parent too.
      if (isConnectorError(error, 'not_found')) return findPost(context, given, null, since);
      throw error;
    }
  },
  async run(context, { to, ...given }, { key }) {
    const { body } = await context.http.send({
      url: at(context, `/api/v1/statuses/${await idOf(context, to)}`),
      answer: statusSchema,
    });
    if (!isPublic(body) || body.visibility === 'private') {
      throw problem('forbidden', 'The post is not public, and only public conversations are answered');
    }
    const seen = given.visibility ?? (body.visibility === 'unlisted' ? 'unlisted' : 'public');
    return create(context, given, { visibility: seen, in_reply_to_id: body.id }, key);
  },
});

export const writes = { send_post, send_reply };
