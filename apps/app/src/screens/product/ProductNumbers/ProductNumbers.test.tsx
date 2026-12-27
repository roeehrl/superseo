import { linkSchema, linkStatsSchema } from '@superseo/api-contract/ops/main/link';
import {
  annotationSchema,
  collectorRunSchema,
  metricSourceSchema,
  metricValueSchema,
} from '@superseo/api-contract/ops/main/metric';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { storeTermSchema } from '@superseo/api-contract/ops/main/store';
import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { act, cleanup, screen as page } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const padId = fixedId('product', 'pad');
const sourceId = fixedId('metric_source', 'apple');
const paidSourceId = fixedId('metric_source', 'paid');
const paidConnId = fixedId('connection', 'paid');
const windowDays = { from: '2026-12-15', to: '2027-01-11' };

const padRow = record(productRowSchema, {
  id: padId,
  key: 'pad',
  name: 'Pad',
  type: 'store_app',
  state: 'planned',
  paused: false,
  created_at: '2026-10-05T09:00:00.000Z',
});

const impressions = {
  ...record(metricValueSchema, {
    metric: 'appstore.impressions',
    product_id: padId,
    name: 'Impressions',
    surface: 'stores',
    source: 'App Store Connect',
    unit: 'count',
    value: 26100,
    previous: 25090,
    difference: 1010,
    percent_change: 0.04,
    change: 'up',
    state: 'ok',
    window: windowDays,
    last_day: '2027-01-10',
    lineage: 'appstore.impressions?p=pad',
  }),
  series: [
    { day: '2027-01-09', value: 900, is_provisional: false, parts: [], withheld: false },
    { day: '2027-01-10', value: 940, is_provisional: true, parts: [], withheld: false },
  ],
};

const appleSource = record(metricSourceSchema, {
  id: sourceId,
  product_id: padId,
  source: 'appstore_reports',
  source_name: 'App Store Connect',
  route: 'browser',
  is_on: true,
  is_paid: false,
  state: 'ok',
  standing: 'healthy',
  schedule_text: 'Daily, 04:10',
  source_keeps: '35 days',
  expires_after_days: 35,
});

const paidSource = record(metricSourceSchema, {
  id: paidSourceId,
  product_id: padId,
  source: 'keyword_data',
  source_name: 'Keyword volumes',
  route: 'api',
  is_on: true,
  is_paid: true,
  state: 'ok',
  standing: 'healthy',
  connection: { id: paidConnId, label: 'DataForSEO', state: 'healthy' },
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [padRow], next_cursor: null })),
  'metric.query': ok(
    sample('metric.query', {
      items: [impressions],
      window: windowDays,
      previous_window: null,
      next_cursor: null,
    }),
  ),
  'metric.annotation_list': ok(
    sample('metric.annotation_list', {
      items: [
        record(annotationSchema, {
          id: fixedId('annotation', 'exp'),
          product_id: padId,
          kind: 'test_running',
          starts_on: '2027-01-09',
          note: 'Experiment A started',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'store.keyword_list': ok(
    sample('store.keyword_list', {
      items: [
        record(storeTermSchema, {
          id: fixedId('term', 'one'),
          product_id: padId,
          store: 'app_store',
          text: 'drawing tablet app',
          days: [
            {
              on: '2027-01-09',
              last_read_at: '2027-01-09T09:00:00.000Z',
              readings: 8,
              found: 8,
              place: 4,
              best: 3,
              worst: 6,
              depth: 40,
              low_confidence: false,
              approximate: false,
            },
          ],
          change: { state: 'better', places: 2, since: '2027-01-02' },
        }),
      ],
      next_cursor: null,
    }),
  ),
  'link.stats': ok(
    sample('link.stats', {
      items: [
        record(linkStatsSchema, {
          link: record(linkSchema, { id: fixedId('link', 'one'), tag: 'ct=creators', form: 'store_token' }),
          clicks: null,
          visits: null,
          installs: {
            value: null,
            why_none: 'withheld',
            is_least: false,
            floor: 5,
            sources: ['appstore_reports'],
            last_day: null,
            read_at: null,
          },
        }),
      ],
      window: windowDays,
      next_cursor: null,
    }),
  ),
  'metric.source_list': ok(
    sample('metric.source_list', {
      items: [appleSource, paidSource],
      counts: { healthy: 2, late: 0, at_risk: 0, waits: 0, off: 0, not_connected: 1 },
      not_connected: [
        {
          product_id: padId,
          source: 'product_events',
          source_name: 'Pad event feed',
          what: 'Retention after 7 days',
          metrics: ['appstore.kept_7d'],
          providers: ['analytics'],
          source_keeps: null,
          closes: 'Connect the product event feed to see 7-day retention.',
        },
      ],
      next_cursor: null,
    }),
  ),
  'metric.runs': ok(
    sample('metric.runs', {
      items: [
        record(collectorRunSchema, {
          id: fixedId('collector_run', 'one'),
          product_id: padId,
          metric_source_id: sourceId,
          source: 'appstore_reports',
          source_name: 'App Store Connect',
          route: 'browser',
          state: 'ok',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'metric.export': ok(
    sample('metric.export', {
      name: 'pad-numbers.csv',
      content_type: 'text/csv',
      link: 'https://files.example.test/pad-numbers.csv',
    }),
  ),
  'metric.collect': ok(
    record(collectorRunSchema, {
      id: fixedId('collector_run', 'two'),
      product_id: padId,
      metric_source_id: sourceId,
    }),
  ),
  'metric.source_set': ok({ ...appleSource, is_on: false, standing: 'off' }),
  'metric.annotation_add': ok(
    record(annotationSchema, {
      id: fixedId('annotation', 'added'),
      product_id: padId,
      kind: 'release',
      starts_on: '2027-01-12',
      note: 'Version 2.4.1',
    }),
  ),
  'metric.collect_paid': needsConfirm('Collect paid volumes for 1 query.', 40_000),
};

describe('ProductNumbers', () => {
  conformsToList('ProductNumbers', {
    answers,
    params: { product: 'pad', window: '28d' },
  });

  it('renders funnel KPIs, keywords, withheld link tag, browser route chip, and gaps', async () => {
    await renderScreen('ProductNumbers', {
      answers,
      params: { product: 'pad', window: '28d' },
    });
    expect(page.getByText('26,100')).toBeTruthy();
    expect(page.getByText('drawing tablet app')).toBeTruthy();
    expect(page.getByText(/Under 5/i)).toBeTruthy();
    expect(page.getByText(/Pad event feed/i)).toBeTruthy();
    expect(page.getByTestId(`collector-${sourceId}`)).toBeTruthy();
  });

  it('handles loading, refused, broken, offline, and add-mark / paid-collect DANGER flows', async () => {
    await renderScreen('ProductNumbers', {
      answers: { ...answers, 'metric.query': stuck },
      params: { product: 'pad', window: '28d' },
    });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    await renderScreen('ProductNumbers', {
      answers: { ...answers, 'metric.query': refused('not_found', 'Missing data') },
      params: { product: 'pad', window: '28d' },
    });
    expect(page.getByText(/Missing data/i)).toBeTruthy();
    cleanup();

    await renderScreen('ProductNumbers', {
      answers: { ...answers, 'metric.query': broken },
      params: { product: 'pad', window: '28d' },
    });
    expect(page.getByRole('button', { name: /retry/i })).toBeTruthy();
    cleanup();

    const off = await renderScreen('ProductNumbers', {
      answers,
      params: { product: 'pad', window: '28d' },
    });
    act(() => off.platform.setOnline(false));
    expect(
      off.getByTestId('export').hasAttribute('disabled') ||
        off.getByTestId('export').getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    cleanup();

    const user = userEvent.setup();
    const drawn = await renderScreen('ProductNumbers', {
      answers,
      params: { product: 'pad', window: '28d' },
    });

    await user.click(page.getByTestId('open-add-mark'));
    await user.type(page.getByTestId('mark-note'), 'Version 2.4.1');
    await user.click(page.getByTestId('mark-submit'));
    expect(drawn.api.callsOf('metric.annotation_add')[0]?.input).toMatchObject({
      product_id: padId,
      kind: 'release',
      note: 'Version 2.4.1',
    });

    await user.click(page.getByTestId('open-paid-collect'));
    await user.type(page.getByTestId('paid-queries'), 'pen tablet app');
    await user.click(page.getByTestId('paid-collect-submit'));
    const paidCall = drawn.api.callsOf('metric.collect_paid')[0];
    expect(paidCall?.confirm).not.toBe(true);
    expect(page.getByTestId('confirm')).toBeTruthy();

    const before = drawn.api.callsOf('metric.query').length;
    drawn.event('run.done');
    await vi.waitFor(() => {
      expect(drawn.api.callsOf('metric.query').length).toBeGreaterThan(before);
    });
  });
});
