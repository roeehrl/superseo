/**
 * What the Analyst has in its hands is enough to save an insight: the answer of `metric.query`, its own run and the
 * objection that it answers. Chapter 15 section 12.1, chapter 22 section 13.
 */
import { createTestApp, type TestApp } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { grown, supervised } from './world.ts';

let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

test('the supervisor saves an insight whose rows are those of metric.query, and one that answers an objection', async () => {
  const { product } = await grown(app);
  const { child, caller } = await supervised(app, product.id);
  const analyst = await child();
  const { items } = await caller.ok('metric.query', { product_id: product.id, compare: 'previous' });
  const table = new Map(items.map((value, n) => [`m${n + 1}`, value]));
  const refOf = (metric: string) =>
    [...table].find(([, value]) => value.metric === metric && value.value !== null)?.[0] ?? '';
  const [clicks, sessions] = [refOf('search.clicks'), refOf('site.sessions')];
  const lineageOf = (ref: string) => table.get(ref)?.lineage ?? '';

  // The model names rows and slots, and code puts the lineage of each row in its place.
  const said = {
    slots: [
      { slot: 'before', row: clicks, value: 'before' as const },
      { slot: 'now', row: clicks, value: 'now' as const },
    ],
    rows: [clicks, sessions],
  };
  const input: MainInput<'insight.save'> = {
    product_id: product.id,
    run_id: analyst.id,
    campaign_id: null,
    reading_id: null,
    replaces_id: null,
    surface: 'search',
    kind: 'change',
    sentence: 'Clicks went from {before} to {now} in 28 days.',
    slots: said.slots.map(({ slot, row, value }) => ({ slot, lineage: lineageOf(row), value })),
    evidence: said.rows.map(lineageOf),
    confidence: 'likely',
    confidence_reason: 'Two sources that share no collection path moved the same way.',
    mechanism: 'The comparison page was found.',
    other_explanations: ['The season'],
  };
  const made = await caller.ok('insight.save', input);
  expect(made).toMatchObject({
    sentence: 'Clicks went from 280 to 560 in 28 days.',
    saved_by: { id: null, name: 'The analyst' },
  });

  await app.as.member.ok('insight.dispute', { insight_id: made.id, objection: 'The season explains it.' });
  const again = await child();
  const kept = await caller.ok('insight.save', {
    ...input,
    run_id: again.id,
    answers_id: made.id,
    confidence_reason: 'The season is flat in both windows.',
  });
  expect(kept).toMatchObject({ id: made.id, state: 'new' });
  expect(await app.find('insights', made.id)).toMatchObject({ run_id: again.id, saved_by: null });
});
