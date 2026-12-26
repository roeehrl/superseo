import { describe, expect, it } from 'vitest';
import type { Insight } from '../src/types/analyst/index.ts';
import { insightProblems, rowsForTable } from '../src/types/analyst/table.ts';
import { id, useTypes } from './typed.ts';

const value = (metric: string, source: string, now: number, previous: number, more = {}) => ({
  metric,
  source,
  value: now,
  previous,
  last_day: '2026-01-02',
  ...more,
});
const values = [
  value('search.clicks', 'Search Console', 1_840, 1_640),
  value('site.sessions', 'Analytics', 420, 300),
  value('placement.visits', 'Analytics', 6, 3),
  value('answers.named', 'Samples', 0.4, 0.3, { difference_low: -0.05, difference_high: 0.25 }),
  value('site.key_events', 'Analytics', 1_600, 1_640),
];
const insight = (more = {}): Insight => ({
  key: 'rise',
  campaign_id: null,
  surface: 'search',
  kind: 'change',
  sentence: 'Clicks went from {before} to {now}, and sessions rose too.',
  slots: [
    { slot: 'before', row: 'm1', value: 'before' },
    { slot: 'now', row: 'm1', value: 'now' },
  ],
  rows: ['m1', 'm2'],
  mechanism: 'The guide was indexed.',
  confidence: 'likely',
  confidence_reason: 'Two sources',
  other_explanations: [],
  replaces_id: null,
  ...more,
});

describe('the table', () => {
  const table = rowsForTable(values);
  const rows = new Map(table.map((row) => [row.ref, row]));
  it('says what each difference is worth', () => {
    expect(table.map(({ change }) => change)).toEqual([
      'a change',
      'a change',
      'too few',
      'inside the range',
      'inside the range',
    ]);
    expect(rowsForTable([value('x', 'y', 5, Number.NaN)])[0]?.change).toBe('missing');
    const rate = { unit: 'rate', base: 38, previous_base: 40 };
    expect(rowsForTable([value('search.ctr', 'Search Console', 0.3, 0.1, rate)])[0]?.change).toBe('too few');
  });
  it('lets a real rise in two sources pass', () => {
    expect(insightProblems(insight(), rows)).toEqual([]);
  });
  it.each([
    ['a typed number', { sentence: 'Clicks rose by 200, from {before} to {now}.' }],
    ['a slot that is not bound', { sentence: 'From {before} to {now} and {more}.' }],
    ['a row that is not there', { rows: ['m1', 'm2', 'm9'] }],
    ['one source called likely', { rows: ['m1'] }],
    [
      'noise called a change',
      { rows: ['m3'], slots: [], sentence: 'Visits doubled.', confidence: 'possible' },
    ],
    [
      'a share inside its range',
      { rows: ['m4'], slots: [], sentence: 'It is named more.', confidence: 'possible' },
    ],
    ['an overlap called measured', { confidence: 'measured' }],
    ['a trend called a fact', { confidence: 'fact' }],
    [
      'a rank in an AI engine',
      { kind: 'no_change', rows: ['m4'], slots: [], sentence: 'It ranks first.', confidence: 'possible' },
    ],
    [
      'a percentage on a small base',
      {
        kind: 'no_change',
        rows: ['m3'],
        slots: [],
        sentence: 'Twice as much, in per cent.',
        confidence: 'possible',
      },
    ],
  ])('finds %s', (_name, wrong) => {
    expect(insightProblems(insight(wrong), rows)).toHaveLength(1);
  });
});

describe('the Analyst', () => {
  const types = useTypes();
  const campaign_id = id();
  const revision = (subject: string, insights = ['rise']) => ({
    campaign_id,
    subject,
    diff: { added: [], removed: [], changed: [{ what: 'title', from: 'a', to: 'b' }] },
    reasoning: 'Clicks rose.',
    insights,
    expected_effect: 'More clicks at the next reading.',
    risk: 'Fewer clicks.',
    how_undone: 'The old title comes back.',
    discards_campaign: false,
  });
  const revise = (...revisions: unknown[]) => ({ output: { revisions, lessons: [] } });

  it('saves the insights, and the revisions with the rows they rest on', async () => {
    const saved = id();
    const reading_id = id();
    types.answers({
      'metric.query': { items: values },
      'sample.share': { items: [] },
      'insight.save': { id: saved },
    });
    types.world.script('analyst.read', { output: { insights: [insight()] } });
    types.world.script('analyst.revise', revise(revision('/guide')));
    const { run } = await types.run('analyst', { reading_id });
    expect(run.state).toBe('done');
    expect(types.shown('analyst.read')).toContain('m1 | search.clicks | 1840 | 1640 | 200 | a change');
    expect(types.inputs('insight.save')).toMatchObject([{ reading_id, evidence: ['m1', 'm2'] }]);
    expect(types.inputs('revision.propose')).toMatchObject([{ campaign_id, insight_ids: [saved] }]);
  });

  it('drops what does not hold after it was sent back once, and every revision that rests on it', async () => {
    types.answers({ 'metric.query': { items: values }, 'sample.share': { items: [] } });
    types.world.script('analyst.read', { output: { insights: [insight({ rows: ['m1'] })] } });
    types.world.script('analyst.revise', revise(revision('/guide')));
    await types.run('analyst', {});
    expect(types.world.asked('analyst.read')).toHaveLength(2);
    expect(types.inputs('insight.save')).toHaveLength(0);
    expect(types.inputs('revision.propose')).toHaveLength(0);
  });

  it('changes a subject once and a campaign at most three times', async () => {
    types.answers({
      'metric.query': { items: values },
      'sample.share': { items: [] },
      'insight.save': { id: id() },
    });
    types.world.script('analyst.read', { output: { insights: [insight()] } });
    types.world.script(
      'analyst.revise',
      revise(...['/a', '/a', '/b', '/c', '/d'].map((subject) => revision(subject))),
    );
    await types.run('analyst', {});
    expect(types.inputs('revision.propose').map(({ subject }) => subject)).toEqual(['/a', '/b', '/c']);
  });
});
