/** A share with its range, and what changed. Chapter 10 section 7. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildAnnotation } from '@superseo/testing/builders/measurement';
import { buildCitedSource } from '@superseo/testing/builders/search_answers';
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
  prompt,
  released,
} from './world.ts';

let app: TestApp;
// A window is hundreds of rows, each written on its own.
vi.setConfig({ testTimeout: 30_000 });

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

/** Ten needs. This window half of the answers name us, and in the one before none did. */
async function tenNeeds() {
  const { product, set } = await released(app, 0);
  const ids = await needs(app, product.id, 10);
  const us = await named(app, product.id, 'Ours', true);
  const them = await named(app, product.id, 'Sheetwise');
  const own = await buildCitedSource(app.build, {
    org_id,
    product_id: product.id,
    url: 'https://ours.example/guide',
    host: 'ours.example',
    kind: 'own_page',
  });
  await askedWindow(app, set, ids, () => ({ names: [them] }), { newest: 29 });
  const { rounds } = await askedWindow(app, set, ids, (at, run) => {
    const isNamed = run < (at % 2 === 0 ? 6 : 2);
    return {
      names: isNamed ? [us, them] : [them],
      searched: run === 7 ? 'no' : 'yes',
      ...(run === 0 ? { cites: [{ id: own.id, url: own.url, host: own.host }] } : {}),
    };
  });
  return { product, set, ids, us, them, rounds };
}

describe('sample.share', () => {
  test('the share, its range, what changed, and no rank', async () => {
    const { product, set, ids, them, rounds } = await tenNeeds();
    const [first = ''] = ids;
    const share = (more: Record<string, unknown> = {}) =>
      app.as.viewer.ok('sample.share', { product_id: product.id, ...more });
    const { items, method } = await share();
    expect(method).toEqual({ level: 0.9, draws: 2000, seed: 20_270_112 });
    expect(items.map(({ engine }) => engine)).toEqual([null, 'chatgpt']);
    const [pooled] = items;
    expect(pooled).toMatchObject({
      metric: 'answers.named',
      unit: 'share',
      name: product.name,
      named_product_id: null,
      count: 40,
      base: 80,
      value: 0.5,
      state: 'ok',
      state_text: null,
      named_first: { count: 40, base: 80, value: 0.5 },
      prompts: 10,
      needs: 10,
      thin_cells: 0,
      set_versions: [1],
      previous: 0,
      previous_count: 0,
      previous_base: 80,
      difference: 0.5,
      change: 'up',
      not_compared_because: null,
      source: 'ChatGPT',
      last_day: '2027-01-11',
    });
    expect(pooled?.low).toBeGreaterThan(0.3);
    expect(pooled?.low).toBeLessThan(0.5);
    expect(pooled?.high).toBeGreaterThan(0.5);
    expect(pooled?.difference_low).toBeGreaterThan(0);
    expect(JSON.stringify(items)).not.toMatch(/"(rank|place|position)"/);
    // The answers that searched and cite our page, those that searched and do not, and those from memory.
    expect(pooled?.mechanisms).toMatchObject([
      { key: 'searched_and_cites_us', count: 10, base: 10, value: 1, of_answers: 0.125 },
      { key: 'searched_without_us', count: 30, base: 60, value: 0.5, of_answers: 0.75 },
      { key: 'from_memory', count: 0, base: 10, value: 0, of_answers: 0.125 },
    ]);
    // The lineage names the same value of the catalog.
    const { from, to } = pooled?.window ?? {};
    expect(pooled?.lineage).toContain(`answers.named?product=${product.id}&from=${from}&to=${to}`);

    // `metric.query` gives the same share for the same days, with the same range.
    const known = await app.as.viewer.ok('metric.query', {
      product_id: product.id,
      metrics: ['answers.named'],
      window: `${from}_${to}`,
    });
    const value = JSON.stringify(known);
    expect(value).toContain('"value":0.5');
    expect(value).toContain('"count":40,"base":80');

    const others = (await share({ named_product_id: them.id })).items[0];
    expect(others).toMatchObject({
      metric: 'answers.others',
      name: 'Sheetwise',
      value: 1,
      named_first: { count: 40 },
      change: 'within',
      difference: 0,
    });

    // One prompt has the interval of its own answers.
    const one = (await share({ prompt_id: first })).items[0];
    expect(one).toMatchObject({ prompt_id: first, count: 6, base: 8, value: 0.75, change: 'up' });
    expect(one?.low).toBeCloseTo(0.46, 1);
    expect((await share({ by: 'prompt' })).items).toHaveLength(10);
    const byNeed = (await share({ by: 'need' })).items;
    expect(byNeed).toHaveLength(10);
    expect(byNeed[0]).toMatchObject({ need: 'need 0', state: 'few_needs', count: 6, base: 8, value: null });
    expect((await share({ by: 'kind' })).items).toMatchObject([
      { kind: 'best_of', value: 0.5, lineage: null },
    ]);

    const trend = (await share({ by: 'window' })).items;
    expect(trend.map(({ value, change }) => [value, change])).toEqual([
      [0.5, 'up'],
      [0, 'not_compared'],
    ]);
    expect(trend[1]).toMatchObject({ not_compared_because: 'no_earlier_data', previous: null });
    expect((await share({ window: 'prev', compare: 'none' })).items[0]).toMatchObject({
      value: 0,
      change: null,
    });
    const days = `${rounds[2]?.opens_at.toISOString().slice(0, 10)}_2027-01-12`;
    // Two rounds have four answers to a prompt, which is a count and no share.
    expect((await share({ window: days })).items[0]).toMatchObject({ state: 'thin', base: 40, value: null });

    // A pilot and an extra answer are in no figure.
    await answer(app, product.id, { prompt_id: first, round_id: rounds[3]?.id ?? '', in_headline: false });
    expect((await share()).items[0]?.base).toBe(80);
    expect(set.version).toBe(1);

    await buildAnnotation(app.build, {
      org_id,
      product_id: product.id,
      kind: 'engine_release',
      subject: 'chatgpt',
      starts_on: '2026-12-18',
    });
    expect((await share()).items[0]).toMatchObject({
      change: 'not_compared',
      not_compared_because: 'engine_release',
      previous: 0,
      difference: null,
    });
  });

  test('an engine with many thin prompts is incomplete and stays out of the figure of all', async () => {
    const { product, set } = await released(app, 0);
    const ids = await needs(app, product.id, 13);
    const us = await named(app, product.id, 'Ours', true);
    const { rounds } = await askedWindow(app, set, ids, () => ({ names: [us] }));
    // Three of thirteen prompts got too few answers here, which is over a fifth.
    await askedWindow(app, set, ids, (at, run) => (at < 3 && run > 3 ? { state: 'failed' } : {}), {
      engine: 'perplexity',
      rounds,
    });
    const { items } = await app.as.viewer.ok('sample.share', { product_id: product.id });
    const [pooled, , perplexity] = items;
    expect(pooled).toMatchObject({
      value: 1,
      base: 104,
      engines_left_out: ['perplexity'],
      failed: 12,
      thin_cells: 3,
      state: 'ok',
      state_text: expect.stringContaining('Perplexity'),
    });
    expect(perplexity).toMatchObject({ engine: 'perplexity', state: 'incomplete', value: 0, base: 80 });
  });

  test('few needs are counts, brand prompts are apart, and an API reading has its own line', async () => {
    const { product, set, ids } = await released(app, 1);
    const [id = ''] = ids;
    const us = await named(app, product.id, 'Ours', true);
    const brand = await prompt(app, product.id, { kind: 'brand' });
    const { rounds } = await askedWindow(app, set, [id], (_, run) => ({ names: run < 2 ? [us] : [] }));
    await askedWindow(app, set, [id], () => ({ names: [us], by: 'api' as const }), { rounds });
    await askedWindow(app, set, [brand.id], () => ({ names: [us], in_headline: false }), { rounds });
    const { items } = await app.as.viewer.ok('sample.share', { product_id: product.id });
    expect(items.map((one) => [one.engine, one.interface, one.count, one.base, one.state])).toEqual([
      [null, 'consumer', 2, 8, 'few_needs'],
      ['chatgpt', 'consumer', 2, 8, 'few_needs'],
      ['chatgpt', 'api', 8, 8, 'few_needs'],
    ]);
    const asked = await app.as.viewer.ok('sample.share', {
      product_id: product.id,
      kind: 'brand',
    });
    expect(asked.items[0]).toMatchObject({ kind: 'brand', count: 8, base: 8, lineage: null });
  });

  test('our page is ours under an address with a tail, on a host that is no site of ours', async () => {
    const { product, set, ids } = await released(app, 1);
    const own = await buildCitedSource(app.build, {
      org_id,
      product_id: product.id,
      url: 'https://docs.host.example/ours',
      host: 'docs.host.example',
      kind: 'own_page',
    });
    const cites = [{ id: own.id, url: `${own.url}?utm_source=chatgpt.com`, host: own.host }];
    await askedWindow(app, set, ids, () => ({ cites }));
    const { items } = await app.as.viewer.ok('sample.share', { product_id: product.id });
    expect(items[0]?.mechanisms).toMatchObject([{ key: 'searched_and_cites_us', base: 8 }]);
    const { summary } = await app.as.viewer.ok('sample.source_list', { product_id: product.id });
    expect(summary.own).toMatchObject([{ citations: 8, ours: 8 }]);
  });

  test('two countries are never mixed', async () => {
    const { product, set, ids } = await released(app, 1);
    const us = await named(app, product.id, 'Ours', true);
    const abroad = await aSet(app, product.id, ids, {
      setting: JSON.stringify(german),
      state: 'released',
    });
    await askedWindow(app, set, ids, () => ({ names: [us] }));
    await askedWindow(app, abroad, ids, (_, run) => ({ names: run < 2 ? [us] : [], country: 'DE' }));
    const shareIn = async (setting: typeof american | typeof german) =>
      (await app.as.viewer.ok('sample.share', { product_id: product.id, setting })).items[0];
    expect(await shareIn(american)).toMatchObject({ setting: american, count: 8, base: 8 });
    expect(await shareIn(german)).toMatchObject({ setting: german, count: 2, base: 8 });
  });

  test('excludes thin cells from single-prompt shareIn and pairs country and place in shareDifference', async () => {
    const { shareIn, shareDifference, promptDifference } = await import(
      '../../../../src/domain/metrics/answers.ts'
    );
    const { rateDifference } = await import('../../../../src/domain/metrics/chance.ts');
    const baseRow = {
      product_id: 'p1',
      prompt: 'pr1',
      need: 'n1',
      country: 'US',
      place: 'cloud',
      day: '2027-01-05',
      named_first: 0,
      cited: 0,
      no_search: 0,
      hosts: {},
      products: {},
      last_at: new Date('2027-01-05T00:00:00Z'),
    };
    const single = shareIn(
      [
        { ...baseRow, engine: 'chatgpt', answers: 8, named: 4 },
        { ...baseRow, engine: 'claude', answers: 2, named: 2 },
      ],
      'answers.named',
      '',
      { engine: null, prompt: 'pr1' },
    );
    expect(single).toMatchObject({ count: 4, base: 8, value: 0.5 });

    // Mismatched place/country cells must not pair in shareDifference.
    const nowShare = shareIn(
      [{ ...baseRow, engine: 'chatgpt', place: 'runner', answers: 8, named: 6 }],
      'answers.named',
      '',
      { engine: 'chatgpt', prompt: 'pr1' },
    );
    const beforeShare = shareIn(
      [{ ...baseRow, engine: 'chatgpt', place: 'cloud', answers: 8, named: 2 }],
      'answers.named',
      '',
      { engine: 'chatgpt', prompt: 'pr1' },
    );
    expect(shareDifference(nowShare, beforeShare)).toBeNull();
    expect(promptDifference(nowShare, beforeShare)).toBeNull();

    // Newcombe rateDifference avoids variance collapse at 0/8 vs 0/8 and stays inside [-1, 1].
    const zeroDiff = rateDifference(0, 8, 0, 8);
    expect(zeroDiff.low).toBeLessThan(0);
    expect(zeroDiff.high).toBeGreaterThan(0);
    const bigDiff = rateDifference(6, 8, 0, 8);
    expect(bigDiff.high).toBeLessThanOrEqual(1);
    expect(bigDiff.low).toBeGreaterThan(0);
  });

  test('never pools runner and cloud answers into one share, and computes pass-1 matches when pass 2 fails', async () => {
    const { answerRows, shareIn } = await import('../../../../src/domain/metrics/answers.ts');
    const { product, set } = await released(app, 0);
    const ids = await needs(app, product.id, 1);
    const [promptId = ''] = ids;
    const us = await named(app, product.id, 'Ours', true);
    const round = await closedRound(app, set, 5);
    for (let i = 0; i < 6; i += 1) {
      await answer(app, product.id, {
        prompt_id: promptId,
        round_id: round.id,
        place: 'cloud',
        names: i < 4 ? [us] : [],
        matched: i >= 4,
      });
      await answer(app, product.id, {
        prompt_id: promptId,
        round_id: round.id,
        place: 'runner',
        names: i < 1 ? [us] : [],
      });
    }
    const { items } = await app.as.viewer.ok('sample.share', { product_id: product.id });
    const pooled = items.filter(({ engine }) => engine === null);
    expect(pooled).toHaveLength(2);
    expect(
      pooled.map(({ count, base, lineage }) => ({
        count,
        base,
        place: lineage?.match(/by\.place=(\w+)/)?.[1],
      })),
    ).toEqual([
      { count: 4, base: 6, place: 'cloud' },
      { count: 1, base: 6, place: 'runner' },
    ]);

    // answerRows keeps pass-1-only matches for answers.named, while restricting answers.named_first to pass 2.
    const rows = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      answerRows(trx, {
        orgId: org_id,
        timeZone: 'UTC',
        days: { from: '2026-12-15', to: '2027-01-12' },
        productIds: [product.id],
      }),
    );
    const cloudNamed = shareIn(
      rows.filter(({ place }) => place === 'cloud'),
      'answers.named',
      '',
      { engine: 'chatgpt', prompt: promptId },
    );
    expect(cloudNamed).toMatchObject({ count: 4, base: 6 });
    const cloudFirst = shareIn(
      rows.filter(({ place }) => place === 'cloud'),
      'answers.named_first',
      '',
      { engine: 'chatgpt', prompt: promptId },
    );
    expect(cloudFirst).toMatchObject({ count: 4, base: 4, value: null });
  });

  test('without a product, those of the caller, and what is of another product is refused', async () => {
    const { product, set, ids } = await released(app, 1);
    const other = await aProduct(app);
    const foreign = await named(app, other.id, 'Elsewhere');
    await closedRound(app, set, 3);
    const agent = app.platformAgent('analyst', { productId: product.id });
    const own = await agent.ok('sample.share', { compare: 'previous' });
    expect(own.items.map(({ product_id }) => product_id)).toEqual([product.id]);
    expect(own.items[0]).toMatchObject({ state: 'no_answers', value: null, change: null, base: 0 });
    const all = await app.as.viewer.ok('sample.share', {});
    expect(all.items.map(({ product_id }) => product_id)).toEqual(
      expect.arrayContaining([product.id, other.id]),
    );
    expect(all.items.find(({ product_id }) => product_id === other.id)?.state_text).toContain('No round');
    const refused = (input: Record<string, unknown>) => app.as.viewer.refused('sample.share', input);
    expect(await refused({ product_id: product.id, named_product_id: foreign.id })).toMatchObject({
      field: 'named_product_id',
    });
    expect(await refused({ product_id: other.id, prompt_id: ids[0] })).toMatchObject({ field: 'prompt_id' });
    expect(await refused({ named_product_id: org_id })).toMatchObject({ reason: 'not_found' });
    expect(await agent.refused('sample.share', { named_product_id: foreign.id })).toMatchObject({
      reason: 'scope',
    });
  });
});
