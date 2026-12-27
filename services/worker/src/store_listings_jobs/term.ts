/** A tracked term of a listing, and what its two ways of reading share. Chapter 11 section 4.3. */
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import type { Standing, TrackedQuery } from '../sampling/index.ts';
import type { Listing } from './source.ts';

const triesMost = 3;
const tryAgainAfterMs = 4 * 3_600_000;

export interface Term extends Standing {
  readonly query: TrackedQuery;
  readonly listing: Listing;
}

/** How deep a reading looked is a part of its setting: "not found" means nothing without it. */
export function atDepth(query: TrackedQuery, depth: number): TrackedQuery {
  const setting = { ...query.setting, depth };
  return { ...query, setting };
}

/** After a failed try: the same day again, and after the third one the next day of the schedule. */
export function tryAgain(ctx: JobContext, failedTries: number, because: string): Later | undefined {
  return failedTries + 1 >= triesMost
    ? undefined
    : later(new Date(ctx.clock.now().getTime() + tryAgainAfterMs), because);
}
