import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Build } from '../../src/builders/build.ts';
import {
  buildAudience,
  buildFact,
  buildNameRule,
  buildNeverSay,
  buildProduct,
  buildProductProfile,
  buildProductSource,
} from '../../src/builders/product.ts';
import { createTestClock } from '../../src/clock.ts';
import { codonic, seedWorld, tidewater } from '../../src/world/index.ts';

let db: TestDatabase;
let build: Build;

beforeAll(async () => {
  const clock = createTestClock();
  db = await createTestDatabase({ clock });
  ({ build } = await seedWorld(db.owner, clock));
});
afterAll(() => db.drop());

describe('the builders of the products migration', () => {
  it.each([codonic, tidewater])('make one row of each table for $name', async ({ id: org_id }) => {
    const product = await buildProduct(build, { org_id });
    expect(product).toMatchObject({ org_id, state: 'registered', paused: false });
    const of = { org_id, product_id: product.id };

    expect(await buildProductSource(build, of)).toMatchObject({ ...of, kind: 'site', read_state: 'pending' });
    expect(await buildProductProfile(build, of)).toMatchObject({ ...of, state: 'proposed' });
    expect(await buildFact(build, of)).toMatchObject({ ...of, state: 'proposed' });
    expect(await buildNeverSay(build, of)).toMatchObject({ ...of, state: 'proposed' });
    expect(await buildNameRule(build, of)).toMatchObject({ ...of, kind: 'own_name' });
    expect(await buildAudience(build, of)).toMatchObject({ ...of, state: 'proposed' });
  });

  it('make a second row beside the first, and the rows of a later state', async () => {
    const org_id = codonic.id;
    const product = await buildProduct(build, { org_id });
    const of = { org_id, product_id: product.id };

    for (const kind of ['site', 'repository', 'store_listing', 'documents'] as const) {
      expect(await buildProductSource(build, { ...of, kind })).toMatchObject({ kind });
      expect(await buildProductSource(build, { ...of, kind })).toMatchObject({ kind });
    }

    const first = await buildProductProfile(build, of);
    const next = await buildProductProfile(build, { ...of, state: 'confirmed' });
    expect(next.version).toBeGreaterThan(first.version);
    expect(next.confirmed_at).not.toBeNull();

    expect((await buildAudience(build, { ...of, state: 'confirmed' })).confirmed_at).not.toBeNull();
    expect((await buildNeverSay(build, { ...of, state: 'rejected' })).rejected_at).not.toBeNull();
    for (const state of ['confirmed', 'rejected', 'retired'] as const) {
      expect(await buildFact(build, { ...of, state })).toMatchObject({ state });
    }
  });
});
