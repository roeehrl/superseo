/** The search report, the groups of queries and the earned links. Chapter 09 sections 3, 5.4 and 7. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { buildAnnotation, buildMetricSnapshot, buildSample } from '@superseo/testing/builders/measurement';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildProductSource } from '@superseo/testing/builders/product';
import {
  buildAnswerCitation,
  buildEarnedLink,
  buildQueryGroup,
  buildSearchQuery,
  buildSearchRow,
  buildSitePage,
  buildTrackedQuery,
} from '@superseo/testing/builders/search_answers';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { agentWith } from '../source/world.ts';
import { oldProduct, org_id, run, searchConsole, today } from './world.ts';

const missing = '00000000-0000-4000-8000-000000000001';
const guideUrl = 'https://pad.dev/guide';
const homeUrl = 'https://pad.dev/';
const none = { query: null, page: null, country: null, device: null };
const invalid = (field: string) => ({ reason: 'invalid', field });

let app: TestApp;
let product_id: string;
let other: string;
let task: string;
let brand: string;
let guide: string;
let home: string;
const queries: Record<string, string> = {};
type Row = Partial<Parameters<typeof buildSearchRow>[1]>;
const row = (values: Row, product = product_id) =>
  buildSearchRow(app.build, {
    org_id,
    product_id: product,
    date: '2027-01-09',
    data_state: 'final',
    position: 4,
    ...none,
    ...values,
  });
const total = (day: string, clicks: number, impressions: number, position: number, provisional = false) =>
  Promise.all(
    Object.entries({ clicks, impressions, position }).map(([key, value]) =>
      buildMetricSnapshot(app.build, {
        org_id,
        product_id,
        metric_key: `search.${key}`,
        source: 'search_console',
        day,
        value,
        provisional,
      }),
    ),
  );

beforeAll(async () => {
  app = await createTestApp();
  product_id = (await oldProduct(app)).id;
  other = (await oldProduct(app)).id;
  const { source } = await searchConsole(app, product_id);
  // It has read every day of both windows. That most of them have no row is what the engine counted.
  await run(app, source, { state: 'ok', covered_from: '2025-09-01', covered_to: '2027-01-10' });
  const of = { org_id, product_id };
  guide = (await buildSitePage(app.build, { ...of, url: guideUrl, title: 'Large files' })).id;
  home = (await buildSitePage(app.build, { ...of, url: homeUrl, title: 'Pad' })).id;
  task = (await buildQueryGroup(app.build, { ...of, label: 'A job to do', intent: 'task', page_id: guide }))
    .id;
  brand = (await buildQueryGroup(app.build, { ...of, label: 'The name', intent: 'brand', branded: true })).id;
  for (const [text, group_id] of [
    ['open big file', task],
    ['huge log viewer', task],
    ['pad editor', brand],
    ['loose words', null],
  ] as const) {
    queries[text] = (await buildSearchQuery(app.build, { ...of, text, group_id })).id;
  }

  // The totals of the days, which hold more than the queries do. The last final day is the 9th.
  await total('2027-01-09', 60, 1000, 5);
  await total('2026-12-13', 40, 1000, 7);
  await total('2026-12-12', 50, 1000, 6);
  await total('2027-01-10', 9, 100, 5, true);
  await row({ date: '2027-01-10', page: guideUrl, data_state: 'fresh', clicks: 9, impressions: 100 });

  const query = (text: string, clicks: number, impressions: number, more: Row = {}) =>
    row({ query: text, page: guideUrl, clicks, impressions, ...more });
  await query('open big file', 30, 400);
  await query('huge log viewer', 10, 90);
  await query('pad editor', 12, 100, { page: homeUrl, position: 1 });
  await query('loose words', 3, 100);
  await query('never kept', 1, 10);
  await query('open big file', 20, 200, { date: '2026-12-12' });
  await row({ page: guideUrl, clicks: 45, impressions: 700 });
  await row({ page: homeUrl, clicks: 15, impressions: 300 });
  await row({ page: guideUrl, clicks: 45, impressions: 700, date: '2026-12-12' });
  // The same clicks once more, in the finest breakdown. They are not added to the others.
  const fine = (country: string, device: string, clicks: number) =>
    query('open big file', clicks, 200, { country, device });
  await fine('deu', 'desktop', 20);
  await fine('usa', 'mobile', 10);
  await row({ source: 'bing', page: guideUrl, clicks: 6, impressions: 200 });
  await row({ search_type: 'image', page: guideUrl, clicks: 2, impressions: 150 });
  await row({ scope: 'generative_ai', page: guideUrl, clicks: 1, impressions: 120, position: null });
  await row({ page: 'https://other.dev/', clicks: 500, impressions: 5000 }, other);
});
afterAll(() => app.close());

describe('metric.search_report', () => {
  type Input = Partial<MainInput<'metric.search_report'>>;
  const report = (input: Input = {}) =>
    app.as.viewer.ok('metric.search_report', { product_id, ...input } as MainInput<'metric.search_report'>);
  const refused = (input: object) => app.as.viewer.refused('metric.search_report', { product_id, ...input });

  test('by date gives the totals of the days, and marks those that are not final', async () => {
    const mark = await buildAnnotation(app.build, {
      org_id,
      product_id,
      kind: 'placement_live',
      starts_on: '2027-01-02',
      ends_on: '2027-01-02',
      subject: '',
    });
    await buildAnnotation(app.build, {
      org_id,
      product_id,
      kind: 'press',
      starts_on: '2027-01-03',
      subject: 'github',
    });
    const answer = await report();
    expect(answer).toMatchObject({
      engine: 'google',
      source: 'Google Search Console',
      state: 'ok',
      window: { from: '2026-12-13', to: '2027-01-09' },
      previous_window: { from: '2026-11-15', to: '2026-12-12' },
      not_final: { from: '2027-01-10', to: '2027-01-11' },
      totals: { clicks: 100, impressions: 2000, click_rate: 0.05, position: 6 },
      previous_totals: { clicks: 50, impressions: 1000, click_rate: 0.05, position: 6 },
      not_reported: null,
      next_cursor: null,
    });
    expect(
      answer.items.map(({ key, numbers, is_provisional }) => [key, numbers.clicks, is_provisional]),
    ).toEqual([
      ['2026-12-13', 40, false],
      ['2027-01-09', 60, false],
      ['2027-01-10', 9, true],
    ]);
    expect(answer.marks.map(({ id }) => id)).toEqual([mark.id]);
    const clicks = await app.as.viewer.ok('metric.get', {
      metric: 'search.clicks',
      product_id,
      window: '2026-12-13_2027-01-09',
    });
    expect(clicks.value).toBe(answer.totals?.clicks);
    const pages = await app.as.viewer.ok('source.page_list', { product_id });
    expect(pages.window).toMatchObject(answer.window ?? {});

    const first = await report({ limit: 2 });
    expect(first.items).toHaveLength(2);
    const second = await report({ limit: 2, cursor: first.next_cursor ?? '' });
    expect(second.items.map(({ key }) => key)).toEqual(['2027-01-10']);
  });

  test('by query keeps the words outside, and says what is not reported', async () => {
    const answer = await app.as.viewer.call('metric.search_report', { product_id, by: 'query' });
    if (answer.status !== 'ok') throw new Error(answer.status);
    const { items, not_reported } = answer.data;
    expect(
      items.map(({ id, key, outside_line, numbers }) => [id, key, outside_line, numbers.clicks]),
    ).toEqual([
      [queries['open big file'], null, 1, 30],
      [queries['pad editor'], null, 2, 12],
      [queries['huge log viewer'], null, 3, 10],
      [queries['loose words'], null, 4, 3],
      [null, null, 5, 1],
    ]);
    expect(items[0]).toMatchObject({
      numbers: { impressions: 400, click_rate: 0.075, position: 4 },
      previous: { clicks: 20, impressions: 200 },
    });
    // Under 100 impressions a rate and a position say nothing.
    expect(items[2]?.numbers).toMatchObject({ impressions: 90, click_rate: null, position: null });
    expect(not_reported).toEqual({ clicks: 44, impressions: 1300, share_of_clicks: 0.44 });
    expect(JSON.stringify(answer.data)).not.toContain('open big file');
    expect(answer.outside).toMatchObject([
      {
        from: 'Google Search Console',
        text: '1. open big file\n2. pad editor\n3. huge log viewer\n4. loose words\n5. never kept',
      },
    ]);
    const first = await report({ by: 'query', limit: 3 });
    const second = await report({ by: 'query', limit: 3, cursor: first.next_cursor ?? '' });
    expect(second.items.map(({ id }) => id)).toEqual([queries['loose words'], null]);
    expect(second.next_cursor).toBeNull();
  });

  test('by group, page, country and device', async () => {
    const rowsBy = async (input: Input) =>
      (await report(input)).items.map(({ key, label, numbers }) => [key, label, numbers.clicks]);
    expect(await rowsBy({ by: 'group' })).toEqual([
      [task, 'A job to do', 40],
      [brand, 'The name', 12],
      [null, null, 4],
    ]);
    expect(await rowsBy({ by: 'page' })).toEqual([
      [guideUrl, 'Large files', 45],
      [homeUrl, 'Pad', 15],
    ]);
    expect(await rowsBy({ by: 'country' })).toEqual([
      ['deu', null, 20],
      ['usa', null, 10],
    ]);
    expect(await rowsBy({ by: 'device' })).toEqual([
      ['desktop', null, 20],
      ['mobile', null, 10],
    ]);
  });

  test('counts the queries of the whole window, whatever page is read', async () => {
    // Four with a place in the top 20, one below it, and one that was never shown.
    const { id } = await oldProduct(app);
    const at = (query: string, position: number | null, impressions: number, date = '2027-01-09') =>
      row({ query, page: guideUrl, clicks: 0, impressions, position, date }, id);
    await at('one', 1, 10);
    await at('two', 20, 10);
    await at('three', 5, 10);
    // 10 and 40, weighed by the times it was shown: 13 on average.
    await at('four', 10, 90, '2027-01-08');
    await at('four', 40, 10);
    await at('five', 30, 10);
    await at('six', null, 0);
    const read = (input: Input) => report({ product_id: id, ...input });
    for (const input of [{ by: 'query', limit: 1 }, { by: 'query' }, { by: 'date' }] as const) {
      expect(await read(input)).toMatchObject({ queries: { shown: 5, in_top20: 4 } });
    }
    expect(await read({ query: 'five' })).toMatchObject({ queries: { shown: 1, in_top20: 0 } });
    expect(await read({ window: 'prev' })).toMatchObject({ queries: { shown: 0, in_top20: 0 } });
    // The AI features name no query, and without a final day nothing is known.
    expect(await report({ scope: 'generative_ai' })).toMatchObject({ queries: null });
    expect(await report({ product_id: (await oldProduct(app)).id })).toMatchObject({ queries: null });
  });

  test('gives nothing of the window before that the source did not cover whole', async () => {
    const { id } = await oldProduct(app);
    const { source } = await searchConsole(app, id);
    for (const [date, clicks] of [
      ['2026-12-12', 50],
      ['2027-01-09', 100],
    ] as const) {
      await row({ date, query: 'pad', page: guideUrl, clicks, impressions: 1000 }, id);
      await row({ date, page: guideUrl, clicks, impressions: 1000 }, id);
    }
    const read = (input: Input = {}) => report({ product_id: id, ...input });
    const nothing = { previous_totals: null, not_compared_because: 'no_earlier_data' };
    expect(await read()).toMatchObject({ totals: { clicks: 100 }, ...nothing });
    expect(await read({ by: 'page' })).toMatchObject({ ...nothing, items: [{ previous: null }] });
    const group = await buildQueryGroup(app.build, { org_id, product_id: id, label: 'Pads' });
    await buildSearchQuery(app.build, { org_id, product_id: id, text: 'pad', group_id: group.id });
    const groups = () => app.as.viewer.ok('metric.query_group_list', { product_id: id });
    expect(await groups()).toMatchObject({
      not_compared_because: 'no_earlier_data',
      items: [{ numbers: { clicks: 100 }, previous: null }],
    });
    const rename = (label: string) =>
      app.as.member.ok('metric.query_group_update', { group_id: group.id, label });
    expect(await rename('Notepads')).toMatchObject({ previous: null });

    await run(app, source, { state: 'ok', covered_from: '2026-11-15', covered_to: '2027-01-10' });
    expect(await read()).toMatchObject({ previous_totals: { clicks: 50 }, not_compared_because: null });
    expect(await groups()).toMatchObject({ items: [{ previous: { clicks: 50 } }] });

    // A break of another engine changes nothing. One of this engine forbids to compare.
    const mark = (kind: string, subject: string, starts_on: string) =>
      buildAnnotation(app.build, { org_id, product_id: id, kind, subject, starts_on, ends_on: starts_on });
    await mark('source_break', 'bing_webmaster', '2026-12-20');
    expect(await read()).toMatchObject({ not_compared_because: null });
    await mark('source_break', 'search_console', '2026-12-20');
    const broken = { previous_totals: null, not_compared_because: 'source_break' };
    expect(await read()).toMatchObject(broken);
    expect(await read({ by: 'page' })).toMatchObject({ ...broken, items: [{ previous: null }] });
    expect(await groups()).toMatchObject({
      not_compared_because: 'source_break',
      items: [{ previous: null }],
    });
    expect(await rename('Pads')).toMatchObject({ previous: null });
    await mark('gap', '', '2027-01-08');
    expect(await read({ window: '2027-01-08_2027-01-09' })).toMatchObject({ not_compared_because: 'gap' });
  });

  test('shows the marks of its own engine and scope, and of no other', async () => {
    const { id } = await oldProduct(app);
    await row({ page: guideUrl, clicks: 1 }, id);
    await row({ page: guideUrl, clicks: 1, source: 'bing' }, id);
    await row({ page: guideUrl, clicks: 1, scope: 'generative_ai' }, id);
    const on = async (subject: string) =>
      (
        await buildAnnotation(app.build, {
          org_id,
          product_id: id,
          subject,
          starts_on: '2027-01-02',
          ends_on: '2027-01-02',
        })
      ).id;
    const marks = {
      all: await on(''),
      position: await on('search.position'),
      rate: await on('search.ctr'),
      ai: await on('search.ai_impressions'),
      answers: await on('answers'),
      google: await on('search_console'),
      bing: await on('bing_webmaster'),
      bingClicks: await on('bing.clicks'),
    };
    const seen = async (input: Input) =>
      (await report({ product_id: id, ...input })).marks
        .map((mark) => Object.entries(marks).find(([, one]) => one === mark.id)?.[0])
        .toSorted();
    expect(await seen({ engine: 'google' })).toEqual(['all', 'google', 'position', 'rate']);
    expect(await seen({ engine: 'google', scope: 'generative_ai' })).toEqual([
      'ai',
      'all',
      'answers',
      'google',
    ]);
    expect(await seen({ engine: 'bing' })).toEqual(['all', 'bing', 'bingClicks']);
  });

  test('of one query, group, page, country or device', async () => {
    const totals = async (input: Input) => (await report(input)).totals?.clicks;
    expect(await totals({ query: 'pad editor' })).toBe(12);
    expect(await totals({ group_id: task })).toBe(40);
    expect(await totals({ page_id: guide })).toBe(45);
    expect(await totals({ country: 'deu' })).toBe(20);
    expect(await totals({ device: 'mobile', country: 'usa' })).toBe(10);
    expect(await totals({ device: 'mobile', country: 'deu' })).toBeUndefined();
    const ofGroup = await report({ by: 'query', group_id: task });
    expect(ofGroup).toMatchObject({ items: [{ numbers: { clicks: 30 } }, {}], not_reported: null });
  });

  test('of another engine, type, scope and window', async () => {
    expect(await report({ engine: 'bing' })).toMatchObject({
      engine: 'bing',
      source: 'Bing Webmaster Tools',
      totals: { clicks: 6 },
    });
    expect(await report({ search_type: 'image' })).toMatchObject({ totals: { clicks: 2 } });
    expect(await report({ scope: 'generative_ai' })).toMatchObject({
      totals: { clicks: 1, impressions: 120, position: null },
    });
    const nullProduct = (await oldProduct(app)).id;
    await row(
      { scope: 'generative_ai', page: guideUrl, clicks: null, impressions: 150, position: null },
      nullProduct,
    );
    expect(await report({ product_id: nullProduct, scope: 'generative_ai' })).toMatchObject({
      totals: { impressions: 150, click_rate: null, position: null },
    });
    expect(await report({ window: 'prev' })).toMatchObject({
      window: { from: '2026-11-15', to: '2026-12-12' },
      items: [{ key: '2026-12-12' }],
      totals: { clicks: 50 },
    });
    expect((await report({ window: '6w' })).window).toEqual({ from: '2026-11-29', to: '2027-01-09' });
    expect((await report({ window: '3m' })).window?.from).toBe('2026-10-11');
    expect((await report({ window: '16m' })).window?.from).toBe('2025-09-10');
    const days = await report({ window: '2027-01-09_2027-01-10' });
    expect(days).toMatchObject({
      window: { from: '2027-01-09', to: '2027-01-10' },
      totals: { clicks: 69 },
      items: [{ is_provisional: false }, { is_provisional: true }],
    });
  });

  test('says when nothing is connected, turned off, late or not there yet', async () => {
    const empty = async (values?: object) => {
      const { id } = await oldProduct(app);
      if (values !== undefined) await searchConsole(app, id, values);
      return app.as.viewer.ok('metric.search_report', { product_id: id });
    };
    expect(await empty()).toMatchObject({
      state: 'not_connected',
      window: null,
      totals: null,
      items: [],
      not_final: null,
    });
    expect(await empty({ is_on: false })).toMatchObject({ state: 'turned_off' });
    expect(await empty({ state: 'late', state_reason: 'It did not answer' })).toMatchObject({
      state: 'late',
    });
    expect(await empty({})).toMatchObject({ state: 'no_data' });
  });

  test('refuses what is not there, and an agent of another product', async () => {
    expect(await refused({ window: '2027-01-09_2027-01-01' })).toMatchObject(invalid('window'));
    expect(await refused({ window: '2024-01-01_2027-01-01' })).toMatchObject(invalid('window'));
    expect(await refused({ window: '2027-13-01_2027-13-02' })).toMatchObject(invalid('window'));
    expect(await refused({ cursor: 'nothing' })).toMatchObject(invalid('cursor'));
    expect(await refused({ group_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ page_id: missing })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ product_id: other, group_id: task })).toMatchObject({ reason: 'not_found' });
    const agent = await agentWith(app, other, 'metric.search_report');
    expect(await agent.refused('metric.search_report', { product_id })).toMatchObject({ reason: 'scope' });
  });
});

describe('metric.query_group_list', () => {
  const list = (input: object = {}) =>
    app.as.viewer.call('metric.query_group_list', {
      product_id,
      ...input,
    } as MainInput<'metric.query_group_list'>);
  const data = async (input: object = {}) => {
    const answer = await list(input);
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    return answer.data;
  };

  test('gives each group its page, its numbers, its share and its queries', async () => {
    const tracked = await buildTrackedQuery(app.build, { org_id, product_id, text: 'open big file' });
    const read = (sampled_at: string, more: object) =>
      buildSample(app.build, {
        org_id,
        product_id,
        kind: 'web_rank',
        engine: 'google',
        state: 'ok',
        tracked_query_id: tracked.id,
        sampled_at: new Date(sampled_at),
        ...more,
      });
    await read('2027-01-04T08:00:00Z', { in_top10: false, position: null });
    await read('2027-01-11T08:00:00Z', { in_top10: true, position: 4, ai_overview_shown: true });
    const answer = await list();
    if (answer.status !== 'ok') throw new Error(answer.status);
    const groups = answer.data;
    expect(groups.items).toMatchObject([
      {
        id: task,
        label: 'A job to do',
        intent: 'task',
        branded: false,
        page: { id: guide, url: guideUrl, title: 'Large files' },
        queries: 2,
        numbers: { clicks: 40, impressions: 490 },
        previous: { clicks: 20 },
        share_of_clicks: 0.4,
        top_queries: [
          {
            id: queries['open big file'],
            outside_line: 1,
            numbers: { clicks: 30 },
            results_page: {
              in_top10: true,
              position: 4,
              ai_overview_shown: true,
              ai_overview_cites_us: null,
            },
          },
          { id: queries['huge log viewer'], outside_line: 2, results_page: null },
        ],
      },
      { id: brand, page: null, queries: 1, share_of_clicks: 0.12, previous: null },
    ]);
    expect(groups).toMatchObject({
      totals: { clicks: 100 },
      ungrouped: {
        queries: 2,
        numbers: { clicks: 4 },
        top_queries: [
          { id: queries['loose words'], outside_line: 4 },
          { id: null, outside_line: 5 },
        ],
      },
      not_reported: { clicks: 44 },
      state: 'ok',
      window: { to: '2027-01-09' },
    });
    expect(JSON.stringify(groups)).not.toContain('open big file');
    expect(answer.outside?.[0]?.text).toBe(
      '1. open big file\n2. huge log viewer\n3. pad editor\n4. loose words\n5. never kept',
    );
  });

  test('says whether the summary of the results page cites the product', async () => {
    const text = 'huge log viewer';
    const tracked = await buildTrackedQuery(app.build, { org_id, product_id, text });
    const sample = await buildSample(app.build, {
      org_id,
      product_id,
      kind: 'web_rank',
      engine: 'google',
      state: 'ok',
      tracked_query_id: tracked.id,
      sampled_at: new Date('2027-01-11T08:00:00Z'),
      ai_overview_shown: true,
    });
    const cite = (host: string) =>
      buildAnswerCitation(app.build, {
        org_id,
        product_id,
        sample_id: sample.id,
        sampled_at: sample.sampled_at,
        url: `https://${host}/a`,
        host,
      });
    const cites = async () =>
      (await data({ group_id: task })).items[0]?.top_queries[1]?.results_page?.ai_overview_cites_us;
    await cite('elsewhere.example');
    expect(await cites()).toBe(false);
    await buildProductSource(app.build, { org_id, product_id, kind: 'site', url: 'https://pad.dev' });
    await cite('www.pad.dev');
    expect(await cites()).toBe(true);
  });

  test('filters, and goes on after a page', async () => {
    const ids = async (input: object) => (await data(input)).items.map(({ id }) => id);
    expect(await ids({ intents: ['brand'] })).toEqual([brand]);
    expect(await ids({ branded: false })).toEqual([task]);
    expect(await ids({ has_page: true })).toEqual([task]);
    expect(await ids({ has_page: false })).toEqual([brand]);
    expect(await ids({ group_id: brand })).toEqual([brand]);
    const first = await data({ limit: 1 });
    expect(first.items.map(({ id }) => id)).toEqual([task]);
    expect(await ids({ limit: 1, cursor: first.next_cursor })).toEqual([brand]);
    const bare = await data({ top: 0 });
    expect(bare.items[0]).toMatchObject({ queries: 2, top_queries: [] });
    expect(bare.ungrouped).toMatchObject({ queries: 2, top_queries: [] });
  });

  test('shows the groups also where nothing is connected', async () => {
    const { id } = await oldProduct(app);
    const group = await buildQueryGroup(app.build, { org_id, product_id: id });
    await buildSearchQuery(app.build, { org_id, product_id: id, group_id: group.id, origin: 'person' });
    expect(await data({ product_id: id })).toMatchObject({
      state: 'not_connected',
      totals: null,
      not_reported: null,
      items: [
        { id: group.id, queries: 1, numbers: null, share_of_clicks: null, top_queries: [{ numbers: null }] },
      ],
    });
    expect(
      await app.as.viewer.refused('metric.query_group_list', { product_id: id, group_id: task }),
    ).toMatchObject({ reason: 'not_found' });
  });
});

describe('metric.query_group_update', () => {
  const make = async () => {
    const { id } = await oldProduct(app);
    const of = { org_id, product_id: id };
    const page = await buildSitePage(app.build, of);
    const second = await buildSitePage(app.build, of);
    const one = await buildQueryGroup(app.build, { ...of, label: 'One' });
    const two = await buildQueryGroup(app.build, { ...of, label: 'Two' });
    const words = await buildSearchQuery(app.build, { ...of, group_id: two.id });
    await buildSearchRow(app.build, {
      ...of,
      ...none,
      date: '2027-01-09',
      data_state: 'final',
      query: words.text,
      clicks: 8,
      impressions: 50,
    });
    return { of, page, second, one, two, words };
  };
  const update = (input: MainInput<'metric.query_group_update'>) =>
    app.as.member.ok('metric.query_group_update', input);
  const refused = (input: object) => app.as.member.refused('metric.query_group_update', input);

  test('renames a group', async () => {
    const { one } = await make();
    expect(await update({ group_id: one.id, label: 'Drums' })).toMatchObject({ id: one.id, label: 'Drums' });
    expect((await app.audit('metric.query_group_update')).at(-1)?.details).toMatchObject({
      changed: ['label'],
    });
    const events = (await app.events()).length;
    await update({ group_id: one.id, label: 'Drums' });
    expect((await app.events()).length).toBe(events);
  });

  test('moves a query in and out, and answers the new numbers', async () => {
    const { one, two, words } = await make();
    expect(await update({ group_id: one.id, add_query_ids: [words.id] })).toMatchObject({
      queries: 1,
      numbers: { clicks: 8 },
      share_of_clicks: 1,
      top_queries: [{ id: words.id }],
    });
    expect(await app.find('search_queries', words.id)).toMatchObject({ group_id: one.id });
    expect(await refused({ group_id: two.id, remove_query_ids: [words.id] })).toMatchObject(
      invalid('remove_query_ids'),
    );
    expect(await update({ group_id: one.id, remove_query_ids: [words.id] })).toMatchObject({
      queries: 0,
      numbers: null,
    });
    expect(await app.find('search_queries', words.id)).toMatchObject({ group_id: null });
  });

  test('sets the one page that is meant to answer the group', async () => {
    const { one, two, page, second } = await make();
    expect(await update({ group_id: one.id, page_id: page.id })).toMatchObject({ page: { id: page.id } });
    expect(await app.find('site_pages', page.id)).toMatchObject({ query_group_id: one.id });
    // The page that was there before stays in the group, and answers it no more.
    await update({ group_id: one.id, page_id: second.id });
    expect(await app.find('site_pages', page.id)).toMatchObject({ query_group_id: one.id });
    // A page answers one group: it leaves the other.
    await update({ group_id: two.id, page_id: second.id });
    expect(await app.find('query_groups', one.id)).toMatchObject({ page_id: null });
    expect(await app.find('site_pages', second.id)).toMatchObject({ query_group_id: two.id });
    expect(await update({ group_id: two.id, page_id: null })).toMatchObject({ page: null });
  });

  test('refuses what does not fit', async () => {
    const { of, one, words } = await make();
    expect(await refused({ group_id: one.id })).toMatchObject(invalid('label'));
    expect(await refused({ group_id: missing, label: 'Drums' })).toMatchObject({ reason: 'not_found' });
    expect(
      await refused({ group_id: one.id, add_query_ids: [words.id], remove_query_ids: [words.id] }),
    ).toMatchObject(invalid('remove_query_ids'));
    expect(await refused({ group_id: one.id, add_query_ids: [queries['pad editor']] })).toMatchObject({
      reason: 'not_found',
    });
    expect(await refused({ group_id: one.id, page_id: home })).toMatchObject({ reason: 'not_found' });
    const retired = await buildSitePage(app.build, { ...of, state: 'retired' });
    expect(await refused({ group_id: one.id, page_id: retired.id })).toMatchObject(invalid('page_id'));
    const agent = await agentWith(app, product_id, 'metric.query_group_update');
    expect(await agent.refused('metric.query_group_update', { group_id: one.id, label: 'No' })).toMatchObject(
      {
        reason: 'scope',
      },
    );
    const archived = await oldProduct(app, { state: 'archived' });
    const old = await buildQueryGroup(app.build, { org_id, product_id: archived.id });
    expect(await refused({ group_id: old.id, label: 'Drums' })).toMatchObject({ reason: 'state' });
  });
});

describe('the earned links', () => {
  const earned = async () => {
    const { id } = await oldProduct(app);
    const of = { org_id, product_id: id };
    const at = (day: string) => ({ first_seen: new Date(`${day}T10:00:00Z`), last_seen: new Date(today) });
    const work = await buildTask(app.build, of);
    const old = await buildEarnedLink(app.build, {
      ...of,
      ...at('2026-11-18'),
      from_url: 'https://www.tools.example/list',
    });
    const again = await buildEarnedLink(app.build, {
      ...of,
      ...at('2027-01-04'),
      from_url: 'https://tools.example/other',
    });
    const letter = await buildEarnedLink(app.build, {
      ...of,
      ...at('2027-01-05'),
      from_url: 'https://letter.example/12',
      rel: 'nofollow',
      task_id: work.id,
    });
    const blog = await buildEarnedLink(app.build, {
      ...of,
      ...at('2027-01-06'),
      from_url: 'https://blog.example/a',
      linked: false,
    });
    return { id, work, old, again, letter, blog };
  };
  const list = (input: object) =>
    app.as.viewer.ok('metric.earned_link_list', input as MainInput<'metric.earned_link_list'>);

  test('are listed the newest first, with the sites that are new and the visits', async () => {
    const { id, work, old, again, letter, blog } = await earned();
    const all = await list({ product_id: id });
    expect(all.items.map((item) => item.id)).toEqual([blog.id, letter.id, again.id, old.id]);
    expect(all.items[0]).toMatchObject({ is_link: false, to_url: null, to_follow_up: true, visits: null });
    expect(all.items[1]).toMatchObject({ rel: 'nofollow', task_id: work.id, to_follow_up: false });
    expect(all.window).toEqual({ from: '2026-12-15', to: '2027-01-11' });
    // Two links of one site are one site, and it was there before the window.
    expect(all.counts).toEqual({ sites: 2, new_sites: 1, links: 3, mentions: 1, not_ours: 0 });
    for (const [source, value] of [
      ['tools.example', 31],
      ['google', 90],
    ] as const) {
      await buildMetricSnapshot(app.build, {
        org_id,
        product_id: id,
        metric_key: 'site.sessions',
        source: 'analytics',
        day: '2027-01-05',
        dimensions: { source },
        value,
      });
    }
    expect((await list({ product_id: id })).items.map(({ visits }) => visits)).toEqual([0, 0, 31, 31]);
    const ids = async (input: object) =>
      (await list({ product_id: id, ...input })).items.map((item) => item.id);
    expect(await ids({ is_link: false })).toEqual([blog.id]);
    expect(await ids({ task_id: work.id })).toEqual([letter.id]);
    const first = await list({ product_id: id, limit: 3 });
    expect(await ids({ limit: 3, cursor: first.next_cursor })).toEqual([old.id]);
    const agent = app.platformAgent('supervisor', { productId: id });
    expect((await agent.ok('metric.earned_link_list', {})).items).toHaveLength(4);
  });

  test('a mention that is not ours leaves the list, and comes back when that is taken back', async () => {
    const { id, blog, old } = await earned();
    const mark = (about_product: boolean) =>
      app.as.member.ok('metric.earned_link_update', { earned_link_id: blog.id, about_product });
    const marked = await mark(false);
    expect(marked).toMatchObject({ about_product: false, to_follow_up: false });
    expect(marked.marked_by?.name).toBeTruthy();
    expect(await list({ product_id: id })).toMatchObject({
      items: [{}, {}, {}],
      counts: { mentions: 0, not_ours: 1 },
    });
    expect((await list({ product_id: id, with_not_ours: true })).items).toHaveLength(4);
    const events = (await app.events()).length;
    await mark(false);
    expect((await app.events()).length).toBe(events);
    expect(await mark(true)).toMatchObject({ about_product: true, to_follow_up: true });
    expect((await list({ product_id: id })).items).toHaveLength(4);

    const refused = (input: object, caller = app.as.member) =>
      caller.refused('metric.earned_link_update', { about_product: false, ...input });
    expect(await refused({ earned_link_id: old.id })).toMatchObject({ reason: 'state' });
    expect(await refused({ earned_link_id: missing })).toMatchObject({ reason: 'not_found' });
    const agent = await agentWith(app, other, 'metric.earned_link_update');
    expect(
      await agent.refused('metric.earned_link_update', { earned_link_id: blog.id, about_product: false }),
    ).toMatchObject({ reason: 'scope' });
  });
});
