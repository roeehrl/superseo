/** The products that answers name. Chapter 10 sections 5.2 and 7.1. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildCitedSource, buildNamedProduct } from '@superseo/testing/builders/search_answers';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import {
  us as american,
  answer,
  aProduct,
  aSet,
  askedWindow,
  closedRound,
  german,
  named,
  needs,
  org_id,
  released,
} from './world.ts';

let app: TestApp;
// A window is hundreds of rows, each written on its own.
vi.setConfig({ testTimeout: 30_000 });

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const mentionsOf = (sampleId: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    const { rows } = await sql<{ named_product_id: string; order: number }>`
      select named_product_id, "order" from answer_mentions where sample_id = ${sampleId} order by "order"`.execute(
      trx,
    );
    return rows.map((row) => [row.named_product_id, row.order]);
  });

describe('sample.named_list', () => {
  test('who the answers name, with shares that overlap', async () => {
    const { product, set } = await released(app, 0);
    const ids = await needs(app, product.id, 10);
    const us = await named(app, product.id, 'Ours', true);
    const them = await buildNamedProduct(app.build, {
      org_id,
      product_id: product.id,
      name: 'Plan Check',
      aliases: ['PlanCheck Pro'],
      is_competitor: true,
      confirmed_at: app.build.at(),
    });
    const maybe = await named(app, product.id, 'Imagined');
    const page = await buildCitedSource(app.build, {
      org_id,
      product_id: product.id,
      url: 'https://www.plan-check.example/docs',
      host: 'www.plan-check.example',
      kind: 'other_product',
    });
    await askedWindow(app, set, ids, () => ({ names: [them] }), { newest: 29 });
    await askedWindow(app, set, ids, (at, run) => ({
      names: run < 4 ? [them, us] : run < 6 ? [them] : [],
      cites: at === 0 && run === 0 ? [{ id: page.id, url: page.url, host: page.host }] : [],
    }));
    const list = (more: Record<string, unknown> = {}) =>
      app.as.viewer.ok('sample.named_list', { product_id: product.id, ...more });
    const all = await list();
    expect(all.total).toBe(3);
    expect(all.items.map(({ id }) => id)).toEqual([them.id, us.id, maybe.id]);
    expect(all.items[0]).toMatchObject({
      name: 'Plan Check',
      aliases: ['PlanCheck Pro'],
      is_competitor: true,
      count: 60,
      base: 80,
      value: 0.75,
      named_first: { count: 60, value: 0.75 },
      previous: 1,
      difference: -0.25,
      change: 'down',
      stances: { recommended: 60, listed: 0, in_passing: 0, advised_against: 0 },
      cited_pages: 1,
    });
    expect(all.items[1]).toMatchObject({
      is_ours: true,
      value: 0.5,
      named_first: { count: 0 },
      change: 'up',
    });
    expect(all.items[2]).toMatchObject({ confirmed_at: null, count: 0, base: 80, value: 0 });
    expect(all.no_product).toMatchObject({ count: 20, base: 80, value: 0.25, previous: 0, change: 'up' });

    const found = async (more: Record<string, unknown>) => (await list(more)).items.map(({ id }) => id);
    expect(await found({ is: 'ours' })).toEqual([us.id]);
    expect(await found({ is: 'competitor' })).toEqual([them.id]);
    expect(await found({ is: 'unconfirmed' })).toEqual([maybe.id]);
    expect(await found({ is: 'other' })).toEqual([]);
    expect(await found({ search: 'checkpro' })).toEqual([]);
    expect(await found({ search: 'plancheck' })).toEqual([them.id]);
    const first = await list({ limit: 1 });
    expect(await found({ limit: 2, cursor: first.next_cursor })).toEqual([us.id, maybe.id]);
    // The page was cited by ChatGPT alone.
    const gemini = await list({ engine: 'gemini' });
    expect(gemini.items[0]).toMatchObject({ state: 'no_answers', value: null });
    expect(gemini.items.map(({ cited_pages }) => cited_pages)).toEqual([0, 0, 0]);
    expect((await list({ engine: 'chatgpt' })).items[0]?.cited_pages).toBe(1);
  });
});

describe('what the reader has not listed yet', () => {
  test('counts for us, as in the share, and against nobody else', async () => {
    const { product, set } = await released(app, 0);
    const ids = await needs(app, product.id, 10);
    const us = await named(app, product.id, 'Ours', true);
    const them = await named(app, product.id, 'Sheetwise');
    // Six of the eight answers to each prompt were read. The plain match found us in one of the other two.
    await askedWindow(app, set, ids, (_, run) => ({
      names: run < 2 ? [us, them] : run < 5 ? [them] : run === 6 ? [us] : [],
      matched: run > 5,
    }));
    const { items, ...page } = await app.as.viewer.ok('sample.named_list', { product_id: product.id });
    const ours = items.find(({ is_ours }) => is_ours);
    const theirs = items.find(({ id }) => id === them.id);
    expect(ours).toMatchObject({ count: 30, base: 80, value: 0.375, named_first: { count: 20, base: 60 } });
    expect(theirs).toMatchObject({ count: 50, base: 60, value: 0.833, named_first: { count: 30, base: 60 } });
    expect(page).toMatchObject({ no_product: { count: 10, base: 60, value: 0.167 }, names_not_read: 20 });

    // `sample.share` has the same figures.
    const share = async (more: Record<string, unknown> = {}) =>
      (await app.as.viewer.ok('sample.share', { product_id: product.id, ...more })).items[0];
    expect(await share()).toMatchObject({
      count: 30,
      base: 80,
      names_not_read: 20,
      named_first: { count: 20, base: 60 },
    });
    expect(await share({ named_product_id: them.id })).toMatchObject({
      count: 50,
      base: 60,
      value: 0.833,
      names_not_read: 20,
      mechanisms: [{ key: 'searched_without_us', count: 50, base: 60 }],
    });
  });
});

describe('two countries', () => {
  test('each has its own answers', async () => {
    const { product, set, ids } = await released(app, 1);
    const us = await named(app, product.id, 'Ours', true);
    const abroad = await aSet(app, product.id, ids, {
      setting: JSON.stringify(german),
      state: 'released',
    });
    await askedWindow(app, set, ids, () => ({ names: [us] }));
    await askedWindow(app, abroad, ids, (_, run) => ({ names: run < 2 ? [us] : [], country: 'DE' }));
    const countIn = async (setting: typeof american | typeof german) =>
      (await app.as.viewer.ok('sample.named_list', { product_id: product.id, setting })).items[0];
    expect(await countIn(american)).toMatchObject({ id: us.id, count: 8, base: 8 });
    expect(await countIn(german)).toMatchObject({ id: us.id, count: 2, base: 8 });
  });
});

describe('sample.named_update', () => {
  test('says what a product is, once', async () => {
    const product = await aProduct(app);
    const { id } = await named(app, product.id, 'Sheetwise');
    const update = (is_competitor: boolean) =>
      app.as.member.ok('sample.named_update', { named_product_id: id, is_competitor });
    expect(await update(true)).toMatchObject({
      product: {
        is_competitor: true,
        confirmed_at: expect.any(String),
        confirmed_by: { name: 'Lin Wei', via: null },
      },
      merged: null,
    });
    const audits = (await app.audit('sample.named_update')).length;
    await update(true);
    expect(await update(false)).toMatchObject({ product: { is_competitor: false } });
    expect((await app.audit('sample.named_update')).length).toBeGreaterThan(audits);
  });

  test('two names of one become one, and an answer names it once', async () => {
    const { product, set, ids } = await released(app, 1);
    const round = await closedRound(app, set, 3);
    const [prompt_id = ''] = ids;
    const them = await named(app, product.id, 'Sheetwise');
    const again = await buildNamedProduct(app.build, {
      org_id,
      product_id: product.id,
      name: 'SheetWise Inc',
      aliases: ['sheetwise', 'SW'],
      is_competitor: true,
    });
    const third = await named(app, product.id, 'Third');
    const say = (names: { id: string; is_ours: boolean }[]) =>
      answer(app, product.id, { prompt_id, round_id: round.id, names });
    const both = await say([again, third, them]);
    const only = await say([third, again]);
    const { product: kept, merged } = await app.as.member.ok('sample.named_update', {
      named_product_id: again.id,
      merge_into: them.id,
    });
    expect(merged).toEqual({ id: again.id, name: 'SheetWise Inc', answers: 2 });
    expect(kept).toMatchObject({ id: them.id, aliases: ['SheetWise Inc', 'SW'], is_competitor: true });
    expect(await mentionsOf(both.id)).toEqual([
      [them.id, 1],
      [third.id, 2],
    ]);
    expect(await mentionsOf(only.id)).toEqual([
      [third.id, 1],
      [them.id, 2],
    ]);
    expect(await app.find('named_products', again.id)).toBeUndefined();
  });

  test('another spelling of our own name makes its answers name us', async () => {
    const { product, set, ids } = await released(app, 1);
    const round = await closedRound(app, set, 3);
    const us = await named(app, product.id, 'Ours', true);
    const typo = await named(app, product.id, 'Ourz');
    const one = await answer(app, product.id, {
      prompt_id: ids[0] ?? '',
      round_id: round.id,
      names: [typo],
    });
    await app.as.member.ok('sample.named_update', { named_product_id: typo.id, merge_into: us.id });
    expect((await app.as.viewer.ok('sample.get', { sample_id: one.id })).sample.answer).toMatchObject({
      named: true,
      named_first: true,
      named_by: 'person',
      names: [{ name: 'Ours', is_ours: true }],
    });
  });

  test('what it refuses', async () => {
    const product = await aProduct(app);
    const us = await named(app, product.id, 'Ours', true);
    const them = await named(app, product.id, 'Sheetwise');
    const elsewhere = await named(app, (await aProduct(app)).id, 'Elsewhere');
    const refused = (input: Record<string, unknown>) =>
      app.as.member.refused('sample.named_update', { named_product_id: them.id, ...input });
    expect(await refused({})).toMatchObject({ reason: 'invalid', field: 'is_competitor' });
    expect(await refused({ is_competitor: true, merge_into: us.id })).toMatchObject({
      field: 'is_competitor',
    });
    expect(await refused({ merge_into: them.id })).toMatchObject({ field: 'merge_into' });
    expect(await refused({ merge_into: elsewhere.id })).toMatchObject({ field: 'merge_into' });
    expect(await refused({ named_product_id: us.id, merge_into: them.id })).toMatchObject({
      field: 'merge_into',
    });
    expect(await refused({ named_product_id: us.id, is_competitor: true })).toMatchObject({
      field: 'is_competitor',
    });
    expect(await refused({ named_product_id: org_id, is_competitor: true })).toMatchObject({
      reason: 'not_found',
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.updateTable('products').set({ state: 'archived' }).where('id', '=', product.id).execute(),
    );
    expect(await refused({ is_competitor: true })).toMatchObject({
      reason: 'state',
      next: { operation: 'product.restore' },
    });
  });
});
