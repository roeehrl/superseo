import { createTestApp, type TestApp } from '@superseo/api/testing';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { buildBudget } from '@superseo/testing/builders/knowledge_agents';
import { buildAnnotation, buildMechanismCheck } from '@superseo/testing/builders/measurement';
import { buildTask } from '@superseo/testing/builders/plans';
import { buildEarnedLink, buildQueryGroup, buildSearchRow } from '@superseo/testing/builders/search_answers';
import { afterAll, beforeAll } from 'vitest';
import { conforms } from '../../conforms.ts';
import { daysOf, fill, oldProduct, org_id, run, searchConsole, window } from './metric/world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const product = async () => (await oldProduct(app)).id;
/** A product with a source that ran and brought its clicks. */
const measured = async () => {
  const product_id = await product();
  const { source } = await searchConsole(app, product_id);
  const { id } = await run(app, source, { state: 'ok', covered_from: window.from, covered_to: window.to });
  await fill(app, daysOf(window), {
    product_id,
    metric_key: 'search.clicks',
    source: 'search_console',
    collector_run_id: id,
    value: 10,
  });
  return { product_id, source };
};

const grouped = async () => {
  const product_id = await product();
  await buildSearchRow(app.build, { org_id, product_id, date: window.to, data_state: 'final' });
  return buildQueryGroup(app.build, { org_id, product_id, label: 'Drums', intent: 'task' });
};
const mentioned = async () =>
  buildEarnedLink(app.build, { org_id, product_id: await product(), linked: false });

const paidConnection = async () => {
  const { id } = await buildConnection(app.build, { org_id, provider: 'keyword_data', state: 'healthy' });
  await buildBudget(app.build, {
    org_id,
    subject: 'connection',
    connection_id: id,
    period: 'month',
    amount_micros: 5_000_000,
  });
  return id;
};

conforms('main', 'metric', () => app, {
  'metric.list': async () => ({}),
  'metric.get': async () => ({ metric: 'search.clicks', product_id: (await measured()).product_id }),
  'metric.query': async () => ({
    product_id: (await measured()).product_id,
    metrics: ['search.clicks'],
    series: 'day' as const,
  }),
  'metric.lineage': async () => ({ metric: 'search.clicks', product_id: (await measured()).product_id }),
  'metric.source_list': async () => ({ product_id: (await measured()).product_id }),
  'metric.source_set': async () => ({
    metric_source_id: (await measured()).source.id,
    schedule: { every: 'day' as const, at: '05:10' },
  }),
  'metric.runs': async () => ({ metric_source_id: (await measured()).source.id }),
  'metric.collect': async () => ({ metric_source_id: (await measured()).source.id }),
  'metric.collect_paid': async () => ({
    product_id: await product(),
    connection_id: await paidConnection(),
    kind: 'volumes' as const,
    queries: ['drum plugin'],
  }),
  'metric.annotation_list': async () => {
    const product_id = await product();
    await buildAnnotation(app.build, { org_id, product_id });
    return { product_id };
  },
  'metric.annotation_add': async () => ({
    product_id: await product(),
    kind: 'press',
    starts_on: window.to,
    note: 'A review came out',
  }),
  'metric.value_record': async () => ({
    product_id: await product(),
    outcome_type: 'demo_booked' as const,
    note: 'On the phone',
  }),
  'metric.answer_record': async () => ({ product_id: await product(), answer: 'A friend told me' }),
  'metric.check_list': async () => {
    const product_id = await product();
    const { id: task_id } = await buildTask(app.build, { org_id, product_id });
    await buildMechanismCheck(app.build, { org_id, product_id, task_id });
    return { product_id };
  },
  'metric.export': async () => ({ product_id: (await measured()).product_id }),
  'metric.search_report': async () => ({ product_id: (await grouped()).product_id }),
  'metric.query_group_list': async () => ({ product_id: (await grouped()).product_id }),
  'metric.query_group_update': async () => ({ group_id: (await grouped()).id, label: 'Drum plugins' }),
  'metric.earned_link_list': async () => ({ product_id: (await mentioned()).product_id }),
  'metric.earned_link_update': async () => ({
    earned_link_id: (await mentioned()).id,
    about_product: false,
  }),
});
