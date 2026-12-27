/** The arithmetic of a pace, for the check that decides and for whatever says beforehand what it will say. */
import { postPacing } from '@superseo/api-contract/manifest/guardrails';
import type { Pacing } from './shapes.ts';

/** A cap over a sliding window. */
export interface Cap {
  readonly posts: number;
  readonly days: number;
}

/** Half the pace. One in 14 days becomes one in 28: what cannot be halved in posts is halved in time. */
export function halved({ posts, days }: Cap): Cap {
  const { pace_factor } = postPacing.posts_as_you;
  const half = Math.floor(posts * pace_factor);
  return half >= 1 ? { posts: half, days } : { posts: Math.min(posts, 1), days: days / pace_factor };
}

export const stricter = <Of extends Cap>(a: Of, b: Of): Of => (a.posts / a.days <= b.posts / b.days ? a : b);

export interface CommunityCap extends Cap {
  /** Where the place counts them apart: "one mention or three links in 60 days". */
  readonly links: number | null;
}

/**
 * The cap of a place, for the whole organization (13 section 5.5). The default is that of a community: a whole
 * network has a cap only where its entry writes one, and there the caps of the account hold alone.
 */
export function communityCapOf(place: {
  readonly pacing: Pacing;
  readonly is_community: boolean;
  readonly is_unverified: boolean;
}): CommunityCap | null {
  const { community: written } = place.pacing;
  const standard: CommunityCap = { ...postPacing.community_default, links: null };
  if (written === undefined) return place.is_community ? standard : null;
  const own: CommunityCap = { posts: written.posts, days: written.days, links: written.links ?? null };
  // An entry nobody verified gives no more room than the platform does.
  return place.is_unverified ? stricter(own, standard) : own;
}
