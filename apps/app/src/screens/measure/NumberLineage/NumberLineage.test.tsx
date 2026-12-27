import { insightSchema } from '@superseo/api-contract/ops/main/insight';
import { linkSchema, linkStatsSchema } from '@superseo/api-contract/ops/main/link';
import {
  collectorRunSchema,
  metricDefinitionSchema,
  metricValueSchema,
} from '@superseo/api-contract/ops/main/metric';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { type Answers, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const padId = fixedId('product', 'pad');
const runId = fixedId('collector_run', 'play1');
const insightId = fixedId('insight', 'play1');
const linkId = fixedId('link', 'creators');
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

const value = record(metricValueSchema, {
  metric: 'play.installs',
  name: 'Store installs',
  surface: 'stores',
  unit: 'count',
  product_id: padId,
  value: 224,
  previous: 207,
  difference: 17,
  state: 'ok',
  source: 'Google Play',
  window: windowDays,
  days_covered: 27,
  last_day: '2027-01-10',
  parts: [
    {
      source: 'play_reports',
      source_name: 'Google Play',
      value: 224,
      previous: 207,
      last_day: '2027-01-10',
      provisional_days: 5,
      withheld_days: 0,
      fetched_at: '2027-01-12T06:25:00.000Z',
    },
  ],
  lineage: 'play.installs?p=pad',
});

const runRow = record(collectorRunSchema, {
  id: runId,
  product_id: padId,
  metric_source_id: fixedId('metric_source', 'play'),
  source: 'play_reports',
  source_name: 'Google Play report files',
  route: 'api',
  state: 'ok',
  rows_read: 5,
  covered_from: '2027-01-01',
  covered_to: '2027-01-05',
  created_at: '2027-01-12T06:25:00.000Z',
});

const def = record(metricDefinitionSchema, {
  key: 'play.installs',
  name: 'Installs',
  surface: 'stores',
  unit: 'count',
  aggregation: 'sum',
  definition: 'First-time user installs on Google Play.',
  how_to_read: 'Counted by person, not device.',
  never_conclude: 'That missing days are zero.',
  floor: 5,
  fresh: '3 to 7 days',
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [padRow], next_cursor: null })),
  'metric.lineage': ok(
    sample('metric.lineage', {
      value,
      definition: def,
      runs: [runRow],
      runs_in_window: 1,
      steps: [{ text: 'Keep first-time installs only', count: 224 }],
      raw: [
        {
          run_id: runId,
          source: 'Google Play',
          deleted_at: null,
          size_bytes: 2048,
          files: [{ name: 'installs.csv', link: 'https://files.example.test/installs.csv' }],
          links_expire_at: '2027-01-13T09:00:00.000Z',
          rows_shown: 5,
        },
      ],
      freshness: {
        last_day: '2027-01-10',
        final_to: '2027-01-05',
        fetched_at: '2027-01-12T06:25:00.000Z',
        next_run_at: '2027-01-13T06:25:00.000Z',
      },
      corrections: [
        {
          at: '2027-01-12T06:25:00.000Z',
          day: '2027-01-05',
          source: 'Google Play',
          dimensions: {},
          old: 226,
          new: 224,
          why: 'File replaced screen estimate',
          by: null,
        },
      ],
      parts: [],
      records: [],
      marks: [],
    }),
    {
      outside: [
        {
          from: 'Google Play',
          source: 'installs.csv',
          read_at: '2027-01-12T06:25:00.000Z',
          text: '2027-01-01,8,2',
        },
      ],
    },
  ),
  'metric.get': ok(value),
  'metric.runs': ok(sample('metric.runs', { items: [runRow], next_cursor: null })),
  'metric.list': ok(sample('metric.list', { items: [def], next_cursor: null })),
  'metric.query': ok(
    sample('metric.query', {
      items: [{ ...value, series: [] }],
      window: windowDays,
      previous_window: null,
      next_cursor: null,
    }),
  ),
  'insight.list': ok(
    sample('insight.list', {
      items: [
        record(insightSchema, {
          id: insightId,
          product_id: padId,
          sentence: 'Installs rose slightly this window.',
          rung: 'Direction',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'link.stats': ok(
    sample('link.stats', {
      items: [
        record(linkStatsSchema, {
          link: record(linkSchema, { id: linkId, tag: 'ct=creators', form: 'store_token' }),
          installs: {
            value: 58,
            why_none: null,
            is_least: false,
            floor: 5,
            sources: ['play_reports'],
            last_day: '2027-01-10',
            read_at: '2027-01-12T06:25:00.000Z',
          },
          clicks: null,
          visits: null,
        }),
      ],
      window: windowDays,
      next_cursor: null,
    }),
  ),
  'file.get': ok(
    sample('file.get', {
      file_id: fixedId('file', 'raw1'),
      name: 'installs.csv',
      link: 'https://files.example.test/installs.csv',
    }),
  ),
};

describe('NumberLineage', () => {
  conformsToList('NumberLineage', {
    answers,
    params: { metric: 'play.installs', product: 'pad', window: '28d' },
  });

  it('shows lineage summary, path, platform-owned definition note, raw outside text, and insights', async () => {
    await renderScreen('NumberLineage', {
      answers,
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toMatch(/224/);
    expect(page.getByTestId('path')).toBeTruthy();
    expect(page.getByTestId('rows')).toBeTruthy();
    expect(page.getByTestId('meaning')).toBeTruthy();
    // Settled change #13: definition belongs to the platform and cannot be edited
    expect(page.getAllByText(/Definitions belong to the platform/i).length).toBeGreaterThan(0);
    expect(page.getByText(/2027-01-01,8,2/)).toBeTruthy();
    expect(page.getByText(/Installs rose slightly this window/i)).toBeTruthy();
  });

  it('shows metric catalog when metric param is missing', async () => {
    await renderScreen('NumberLineage', {
      answers,
      params: { product: 'pad', window: '28d' },
    });
    expect(page.getByTestId('metric-catalog')).toBeTruthy();
    expect(page.getByText(/Trace play\.installs/i)).toBeTruthy();
  });

  it('handles loading, refused, broken, and live event re-reads', async () => {
    await renderScreen('NumberLineage', {
      answers: { ...answers, 'metric.lineage': stuck },
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();

    await renderScreen('NumberLineage', {
      answers: { ...answers, 'metric.lineage': refused('not_found', 'Unknown metric') },
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    expect(page.getByText(/Unknown metric/i)).toBeTruthy();

    await renderScreen('NumberLineage', {
      answers: { ...answers, 'metric.lineage': broken },
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    expect(page.getByRole('button', { name: /retry/i })).toBeTruthy();

    const drawn = await renderScreen('NumberLineage', {
      answers,
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    const before = drawn.api.callsOf('metric.lineage').length;
    drawn.event('run.done');
    await vi.waitFor(() => {
      expect(drawn.api.callsOf('metric.lineage').length).toBeGreaterThan(before);
    });
  });
});
