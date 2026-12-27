/**
 * The rulebook, and what an organization has on it: accounts, overrides, requests, the places of a product,
 * what it listens for and what it finds. Chapter 27 sections 6 and 11.
 */
import type {
  Accounts,
  ListeningQueries,
  Opportunities,
  OrgVenueOverrides,
  ProductVenues,
  VenueRequests,
  Venues,
  VenueVerifications,
} from '@superseo/db';
import { sql } from 'kysely';
import type { Build, Given } from './build.ts';

/** The entry of a whole network: by hand in both ways, until the test says more. */
export function buildVenue(build: Build, values: Given<Venues> = {}) {
  const n = build.next();
  return build.row('venues', { network: `network-${n}`, name: `Place ${n}`, ...values });
}

/** A check that has not run yet. A proposal of a new place has `venue_id` null and `result` `new_entry`. */
export const buildVenueVerification = (build: Build, values: Given<VenueVerifications, 'venue_id'>) =>
  build.row('venue_verifications', {
    ...(values.decision ? { decided_at: build.at() } : {}),
    ...values,
  });

/** An override that changes nothing yet. */
export const buildOrgVenueOverride = (
  build: Build,
  values: Given<OrgVenueOverrides, 'org_id' | 'venue_id'>,
) => build.row('org_venue_overrides', values);

/** The organization's account. `venue_id` is the entry of a network, never of a community inside it. */
export const buildAccount = (build: Build, values: Given<Accounts, 'org_id' | 'venue_id'>) =>
  build.row('accounts', { handle: `account-${build.next()}`, ...values });

/** A place to add. A report has `kind` `report` and the `venue_id` it is about. */
export const buildVenueRequest = (build: Build, values: Given<VenueRequests, 'org_id'>) =>
  build.row('venue_requests', {
    kind: 'add',
    name: `Asked place ${build.next()}`,
    ...(values.state === 'answered' ? { answer: 'Added', answered_at: build.at() } : {}),
    ...values,
  });

export const buildProductVenue = (
  build: Build,
  values: Given<ProductVenues, 'org_id' | 'product_id' | 'venue_id'>,
) =>
  build.row('product_venues', {
    ...(values.state === 'closed' ? { state_reason: 'No longer a fit' } : {}),
    ...values,
  });

export const buildListeningQuery = (
  build: Build,
  values: Given<ListeningQueries, 'org_id' | 'product_id' | 'venue_id'>,
) =>
  build.row('listening_queries', {
    query: `query ${build.next()}`,
    // The key to the entry holds its network too, so it is read from the entry as the row is written.
    network: sql<string>`(select network from venues where id = ${values.venue_id})` as unknown as string,
    ...values,
  });

/** A conversation that was found and is not scored yet. */
export function buildOpportunity(
  build: Build,
  values: Given<Opportunities, 'org_id' | 'product_id' | 'venue_id'>,
) {
  const n = build.next();
  return build.row('opportunities', {
    url: `https://place.example/thread/${n}`,
    conversation_key: `conversation-${n}`,
    origin: 'found',
    ...(values.state === 'dismissed' ? { dismissal_reason: 'not_a_fit', dismissed_at: build.at() } : {}),
    ...values,
  });
}
