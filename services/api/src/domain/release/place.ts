/**
 * A place as it holds for one organization: the rulebook's entry, with what the organization set for it and for
 * the whole site that it is on. What stands before what is the rule of `domain/venues/override.ts`.
 */
import { postPacing, type TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { Trx } from '@superseo/db';
import type { CommunityCap } from '@superseo/guardrails/limits';
import { type Entry, writtenPacingOf } from '../venues/entry.ts';
import { type Held, placesOf, switchCovers } from '../venues/override.ts';

export interface Pacing {
  readonly account_per_day: number;
  readonly account_per_week: number;
  readonly minutes_after_last_post: number;
  /** Null for a whole network that writes none. */
  readonly community: CommunityCap | null;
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
  readonly text_tier: TextTier;
  readonly post_route: string;
  readonly reply_route: string;
  readonly pacing: Pacing;
  readonly paused: boolean;
  /** The accounts for which "Let the platform post here as me" is on. `postsAs` says what it covers. */
  readonly posts_as: ReadonlySet<string>;
}

/** Whether the platform posts there as this account. On X that is for replies alone (13 section 5.13). */
export const postsAs = (
  place: Pick<Place, 'network' | 'posts_as'> | null | undefined,
  accountId: string | null,
  what: 'post' | 'reply',
): boolean =>
  place != null && accountId !== null && place.posts_as.has(accountId) && switchCovers(place, what);

export function placeFrom(held: Held): Place {
  const { entry, limits } = held;
  const {
    account_per_day,
    account_per_week,
    minutes_after_last_post,
    community: stated,
  } = { ...writtenPacingOf(entry.pacing), ...held.own_pacing };
  return {
    id: entry.id,
    network: entry.network,
    community: entry.community,
    name: entry.name,
    directory_kind: entry.directory_kind,
    verify_state: entry.verify_state,
    text_tier: held.text_tier,
    post_route: held.routes.post_route,
    reply_route: held.routes.reply_route,
    pacing: {
      // A place where no posts are paced, such as a store, has no numbers of its own for them.
      account_per_day: limits.account_per_day ?? postPacing.account_promotional_per_day,
      account_per_week: limits.account_per_week ?? postPacing.account_promotional_per_week,
      minutes_after_last_post: limits.minutes_after_last_post ?? postPacing.minutes_after_last_post,
      community: limits.community,
      is_stated: [account_per_day, account_per_week, minutes_after_last_post, stated].some(
        (value) => value !== undefined,
      ),
    },
    paused: held.is_paused,
    posts_as: held.posts_as,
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
  return new Map(held.map((one) => [one.entry.id, placeFrom(one)]));
}

export const readPlace = async (trx: Trx, orgId: string, venueId: string): Promise<Place | null> =>
  (await readPlaces(trx, orgId, [venueId])).get(venueId) ?? null;
