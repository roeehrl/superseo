/**
 * What somebody read under a placement: each reply is a row of `opportunities` with the origin `reply`. Chapter 13
 * section 5.10. The Listener reads a page in a browser and has the words alone, a network tells a reply apart by an
 * address of its own. So a reply that two readings bring is known by its words too, and stays one row.
 */
import { createHash } from 'node:crypto';
import type { Trx } from '@superseo/db';

/** Of a post, so much is kept. */
const extractMost = 8_000;
const hour = 3_600_000;
/** Shorter words, such as "Thanks!", are said by many: two of them are one reply only when their authors are one. */
const tellingLength = 40;

export interface SeenReply {
  /** What the network knows it by. Null: only its words were read. */
  readonly key: string | null;
  /** Its own address. Null: that of the thread. */
  readonly url: string | null;
  readonly text: string;
  readonly author_handle: string | null;
  readonly language: string | null;
  readonly posted_at: Date | null;
}

export interface RepliedTo {
  readonly id: string;
  readonly product_id: string;
  readonly venue_id: string;
  readonly url: string;
  readonly stale_after_hours: number;
}

const seenPrefix = 'seen:';
const plain = (text: string): string =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const handleOf = (handle: string | null): string => (handle ?? '').toLowerCase().replace(/^@/, '');

/** Whether two spellings of a name are one: `@ann`, `Ann` and `ann@social.example`. */
export function isOneName(a: string, b: string): boolean {
  const [one, other] = [handleOf(a), handleOf(b)];
  return one === other || one.split('@')[0] === other || one === other.split('@')[0];
}

const keyOf = (under: RepliedTo, { key, author_handle, text }: SeenReply): string =>
  key ??
  `${seenPrefix}${under.id}:${createHash('sha256')
    .update(`${handleOf(author_handle)}\n${plain(text)}`)
    .digest('hex')
    .slice(0, 32)}`;

interface Known {
  readonly id: string;
  readonly conversation_key: string;
  readonly extract: string;
  readonly author_handle: string | null;
}

/** Whether a stored reply is this one: by its words, of which one reading may have a part, and by who wrote it. */
function isSame(known: Known, reply: SeenReply): boolean {
  const [a, b] = [handleOf(known.author_handle), handleOf(reply.author_handle)];
  if (a !== '' && b !== '' && a !== b) return false;
  const [held, read] = [plain(known.extract), plain(reply.text)];
  if (held === read) return held.length >= tellingLength || a === b;
  const [short, long] = held.length < read.length ? [held, read] : [read, held];
  return short.length >= tellingLength && long.includes(short);
}

/**
 * Stores the replies that are not there yet, and answers the ids of the new rows, for whoever says that they were found.
 * One that was known by its words alone gets the name that the network has for it.
 */
export async function keepReplies(
  { trx, orgId, now }: { readonly trx: Trx; readonly orgId: string; readonly now: Date },
  under: RepliedTo,
  replies: readonly SeenReply[],
): Promise<string[]> {
  if (replies.length === 0) return [];
  // Two readings of one post at once would each miss what the other stores.
  await trx
    .selectFrom('placements')
    .select('id')
    .where('org_id', '=', orgId)
    .where('id', '=', under.id)
    .forUpdate()
    .execute();
  const known: Known[] = await trx
    .selectFrom('opportunities')
    .select(['id', 'conversation_key', 'extract', 'author_handle'])
    .where('org_id', '=', orgId)
    .where('placement_id', '=', under.id)
    .where('origin', '=', 'reply')
    .execute();
  const added: string[] = [];
  for (const reply of replies) {
    if (plain(reply.text) === '') continue;
    const conversation_key = keyOf(under, reply);
    if (known.some((one) => one.conversation_key === conversation_key)) continue;
    // Two replies that the network tells apart are two, whatever they say.
    const same = known.find(
      (one) => (reply.key === null || one.conversation_key.startsWith(seenPrefix)) && isSame(one, reply),
    );
    if (same !== undefined) {
      if (reply.key !== null) {
        await trx
          .updateTable('opportunities')
          .set({
            conversation_key,
            url: reply.url ?? under.url,
            extract: reply.text.slice(0, extractMost),
            author_handle: reply.author_handle,
            language: reply.language,
            ...(reply.posted_at === null ? {} : { posted_at: reply.posted_at }),
          })
          .where('org_id', '=', orgId)
          .where('id', '=', same.id)
          .execute();
        known.splice(known.indexOf(same), 1, { ...same, conversation_key });
      }
      continue;
    }
    const posted_at = reply.posted_at ?? now;
    const row = await trx
      .insertInto('opportunities')
      .values({
        org_id: orgId,
        product_id: under.product_id,
        venue_id: under.venue_id,
        url: reply.url ?? under.url,
        conversation_key,
        origin: 'reply',
        placement_id: under.id,
        extract: reply.text.slice(0, extractMost),
        author_handle: reply.author_handle,
        language: reply.language,
        posted_at,
        seen_at: now,
        stale_at: new Date(posted_at.getTime() + under.stale_after_hours * hour),
      })
      .onConflict((conflict) => conflict.columns(['org_id', 'product_id', 'conversation_key']).doNothing())
      .returning(['id', 'conversation_key', 'extract', 'author_handle'])
      .executeTakeFirst();
    if (row === undefined) continue;
    known.push(row);
    added.push(row.id);
  }
  return added;
}
