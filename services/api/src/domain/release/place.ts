/** A place as it holds for one organization: the rulebook's entry, made stricter by the organization's own. */
import { postPacing, type TextTier, textTier } from '@superseo/api-contract/manifest/guardrails';
import type { Trx } from '@superseo/db';
import { z } from 'zod';

const count = z.int().positive();

/**
 * What this module reads of `venues.pacing` and of `org_venue_overrides.pacing`. A number that is not there
 * is the default of `postPacing`. For the organization's own, the stricter of the two holds.
 */
const pacingSchema = z.object({
  account_per_day: count.optional().catch(undefined),
  account_per_week: count.optional().catch(undefined),
  minutes_between: count.optional().catch(undefined),
  community: z.object({ posts: count, days: count }).optional().catch(undefined),
});

export interface Pacing {
  readonly account_per_day: number;
  readonly account_per_week: number;
  readonly minutes_between: number;
  /** Null for a whole network, which has no community limit. */
  readonly community: { readonly posts: number; readonly days: number } | null;
  /** Whether the entry itself states a number, and not only the default. */
  readonly is_stated: boolean;
}

export interface Place {
  readonly id: string;
  readonly network: string;
  readonly community: string | null;
  readonly name: string;
  readonly directory_kind: string | null;
  readonly text_tier: TextTier;
  readonly post_route: string;
  readonly reply_route: string;
  readonly pacing: Pacing;
  readonly paused: boolean;
  /** The accounts for which "Let the platform post here as me" is on. */
  readonly posts_as: ReadonlySet<string>;
}

const smaller = (a: number | undefined, b: number | undefined, otherwise: number): number => {
  const given = [a, b].filter((value) => value !== undefined);
  return given.length === 0 ? otherwise : Math.min(...given);
};

type Community = { posts: number; days: number };
const rarer = (a: Community, b: Community): Community => (a.posts / a.days <= b.posts / b.days ? a : b);

export function pacingOf(rulebook: unknown, own: unknown, isCommunity: boolean): Pacing {
  const book = pacingSchema.catch({}).parse(rulebook ?? {});
  const mine = pacingSchema.catch({}).parse(own ?? {});
  const stated = [book.community, mine.community].filter((value) => value !== undefined);
  const [first, second] = stated;
  const community =
    first === undefined
      ? isCommunity
        ? postPacing.community_default
        : null
      : second === undefined
        ? first
        : rarer(first, second);
  return {
    account_per_day: smaller(
      book.account_per_day,
      mine.account_per_day,
      postPacing.account_promotional_per_day,
    ),
    account_per_week: smaller(
      book.account_per_week,
      mine.account_per_week,
      postPacing.account_promotional_per_week,
    ),
    minutes_between: Math.max(
      book.minutes_between ?? postPacing.minutes_after_last_post,
      mine.minutes_between ?? 0,
    ),
    community,
    is_stated: Object.values({ ...book, ...mine }).some((value) => value !== undefined),
  };
}

export function tierOf(entry: { text_tier: string; verify_state: string }, own: string | null): TextTier {
  const written = textTier(entry.text_tier as TextTier);
  const held = entry.verify_state === 'unverified' ? textTier(written.unverified_as) : written;
  if (own === null) return held.key as TextTier;
  const set = textTier(own as TextTier);
  return (set.strictness > held.strictness ? set : held).key as TextTier;
}

export async function readPlace(trx: Trx, orgId: string, venueId: string): Promise<Place | null> {
  const venue = await trx.selectFrom('venues').selectAll().where('id', '=', venueId).executeTakeFirst();
  if (venue === undefined) return null;
  const own = await trx
    .selectFrom('org_venue_overrides')
    .select(['text_tier', 'pacing', 'paused_at', 'post_route', 'reply_route', 'autopost'])
    .where('org_id', '=', orgId)
    .where('venue_id', '=', venueId)
    .executeTakeFirst();
  return {
    id: venue.id,
    network: venue.network,
    community: venue.community,
    name: venue.name,
    directory_kind: venue.directory_kind,
    text_tier: tierOf(venue, own?.text_tier ?? null),
    post_route: own?.post_route ?? venue.post_route,
    reply_route: own?.reply_route ?? venue.reply_route,
    pacing: pacingOf(venue.pacing, own?.pacing, venue.community !== null),
    paused: own !== undefined && own.paused_at !== null,
    posts_as: new Set(Object.keys((own?.autopost ?? {}) as Record<string, unknown>)),
  };
}
