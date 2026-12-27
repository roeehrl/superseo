/**
 * What is written to Bluesky: a post and a reply. Chapter 13 sections 5 and 5.10. Follows, likes, reposts and
 * direct messages are written by nobody here.
 *
 * Bluesky has no key against a second write. A post is a record under a key that we choose, made of the time
 * (a TID), and its last twenty bits are free. They are made from the key of the write, so that a post of ours
 * is known among the records of the account, also when its answer was lost.
 *
 * https://atproto.com/specs/tid
 * https://docs.bsky.app/docs/advanced-guides/posts
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { type ConnectorContext, write } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { accountOf, problem, server } from './client.ts';
import {
  collection,
  didOf,
  outsideRecord,
  postRef,
  postUrl,
  type StrongRef,
  uriOf,
  viewSchema,
} from './posts.ts';
import { facetsOf, fits, longestText } from './text.ts';

const answer = z.object({ ref: z.string(), url: z.string() });
type Answer = z.infer<typeof answer>;

const largestImage = 2_000_000;
const image = z.strictObject({
  type: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  content: z
    .base64()
    .min(1)
    .refine(
      (text) => Buffer.byteLength(text, 'base64') <= largestImage,
      'Bluesky takes images of up to 2 MB',
    ),
  /** What it shows, for whoever cannot see it. Empty when it shows nothing that matters. */
  alt: z.string().max(10_000),
});
const args = z.strictObject({
  text: z
    .string()
    .refine((given) => given.trim() !== '', 'A post has a text')
    .refine(fits, `Bluesky takes ${longestText} characters`),
  /** Two letters each, such as `en`. */
  languages: z.array(z.string().min(2)).max(3).optional(),
  images: z.array(image).max(4).optional(),
});
type Given = z.infer<typeof args>;

// ------------------------------------------------------------------------------------------ keys of records

const alphabet = '234567abcdefghijklmnopqrstuvwxyz';

/** Twenty bits, near enough: what is below a thousandth of a second, and the number of the clock. */
function markOf(key: string): { micros: bigint; clock: bigint } {
  const hash = createHash('sha256').update(key).digest();
  return { micros: BigInt(hash.readUInt32BE(0) % 1000), clock: BigInt(hash.readUInt16BE(4) % 1024) };
}

function recordKey(at: Date, key: string): string {
  const { micros, clock } = markOf(key);
  let left = ((BigInt(at.getTime()) * 1000n + micros) << 10n) | clock;
  let text = '';
  for (let place = 0; place < 13; place += 1) {
    text = `${alphabet[Number(left % 32n)]}${text}`;
    left /= 32n;
  }
  return text;
}

/** Null for a record that another program named in its own way. */
function readRecordKey(text: string): { at: number; micros: bigint; clock: bigint } | null {
  if (text.length !== 13 || [...text].some((letter) => !alphabet.includes(letter))) return null;
  const value = [...text].reduce((all, letter) => all * 32n + BigInt(alphabet.indexOf(letter)), 0n);
  const micros = value >> 10n;
  return { at: Number(micros / 1000n), micros: micros % 1000n, clock: value & 1023n };
}

// -------------------------------------------------------------------------------------------------- writing

async function upload(context: ConnectorContext, { type, content }: z.infer<typeof image>): Promise<unknown> {
  const { body } = await context.http.send({
    method: 'POST',
    url: `${server}/com.atproto.repo.uploadBlob`,
    body: { type, bytes: Buffer.from(content, 'base64') },
    // The same file has the same name, and one that no post uses is thrown away by Bluesky.
    repeat: 'safe',
    timeout_ms: 60_000,
    answer: z.object({ blob: z.looseObject({ ref: z.unknown() }) }),
  });
  return body.blob;
}

async function resolve(context: ConnectorContext, handle: string): Promise<string | null> {
  try {
    return await didOf(context, handle);
  } catch (error) {
    if (isConnectorError(error, 'not_found') || isConnectorError(error, 'invalid')) return null;
    throw error;
  }
}

async function create(
  context: ConnectorContext,
  { text, languages, images = [] }: Given,
  key: string,
  reply?: { root: StrongRef; parent: StrongRef },
): Promise<Answer> {
  const facets = await facetsOf(text, (handle) => resolve(context, handle));
  const uploaded: unknown[] = [];
  for (const one of images) uploaded.push({ image: await upload(context, one), alt: one.alt });
  const now = context.clock.now();
  const account = accountOf(context);
  const { body } = await context.http.send({
    method: 'POST',
    url: `${server}/com.atproto.repo.createRecord`,
    json: {
      repo: account.did,
      collection,
      rkey: recordKey(now, key),
      validate: true,
      record: {
        $type: collection,
        text,
        createdAt: now.toISOString(),
        ...(languages === undefined ? {} : { langs: languages }),
        ...(facets.length === 0 ? {} : { facets }),
        ...(reply === undefined ? {} : { reply }),
        ...(uploaded.length === 0 ? {} : { embed: { $type: 'app.bsky.embed.images', images: uploaded } }),
      },
    },
    answer: z.object({ uri: z.string().min(1) }),
  });
  return { ref: body.uri, url: postUrl(account, body.uri) };
}

/** The clocks of the two may differ by this. */
const slack = 5 * 60_000;

/** Asks the account's own server for its newest records, which knows a post the moment it is made. */
async function findRecord(context: ConnectorContext, text: string, write: { key: string; since: Date }) {
  const account = accountOf(context);
  const mark = markOf(write.key);
  const from = write.since.getTime() - slack;
  const recordAt = (uri: string) => readRecordKey(uri.slice(uri.lastIndexOf('/') + 1));
  const { items } = await readPages<{ uri: string; value: { text: string } | null }, string>({
    provider: 'bluesky',
    most_pages: 20,
    async page(cursor) {
      const { body } = await context.http.send({
        url: `${server}/com.atproto.repo.listRecords`,
        query: { repo: account.did, collection, limit: 100, cursor },
        answer: z.object({
          cursor: z.string().optional(),
          records: z.array(z.object({ uri: z.string().min(1), value: outsideRecord })),
        }),
      });
      return { items: body.records, next: body.cursor ?? null };
    },
    enough: (records) =>
      records.some(({ uri }) => {
        const read = recordAt(uri);
        return read !== null && read.at < from;
      }),
  });
  const ours = items.find(({ uri, value }) => {
    const read = recordAt(uri);
    return (
      read !== null &&
      read.at >= from &&
      read.micros === mark.micros &&
      read.clock === mark.clock &&
      value?.text === text
    );
  });
  return ours === undefined ? null : { ref: ours.uri, url: postUrl(account, ours.uri) };
}

const send_post = write({
  capability: 'posts.write',
  args,
  answer,
  repeat: 'find',
  find: (context, { text }, at) => findRecord(context, text, at),
  run: (context, given, { key }) => create(context, given, key),
});

const send_reply = write({
  capability: 'posts.write',
  args: args.extend({ to: postRef }),
  answer,
  repeat: 'find',
  find: (context, { text }, at) => findRecord(context, text, at),
  async run(context, { to, ...given }, { key }) {
    const { body } = await context.http.send({
      url: `${server}/app.bsky.feed.getPosts`,
      query: { uris: [await uriOf(context, to)] },
      answer: z.object({ posts: z.array(viewSchema) }),
    });
    const [answered] = body.posts;
    if (answered === undefined) throw problem('not_found', 'The post to answer is not there any more');
    if (answered.record === null) {
      throw problem(
        'unexpected_answer',
        'The post to answer cannot be read, nor in which conversation it is',
      );
    }
    // Bluesky would take the reply and show it to nobody.
    if (answered.viewer?.replyDisabled === true) {
      throw problem('forbidden', 'The author of the post takes no reply from this account');
    }
    const parent = { uri: answered.uri, cid: answered.cid };
    return create(context, given, key, { root: answered.record.reply?.root ?? parent, parent });
  },
});

export const writes = { send_post, send_reply };
