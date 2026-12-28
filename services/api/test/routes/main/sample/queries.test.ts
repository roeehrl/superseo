/** The tracked search queries. Chapter 09 section 7, chapter 15 section 8.2. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildSample } from '@superseo/testing/builders/measurement';
import { buildQueryGroup, buildTrackedQuery } from '@superseo/testing/builders/search_answers';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { aProduct, dayMs, org_id, us } from './world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const reading = (
  query: { id: string; product_id: string },
  daysAgo: number,
  more: Partial<Omit<Parameters<typeof buildSample>[1], 'kind' | 'tracked_query_id'>>,
) =>
  buildSample(app.build, {
    org_id,
    product_id: query.product_id,
    kind: 'web_rank',
    engine: 'google',
    tracked_query_id: query.id,
    state: 'ok',
    sampled_at: app.build.at(-daysAgo * dayMs),
    ...more,
  });

describe('sample.tracked_query_list', () => {
  test('the last confirmed reading, the one before, and the one that waits', async () => {
    const product = await aProduct(app);
    const query = await buildTrackedQuery(app.build, { org_id, product_id: product.id });
    const at = (position: number, confirmed = true) => ({ in_top10: position <= 10, position, confirmed });
    const before = await reading(query, 30, at(8));
    const confirmed = await reading(query, 9, { ...at(4), ai_overview_shown: true });
    // Search Console contradicts this one, so it is not shown.
    await reading(query, 8, { ...at(1), flagged: true });
    const waits = await reading(query, 2, at(34, false));
    await reading(query, 1, { state: 'failed', failed_reason: 'challenged' });
    const { items } = await app.as.viewer.ok('sample.tracked_query_list', { product_id: product.id });
    expect(items).toMatchObject([
      {
        id: query.id,
        state: 'active',
        reading: { sample_id: confirmed.id, in_top10: true, position: 4, ai_overview_shown: true },
        before: { sample_id: before.id, position: 8 },
        unconfirmed: { sample_id: waits.id, in_top10: false, position: null },
        failed: { reason: 'challenged' },
      },
    ]);
  });

  test('filters, pages, and leaves the terms of a store and other products out', async () => {
    const product = await aProduct(app);
    const group = await buildQueryGroup(app.build, {
      org_id,
      product_id: product.id,
      label: 'Checking plans',
      intent: 'best_of',
    });
    const make = (text: string, more: Partial<Parameters<typeof buildTrackedQuery>[1]> = {}) =>
      buildTrackedQuery(app.build, {
        org_id,
        product_id: product.id,
        text,
        created_at: app.build.at(app.build.next()),
        ...more,
      });
    const first = await make('plan check', { group_id: group.id });
    const second = await make('plan 100% review');
    const gone = await make('old words', { state: 'removed', removed_at: app.build.at() });
    const list = (more: Record<string, unknown> = {}) =>
      app.as.viewer.ok('sample.tracked_query_list', { product_id: product.id, ...more });
    const found = async (more: Record<string, unknown>) => (await list(more)).items.map(({ id }) => id);
    expect(await found({})).toEqual([second.id, first.id]);
    expect((await list({ group_id: group.id })).items).toMatchObject([
      { id: first.id, group: { id: group.id, label: 'Checking plans' }, reading: null, failed: null },
    ]);
    expect(await found({ search: '100%' })).toEqual([second.id]);
    expect((await list({ state: 'removed' })).items).toMatchObject([
      { id: gone.id, removed: { at: expect.any(String) } },
    ]);
    const page = await list({ limit: 1 });
    expect(await found({ limit: 1, cursor: page.next_cursor })).toEqual([first.id]);
    const agent = app.platformAgent('supervisor', { productId: product.id });
    expect((await agent.ok('sample.tracked_query_list', {})).items).toHaveLength(2);
    const other = app.platformAgent('supervisor', { productId: (await aProduct(app)).id });
    expect((await other.ok('sample.tracked_query_list', {})).items).toEqual([]);
  });
});

test('a query is added once, removed with its readings kept, and comes back with them', async () => {
  const product = await aProduct(app);
  const group = await buildQueryGroup(app.build, {
    org_id,
    product_id: product.id,
    label: 'Checking plans',
    intent: 'best_of',
  });
  const add = (more: Record<string, unknown> = {}) =>
    app.as.member.ok('sample.tracked_query_add', {
      product_id: product.id,
      text: '  Plan   Check ',
      ...us,
      ...more,
    });
  const query = await add();
  expect(query).toMatchObject({
    text: 'plan check',
    engine: 'google',
    setting: { country: 'US', language: 'en', device: 'desktop' },
    group: null,
    state: 'active',
    added: { by: { name: 'Lin Wei' } },
    reading: null,
  });
  expect((await add()).id).toBe(query.id);
  expect((await add({ device: 'phone' })).id).not.toBe(query.id);
  expect(await add({ group_id: group.id })).toMatchObject({ id: query.id, group: { id: group.id } });
  const kept = await reading({ id: query.id, product_id: product.id }, 2, {
    confirmed: true,
    in_top10: true,
    position: 3,
  });
  const remove = () => app.as.member.ok('sample.tracked_query_remove', { tracked_query_id: query.id });
  expect(await remove()).toMatchObject({
    state: 'removed',
    removed: { by: { name: 'Lin Wei' } },
    reading: { sample_id: kept.id },
  });
  expect((await remove()).state).toBe('removed');
  expect(await add()).toMatchObject({
    id: query.id,
    state: 'active',
    removed: null,
    reading: { sample_id: kept.id },
  });
});

test('what adding and removing refuse', async () => {
  const product = await aProduct(app);
  const archived = await aProduct(app, { name: 'Archived' });
  await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('products').set({ state: 'archived' }).where('id', '=', archived.id).execute(),
  );
  const foreign = await buildQueryGroup(app.build, {
    org_id,
    product_id: archived.id,
    label: 'Other',
    intent: 'best_of',
  });
  const refused = (more: Record<string, unknown>) =>
    app.as.member.refused('sample.tracked_query_add', { product_id: product.id, text: 'x', ...us, ...more });
  expect(await refused({ product_id: archived.id })).toMatchObject({ reason: 'state' });
  expect(await refused({ group_id: foreign.id })).toMatchObject({ reason: 'invalid', field: 'group_id' });
  expect(await refused({ group_id: org_id })).toMatchObject({ reason: 'not_found' });
  expect(
    await app.as.member.refused('sample.tracked_query_remove', { tracked_query_id: org_id }),
  ).toMatchObject({ reason: 'not_found' });
});
