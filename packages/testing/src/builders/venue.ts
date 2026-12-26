/** Places of the rulebook. Chapter 27 section 7. */
import type { Venues } from '@superseo/db';
import type { Build, Given } from './build.ts';

/** The entry of a whole network: by hand in both ways, until the test says more. */
export function buildVenue(build: Build, values: Given<Venues> = {}) {
  const n = build.next();
  return build.row('venues', { network: `network-${n}`, name: `Place ${n}`, ...values });
}
