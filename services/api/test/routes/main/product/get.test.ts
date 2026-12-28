/** `product.get`: the product with its readings, and what waits for a person. Chapter 18a section 9.1. */
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildBrowserSession, buildHandoff } from '@superseo/testing/builders/connections_browser';
import { buildApproval } from '@superseo/testing/builders/draft';
import { buildAgent, buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildMetricSnapshot, buildMetricSource } from '@superseo/testing/builders/measurement';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import {
  buildAudience,
  buildProduct,
  buildProductProfile,
  buildProductSource,
} from '@superseo/testing/builders/product';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { listDecisions } from '../../../../src/domain/machines/list-decisions.ts';
import { addDays } from '../../../../src/domain/release/zone.ts';

let app: TestApp;
const org_id = codonic.id;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

test('has the surfaces of its type, each empty with its reason while nothing is connected', async () => {
  const { id } = await buildProduct(app.build, { org_id, type: 'appliance' });
  const product = await app.as.viewer.ok('product.get', { product_id: id });
  expect(product.surfaces).toEqual(['search', 'answers', 'communities', 'outreach', 'site']);
  expect(product.readings.map(({ surface }) => surface)).toEqual(product.surfaces);
  const search = product.readings.find(({ surface }) => surface === 'search');
  expect(search).toMatchObject({
    value: null,
    readings: [{ metric: 'search.clicks', state: 'not_connected' }],
  });
  expect(search?.why).toBeTruthy();
  expect(product.first_reading_on).toBeNull();
  expect(product.supervisor).toBeNull();
});

test('a type, a licence and a repository add their surfaces', async () => {
  const surfacesOf = async (type: string | null, traits: string[], repository: boolean) => {
    const { id } = await buildProduct(app.build, { org_id, type });
    const of = { org_id, product_id: id };
    if (repository) await buildProductSource(app.build, { ...of, kind: 'repository' });
    await buildProductProfile(app.build, { ...of, traits, proposed_type: 'store_app' });
    return (await app.as.viewer.ok('product.get', { product_id: id })).surfaces;
  };
  expect(await surfacesOf('business_platform', ['open_licence'], true)).toContain('oss');
  expect(await surfacesOf('business_platform', ['closed'], true)).not.toContain('oss');
  expect(await surfacesOf('open_source', [], false)).toContain('oss');
  // Before a person picks the type, the one that the profile proposes counts.
  expect(await surfacesOf(null, [], false)).toContain('stores');
});

test('adds up the stores that are among its sources, and shows both', async () => {
  const { id } = await buildProduct(app.build, { org_id, type: 'store_app' });
  const of = { org_id, product_id: id };
  for (const store of ['app_store', 'google_play']) {
    await buildProductSource(app.build, { ...of, kind: 'store_listing', store });
  }
  const yesterday = addDays(app.clock.now().toISOString().slice(0, 10), -1);
  for (const [metric_key, source, value] of [
    ['appstore.first_downloads', 'appstore_reports', 400],
    ['play.installs', 'play_reports', 212],
    ['search.clicks', 'search_console', 940],
    ['search.impressions', 'search_console', 31_200],
  ] as const) {
    await buildMetricSnapshot(app.build, { ...of, metric_key, source, value, day: addDays(yesterday, -6) });
  }
  const product = await app.as.viewer.ok('product.get', { product_id: id });
  const read = (surface: string) => product.readings.find((one) => one.surface === surface);
  expect(read('stores')).toMatchObject({ value: 612 });
  expect(read('stores')?.readings.map(({ metric, value }) => [metric, value])).toEqual([
    ['appstore.first_downloads', 400],
    ['play.installs', 212],
  ]);
  expect(read('search')).toMatchObject({
    name: 'Search',
    value: 940,
    beside: [{ metric: 'search.impressions', value: 31_200 }],
  });
  // The numbers began 7 days ago, so a window of 28 days is whole 21 days later.
  expect(product.first_reading_on).toBe(addDays(yesterday, 22));
  const week = await app.as.viewer.ok('product.get', {
    product_id: id,
    window: `${addDays(yesterday, -2)}_${yesterday}`,
  });
  expect(week.window).toEqual({ from: addDays(yesterday, -2), to: yesterday });
  expect(week.first_reading_on).toBeNull();
  expect(week.readings.find(({ surface }) => surface === 'search')?.value).not.toBe(940);
});

test('refuses a window that is no two days, or has too many', async () => {
  const { id } = await buildProduct(app.build, { org_id });
  for (const window of ['2027-01-05_2027-01-01', '2027-02-30_2027-03-01', '7d', '2024-01-01_2027-01-01']) {
    expect(await app.as.viewer.refused('product.get', { product_id: id, window })).toMatchObject({
      reason: 'invalid',
    });
  }
});

test('says when the first window will be whole for a source that has not run yet', async () => {
  const { id } = await buildProduct(app.build, { org_id });
  await buildMetricSource(app.build, {
    org_id,
    product_id: id,
    next_run_at: new Date('2027-01-13T06:00:00Z'),
  });
  expect((await app.as.viewer.ok('product.get', { product_id: id })).first_reading_on).toBe('2027-02-09');
});

test('counts what waits for a person, each thing once', async () => {
  const { id, key } = await buildProduct(app.build, { org_id, state: 'planned' });
  const of = { org_id, product_id: id };
  const task = await buildTask(app.build, { ...of, state: 'needs_person' });
  await buildTask(app.build, {
    ...of,
    state: 'needs_person',
    remind_at: new Date(app.clock.now().getTime() + 3_600_000),
  });
  await buildTask(app.build, of);
  await buildApproval(app.build, { ...of, task_id: task.id });
  await buildApproval(app.build, of);
  const session = await buildBrowserSession(app.build, of);
  await buildHandoff(app.build, { org_id, session_id: session.id });
  const { items } = await app.as.viewer.ok('product.list', { key });
  expect(items[0]?.waits).toEqual({
    tasks: 1,
    approvals: 1,
    handoffs: 1,
    questions: 0,
    decisions: 0,
    total: 3,
  });
});

test('counts the proposals of its own as decision.list has them, and none of them twice', async () => {
  const { id, key } = await buildProduct(app.build, { org_id, state: 'planned' });
  const of = { org_id, product_id: id };
  const waitsOf = async () => (await app.as.viewer.ok('product.list', { key })).items[0]?.waits;
  const audience = await buildAudience(app.build, of);
  await buildAudience(app.build, { ...of, state: 'confirmed' });
  const campaign = await buildCampaign(app.build, { ...of, audience_id: audience.id });
  await buildCampaign(app.build, { ...of, audience_id: audience.id, state: 'discarded' });
  const plan = await buildPlan(app.build, of);
  await buildPlanItem(app.build, { ...of, plan_id: plan.id });
  const listed = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    listDecisions({ trx, orgId: org_id }, { product_id: id }),
  );
  expect(listed.waiting).toHaveLength(3);
  expect(await waitsOf()).toMatchObject({ decisions: 3, total: 3 });
  // A request that asks for the campaign is that campaign.
  await buildApproval(app.build, { ...of, record_kind: 'campaign', record_id: campaign.id });
  expect(await waitsOf()).toMatchObject({ approvals: 1, decisions: 2, total: 3 });
  // The profile is one more, until the task that asks for its yes says so.
  await buildProductProfile(app.build, { ...of, version: 1, state: 'confirmed' });
  expect(await waitsOf()).toMatchObject({ decisions: 2 });
  await buildProductProfile(app.build, { ...of, version: 2 });
  expect(await waitsOf()).toMatchObject({ tasks: 0, decisions: 3, total: 4 });
  await buildTask(app.build, {
    ...of,
    state: 'needs_person',
    kind: 'outreach.audience',
    record_kind: 'product',
    record_id: id,
  });
  expect(await waitsOf()).toMatchObject({ tasks: 1, decisions: 2, total: 4 });
  await app.as.admin.ok('product.archive', { product_id: id });
  const { items } = await app.as.viewer.ok('product.list', { key, states: ['archived'] });
  expect(items[0]?.waits).toMatchObject({ questions: 0, decisions: 0, total: 0 });
});

test('speaks by the confirmed profile while a newer one waits', async () => {
  const { id, key } = await buildProduct(app.build, { org_id, state: 'planned', type: 'business_platform' });
  const of = { org_id, product_id: id };
  await buildProductSource(app.build, { ...of, kind: 'repository' });
  await buildProductProfile(app.build, {
    ...of,
    version: 1,
    state: 'confirmed',
    one_line: 'Confirmed',
    traits: ['closed'],
  });
  await buildProductProfile(app.build, {
    ...of,
    version: 2,
    one_line: 'Not yet',
    traits: ['open_licence'],
    questions: json([{ id: 'q', question: 'Is it open?' }]) as never,
  });
  expect(await app.as.viewer.ok('product.get', { product_id: id })).toMatchObject({
    one_line: 'Confirmed',
    traits: ['closed'],
    surfaces: expect.not.arrayContaining(['oss']),
    waits: { questions: 1 },
  });
  const { items } = await app.as.viewer.ok('product.list', { key });
  expect(items[0]?.one_line).toBe('Confirmed');
});

test("does not take the platform's own numbers for a first reading", async () => {
  const { id } = await buildProduct(app.build, { org_id });
  const of = { org_id, product_id: id };
  const today = app.clock.now().toISOString().slice(0, 10);
  const own = { ...of, metric_key: 'ops.runway_days', source: 'platform', value: 9 };
  await buildMetricSnapshot(app.build, { ...own, day: addDays(today, -60) });
  const first = async () => (await app.as.viewer.ok('product.get', { product_id: id })).first_reading_on;
  expect(await first()).toBeNull();
  const clicks = { ...of, metric_key: 'search.clicks', source: 'search_console', value: 3 };
  await buildMetricSnapshot(app.build, { ...clicks, day: addDays(today, -1) });
  expect(await first()).toBe(addDays(today, 27));
});

test('names its supervisor, its pause and the run of its Learner', async () => {
  const { id } = await buildProduct(app.build, {
    org_id,
    name: 'Pad',
    paused: true,
    paused_at: app.build.at(),
    paused_by: people.dana.membershipId,
  });
  const agent = await buildAgent(app.build, { org_id, product_id: id });
  const run = await buildRun(app.build, { org_id, product_id: id, agent_type: 'learner' });
  expect(await app.as.viewer.ok('product.get', { product_id: id })).toMatchObject({
    paused: true,
    pause: { by: { name: 'Dana Reyes' } },
    supervisor: { id: agent.id, name: 'Pad supervisor', state: 'paused', paused_by: 'product' },
    learner_run: { id: run.id },
  });
});

test('an agent that holds no metric.query reads the product without its numbers', async () => {
  const { id } = await buildProduct(app.build, { org_id, name: 'Read by the Learner' });
  const product = await app.platformAgent('learner', { productId: id }).ok('product.get', { product_id: id });
  expect(product.name).toBe('Read by the Learner');
  for (const reading of product.readings) {
    expect(reading).toMatchObject({ value: null, why: 'This agent reads no numbers.', readings: [] });
  }
});
