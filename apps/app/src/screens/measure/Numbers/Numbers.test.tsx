import {
  annotationSchema,
  collectorRunSchema,
  metricDefinitionSchema,
  metricSourceSchema,
  metricValueSchema,
} from '@superseo/api-contract/ops/main/metric';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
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
import { act, cleanup, screen as page } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfixId = fixedId('product', 'mrfix');
const padId = fixedId('product', 'pad');
const sourceSearchId = fixedId('metric_source', 'search');
const sourcePaidId = fixedId('metric_source', 'paid');
const paidConnId = fixedId('connection', 'paid');
const runId = fixedId('collector_run', 'one');
const windowDays = { from: '2026-12-15', to: '2027-01-11' };
const prevDays = { from: '2026-11-17', to: '2026-12-14' };

const mrfixRow = record(productRowSchema, {
  id: mrfixId,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
  created_at: '2026-10-01T09:00:00.000Z',
});

const padRow = record(productRowSchema, {
  id: padId,
  key: 'pad',
  name: 'Pad',
  type: 'store_app',
  state: 'planned',
  paused: false,
  one_line: 'Drawing tablet app.',
  created_at: '2026-10-05T09:00:00.000Z',
});

const searchClicks = {
  ...record(metricValueSchema, {
    metric: 'search.clicks',
    product_id: mrfixId,
    name: 'Clicks',
    surface: 'search',
    source: 'Search Console',
    unit: 'count',
    value: 940,
    previous: 862,
    difference: 78,
    percent_change: 0.09,
    change: 'up',
    state: 'ok',
    window: windowDays,
    previous_window: prevDays,
    last_day: '2027-01-09',
    lineage: 'search.clicks?p=mrfix',
  }),
  series: [
    { day: '2027-01-08', value: 38, is_provisional: false, parts: [], withheld: false },
    { day: '2027-01-09', value: 42, is_provisional: true, parts: [], withheld: false },
  ],
};

const answersNamed = {
  ...record(metricValueSchema, {
    metric: 'answers.named',
    product_id: mrfixId,
    name: 'Named in AI answers',
    surface: 'answers',
    source: 'AI sampling',
    unit: 'share',
    value: 0.22,
    previous: 0.15,
    difference: 0.07,
    percent_change: null,
    low: 0.15,
    high: 0.3,
    count: 22,
    base: 100,
    change: 'within',
    state: 'ok',
    window: windowDays,
    previous_window: prevDays,
    last_day: '2027-01-11',
    lineage: 'answers.named?p=mrfix',
  }),
  series: [],
};

const storeInstalls = {
  ...record(metricValueSchema, {
    metric: 'appstore.first_downloads',
    product_id: padId,
    name: 'Store installs',
    surface: 'stores',
    source: 'App Store Connect',
    unit: 'count',
    value: 388,
    previous: 360,
    difference: 28,
    percent_change: 0.08,
    change: 'up',
    state: 'ok',
    window: windowDays,
    previous_window: prevDays,
    last_day: '2027-01-10',
    lineage: 'appstore.first_downloads?p=pad',
  }),
  series: [],
};

const searchLastRun = record(collectorRunSchema, {
  id: runId,
  product_id: mrfixId,
  metric_source_id: sourceSearchId,
  source: 'search_console',
  source_name: 'Google Search Console',
  route: 'api',
  state: 'ok',
  rows_read: 28,
});

const searchSource = record(metricSourceSchema, {
  id: sourceSearchId,
  product_id: mrfixId,
  source: 'search_console',
  source_name: 'Google Search Console',
  what: 'Clicks and impressions',
  route: 'api',
  is_on: true,
  is_paid: false,
  state: 'ok',
  standing: 'healthy',
  schedule_text: 'Daily, 05:40',
  source_keeps: '16 months',
  expires_after_days: 480,
  last_run: searchLastRun,
});

const paidSource = record(metricSourceSchema, {
  id: sourcePaidId,
  product_id: mrfixId,
  source: 'keyword_data',
  source_name: 'Keyword volumes',
  what: 'Search volumes',
  route: 'api',
  is_on: true,
  is_paid: true,
  state: 'ok',
  standing: 'healthy',
  schedule_text: 'On demand',
  connection: { id: paidConnId, label: 'DataForSEO', state: 'healthy' },
  last_run: null,
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow, padRow], next_cursor: null })),
  'metric.query': ok(
    sample('metric.query', {
      items: [searchClicks, answersNamed, storeInstalls],
      window: windowDays,
      previous_window: prevDays,
      next_cursor: null,
    }),
  ),
  'metric.annotation_list': ok(
    sample('metric.annotation_list', {
      items: [
        record(annotationSchema, {
          id: fixedId('annotation', 'one'),
          kind: 'release',
          starts_on: '2027-01-08',
          note: 'Pad 2.4 launch',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'metric.source_list': ok(
    sample('metric.source_list', {
      items: [searchSource, paidSource],
      counts: { healthy: 2, late: 0, at_risk: 0, waits: 0, off: 0, not_connected: 0 },
      not_connected: [],
      next_cursor: null,
    }),
  ),
  'metric.runs': ok(
    sample('metric.runs', {
      items: [searchLastRun],
      next_cursor: null,
    }),
  ),
  'metric.list': ok(
    sample('metric.list', {
      items: [
        record(metricDefinitionSchema, {
          key: 'search.clicks',
          name: 'Clicks',
          surface: 'search',
          unit: 'count',
          how_to_read: 'Visits from Google search results.',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'metric.get': ok(
    sample('metric.get', {
      metric: 'search.clicks',
      name: 'Clicks',
      surface: 'search',
      source: 'Search Console',
      unit: 'count',
      value: 940,
      window: windowDays,
    }),
  ),
  'metric.export': ok(
    sample('metric.export', {
      name: 'numbers-28d.csv',
      content_type: 'text/csv',
      size_bytes: 1200,
      row_count: 10,
      link: 'https://files.example.test/numbers-28d.csv',
      link_expires_at: '2027-01-13T09:00:00.000Z',
    }),
  ),
  'metric.collect': ok(searchLastRun),
  'metric.source_set': ok({ ...searchSource, is_on: false, standing: 'off' }),
  'metric.collect_paid': needsConfirm('Collect search volumes for 1 query.', 50_000),
  'metric.value_record': ok(
    sample('metric.value_record', {
      product_id: mrfixId,
      metric: 'outcome.customer',
      value: 1,
    }),
  ),
  'metric.answer_record': ok(
    sample('metric.answer_record', {
      product_id: mrfixId,
      day: '2027-01-12',
    }),
  ),
};

describe('Numbers', () => {
  conformsToList('Numbers', {
    answers,
    params: { window: '28d' },
  });

  it('renders the sample figures, 3-rung ladder, rule thresholds, and links', async () => {
    await renderScreen('Numbers', { answers });
    expect(page.getByRole('heading', { level: 1 }).textContent).toMatch(/Every figure carries its source/i);
    expect(page.getAllByText('940').length).toBeGreaterThan(0);
    expect(page.getAllByText('Counted').length).toBeGreaterThan(0);
    expect(page.getAllByText('Direction').length).toBeGreaterThan(0);
    expect(page.getAllByText('Holds').length).toBeGreaterThan(0);
    expect(page.getAllByText(/Under 30/i).length).toBeGreaterThan(0);
    expect(page.getAllByText(/Base under 100/i).length).toBeGreaterThan(0);
    expect(page.getByTestId('cell-mrfix-search')).toBeTruthy();
    expect(page.getByTestId(`collector-${sourceSearchId}`)).toBeTruthy();
  });

  it('handles loading, empty, refused, broken, and offline states', async () => {
    await renderScreen('Numbers', { answers: { ...answers, 'metric.query': stuck } });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    await renderScreen('Numbers', {
      answers: {
        ...answers,
        'product.list': ok(sample('product.list', { items: [], next_cursor: null })),
        'metric.query': ok(
          sample('metric.query', {
            items: [],
            window: windowDays,
            previous_window: prevDays,
            next_cursor: null,
          }),
        ),
      },
    });
    expect(page.getByTestId('empty')).toBeTruthy();
    cleanup();

    await renderScreen('Numbers', {
      answers: { ...answers, 'metric.query': refused('not_found', 'No metrics available') },
    });
    expect(page.getByText(/No metrics available/i)).toBeTruthy();
    cleanup();

    await renderScreen('Numbers', {
      answers: { ...answers, 'metric.query': broken },
    });
    expect(page.getByRole('button', { name: /retry/i })).toBeTruthy();
    cleanup();

    const off = await renderScreen('Numbers', { answers: { ...answers } });
    act(() => off.platform.setOnline(false));
    expect(
      off.getByTestId('export').hasAttribute('disabled') ||
        off.getByTestId('export').getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    cleanup();

    await renderScreen('Numbers', {
      answers: { ...answers, 'metric.source_list': away },
    });
    expect(page.getByTestId('collectors')).toBeTruthy();
  });

  it('calls metric.export, metric.collect, metric.source_set, and requires confirm for metric.collect_paid', async () => {
    const user = userEvent.setup();
    const drawn = await renderScreen('Numbers', { answers });

    await user.click(page.getByTestId('export'));
    expect(drawn.api.callsOf('metric.export')[0]?.input).toEqual({
      format: 'csv',
      window: '28d',
    });

    await user.click(page.getByTestId(`collect-${sourceSearchId}`));
    expect(drawn.api.callsOf('metric.collect')[0]?.input).toEqual({
      metric_source_id: sourceSearchId,
    });

    await user.click(page.getByTestId(`toggle-${sourceSearchId}`));
    expect(drawn.api.callsOf('metric.source_set')[0]?.input).toEqual({
      metric_source_id: sourceSearchId,
      is_on: false,
    });

    // DANGER flow: metric.collect_paid must ask first without sending confirm: true
    await user.click(page.getByTestId('open-paid-collect'));
    await user.type(page.getByTestId('paid-queries'), 'drawing tablet app');
    await user.click(page.getByTestId('paid-collect-submit'));
    const firstPaidCall = drawn.api.callsOf('metric.collect_paid')[0];
    expect(firstPaidCall?.confirm).not.toBe(true);
    expect(firstPaidCall?.input).toMatchObject({
      product_id: mrfixId,
      connection_id: paidConnId,
      kind: 'volumes',
      queries: ['drawing tablet app'],
    });
    expect(page.getByTestId('confirm')).toBeTruthy();
  });

  it('re-reads on metric_source.at_risk event', async () => {
    const drawn = await renderScreen('Numbers', { answers });
    const before = drawn.api.callsOf('metric.query').length;
    drawn.event('metric_source.at_risk');
    await vi.waitFor(() => {
      expect(drawn.api.callsOf('metric.query').length).toBeGreaterThan(before);
    });
  });

  it('records manual outcomes and answers via modals', async () => {
    const user = userEvent.setup();
    const drawn = await renderScreen('Numbers', { answers });

    await user.click(page.getByTestId('open-value-record'));
    await user.type(page.getByTestId('value-note'), 'Signed annual plan');
    await user.click(page.getByTestId('value-submit'));
    expect(drawn.api.callsOf('metric.value_record')[0]?.input).toMatchObject({
      product_id: mrfixId,
      outcome_type: 'customer',
      note: 'Signed annual plan',
    });

    await user.click(page.getByTestId('open-answer-record'));
    await user.type(page.getByTestId('answer-text'), 'Yes, Pad works on iPad.');
    await user.click(page.getByTestId('answer-submit'));
    expect(drawn.api.callsOf('metric.answer_record')[0]?.input).toMatchObject({
      product_id: mrfixId,
      answer: 'Yes, Pad works on iPad.',
    });
  });
});
