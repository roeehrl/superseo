import { agentRowSchema } from '@superseo/api-contract/ops/main/agent';
import { campaignSchema } from '@superseo/api-contract/ops/main/campaign';
import { insightSchema } from '@superseo/api-contract/ops/main/insight';
import { metricValueSchema } from '@superseo/api-contract/ops/main/metric';
import { planItemSchema } from '@superseo/api-contract/ops/main/plan';
import {
  productQuestionSchema,
  productRowSchema,
  surfaceReadingSchema,
} from '@superseo/api-contract/ops/main/product';
import { taskListedSchema } from '@superseo/api-contract/ops/main/task';
import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfix = fixedId('product', 'mrfix');
const campaignId = fixedId('campaign', 'studios');
const taskId = fixedId('task', 'linkedin');
const insightId = fixedId('insight', 'search');
const itemId = fixedId('plan_item', 'guide');
const questionId = 'price_model';
const at = '2027-01-12T09:00:00.000Z';

const windowDays = { from: '2026-12-15', to: '2027-01-11' };
const prevDays = { from: '2026-11-17', to: '2026-12-14' };

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
  created_at: '2026-10-01T09:00:00.000Z',
});

const searchReading = record(metricValueSchema, {
  metric: 'search.clicks',
  product_id: mrfix,
  name: 'Search clicks',
  surface: 'search',
  source: 'Search Console',
  unit: 'count',
  value: 420,
  previous: 300,
  difference: 120,
  percent_change: 0.4,
  change: 'up',
  state: 'ok',
  window: windowDays,
  last_day: '2027-01-11',
  lineage: 'search.clicks?from=2026-12-15&to=2027-01-11',
  previous_window: prevDays,
});

const searchReadingWithSeries = { ...searchReading, series: [] };

const impressionsReading = {
  ...record(metricValueSchema, {
    metric: 'search.impressions',
    product_id: mrfix,
    name: 'Impressions',
    surface: 'search',
    source: 'Search Console',
    unit: 'count',
    value: 8400,
    previous: 6200,
    difference: 2200,
    percent_change: 0.35,
    change: 'up',
    state: 'ok',
    window: windowDays,
    last_day: '2027-01-11',
    lineage: 'search.impressions?from=2026-12-15&to=2027-01-11',
    previous_window: prevDays,
  }),
  series: [
    { day: '2027-01-10', value: 280, is_provisional: false, parts: [], withheld: false },
    { day: '2027-01-11', value: 310, is_provisional: false, parts: [], withheld: false },
  ],
};

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'product.get': ok(
    sample('product.get', {
      ...mrfixRow,
      window: windowDays,
      first_reading_on: null,
      surfaces: ['search', 'answers', 'communities', 'outreach'],
      readings: [
        record(surfaceReadingSchema, {
          surface: 'search',
          name: 'Search',
          value: 420,
          why: null,
          readings: [searchReading],
          beside: [],
        }),
        record(surfaceReadingSchema, {
          surface: 'answers',
          name: 'AI answers',
          value: 85,
          why: null,
          readings: [
            record(metricValueSchema, {
              metric: 'answers.visits',
              product_id: mrfix,
              name: 'AI visits',
              surface: 'answers',
              source: 'Analytics',
              value: 85,
              previous: 40,
              difference: 45,
              percent_change: 1.12,
              change: 'up',
              state: 'ok',
              window: windowDays,
            }),
          ],
          beside: [],
        }),
        record(surfaceReadingSchema, {
          surface: 'communities',
          name: 'Communities',
          value: null,
          why: 'Not connected',
          readings: [
            record(metricValueSchema, {
              metric: 'communities.clicks',
              product_id: mrfix,
              name: 'Community clicks',
              surface: 'communities',
              source: 'Analytics',
              value: null,
              state: 'not_connected',
              window: windowDays,
            }),
          ],
          beside: [],
        }),
        record(surfaceReadingSchema, {
          surface: 'outreach',
          name: 'Email outreach',
          value: 6,
          why: null,
          readings: [],
          beside: [],
        }),
        record(surfaceReadingSchema, {
          surface: 'site',
          name: 'Its own site',
          value: 1200,
          why: null,
          readings: [
            record(metricValueSchema, {
              metric: 'site.sessions',
              product_id: mrfix,
              name: 'Visits',
              surface: 'site',
              source: 'Analytics',
              value: 1200,
              previous: 1000,
              difference: 200,
              percent_change: 0.2,
              change: 'up',
              state: 'ok',
              window: windowDays,
            }),
          ],
          beside: [],
        }),
      ],
      pause: null,
    }),
  ),
  'queue.runway_get': ok(
    sample('queue.runway_get', {
      time_zone: 'UTC',
      runs_alone_until: '2027-01-19T09:00:00.000Z',
      first_stop_at: '2027-01-19T09:00:00.000Z',
      first_stop: null,
      products: [],
    }),
  ),
  'metric.query': ok(
    sample('metric.query', {
      items: [impressionsReading, searchReadingWithSeries],
      next_cursor: null,
      previous_window: prevDays,
    }),
  ),
  'lead.list': ok(
    sample('lead.list', {
      items: [],
      next_cursor: null,
      counts: {
        all: 14,
        needs_you: 0,
        snoozed: 0,
        by_stage: {
          found: 4,
          qualified: 3,
          in_sequence: 3,
          replied: 2,
          in_conversation: 1,
          won: 1,
          closed: 0,
        },
        by_kind: {
          buyer: 14,
          partner: 0,
          editor: 0,
          creator: 0,
          reviewer: 0,
          curator: 0,
          maintainer: 0,
          contributor: 0,
        },
        by_source: {
          found: 14,
          person: 0,
          import: 0,
          conversation: 0,
          referred: 0,
        },
        countries: [],
      },
    }),
  ),
  'insight.list': ok(
    sample('insight.list', {
      items: [
        record(insightSchema, {
          id: insightId,
          product_id: mrfix,
          surface: 'search',
          state: 'new',
          sentence: 'Search clicks grew on QA pages.',
          mechanism: 'Long-tail terms started ranking.',
          rung: 'Direction',
          confidence_reason: 'Two steady weeks.',
          evidence: ['search.clicks?from=2026-12-15&to=2027-01-11'],
        }),
      ],
      next_cursor: null,
    }),
  ),
  'campaign.list': ok(
    sample('campaign.list', {
      items: [
        record(campaignSchema, {
          id: campaignId,
          product_id: mrfix,
          name: 'Small studios',
          state: 'active',
          venues: [
            {
              id: fixedId('venue', 'linkedin'),
              name: 'LinkedIn',
              network: 'linkedin',
              community: null,
            },
          ],
          tasks: { total: 10, open: 4, done: 6, needs_person: 1 },
          results: {
            placements: 4,
            placements_live: 3,
            clicks: { value: 120, why_none: null, not_counted: 0 },
            conversations: 5,
            first_due_on: '2027-01-13',
          },
          next_step: {
            task_id: taskId,
            title: 'LinkedIn post 4',
            due_date: '2027-01-13',
            state: 'needs_person',
            route: 'api',
          },
          revisions_open: 1,
        }),
      ],
      next_cursor: null,
    }),
  ),
  'task.list': ok(
    sample('task.list', {
      items: [
        record(taskListedSchema, {
          id: taskId,
          product_id: mrfix,
          title: 'LinkedIn post 4',
          due_date: '2027-01-13',
          state: 'needs_person',
          route: 'api',
          minutes: 5,
          leaves: { how: 'needs_yes', standing_approval_id: null },
        }),
      ],
      next_cursor: null,
    }),
  ),
  'plan.get': ok(
    sample('plan.get', {
      product_id: mrfix,
      items: [
        record(planItemSchema, {
          id: itemId,
          product_id: mrfix,
          title: 'Refresh QA guide',
          state: 'running',
          surface: 'search',
          gate_state: 'open',
        }),
      ],
      counts: {
        by_state: { proposed: 1, accepted: 0, running: 1, done: 2, disputed: 0, withdrawn: 0 },
        by_surface: [{ surface: 'search', total: 4, done: 2 }],
      },
      no_plan: null,
    }),
  ),
  'agent.get': ok(
    sample('agent.get', {
      id: fixedId('agent', 'mrfix'),
      name: 'Supervisor',
      agent_type: 'supervisor',
      live: record(agentRowSchema, {
        id: fixedId('agent', 'mrfix'),
        kind: 'supervisor',
        name: 'Supervisor',
        state: 'idle',
        product_id: mrfix,
        product: { id: mrfix, key: 'mrfix', name: 'MrFix' },
      }),
    }),
  ),
  'budget.get': ok(
    sample('budget.get', {
      budgets: [],
      spent: { day_micros: 150_000, month_micros: 2_400_000 },
      read_at: at,
    }),
  ),
  'product.profile_get': ok(
    sample('product.profile_get', {
      product_id: mrfix,
      open_questions: [
        record(productQuestionSchema, {
          id: questionId,
          question: 'Do you charge per seat or per studio?',
          claim: 'Pricing model',
          choices: ['Per seat', 'Per studio'],
          state: 'open',
          answer_by: '2027-01-19T09:00:00.000Z',
        }),
      ],
      profile: null,
      versions: [],
    }),
  ),
};

const draw = (
  change: Answers<'main'> = {},
  person: 'viewer' | 'member' | 'admin' = 'admin',
  params: { product: string; window?: '28d' | 'prev' | '6w' } = { product: 'mrfix' },
) => renderScreen('ProductOverview', { params, answers: { ...answers, ...change }, person });

conformsToList('ProductOverview', { params: { product: 'mrfix' }, answers });

describe('ProductOverview', () => {
  it('shows the product title, rose, funnel, pipeline, changes, campaigns, tasks, plan and supervisor', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('MrFix is found mostly through');
    expect(page.getByTestId('rose')).not.toBeNull();
    expect(page.getByTestId('petal-search')).not.toBeNull();
    expect(page.getAllByTestId('runs-alone').length).toBeGreaterThan(0);
    expect(page.getByTestId('funnel-impressions')).not.toBeNull();
    expect(page.getByTestId('pipeline').textContent).toContain('14');
    expect(page.getByTestId(`change-${insightId}`).textContent).toContain('Search clicks grew on QA pages.');
    expect(page.getByTestId(`campaign-${campaignId}`).textContent).toContain('Small studios');
    expect(page.getByTestId(`task-${taskId}`).textContent).toContain('LinkedIn post 4');
    expect(page.getByTestId('plan').textContent).toContain('2of 4 items done');
    expect(page.getByTestId('supervisor')).not.toBeNull();
  });

  it('switches the window in the address and asks product.get again', async () => {
    const drawn = await draw();
    await drawn.user.click(within(page.getByTestId('window')).getByText('Six windows'));
    await drawn.settle();
    expect(drawn.address()).toBe('/p/mrfix?window=6w');
    expect(drawn.api.callsOf('product.get').at(-1)?.input).toMatchObject({
      product_id: mrfix,
      window: '6w',
    });
  });

  it('handles loading state', async () => {
    await draw({ 'product.get': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('MrFix');
  });

  it('handles unknown product state', async () => {
    await draw({ 'product.list': ok(sample('product.list', { items: [], next_cursor: null })) });
    expect(page.getByTestId('no-product')).not.toBeNull();
  });

  it('handles refused state', async () => {
    await draw({ 'product.get': refused('not_found', 'Not found.') });
    expect(document.body.textContent).toContain('Not found.');
  });

  it('handles empty tasks state', async () => {
    await draw({ 'task.list': ok(sample('task.list', { items: [], next_cursor: null })) });
    expect(page.getByTestId('tasks').textContent).toContain('No task has its day in this week.');
  });

  it('handles could-not-refresh state', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'product.get': broken });
    await drawn.event('product.updated');
    await drawn.settle();
    expect(document.body.textContent).toContain('Retry');
  });

  it('handles offline state', async () => {
    await draw({ 'product.get': away });
    expect(document.body.textContent).toContain('Retry');
  });

  it('answers an open question with exact operation and input', async () => {
    const drawn = await draw({
      'product.question_answer': ok(
        sample('product.question_answer', {
          fact: null,
        }) as DataOf<'main', 'product.question_answer'>,
      ),
    });
    await drawn.user.click(page.getByTestId(`answer-${questionId}`));
    await drawn.settle();
    await drawn.user.click(within(page.getByTestId('answer-choices')).getByText('Per studio'));
    await drawn.user.click(page.getByTestId('answer-send'));
    await drawn.settle();
    expect(drawn.api.callsOf('product.question_answer').at(-1)?.input).toMatchObject({
      product_id: mrfix,
      question_id: questionId,
      answer: 'Per studio',
    });
  });

  it('asks before pausing a product (DANGER) and sends confirm only after yes', async () => {
    const drawn = await draw({
      'product.pause': needsConfirm('Stops runs and outbound work for MrFix.'),
    });
    await drawn.user.click(page.getByTestId('pause'));
    await drawn.settle();
    expect(drawn.api.callsOf('product.pause').map(({ confirm }) => confirm)).toEqual([false]);
    drawn.api.answer({
      'product.pause': ok(
        sample('product.pause', {
          runs_held: 2,
          tasks_held: 3,
          items_waiting: 1,
        }),
      ),
      'product.list': ok(
        sample('product.list', { items: [{ ...mrfixRow, paused: true }], next_cursor: null }),
      ),
    });
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('product.pause').at(-1)).toMatchObject({
      input: { product_id: mrfix },
      confirm: true,
    });
    expect(page.getByTestId('pause-product').textContent).toContain('Runs that stand still: 2');
  });

  it('refetches when events arrive', async () => {
    const drawn = await draw();
    const before = drawn.api.callsOf('product.get').length;
    await drawn.event('product.updated');
    await drawn.settle();
    expect(drawn.api.callsOf('product.get').length).toBeGreaterThan(before);
  });

  it('never sums partial multi-metric funnel steps as complete totals and shows Connections link', async () => {
    const storeProduct = record(productRowSchema, {
      ...mrfixRow,
      type: 'store_app',
    });
    await draw({
      'product.list': ok(sample('product.list', { items: [storeProduct], next_cursor: null })),
      'product.get': ok(sample('product.get', { ...storeProduct, window: windowDays })),
      'metric.query': ok(
        sample('metric.query', {
          items: [
            {
              ...record(metricValueSchema, {
                metric: 'appstore.first_downloads',
                product_id: mrfix,
                name: 'App Store downloads',
                surface: 'stores',
                source: 'App Store Connect',
                value: 50,
                state: 'ok',
                window: windowDays,
                lineage: 'appstore.first_downloads?from=2026-12-15&to=2027-01-11',
              }),
              series: [],
            },
            {
              ...record(metricValueSchema, {
                metric: 'play.installs',
                product_id: mrfix,
                name: 'Play installs',
                surface: 'stores',
                source: 'Google Play',
                value: null,
                state: 'not_connected',
                state_text: 'Connect Google Play.',
                window: windowDays,
                lineage: 'play.installs?from=2026-12-15&to=2027-01-11',
              }),
              series: [],
            },
          ],
          next_cursor: null,
          previous_window: prevDays,
        }),
      ),
    });
    const installs = page.getByTestId('funnel-installs').textContent ?? '';
    expect(installs).toContain('Incomplete total');
    expect(installs).toContain('App Store downloads');
    expect(installs).toContain('50');
    expect(installs).toContain('Play installs');
    expect(installs).toContain('Connect it');
  });

  it('keeps Tasks mounted while runway is loading and shows empty message when all campaigns ended', async () => {
    await draw({
      'queue.runway_get': stuck,
      'campaign.list': ok(
        sample('campaign.list', {
          items: [record(campaignSchema, { id: campaignId, product_id: mrfix, state: 'finished' })],
          next_cursor: null,
        }),
      ),
    });
    expect(page.getByTestId('tasks')).not.toBeNull();
    expect(page.getByTestId('campaigns').textContent).toContain('No open campaign right now.');
  });

  it('handles product.resume, refused answers, null previous change, and first_reading_on', async () => {
    const pausedRow = { ...mrfixRow, paused: true };
    const drawn = await draw({
      'product.list': ok(sample('product.list', { items: [pausedRow], next_cursor: null })),
      'product.get': ok(
        sample('product.get', {
          ...pausedRow,
          window: windowDays,
          first_reading_on: '2027-02-09',
          surfaces: ['search'],
          readings: [],
        }),
      ),
      'product.resume': ok(
        sample('product.resume', {
          runs_resumed: 1,
          tasks_released: 2,
          items_waiting: 0,
          still_stopped: null,
        }),
      ),
      'product.question_answer': refused('invalid', 'Provide a clearer answer.'),
      'metric.query': ok(
        sample('metric.query', {
          items: [
            {
              ...record(metricValueSchema, {
                metric: 'search.ctr',
                product_id: mrfix,
                name: 'Small count metric',
                surface: 'search',
                source: 'Search Console',
                value: 7,
                previous: null,
                difference: 7,
                percent_change: null,
                change: 'up',
                state: 'ok',
                window: windowDays,
                lineage: 'search.ctr?from=2026-12-15&to=2027-01-11',
              }),
              series: [],
            },
          ],
          next_cursor: null,
          previous_window: prevDays,
        }),
      ),
    });
    expect(page.getByTestId('first-reading').textContent).toContain('9 Feb');
    const changeText = page.getByTestId('change-search.ctr').textContent ?? '';
    expect(changeText).toContain('Small count metric: 7');
    expect(changeText).not.toContain('0 before');

    await drawn.user.click(page.getByTestId('resume'));
    await drawn.settle();
    expect(drawn.api.callsOf('product.resume').at(-1)?.input).toEqual({ product_id: mrfix });

    await drawn.user.click(page.getByTestId(`answer-${questionId}`));
    await drawn.settle();
    await drawn.user.click(within(page.getByTestId('answer-choices')).getByText('Per studio'));
    await drawn.user.click(page.getByTestId('answer-send'));
    await drawn.settle();
    expect(document.body.textContent).toContain('Provide a clearer answer.');
  });

  it('matches insight evidence using exact URLSearchParams and sorts null percent_change first', async () => {
    await draw({
      'insight.list': ok(
        sample('insight.list', {
          items: [
            record(insightSchema, {
              id: insightId,
              product_id: mrfix,
              surface: 'search',
              state: 'new',
              sentence: 'Mismatched window insight.',
              evidence: ['search.clicks?from=2026-12-150&to=2027-01-11'],
            }),
          ],
          next_cursor: null,
        }),
      ),
      'metric.query': ok(
        sample('metric.query', {
          items: [
            {
              ...record(metricValueSchema, {
                metric: 'site.tiny_pct',
                product_id: mrfix,
                name: 'Tiny shift',
                surface: 'site',
                source: 'Analytics',
                value: 101,
                previous: 100,
                difference: 1,
                percent_change: 0.01,
                change: 'up',
                state: 'ok',
                window: windowDays,
                lineage: 'site.tiny_pct?from=2026-12-15&to=2027-01-11',
              }),
              series: [],
            },
            {
              ...record(metricValueSchema, {
                metric: 'site.small_count',
                product_id: mrfix,
                name: 'Small count jump',
                surface: 'site',
                source: 'Analytics',
                value: 9,
                previous: 2,
                difference: 7,
                percent_change: null,
                change: 'up',
                state: 'ok',
                window: windowDays,
                lineage: 'site.small_count?from=2026-12-15&to=2027-01-11',
              }),
              series: [],
            },
          ],
          next_cursor: null,
          previous_window: prevDays,
        }),
      ),
    });
    expect(page.queryByTestId(`change-${insightId}`)).toBeNull();
    const text = page.getByTestId('changes').textContent ?? '';
    expect(text.indexOf('Small count jump')).toBeLessThan(text.indexOf('Tiny shift'));
  });
});
