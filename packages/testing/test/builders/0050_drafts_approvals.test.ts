import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Build } from '../../src/builders/build.ts';
import {
  buildApproval,
  buildDraft,
  buildLink,
  buildPlacement,
  buildStandingApproval,
} from '../../src/builders/draft.ts';
import { buildProduct } from '../../src/builders/product.ts';
import { buildVenue } from '../../src/builders/venue.ts';
import { createTestClock } from '../../src/index.ts';
import { codonic, seedWorld, tidewater } from '../../src/world/index.ts';

let db: TestDatabase;
let build: Build;

beforeAll(async () => {
  db = await createTestDatabase();
  ({ build } = await seedWorld(db.owner, createTestClock()));
});
afterAll(() => db?.drop());

describe.each([codonic, tidewater])('the builders of drafts and approvals in $name', ({ id: org_id }) => {
  let product_id: string;
  let venue_id: string;
  beforeAll(async () => {
    product_id = (await buildProduct(build, { org_id })).id;
    venue_id = (await buildVenue(build)).id;
  });

  it('makes a draft with a passed version', async () => {
    const { draft, version } = await buildDraft(build, { org_id, product_id, venue_id });
    expect(draft).toMatchObject({ org_id, product_id, venue_id, state: 'ready' });
    expect(version).toMatchObject({ org_id, draft_id: draft.id, check_state: 'passed' });
  });

  it('makes a proposed standing approval', async () => {
    const row = await buildStandingApproval(build, { org_id, product_id, venue_id });
    expect(row).toMatchObject({ org_id, product_id, venue_id, state: 'proposed', route: 'api' });
    const browser = await buildStandingApproval(build, {
      org_id,
      product_id,
      venue_id,
      kind: 'browser_post',
    });
    expect(browser).toMatchObject({ kind: 'browser_post', route: 'browser' });
  });

  it('makes a pending approval', async () => {
    const row = await buildApproval(build, { org_id, product_id });
    expect(row).toMatchObject({ org_id, product_id, kind: 'item', state: 'pending' });
    // A second one waits beside it: the same payload would wait once.
    expect((await buildApproval(build, { org_id })).payload_hash).not.toBe(row.payload_hash);
  });

  it('makes a recorded placement by each way it can go out', async () => {
    const given = { org_id, product_id, venue_id };
    expect(await buildPlacement(build, given)).toMatchObject({
      ...given,
      state: 'recorded',
      posted_by_kind: 'platform',
    });
    expect(await buildPlacement(build, { ...given, route: 'by_hand' })).toMatchObject({
      posted_by_kind: 'person',
    });
    expect(await buildPlacement(build, { ...given, route: 'pull_request' })).toMatchObject({
      pr_state: 'open',
    });
  });

  it('makes a link of each form', async () => {
    const given = { org_id, product_id };
    expect(await buildLink(build, given)).toMatchObject({ ...given, form: 'tagged' });
    expect(await buildLink(build, { ...given, form: 'short' })).toMatchObject({
      short_host: 'go.product.example',
    });
    expect(await buildLink(build, { ...given, form: 'store_token' })).toMatchObject({ store: 'app_store' });
  });
});
