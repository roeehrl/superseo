import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Build } from '../../src/builders/build.ts';
import { buildProduct } from '../../src/builders/product.ts';
import {
  buildAccount,
  buildListeningQuery,
  buildOpportunity,
  buildOrgVenueOverride,
  buildProductVenue,
  buildVenue,
  buildVenueRequest,
  buildVenueVerification,
} from '../../src/builders/venue.ts';
import { createTestClock } from '../../src/clock.ts';
import { codonic, seedWorld, tidewater } from '../../src/world/index.ts';

let db: TestDatabase;
let build: Build;

beforeAll(async () => {
  const clock = createTestClock();
  db = await createTestDatabase({ clock });
  ({ build } = await seedWorld(db.owner, clock));
});

afterAll(() => db?.drop());

/** A network and a product of one organization, which most of these rows belong to. */
async function ground(org_id: string) {
  const venue = await buildVenue(build);
  const product = await buildProduct(build, { org_id });
  return { venue, ids: { org_id, product_id: product.id, venue_id: venue.id } };
}

describe('the builders of venues and accounts', () => {
  it('makes a network entry and a check of it', async () => {
    const venue = await buildVenue(build);
    expect(venue).toMatchObject({ is_network: true, verify_state: 'unverified' });
    expect(await buildVenueVerification(build, { venue_id: venue.id })).toMatchObject({
      venue_id: venue.id,
      trigger: 'schedule',
      result: 'pending',
      decision: null,
    });
    expect(
      await buildVenueVerification(build, { venue_id: venue.id, result: 'loosened', decision: 'rejected' }),
    ).toMatchObject({ decision: 'rejected', decided_at: build.at() });
    expect(await buildVenueVerification(build, { venue_id: null, result: 'new_entry' })).toMatchObject({
      venue_id: null,
    });
  });

  it.each([codonic.id, tidewater.id])('makes one row of each kind for %s', async (org_id) => {
    const { venue, ids } = await ground(org_id);
    const venue_id = venue.id;

    expect(await buildOrgVenueOverride(build, { org_id, venue_id })).toMatchObject({
      org_id,
      venue_id,
      autopost: {},
    });
    expect(await buildAccount(build, { org_id, venue_id })).toMatchObject({
      org_id,
      venue_id,
      owner_id: null,
      standing: 'unknown',
    });
    expect(await buildVenueRequest(build, { org_id })).toMatchObject({
      org_id,
      kind: 'add',
      state: 'asked',
    });
    expect(await buildProductVenue(build, ids)).toMatchObject({ ...ids, state: 'watching' });
    expect(await buildListeningQuery(build, ids)).toMatchObject({
      ...ids,
      network: venue.network,
      state: 'active',
    });
    expect(await buildOpportunity(build, ids)).toMatchObject({ ...ids, origin: 'found', state: 'new' });
  });

  it('makes two of each beside each other, and the later states that need more columns', async () => {
    const { venue, ids } = await ground(codonic.id);
    const { org_id, venue_id } = ids;
    await buildAccount(build, { org_id, venue_id });
    await buildAccount(build, { org_id, venue_id });
    await buildListeningQuery(build, ids);
    await buildListeningQuery(build, ids);
    await buildOpportunity(build, ids);

    expect(await buildOpportunity(build, { ...ids, state: 'dismissed' })).toMatchObject({
      dismissal_reason: 'not_a_fit',
    });
    expect(await buildProductVenue(build, { ...ids, state: 'closed' })).toMatchObject({ state: 'closed' });
    expect(
      await buildVenueRequest(build, { org_id, kind: 'report', venue_id: venue.id, state: 'answered' }),
    ).toMatchObject({ venue_id: venue.id, answered_at: build.at() });
  });
});
