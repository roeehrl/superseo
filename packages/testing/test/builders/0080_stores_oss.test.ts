import { createTestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildProduct } from '../../src/builders/product.ts';
import {
  buildAsset,
  buildCaptureScript,
  buildInstallPath,
  buildStoreExperiment,
  buildStoreListing,
  buildStoreReview,
} from '../../src/builders/stores_oss.ts';
import { createTestClock } from '../../src/clock.ts';
import { codonic, seedWorld, tidewater, type World } from '../../src/world/index.ts';

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let world: World;
const owners: { org_id: string; product_id: string }[] = [];

beforeAll(async () => {
  database = await createTestDatabase();
  world = await seedWorld(database.owner, createTestClock());
  for (const { id } of [codonic, tidewater]) {
    const product = await buildProduct(world.build, { org_id: id });
    owners.push({ org_id: id, product_id: product.id });
  }
});

afterAll(() => database?.drop());

describe('builders of migration 0080', () => {
  it.each([
    ['store_listings', buildStoreListing],
    ['store_experiments', buildStoreExperiment],
    ['store_reviews', buildStoreReview],
    ['capture_scripts', buildCaptureScript],
    ['assets', buildAsset],
    ['install_paths', buildInstallPath],
  ] as const)('makes a row of %s for each organization, twice', async (_table, make) => {
    for (const owner of owners) {
      const first = await make(world.build, owner);
      const second = await make(world.build, owner);
      expect(first).toMatchObject(owner);
      expect(second.id).not.toBe(first.id);
    }
  });

  it('starts each machine in its first state', async () => {
    const [owner] = owners as [(typeof owners)[number]];
    expect((await buildStoreExperiment(world.build, owner)).state).toBe('planned');
    expect((await buildAsset(world.build, owner)).state).toBe('current');
    expect((await buildInstallPath(world.build, owner)).state).toBe('planned');
  });

  it('gives a later state what its table asks of it', async () => {
    const [owner] = owners as [(typeof owners)[number]];
    const states = ['waiting_release', 'in_review', 'running', 'ended', 'read', 'applied', 'stopped'];
    for (const [index, state] of states.entries()) {
      const row = await buildStoreExperiment(world.build, { ...owner, state, locale: `x-${index}` });
      expect(row.state).toBe(state);
    }
    for (const state of ['needs_update', 'missing']) {
      expect((await buildAsset(world.build, { ...owner, state })).state).toBe(state);
    }
    for (const state of ['live', 'gate_not_met', 'broken']) {
      expect((await buildInstallPath(world.build, { ...owner, state })).state).toBe(state);
    }
    expect((await buildAsset(world.build, { ...owner, made_how: 'captured' })).demo_statement_at).toBeNull();
    expect((await buildStoreReview(world.build, { ...owner, kind: 'praise' })).sorted_at).not.toBeNull();
  });
});
