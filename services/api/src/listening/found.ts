/**
 * What listening brings, stored as `opportunities`. Chapter 13 section 5.1, step 1. A job that searches, a job that
 * reads a monitor and a notice of an alert service all keep what they found here, so that one conversation that two
 * of them saw is one row.
 *
 * Dropped by code: a conversation in another language than the query's, one older than twice the reply window of its
 * place, one that is locked or was removed, one by an account of the organization or under its own post, one in a
 * place that is closed or paused for the product, and one that is stored already.
 */
import { RefusedError } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { detectLanguage, isIn } from '../../../../packages/guardrails/src/text/language.ts';
import { type Address, hostOf, readAddress } from '../domain/venues/conversation.ts';
import type { Entry } from '../domain/venues/entry.ts';
import { placesOf } from '../domain/venues/override.ts';

const hour = 3_600_000;
/** Older than so many reply windows, and nobody answers it any more. */
export const windowsKept = 2;
export const extractMost = 8_000;
const titleMost = 500;

/** One conversation as a source shows it. */
export interface FoundConversation {
  readonly url: string;
  readonly title: string;
  readonly text: string;
  /** Every name that the network has for its author, the one that is shown first. */
  readonly author: readonly string[];
  readonly posted_at: Date | null;
  /** As the network says it. Null: it is told from the text. */
  readonly language: string | null;
  /** The network takes no answer to it any more. */
  readonly is_closed: boolean;
}

/** The query that listened, with the entry of the place that it listens at. */
export interface ListensFor {
  readonly id: string;
  readonly product_id: string;
  readonly language: string;
  readonly entry: Entry;
}

/** A search of a whole network names many communities, and each one that is new has its rules read by an agent. */
const newCommunitiesMost = 20;

type OrgCall = PortCall<Trx> & { readonly orgId: string };

const base = (language: string): string => language.toLowerCase().split(/[-_]/)[0] ?? language;
/** False only where the network or the text says plainly that it is in another language. */
export function speaks(
  language: string,
  one: Pick<FoundConversation, 'language' | 'title' | 'text'>,
): boolean {
  if (one.language !== null && one.language !== '') return base(one.language) === base(language);
  return isIn(`${one.title}\n${one.text}`, language);
}
export const languageOf = (one: Pick<FoundConversation, 'language' | 'title' | 'text'>): string | null =>
  one.language !== null && one.language !== ''
    ? base(one.language)
    : detectLanguage(`${one.title}\n${one.text}`);

/** What networks leave in the place of a post that is gone. */
const isRemoved = ({ text }: FoundConversation): boolean =>
  /^\s*\[(?:deleted|removed|flagged|dead)(?: by [^\]]*)?\]\s*$/i.test(text);

const plainName = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/^\/?u\//, '')
    .replace(/^@/, '');
/** On her own server `@dana` is `@dana@social.example`. */
const sameName = (a: string, b: string): boolean => {
  const [one, other] = [plainName(a), plainName(b)];
  if (one === other) return true;
  const isWhole = one.includes('@') && other.includes('@');
  return !isWhole && one.split('@')[0] === other.split('@')[0];
};

/** Null: this is no address of one conversation. */
function addressOf(url: string): Address | null {
  try {
    return readAddress(url);
  } catch (error) {
    if (error instanceof RefusedError || error instanceof TypeError) return null;
    throw error;
  }
}

/** A site of the open web may only show conversations of its own. */
const isOnSite = (url: string, { hosts, url: home }: Entry): boolean => {
  const own = [
    ...hosts.map((host) => host.toLowerCase().replace(/^\*?\.?(?:www\.)?/, '')),
    ...(home === null ? [] : [hostOf(home)]),
  ];
  const host = hostOf(url);
  return own.length === 0 || own.some((one) => host === one || host.endsWith(`.${one}`));
};

/** The community of the rulebook with this name, or a new entry whose rules are read before anybody answers there. */
async function communityOf(
  call: OrgCall,
  network: string,
  community: string,
  mayMake: boolean,
): Promise<{ readonly entry: Entry; readonly is_new: boolean } | null> {
  const read = () =>
    call.trx
      .selectFrom('venues')
      .selectAll()
      .where('network', '=', network)
      .where((eb) => eb(eb.fn<string>('lower', ['community']), '=', community.toLowerCase()))
      .limit(1)
      .executeTakeFirst();
  const known = await read();
  if (known !== undefined) return { entry: known, is_new: false };
  if (!mayMake) return null;
  const { rows } = await sql<{ id: string }>`
    select app.venue_provisional(${network}, ${community}) as id`.execute(call.trx);
  const id = rows[0]?.id ?? '';
  await call.enqueue({ kind: 'research.verify', payload: { venue_id: id }, key: `research.verify:${id}` });
  const made = await read();
  if (made === undefined) throw new Error('The entry of the community was made and is not there');
  return { entry: made, is_new: true };
}

/** Whether nothing that is found there can be used: the product or the organization closed or paused the place. */
async function isShut(call: OrgCall, productId: string, entry: Entry): Promise<boolean> {
  const tie = await call.trx
    .selectFrom('product_venues')
    .select('state')
    .where('org_id', '=', call.orgId)
    .where('product_id', '=', productId)
    .where('venue_id', '=', entry.id)
    .executeTakeFirst();
  if (tie?.state === 'closed' || tie?.state === 'paused') return true;
  const [held] = await placesOf(call, [entry]);
  return held?.is_paused === true;
}

/** Stores what is new, in the transaction of the call, and answers their ids. A second call with the same finds nothing. */
export async function keepFound(
  given: PortCall<Trx>,
  query: ListensFor,
  found: readonly FoundConversation[],
): Promise<string[]> {
  const { trx, orgId, clock, ids } = given;
  if (orgId === null) throw new Error('What is found belongs to an organization');
  const call: OrgCall = { ...given, orgId };
  const { entry, product_id } = query;
  const now = clock.now();
  const byKey = new Map<string, { one: FoundConversation; address: Address }>();
  for (const one of found) {
    const address = addressOf(one.url);
    if (address === null || byKey.has(address.key)) continue;
    if (address.network !== null && address.network !== entry.network) continue;
    if (address.network === null && entry.network !== 'mastodon' && !isOnSite(one.url, entry)) continue;
    if (one.is_closed || isRemoved(one) || !speaks(query.language, one)) continue;
    byKey.set(address.key, { one, address });
  }
  if (byKey.size === 0) return [];

  const keys = [...byKey.keys()];
  const known = await trx
    .selectFrom('opportunities')
    .select('conversation_key')
    .where('org_id', '=', orgId)
    .where('product_id', '=', product_id)
    .where('conversation_key', 'in', keys)
    .execute();
  for (const { conversation_key } of known) byKey.delete(conversation_key);
  const handles = await trx
    .selectFrom('accounts')
    .innerJoin('venues', 'venues.id', 'accounts.venue_id')
    .select('accounts.handle')
    .where('accounts.org_id', '=', orgId)
    .where('venues.network', '=', entry.network)
    .execute();
  const posts = await trx
    .selectFrom('placements')
    .innerJoin('venues', 'venues.id', 'placements.venue_id')
    .select('placements.url')
    .where('placements.org_id', '=', orgId)
    .where('venues.network', '=', entry.network)
    .where('placements.url', 'is not', null)
    .execute();
  const ownPosts = new Set(posts.flatMap(({ url }) => (url === null ? [] : [addressOf(url)?.key])));

  const kept: string[] = [];
  let made = 0;
  const shut = new Map<string, boolean>();
  for (const [key, { one, address }] of byKey) {
    if (ownPosts.has(key)) continue;
    if (one.author.some((name) => handles.some(({ handle }) => sameName(name, handle)))) continue;
    const { community } = address;
    if (
      community !== null &&
      entry.community !== null &&
      community.toLowerCase() !== entry.community.toLowerCase()
    )
      continue;
    const posted_at =
      one.posted_at === null ? null : new Date(Math.min(one.posted_at.getTime(), now.getTime()));
    const isTooOld = ({ stale_after_hours }: Entry) =>
      posted_at !== null && now.getTime() - posted_at.getTime() > windowsKept * stale_after_hours * hour;
    // Before the rulebook gets an entry for a community that only an old conversation names.
    if (isTooOld(entry)) continue;
    let place = entry;
    if (community !== null && entry.community === null) {
      const its = await communityOf(call, entry.network, community, made < newCommunitiesMost);
      if (its === null) continue;
      if (its.is_new) made += 1;
      place = its.entry;
    }
    if (isTooOld(place)) continue;
    const isClosed = shut.get(place.id) ?? (await isShut(call, product_id, place));
    shut.set(place.id, isClosed);
    if (isClosed) continue;
    const stale_at =
      posted_at === null ? null : new Date(posted_at.getTime() + place.stale_after_hours * hour);
    const row = await trx
      .insertInto('opportunities')
      .values({
        id: ids.next(),
        org_id: orgId,
        product_id,
        venue_id: place.id,
        url: one.url,
        conversation_key: key,
        origin: 'found',
        title: one.title.slice(0, titleMost),
        extract: one.text.slice(0, extractMost),
        author_handle: one.author[0] ?? null,
        // It was asked for in this language, and nothing says that it is in another one.
        language: languageOf(one) ?? base(query.language),
        posted_at,
        seen_at: now,
        stale_at,
        freshness: freshnessAt(posted_at, stale_at, now),
        listening_query_id: query.id,
      })
      .onConflict((conflict) => conflict.columns(['org_id', 'product_id', 'conversation_key']).doNothing())
      .returning('id')
      .executeTakeFirst();
    if (row === undefined) continue;
    await call.emit({
      name: 'opportunity.found',
      record: { kind: 'opportunity', id: row.id },
      product_id,
      state_after: 'new',
    });
    kept.push(row.id);
  }
  return kept;
}

/** Chapter 13 section 5.1, step 4: fresh under half the window, aging under the whole of it, stale after. */
export function freshnessAt(
  from: Date | null,
  stale_at: Date | null,
  now: Date,
): 'fresh' | 'aging' | 'stale' {
  if (from === null || stale_at === null) return 'fresh';
  if (stale_at <= now) return 'stale';
  return now.getTime() < from.getTime() + (stale_at.getTime() - from.getTime()) / 2 ? 'fresh' : 'aging';
}
