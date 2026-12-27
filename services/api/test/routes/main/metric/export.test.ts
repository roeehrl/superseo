/** `metric.export`: values with their sources as a file. */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { before, daysOf, fill, oldProduct, window } from './world.ts';

let app: TestApp;
let product_id: string;
let other: string;
beforeAll(async () => {
  app = await createTestApp();
  product_id = (await oldProduct(app, { name: 'Pad' })).id;
  other = (await oldProduct(app, { name: 'Brush' })).id;
  const clicks = { metric_key: 'search.clicks', source: 'search_console' };
  await fill(app, daysOf(before), { product_id, ...clicks, value: 10 });
  await fill(app, daysOf(window), { product_id, ...clicks, value: 20 });
  await fill(app, daysOf(window), { product_id: other, ...clicks, value: 1 });
});
afterAll(() => app.close());

type Caller = Pick<TestApp['as']['viewer'], 'ok'>;
/** The rows of the file that the answer links to. */
async function rowsOf(input: object, caller: Caller = app.as.viewer): Promise<Record<string, unknown>[]> {
  const file = await caller.ok('metric.export', {
    format: 'json',
    ...input,
  } as MainInput<'metric.export'>);
  const rows = JSON.parse(await textOf(file.link)) as Record<string, unknown>[];
  expect(file.row_count).toBe(rows.length);
  return rows;
}
const textOf = async (link: string) => (await app.fakes.files.fetch(link)).text();

test('gives each value with its source, its last day and its lineage', async () => {
  const rows = await rowsOf({ product_id });
  expect(rows.map(({ metric }) => metric)).toEqual(['search.clicks', 'search.ctr']);
  expect(rows[0]).toMatchObject({
    product: 'Pad',
    metric: 'search.clicks',
    from: window.from,
    to: window.to,
    value: 560,
    previous: 280,
    difference: 280,
    state: 'ok',
    source: 'Google Search Console',
    last_day: window.to,
  });
  const { lineage } = await app.as.viewer.ok('metric.get', { metric: 'search.clicks', product_id });
  expect(rows[0]?.lineage).toBe(lineage);
  // A rate of which one half was never collected says so in place of a number.
  expect(rows[1]).toMatchObject({ value: null, state: 'not_connected' });
});

test('says who entered an outcome, and what they wrote beside it', async () => {
  const { id } = await oldProduct(app);
  const outcome = { product_id: id, outcome_type: 'demo_booked' as const };
  await app.as.member.ok('metric.value_record', { ...outcome, day: '2027-01-10', note: 'By phone' });
  await app.as.member.ok('metric.value_record', { ...outcome, day: '2027-01-11', value: 2 });
  await app.as.admin.ok('metric.value_record', { ...outcome, day: '2027-01-11', note: 'At the fair' });
  const [whole] = await rowsOf({ product_id: id, metrics: ['outcome.demo_booked'] });
  expect(whole).toMatchObject({ value: 4, note: 'By phone | At the fair' });
  expect(whole?.source).toMatch(/^Entered by .+, 12 Jan, and .+, 12 Jan$/);
  const days = await rowsOf({ product_id: id, metrics: ['outcome.demo_booked'], series: 'day' });
  expect(days.map(({ value, note }) => [value, note])).toEqual([
    [1, 'By phone'],
    [3, 'At the fair'],
  ]);
});

test('has no row for a number that cannot name its source and its last day', async () => {
  const rows = await rowsOf({ product_id, metrics: ['search.clicks', 'site.sessions'] });
  expect(rows.map(({ metric }) => metric)).toEqual(['search.clicks']);
});

test('gives a row for each day or week of a series', async () => {
  const days = await rowsOf({ product_id, metrics: ['search.clicks'], series: 'day' });
  expect(days).toHaveLength(28);
  expect(days[0]).toMatchObject({ from: window.from, to: window.from, value: 20, previous: null });
  const weeks = await rowsOf({ product_id, metrics: ['search.clicks'], series: 'week' });
  expect(weeks.map(({ from, to, value }) => [from, to, value])).toEqual([
    ['2026-12-15', '2026-12-21', 140],
    ['2026-12-22', '2026-12-28', 140],
    ['2026-12-29', '2027-01-04', 140],
    ['2027-01-05', '2027-01-11', 140],
  ]);
});

test('has the answers of people word for word, one in a row', async () => {
  await app.as.member.ok('metric.answer_record', { product_id, answer: 'A friend', day: '2027-01-04' });
  await app.as.member.ok('metric.answer_record', { product_id, answer: '=1+1', day: '2027-01-05' });
  const rows = await rowsOf({ product_id, metrics: ['selfreport.source'] });
  expect(rows.map(({ from, text, value }) => [from, text, value])).toEqual([
    ['2027-01-04', 'A friend', null],
    ['2027-01-05', '=1+1', null],
  ]);
});

test('is a CSV unless it is asked for otherwise, and covers all products', async () => {
  const file = await app.as.viewer.ok('metric.export', { metrics: ['search.clicks'] });
  expect(file).toMatchObject({ content_type: 'text/csv; charset=utf-8', name: 'numbers-2027-01-12.csv' });
  const text = await textOf(file.link);
  expect(text.split('\r\n')[0]).toContain('product,metric,name,dimensions,from,to,value');
  expect(text).toContain('Pad');
  expect(text).toContain('Brush');
});

test('gives an agent its own product alone', async () => {
  const agent = app.platformAgent('supervisor', { productId: other });
  const rows = await rowsOf({ metrics: ['search.clicks'] }, agent);
  expect(rows.map(({ product }) => product)).toEqual(['Brush']);
  expect(await agent.refused('metric.export', { product_id })).toMatchObject({ reason: 'scope' });
});
