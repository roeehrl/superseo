/** What the answers of a window say of a prompt. Chapter 10 section 7.2. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildAnnotation } from '@superseo/testing/builders/measurement';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { wilson } from '../../../../src/domain/samples/index.ts';
import {
  us as american,
  answer,
  aProduct,
  aSet,
  askedWindow,
  closedRound,
  dayMs,
  german,
  named,
  org_id,
  prompt,
  released,
} from './world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

type Name = { id: string; is_ours: boolean };

/** Four closed rounds, two runs in each. `lists` are the names of each run, in the order they were asked. */
async function window(
  set: { id: string; product_id: string; version: number },
  prompt_id: string,
  lists: readonly (readonly Name[])[],
  {
    engine = 'chatgpt',
    newest = 1,
    ...more
  }: { engine?: string; newest?: number; by?: 'api'; country?: string } = {},
) {
  const rounds: Awaited<ReturnType<typeof closedRound>>[] = [];
  for (let at = 0; at < 4; at += 1) rounds.push(await closedRound(app, set, newest + 7 * (3 - at)));
  for (const [at, names] of lists.entries()) {
    const round = rounds[Math.floor(at / 2)];
    if (round === undefined) break;
    await answer(app, set.product_id, {
      prompt_id,
      round_id: round.id,
      engine,
      names,
      at: round.opens_at,
      ...more,
    });
  }
  return rounds;
}

test('the range is that of the design', () => {
  expect(wilson(2, 8)).toMatchObject({ low: expect.closeTo(0.09, 2), high: expect.closeTo(0.54, 2) });
  expect(wilson(0, 8)).toMatchObject({ low: 0, high: expect.closeTo(0.25, 2) });
  expect(wilson(8, 8).high).toBe(1);
});

describe('sample.prompt_get', () => {
  test('one prompt with its grid, its shares and who else is named', async () => {
    const { product, set, ids } = await released(app, 1);
    const [id = ''] = ids;
    const us = await named(app, product.id, 'Ours', true);
    const them = await named(app, product.id, 'Sheetwise');
    const rounds = await window(set, id, [[them, us], [us], [them], [them], [], [them], [], [them]]);
    const [last] = rounds.slice(-1);
    if (last === undefined) throw new Error('No round');
    // Two more engines: one with too few answers, and one that is no assistant.
    await answer(app, product.id, {
      prompt_id: id,
      round_id: last.id,
      engine: 'perplexity',
      names: [us],
      searched: 'no',
    });
    await answer(app, product.id, {
      prompt_id: id,
      round_id: last.id,
      engine: 'perplexity',
      state: 'failed',
    });
    await answer(app, product.id, { prompt_id: id, round_id: last.id, engine: 'perplexity', read: false });
    await answer(app, product.id, { prompt_id: id, round_id: last.id, engine: 'ai_overviews', names: [us] });
    // An API reading, another country and an extra round are never in the figure.
    await answer(app, product.id, { prompt_id: id, round_id: last.id, by: 'api', names: [us] });
    await answer(app, product.id, { prompt_id: id, round_id: last.id, country: 'DE', names: [us] });
    const extra = await closedRound(app, set, 0, { trigger: 'person' });
    const extraRun = await answer(app, product.id, { prompt_id: id, round_id: extra.id, names: [us] });

    const shown = await app.as.viewer.ok('sample.prompt_get', { prompt_id: id });
    expect(shown.window).toMatchObject({
      from: '2026-12-21',
      to: '2027-01-12',
      round_ids: rounds.map((round) => round.id).reverse(),
      source: 'sampled_answers',
      level: 0.9,
    });
    // 2 of the 8 of ChatGPT. The cell of Perplexity is thin, and stays out.
    expect(shown.share).toMatchObject({
      answers: 8,
      named: 2,
      named_first: 1,
      failed: 1,
      not_read: 1,
      value: 0.25,
      thin: false,
    });
    expect(shown.previous).toMatchObject({ answers: 0, value: null, thin: true });
    expect(shown.engines.map(({ engine, interface: by }) => [engine, by])).toEqual([
      ['chatgpt', 'consumer'],
      ['chatgpt', 'api'],
      ['perplexity', 'consumer'],
      ['ai_overviews', 'consumer'],
    ]);
    const [chatgpt, , perplexity, overviews] = shown.engines;
    expect(chatgpt).toMatchObject({ name: 'ChatGPT', pooled: true, answers: 8, searched: 8 });
    expect(chatgpt?.runs[0]?.names.map(({ name }) => name)).toEqual(['Sheetwise', 'Ours']);
    expect(chatgpt?.runs.find(({ sample_id }) => sample_id === extraRun.id)).toMatchObject({
      is_extra: true,
    });
    expect(perplexity).toMatchObject({
      answers: 1,
      named: 1,
      failed: 1,
      not_read: 1,
      value: null,
      thin: true,
    });
    expect(perplexity?.runs.map(({ state }) => state).sort()).toEqual(['failed', 'ok', 'ok']);
    expect(overviews?.pooled).toBe(false);
    expect(shown.named).toEqual([
      { named_product_id: them.id, name: 'Sheetwise', is_ours: false, named: 5, named_first: 5 },
      { named_product_id: us.id, name: 'Ours', is_ours: true, named: 3, named_first: 2 },
    ]);
    // Sheetwise with us, us alone, Sheetwise alone, and nobody.
    expect(shown).toMatchObject({
      distinct_lists: 4,
      no_product: 2,
      from_memory: 1,
      rerun_cost_micros: 28_000,
    });
  });

  test('an answer that only the plain match has seen tells whether it names us, and not who else', async () => {
    const { product, set, ids } = await released(app, 1);
    const [prompt_id = ''] = ids;
    const us = await named(app, product.id, 'Ours', true);
    const them = await named(app, product.id, 'Sheetwise');
    // Two that were read, one of which names nobody, and six that were matched.
    await askedWindow(app, set, ids, (_, run) => ({
      names: run === 0 ? [them] : run > 1 && run < 5 ? [us] : [],
      matched: run > 1,
    }));
    const shown = await app.as.viewer.ok('sample.prompt_get', { prompt_id });
    expect(shown).toMatchObject({
      share: { answers: 8, named: 3, value: 0.375, names_not_read: 6 },
      no_product: 1,
      distinct_lists: 2,
    });
  });

  test('the window before, and two dates', async () => {
    const { product, set, ids } = await released(app, 1);
    const [id = ''] = ids;
    const us = await named(app, product.id, 'Ours', true);
    await window(
      set,
      id,
      Array.from({ length: 8 }, () => [us]),
      { newest: 29 },
    );
    await window(
      set,
      id,
      Array.from({ length: 8 }, () => []),
    );
    const now = await app.as.viewer.ok('sample.prompt_get', { prompt_id: id });
    expect(now.share.value).toBe(0);
    expect(now.previous.value).toBe(1);
    const before = await app.as.viewer.ok('sample.prompt_get', { prompt_id: id, window: 'prev' });
    expect(before.share.value).toBe(1);
    const six = await app.as.viewer.ok('sample.prompt_get', { prompt_id: id, window: '6w' });
    expect(six.share).toMatchObject({ answers: 16, value: 0.5 });
    const days = { window: '2026-12-29_2027-01-12' };
    const some = await app.as.viewer.ok('sample.prompt_get', { prompt_id: id, ...days });
    expect(some.window.round_ids).toHaveLength(2);
    expect(some.share).toMatchObject({ answers: 4, value: null, thin: true });
    for (const wrong of ['2027-01-12_2026-12-29', '2027-02-30_2027-03-01']) {
      expect(
        await app.as.viewer.refused('sample.prompt_get', { prompt_id: id, window: wrong }),
      ).toMatchObject({ reason: 'invalid', field: 'window' });
    }
  });

  test('a new model at an engine starts its count again', async () => {
    const { product, set, ids } = await released(app, 1);
    const [id = ''] = ids;
    const us = await named(app, product.id, 'Ours', true);
    await window(set, id, [[us], [us], [us], [us], [], [], [], []]);
    await buildAnnotation(app.build, {
      org_id,
      product_id: product.id,
      kind: 'engine_release',
      subject: 'chatgpt',
      starts_on: '2027-01-02',
    });
    const shown = await app.as.viewer.ok('sample.prompt_get', { prompt_id: id });
    expect(shown.engines[0]).toMatchObject({
      answers: 4,
      named: 0,
      thin: true,
      new_model_since: '2027-01-02',
    });
  });

  test('a prompt that was never asked has no share', async () => {
    const { ids } = await released(app, 1);
    expect(await app.as.viewer.ok('sample.prompt_get', { prompt_id: ids[0] ?? '' })).toMatchObject({
      window: { from: null, to: null, round_ids: [], last_day: null },
      share: { answers: 0, value: null, thin: true },
      engines: [],
      named: [],
      distinct_lists: 0,
    });
  });
});

describe('sample.prompt_list', () => {
  test('the most to gain comes first, with who is named instead', async () => {
    const { product, set, ids } = await released(app, 2);
    const [good = '', bad = ''] = ids;
    const us = await named(app, product.id, 'Ours', true);
    const them = await named(app, product.id, 'Sheetwise');
    const rounds = await window(
      set,
      good,
      Array.from({ length: 8 }, () => [us, them]),
    );
    for (let at = 0; at < 8; at += 1) {
      const round = rounds[Math.floor(at / 2)];
      if (round === undefined) continue;
      await answer(app, product.id, {
        prompt_id: bad,
        round_id: round.id,
        names: [them],
        at: new Date(round.opens_at.getTime() + dayMs / 2),
      });
    }
    const page = await app.as.viewer.ok('sample.prompt_list', { product_id: product.id });
    expect(page).toMatchObject({ total: 2, next_cursor: null, window: { last_day: '2027-01-11' } });
    expect(page.items.map(({ id }) => id)).toEqual([bad, good]);
    expect(page.items[0]).toMatchObject({
      others_only: 8,
      share: { answers: 8, named: 0, value: 0, low: 0 },
      previous: { answers: 0 },
      others: [{ name: 'Sheetwise', named: 8, named_first: 8 }],
    });
    expect(page.items[0]?.runs).toHaveLength(8);
    expect(page.items[0]?.runs[0]).toMatchObject({ engine: 'chatgpt', state: 'absent' });
    expect(page.items[1]?.runs[0]?.state).toBe('named_first');
    const byShare = await app.as.viewer.ok('sample.prompt_list', { product_id: product.id, sort: 'share' });
    expect(byShare.items.map(({ id }) => id)).toEqual([good, bad]);
    const one = await app.as.viewer.ok('sample.prompt_list', {
      product_id: product.id,
      engine: 'perplexity',
    });
    expect(one.items.every(({ share, runs }) => share.answers === 0 && runs.length === 0)).toBe(true);
  });

  test('an API reading of an engine is told apart, and is in no count', async () => {
    const { product, set, ids } = await released(app, 1);
    const them = await named(app, product.id, 'Sheetwise');
    const { rounds } = await askedWindow(app, set, ids, (_, run) => ({ names: run < 3 ? [them] : [] }));
    await askedWindow(app, set, ids, () => ({ names: [them], by: 'api' as const }), { rounds });
    for (const more of [{}, { engine: 'chatgpt' as const }]) {
      const { items } = await app.as.viewer.ok('sample.prompt_list', { product_id: product.id, ...more });
      expect(items[0]).toMatchObject({ others_only: 3, share: { answers: 8 } });
      const by = (wanted: string) => items[0]?.runs.filter((run) => run.interface === wanted);
      expect(by('consumer')).toHaveLength(8);
      expect(by('api')).toHaveLength(8);
    }
  });

  test('a setting has the prompts of its own set', async () => {
    const { product, ids } = await released(app, 2);
    const abroad = await prompt(app, product.id);
    const old = await prompt(app, product.id, { state: 'retired' });
    const later = await prompt(app, product.id, { state: 'pilot' });
    const setting = JSON.stringify(german);
    await aSet(app, product.id, [abroad.id, old.id], { setting, state: 'retired' });
    await aSet(app, product.id, [abroad.id], { setting, version: 2, state: 'released' });
    await aSet(app, product.id, [abroad.id, later.id], { setting, version: 3 });
    const list = async (more: Record<string, unknown>) => {
      const page = await app.as.viewer.ok('sample.prompt_list', { product_id: product.id, ...more });
      expect(page.total).toBe(page.items.length);
      return page.items.map(({ id }) => id).sort();
    };
    expect(await list({ setting: american })).toEqual([...ids].sort());
    expect(await list({ setting: german })).toEqual([abroad.id, later.id].sort());
    expect(await list({ setting: german, state: 'retired' })).toEqual([old.id]);
    expect(await list({ setting: american, state: 'retired' })).toEqual([]);
    expect(await list({})).toEqual([...ids, abroad.id, later.id].sort());
  });

  test('filters, orders and pages', async () => {
    const { product, set } = await released(app, 0);
    const texts = ['alpha tool', 'beta tool', 'gamma guide'];
    for (const [at, text] of texts.entries()) {
      await prompt(app, product.id, {
        text,
        created_at: app.build.at(at),
        kind: at === 2 ? 'how_to' : 'best_of',
        origin: at === 1 ? 'search_query' : 'person',
      });
    }
    await prompt(app, product.id, { text: 'old tool', state: 'retired' });
    const list = async (input: Record<string, unknown>) =>
      (
        await app.as.viewer.ok('sample.prompt_list', { product_id: product.id, sort: 'text', ...input })
      ).items.map(({ text }) => text);
    expect(await list({})).toEqual(texts);
    expect(await list({ kind: 'how_to' })).toEqual(['gamma guide']);
    expect(await list({ origin: 'search_query' })).toEqual(['beta tool']);
    expect(await list({ search: 'TOOL' })).toEqual(['alpha tool', 'beta tool']);
    expect(await list({ search: '%' })).toEqual([]);
    expect(await list({ state: 'retired' })).toEqual(['old tool']);
    expect(await list({ sort: 'newest' })).toEqual([...texts].reverse());
    const first = await app.as.viewer.ok('sample.prompt_list', {
      product_id: product.id,
      sort: 'text',
      limit: 2,
    });
    expect(first.items).toHaveLength(2);
    expect(first.next_cursor).not.toBeNull();
    const second = await app.as.viewer.ok('sample.prompt_list', {
      product_id: product.id,
      sort: 'text',
      limit: 2,
      cursor: first.next_cursor ?? '',
    });
    expect(second.items.map(({ text }) => text)).toEqual(['gamma guide']);
    expect(second.next_cursor).toBeNull();
    for (const cursor of ['nonsense', Buffer.from('{"at":-1}').toString('base64url')]) {
      expect(
        await app.as.viewer.refused('sample.prompt_list', { product_id: product.id, cursor }),
      ).toMatchObject({ reason: 'invalid', field: 'cursor' });
    }
    expect(set.state).toBe('released');
  });

  test('without a product it lists those the caller may see', async () => {
    const { product, ids } = await released(app, 1);
    const other = await aProduct(app);
    const theirs = await prompt(app, other.id);
    const agent = app.platformAgent('supervisor', { productId: product.id });
    expect((await agent.ok('sample.prompt_list', {})).items.map(({ id }) => id)).toEqual(ids);
    expect(await agent.refused('sample.prompt_get', { prompt_id: theirs.id })).toMatchObject({
      reason: 'scope',
    });
    const all = await app.as.viewer.ok('sample.prompt_list', { limit: 200 });
    expect(all.items.map(({ id }) => id)).toEqual(expect.arrayContaining([theirs.id, ...ids]));
  });
});
