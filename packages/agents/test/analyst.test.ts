import { describe, expect, it } from 'vitest';
import type { Insight } from '../src/types/analyst/index.ts';
import { insightProblems, rowsForTable, rowsOfSeen } from '../src/types/analyst/table.ts';
import { id, useTypes } from './typed.ts';
import { ok, refused } from './world.ts';

const value = (metric: string, source: string, now: number | null, previous: number | null, more = {}) => ({
  metric,
  source,
  value: now,
  previous,
  difference: now === null || previous === null ? null : now - previous,
  change: 'within',
  state: 'ok',
  lineage: `${metric}?product=p&window=w`,
  last_day: '2026-01-02',
  ...more,
});
const values = [
  value('search.clicks', 'Search Console', 1_840, 1_640, { change: 'up' }),
  value('site.sessions', 'Analytics', 420, 300, { change: 'up' }),
  value('placement.visits', 'Analytics', 6, 3, { change: 'too_few' }),
  value('site.key_events', 'Analytics', 1_600, 1_640),
  value('search.position', 'Search Console', 4, 9, { change: 'down', unit: 'place' }),
  value('search.ctr', 'Search Console', null, null, { state: 'no_data', state_text: 'Nothing was said.' }),
  value('search.indexed', 'Search Console', 1, 0, { unit: 'yes_no', dimensions: { page: '/guide' } }),
];
const shares = [
  value('answers.named', 'Samples', 0.4, 0.3, {
    difference_low: -0.05,
    difference_high: 0.25,
    count: 40,
    base: 100,
    engine_name: 'One',
  }),
  value('answers.named', 'Samples', 0.6, 0.3, { change: 'up', difference_low: 0.1, difference_high: 0.5 }),
  value('answers.others', 'Samples', 0.4, 0.3, { lineage: null }),
];
const lineage = (metric: string) => `${metric}?product=p&window=w`;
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
  answers_objection: false,
  checks_lesson: null,
  ...more,
});

describe('the table', () => {
  const seen = [{ id: id(), what: 'The guide is indexed', result: 'it happened', on: '2026-01-02' }];
  const table = [
    ...rowsForTable([...values, ...shares]),
    ...rowsOfSeen('check', seen),
    ...rowsOfSeen('experiment', seen),
  ];
  const rows = new Map(table.map((row) => [row.ref, row]));
  it('says what each difference is worth, in the words of the numbers screen', () => {
    expect(table.map(({ ref, change }) => [ref, change])).toEqual([
      ['m1', 'a change'],
      ['m2', 'a change'],
      ['m3', 'too few'],
      ['m4', 'inside the range'],
      ['m5', 'a change'],
      ['m6', 'inside the range'],
      ['m7', 'inside the range'],
      ['m8', 'inside the range'],
      ['m9', 'a change'],
      // The share that nothing can point at is no row.
      ['c1', 'not compared'],
      ['t1', 'not compared'],
    ]);
    // A place in the results that goes down is a better one.
    expect(rows.get('m5')?.way).toBe('better');
    expect(rows.get('m8')).toMatchObject({ metric: 'answers.named (One)', counts: '40 of 100' });
  });
  it('lets a real rise in two sources pass', () => {
    expect(insightProblems(insight(), rows)).toEqual([]);
  });
  it.each([
    ['a mechanism check', { kind: 'mechanism', rows: ['c1'], confidence: 'fact' }],
    ['a page that is indexed', { kind: 'mechanism', rows: ['m7'], confidence: 'fact' }],
    ['a test that was read', { kind: 'test', rows: ['t1'], confidence: 'measured' }],
    ['a paired difference', { rows: ['m9'], confidence: 'measured' }],
    ['a missing number', { kind: 'missing_number', rows: ['m6'], confidence: 'too_few_to_tell' }],
  ])('lets %s pass', (_name, more) => {
    const said = { slots: [], sentence: 'It was looked at.', ...more };
    expect(insightProblems(insight(said), rows)).toEqual([]);
  });
  it('takes slots in every text of it, and a number typed in none', () => {
    const slots = [{ slot: 'before', row: 'm1', value: 'before' }];
    const spread = { sentence: 'Clicks rose.', mechanism: 'They were at {before}.', slots };
    expect(insightProblems(insight(spread), rows)).toEqual([]);
    for (const wrong of [
      { mechanism: 'Page 2 was indexed.' },
      { confidence_reason: '2 sources' },
      { other_explanations: ['A sale of 3 days'] },
    ]) {
      expect(insightProblems(insight(wrong), rows)).toEqual(['a number is typed in a text. Use a slot']);
    }
  });
  it.each([
    [
      'a row with no value',
      { kind: 'no_change', rows: ['m6'], slots: [], sentence: 'Flat.', confidence: 'possible' },
    ],
    [
      'nothing that it rests on',
      { kind: 'no_change', rows: [], slots: [], sentence: 'Flat.', confidence: 'possible' },
    ],
    ['a typed number', { sentence: 'Clicks rose by 200, from {before} to {now}.' }],
    [
      'a comparison called a fact beside a check',
      { kind: 'mechanism', rows: ['m1', 'c1'], confidence: 'fact' },
    ],
    [
      'a comparison called measured beside a test',
      { kind: 'test', rows: ['m1', 't1'], confidence: 'measured' },
    ],
    ['a slot that is not bound', { sentence: 'From {before} to {now} and {more}.' }],
    ['a row that is not there', { rows: ['m1', 'm2', 'm99'] }],
    ['one source called likely', { rows: ['m1'] }],
    [
      'noise called a change',
      { rows: ['m3'], slots: [], sentence: 'Visits doubled.', confidence: 'possible' },
    ],
    [
      'a share inside its range',
      { rows: ['m8'], slots: [], sentence: 'It is named more.', confidence: 'possible' },
    ],
    ['an overlap called measured', { confidence: 'measured' }],
    ['a trend called a fact', { confidence: 'fact' }],
    [
      'a rank in an AI engine',
      { kind: 'no_change', rows: ['m8'], slots: [], sentence: 'It ranks first.', confidence: 'possible' },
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
      'sample.share': { items: shares },
      'insight.save': { id: saved },
    });
    types.world.script('analyst.read', { output: { insights: [insight()] } });
    types.world.script('analyst.revise', revise(revision('/guide')));
    const { run } = await types.run('analyst', {
      reading_id,
      window: { from: '2025-12-01', to: '2025-12-28' },
    });
    expect(run.state).toBe('done');
    const shown = types.shown('analyst.read');
    expect(shown).toContain('m1 | search.clicks | 1840 | 1640 | 200 |  |  | a change | Search Console');
    for (const operation of ['metric.query', 'sample.share'])
      expect(types.inputs(operation)).toMatchObject([{ window: '2025-12-01_2025-12-28' }]);
    // The names of the rows are of this run. What is kept is where each number comes from.
    expect(types.inputs('insight.save')).toEqual([
      expect.objectContaining({
        reading_id,
        run_id: run.id,
        evidence: [lineage('search.clicks'), lineage('site.sessions')],
        slots: [
          { slot: 'before', lineage: lineage('search.clicks'), value: 'before' },
          { slot: 'now', lineage: lineage('search.clicks'), value: 'now' },
        ],
      }),
    ]);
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
      'sample.share': { items: shares },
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

  it('keeps the others when one insight is refused, and proposes nothing that rests on that one', async () => {
    let saves = 0;
    types.answers({
      'metric.query': { items: values },
      'sample.share': { items: [] },
      'insight.save': () => {
        saves += 1;
        return saves === 1 ? refused('Its evidence allows possible') : ok({ id: id() });
      },
    });
    types.world.script('analyst.read', { output: { insights: [insight(), insight({ key: 'second' })] } });
    types.world.script('analyst.revise', revise(revision('/a'), revision('/b', ['second'])));
    const { run } = await types.run('analyst', {});
    expect(run.state).toBe('done');
    expect(types.inputs('insight.save')).toHaveLength(2);
    expect(types.inputs('revision.propose').map(({ subject }) => subject)).toEqual(['/b']);
  });

  it('checks what an applied lesson predicted at the reading of a block, once, and at no other look', async () => {
    const [reading_id, lesson_id] = [id(), id()];
    const applied = {
      id: lesson_id,
      statement: 'A first line that names the problem',
      prediction: { text: 'More of the posts are answered' },
    };
    types.answers({
      'metric.query': { items: values },
      'sample.share': { items: shares },
      'lesson.list': ({ input }: { input: Record<string, unknown> }) =>
        ok({ items: input.state === 'applied' ? [applied] : [] }),
      'insight.save': () => ok({ id: id() }),
    });
    const says = (key: string, more: object = {}) =>
      insight({ key, checks_lesson: { lesson_id, held: false }, ...more });
    const few = { confidence: 'too_few_to_tell', rows: ['m3'], slots: [], sentence: 'It was too early.' };
    types.world.script(
      'analyst.read',
      { output: { insights: [says('few', few), says('one'), says('two')] } },
      { output: { insights: [says('one'), says('two')] } },
      { output: { insights: [says('elsewhere')] } },
      { output: { insights: [insight()] } },
    );
    types.world.script('analyst.revise', revise(), revise());
    await types.run('analyst', { reading_id });
    expect(types.shown('analyst.read')).toContain('More of the posts are answered');
    expect(types.inputs('insight.save')).toMatchObject([
      { reading_id, checks_lesson: { lesson_id, held: false } },
    ]);
    // The daily look reads no closed block, so it has nothing to check them by.
    await types.run('analyst', {});
    expect(types.inputs('insight.save').at(-1)).toMatchObject({ checks_lesson: null });
  });

  it('says of a lesson what should be seen if it is right', async () => {
    types.answers({
      'metric.query': { items: values },
      'sample.share': { items: shares },
      'insight.save': { id: id() },
    });
    types.world.script('analyst.read', { output: { insights: [insight()] } });
    const lesson = {
      statement: 'Name the problem first',
      change: 'Name the problem first.',
      insights: ['rise'],
    };
    const prediction = 'More of the posts are answered';
    types.world.script('analyst.revise', {
      output: { revisions: [], lessons: [{ ...lesson, prediction }, lesson] },
    });
    await types.run('analyst', {});
    expect(types.inputs('lesson.propose')).toMatchObject([{ prediction }, {}]);
    expect(types.inputs('lesson.propose')[1]).not.toHaveProperty('prediction');
  });

  it('answers an objection, with the checks that it was given', async () => {
    const [disputed_insight_id, check] = [id(), id()];
    types.answers({
      'metric.query': { items: values },
      'sample.share': { items: [] },
      'insight.list': {
        items: [{ id: disputed_insight_id, state: 'disputed', objection: 'The season explains it.' }],
      },
      'insight.save': { id: disputed_insight_id },
    });
    const answer = {
      kind: 'mechanism',
      confidence: 'fact',
      rows: ['c1'],
      slots: [],
      sentence: 'The guide was indexed.',
      answers_objection: true,
    };
    types.world.script(
      'analyst.read',
      { output: { insights: [] } },
      { output: { insights: [insight(answer), insight({ key: 'again', answers_objection: true })] } },
    );
    types.world.script('analyst.revise', revise());
    await types.run('analyst', {
      disputed_insight_id,
      checks: [{ id: check, what: 'search.indexed', result: 'it happened', on: '2026-01-02' }],
    });
    expect(types.shown('analyst.read')).toContain('The season explains it.');
    // Silence was sent back. Of two answers the first is kept.
    expect(types.world.asked('analyst.read')).toHaveLength(2);
    expect(types.inputs('insight.save')).toMatchObject([
      { answers_id: disputed_insight_id, evidence: [`check:${check}`] },
    ]);
  });

  it('completes a cross-product run without calling supervisor-only writes', async () => {
    types.answers({
      'metric.query': { items: values },
      'sample.share': { items: shares },
    });
    types.world.script('analyst.read', { output: { insights: [insight()] } });
    types.world.script('analyst.revise', revise(revision('/guide')));
    const runId = await types.world.start({
      agent: { type: 'analyst' },
      productId: null,
      brief: {},
    });
    await types.world.work(runId);
    const { run, result } = await types.world.run(runId);
    expect(run.state).toBe('done');
    expect(types.world.made('insight.save')).toHaveLength(0);
    expect(types.world.made('revision.propose')).toHaveLength(0);
    expect(types.world.made('lesson.propose')).toHaveLength(0);
    expect(result).toMatchObject({ value: { revisions: [{ subject: '/guide' }] } });
  });
});
