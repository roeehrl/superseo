/** Each builder of the tables of 0030_plans.sql makes a row that the database takes. */
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Build } from '../../src/builders/build.ts';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '../../src/builders/plans.ts';
import { buildAudience, buildProduct } from '../../src/builders/product.ts';
import { createTestClock } from '../../src/clock.ts';
import { codonic, seedWorld, tidewater } from '../../src/world/index.ts';

let database: TestDatabase;
let build: Build;

beforeAll(async () => {
  const clock = createTestClock();
  database = await createTestDatabase({ clock });
  ({ build } = await seedWorld(database.owner, clock));
});

afterAll(() => database?.drop());

async function scope(org_id: string) {
  const product = await buildProduct(build, { org_id });
  return { org_id, product_id: product.id };
}

describe.each([codonic, tidewater])('the builders of plans, for $name', ({ id }) => {
  it('makes a row of each table in its first state', async () => {
    const of = await scope(id);
    const plan = await buildPlan(build, of);
    expect(plan).toMatchObject({ ...of, version: 1 });

    const audience_id = (await buildAudience(build, of)).id;
    const campaign = await buildCampaign(build, { ...of, audience_id });
    expect(campaign).toMatchObject({ ...of, audience_id, state: 'proposed', default_action: 'accept' });

    const item = await buildPlanItem(build, { ...of, plan_id: plan.id });
    expect(item).toMatchObject({ ...of, plan_id: plan.id, state: 'proposed', gate_state: 'open' });

    const task = await buildTask(build, of);
    expect(task).toMatchObject({ ...of, kind: 'search.connect', engine: 'search', state: 'scheduled' });
  });
});

describe('what another state or kind brings', () => {
  it('gives a campaign of each state', async () => {
    const of = await scope(codonic.id);
    for (const state of ['active', 'paused', 'finished', 'discarded']) {
      const audience_id = (await buildAudience(build, of)).id;
      expect(await buildCampaign(build, { ...of, audience_id, state })).toMatchObject({ state });
    }
  });

  it('gives a plan item of each state and gate state', async () => {
    const of = await scope(codonic.id);
    const plan_id = (await buildPlan(build, of)).id;
    for (const state of ['accepted', 'running', 'done', 'disputed', 'withdrawn']) {
      expect(await buildPlanItem(build, { ...of, plan_id, state })).toMatchObject({ state });
    }
    for (const gate_state of ['blocked_until', 'blocked_on', 'unknown']) {
      expect(await buildPlanItem(build, { ...of, plan_id, gate_state })).toMatchObject({ gate_state });
    }
    expect(await buildPlanItem(build, { ...of, plan_id, playbook_key: 'store.reviews' })).toMatchObject({
      playbook_row_version: 1,
    });
  });

  it('gives a task of each state, with the engine of its kind', async () => {
    const of = await scope(codonic.id);
    for (const state of [
      'preparing',
      'needs_person',
      'held',
      'sending',
      'done',
      'skipped',
      'not_posted',
      'cancelled',
    ]) {
      expect(await buildTask(build, { ...of, state })).toMatchObject({ state });
    }
    expect(await buildTask(build, { ...of, kind: 'outreach.reply' })).toMatchObject({ engine: 'outreach' });
  });
});
