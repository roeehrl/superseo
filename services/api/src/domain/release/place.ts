/**
 * A place as it holds for one organization: the rulebook's entry, with what the organization set for it and for
 * the whole site that it is on. What stands before what is the rule of `domain/venues/override.ts`.
 */
import { postPacing, type TextTier, textTier } from '@superseo/api-contract/manifest/guardrails';
import { networkRoutes } from '@superseo/api-contract/manifest/providers';
import type { Trx } from '@superseo/db';
import { type CommunityCap, resolveCommunityCap } from '@superseo/guardrails';
import { stricter } from '@superseo/guardrails/limits';
import { sql } from 'kysely';
import { type Entry, writtenPacingOf } from '../venues/entry.ts';
import { type Held, placesOf, switchCovers } from '../venues/override.ts';
import { pacedOf } from '../venues/pacing.ts';

export interface Pacing {
  readonly account_per_day: number;
  readonly account_per_week: number;
  readonly minutes_after_last_post: number;
  /** Null for a whole network that writes none. */
  readonly community: CommunityCap | null;
  readonly listing_change: { readonly changes: number; readonly days: number } | null;
  /** Whether the entry or the organization states a number for posts, and it is not only the default. */
  readonly is_stated: boolean;
}

export interface Place {
  readonly id: string;
  readonly network: string;
  readonly community: string | null;
  readonly name: string;
  readonly directory_kind: string | null;
  readonly verify_state: string;
  readonly rules_source: string | null;
  readonly self_promotion: string | null;
  readonly text_tier: TextTier;
  readonly post_route: string;
  readonly reply_route: string;
  readonly pacing: Pacing;
  readonly paused: boolean;
  /** The accounts for which "Let the platform post here as me" is on. `postsAs` says what it covers. */
  readonly posts_as: ReadonlySet<string>;
  /** The tier on the organization's own channel there, where the network has one of its own (13 section 5.3). */
  readonly own_channel_tier: TextTier | null;
  /** The accounts named after the product, whose feed there is the organization's own channel. */
  readonly own_channels: ReadonlySet<string>;
}

/** Whether the platform posts there as this account. On X that is for replies alone (13 section 5.13). */
export const postsAs = (
  place: Pick<Place, 'network' | 'posts_as'> | null | undefined,
  accountId: string | null,
  what: 'post' | 'reply',
): boolean =>
  place != null && accountId !== null && place.posts_as.has(accountId) && switchCovers(place, what);

const routeOfNetwork = new Map<string, (typeof networkRoutes)[number]>(
  networkRoutes.map((route) => [route.key, route]),
);

/**
 * The tier on the organization's own channel. It is that of the network, so an entry that asks for more than its
 * network does keeps its own rule. One that nobody verified falls back, and what the organization set holds here too.
 */
function ownChannelTier({ entry, own, network }: Held): TextTier | null {
  const route = routeOfNetwork.get(entry.network);
  if (route === undefined || route.own_channel_tier === null || entry.text_tier !== route.text_tier) {
    return null;
  }
  const there = textTier(route.own_channel_tier);
  const base = (entry.verify_state === 'unverified' ? there.unverified_as : there.key) as TextTier;
  const set = (own?.text_tier ?? network?.text_tier ?? null) as TextTier | null;
  return set !== null && textTier(set).strictness > textTier(base).strictness ? set : base;
}

/**
 * The tier that holds for a text of this account: on the organization's own channel, or anywhere else in the place.
 * Its own channel is what it posts on its own feed, and its replies in the threads under those posts.
 */
export const tierOn = (
  place: Pick<Place, 'text_tier' | 'own_channel_tier' | 'own_channels'>,
  accountId: string | null,
  where: 'own_channel' | 'elsewhere',
): TextTier =>
  where === 'own_channel' &&
  place.own_channel_tier !== null &&
  accountId !== null &&
  place.own_channels.has(accountId)
    ? place.own_channel_tier
    : place.text_tier;

/**
 * Whether the address is in a thread that the account began on its own feed: one of its posts there, a reply under
 * one, or a reply that a listener found under one. A thread that somebody else began is not, also where the account
 * wrote in it.
 */
export async function isInOwnThread(
  trx: Trx,
  orgId: string,
  { url, account_id }: { readonly url: string; readonly account_id: string | null },
): Promise<boolean> {
  if (account_id === null) return false;
  const { rows } = await sql<{ is_own: boolean }>`
    with recursive thread as (
      select p.id, p.parent_placement_id, p.account_id, p.draft_version_id from placements p
      where p.org_id = ${orgId} and ((p.url = ${url} and not p.is_shared_url) or p.id in (
        select o.placement_id from opportunities o
        where o.org_id = ${orgId} and o.origin = 'reply' and o.url = ${url} and o.placement_id is not null))
      union
      select p.id, p.parent_placement_id, p.account_id, p.draft_version_id from placements p
      join thread t on t.parent_placement_id = p.id where p.org_id = ${orgId})
    select exists (
      select from thread t
      join draft_versions v on v.org_id = ${orgId} and v.id = t.draft_version_id
      join drafts d on d.org_id = v.org_id and d.id = v.draft_id
      where t.parent_placement_id is null and t.account_id = ${account_id} and d.answers_url is null) as is_own`.execute(
    trx,
  );
  return rows[0]?.is_own ?? false;
}

export function placeFrom(held: Held, ownChannels: ReadonlySet<string> = new Set()): Place {
  const { entry, limits } = held;
  const written = writtenPacingOf(entry.pacing);
  const {
    account_per_day,
    account_per_week,
    minutes_after_last_post,
    community: stated,
  } = { ...written, ...held.own_pacing };
  const isPost = pacedOf(entry) === 'post';
  const entryCommunity = isPost
    ? resolveCommunityCap({
        pacing: written,
        is_community: entry.community !== null,
        is_unverified: entry.verify_state === 'unverified',
      })
    : null;
  const ownCommunity =
    isPost && held.own_pacing.community !== undefined
      ? { ...held.own_pacing.community, links: held.own_pacing.community.links ?? null }
      : null;
  // `Place.pacing.community` exposes one representative cap to callers (`slots.ts`, guardrail `load.ts`);
  // pick the stricter rate here while `pacing.ts` and `over-pace.ts` evaluate entry and own caps independently.
  const community =
    entryCommunity === null || ownCommunity === null
      ? (entryCommunity ?? ownCommunity)
      : stricter(entryCommunity, ownCommunity);
  return {
    id: entry.id,
    network: entry.network,
    community: entry.community,
    name: entry.name,
    directory_kind: entry.directory_kind,
    verify_state: entry.verify_state,
    rules_source: entry.rules_source,
    self_promotion: entry.self_promotion,
    text_tier: held.text_tier,
    post_route: held.routes.post_route,
    reply_route: held.routes.reply_route,
    pacing: {
      // A place where no posts are paced, such as a store, has no numbers of its own for them.
      account_per_day: limits.account_per_day ?? postPacing.account_promotional_per_day,
      account_per_week: limits.account_per_week ?? postPacing.account_promotional_per_week,
      minutes_after_last_post: limits.minutes_after_last_post ?? postPacing.minutes_after_last_post,
      community,
      listing_change: limits.listing_change,
      is_stated: [account_per_day, account_per_week, minutes_after_last_post, stated].some(
        (value) => value !== undefined,
      ),
    },
    paused: held.is_paused,
    posts_as: held.posts_as,
    own_channel_tier: ownChannelTier(held),
    own_channels: ownChannels,
  };
}

/** The places of these ids as they hold for the organization, by their id. One that is not there is left out. */
export async function readPlaces(
  trx: Trx,
  orgId: string,
  venueIds: readonly (string | null | undefined)[],
): Promise<ReadonlyMap<string, Place>> {
  const ids = [...new Set(venueIds.filter((id) => id != null))];
  if (ids.length === 0) return new Map();
  const entries: Entry[] = await trx.selectFrom('venues').selectAll().where('id', 'in', ids).execute();
  const held = await placesOf({ trx, orgId }, entries);
  const channels = await ownChannelsOf(trx, orgId, entries);
  return new Map(
    held.map((one) => [
      one.entry.id,
      placeFrom(
        one,
        new Set(channels.flatMap(({ id, network }) => (network === one.entry.network ? [id] : []))),
      ),
    ]),
  );
}

/** The accounts named after a product on the networks whose own channel has a tier of its own. */
async function ownChannelsOf(trx: Trx, orgId: string, entries: readonly Entry[]) {
  const networks = [...new Set(entries.map(({ network }) => network))].filter(
    (network) => (routeOfNetwork.get(network)?.own_channel_tier ?? null) !== null,
  );
  if (networks.length === 0) return [];
  return trx
    .selectFrom('accounts')
    .innerJoin('venues', 'venues.id', 'accounts.venue_id')
    .select(['accounts.id', 'venues.network'])
    .where('accounts.org_id', '=', orgId)
    .where('accounts.is_brand_account', '=', true)
    .where('accounts.removed_at', 'is', null)
    .where('venues.network', 'in', networks)
    .execute();
}

export const readPlace = async (trx: Trx, orgId: string, venueId: string): Promise<Place | null> =>
  (await readPlaces(trx, orgId, [venueId])).get(venueId) ?? null;
