import { insightSchema } from '@superseo/api-contract/ops/main/insight';
import { linkSchema, linkStatsSchema } from '@superseo/api-contract/ops/main/link';
import {
  collectorRunSchema,
  metricDefinitionSchema,
  metricValueSchema,
} from '@superseo/api-contract/ops/main/metric';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { act, cleanup, screen as page } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

  it('handles loading, unknown metric catalog, unknown product, withheld raw suppression, refused, away, and offline', async () => {
    await renderScreen('NumberLineage', {
      answers: { ...answers, 'metric.lineage': stuck },
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    // Unknown metric refusal shows catalog
    await renderScreen('NumberLineage', {
      answers: { ...answers, 'metric.lineage': refused('not_found', 'Unknown metric') },
      params: { metric: 'no.such_metric', product: 'pad', window: '28d' },
    });
    expect(page.getByText(/Unknown metric/i)).toBeTruthy();
    expect(page.getByTestId('metric-catalog')).toBeTruthy();
    cleanup();

    // Unknown product shows explicit error and back link
    await renderScreen('NumberLineage', {
      answers,
      params: { metric: 'play.installs', product: 'nope', window: '28d' },
    });
    expect(page.getByTestId('unknown-product')).toBeTruthy();
    cleanup();

    // Withheld hides raw rows, outside text, and records
    await renderScreen('NumberLineage', {
      answers: {
        ...answers,
        'metric.lineage': ok(
          sample('metric.lineage', {
            value: { ...value, value: null, state: 'withheld' },
            definition: def,
            runs: [runRow],
            runs_in_window: 1,
            steps: [],
            raw: [
              {
                run_id: runId,
                source: 'Google Play',
                deleted_at: null,
                size_bytes: 2048,
                files: [{ name: 'secret.csv', link: 'https://files.example.test/secret.csv' }],
                links_expire_at: '2027-01-13T09:00:00.000Z',
                rows_shown: 5,
              },
            ],
            freshness: {
              last_day: null,
              final_to: null,
              fetched_at: null,
              next_run_at: null,
            },
            corrections: [],
            parts: [],
            records: [
              {
                kind: 'file',
                id: fixedId('file', 'hidden'),
                at: '2027-01-12T06:25:00.000Z',
                value: 1,
                dimensions: {},
              },
            ],
            marks: [],
          }),
          {
            outside: [
              {
                from: 'Google Play',
                source: 'secret.csv',
                read_at: '2027-01-12T06:25:00.000Z',
                text: '2027-01-01,1,1',
              },
            ],
          },
        ),
      },
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    expect(page.getByTestId('rows-withheld')).toBeTruthy();
    expect(page.queryByText(/secret\.csv/)).toBeNull();
    expect(page.queryByText(/2027-01-01,1,1/)).toBeNull();
    cleanup();

    // MeaningCard shows def.rules and no undeclared Placements link
    await renderScreen('NumberLineage', {
      answers: {
        ...answers,
        'metric.lineage': ok(
          sample('metric.lineage', {
            value,
            definition: { ...def, rules: ['Count unique users'] },
            runs: [runRow],
            runs_in_window: 1,
            steps: [],
            raw: [],
            freshness: {
              last_day: '2027-01-10',
              final_to: '2027-01-05',
              fetched_at: '2027-01-12T06:25:00.000Z',
              next_run_at: '2027-01-13T06:25:00.000Z',
            },
            corrections: [],
            parts: [],
            records: [],
            marks: [],
          }),
        ),
      },
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    expect(page.getByText(/Count unique users/i)).toBeTruthy();
    expect(page.getByTestId('meaning').querySelector('a[href*="/placements"]')).toBeNull();
    cleanup();

    // file.get refusal shows ActAnswer
    const user = userEvent.setup();
    const fileRecId = fixedId('file', 'dl1');
    await renderScreen('NumberLineage', {
      answers: {
        ...answers,
        'file.get': refused('not_found', 'Raw file expired'),
        'metric.lineage': ok(
          sample('metric.lineage', {
            value,
            definition: def,
            runs: [runRow],
            runs_in_window: 1,
            steps: [],
            raw: [],
            freshness: {
              last_day: '2027-01-10',
              final_to: '2027-01-05',
              fetched_at: '2027-01-12T06:25:00.000Z',
              next_run_at: '2027-01-13T06:25:00.000Z',
            },
            corrections: [],
            parts: [],
            records: [
              {
                kind: 'file',
                id: fileRecId,
                at: '2027-01-12T06:25:00.000Z',
                value: null,
                dimensions: {},
              },
            ],
            marks: [],
          }),
        ),
      },
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    await user.click(page.getByTestId(`download-record-${fileRecId}`));
    await vi.waitFor(() => {
      expect(page.getByText(/Raw file expired/i)).toBeTruthy();
    });
    cleanup();

    await renderScreen('NumberLineage', {
      answers: { ...answers, 'metric.lineage': broken },
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    expect(page.getByRole('button', { name: /retry/i })).toBeTruthy();
    cleanup();

    await renderScreen('NumberLineage', {
      answers: { ...answers, 'metric.lineage': away },
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    expect(page.getByRole('button', { name: /retry/i })).toBeTruthy();
    cleanup();

    const off = await renderScreen('NumberLineage', {
      answers,
      params: { metric: 'play.installs', product: 'pad', window: '28d' },
    });
    act(() => off.platform.setOnline(false));
    const before = off.api.callsOf('metric.lineage').length;
    await off.event('run.done');
    await vi.waitFor(() => {
      expect(off.api.callsOf('metric.lineage').length).toBeGreaterThan(before);
    });
  });

  it('formats share/rate with base under 100 as count of base in title and hero', async () => {
    const smallShare = record(metricValueSchema, {
      ...value,
      metric: 'answers.named',
      name: 'Named share',
      unit: 'share',
      value: 9 / 38,
      count: 9,
      base: 38,
      previous: 5 / 20,
      previous_count: 5,
      previous_base: 20,
      state: 'ok',
    });
    await renderScreen('NumberLineage', {
      answers: {
        ...answers,
        'metric.get': ok(smallShare),
        'metric.lineage': ok(
          sample('metric.lineage', {
            value: smallShare,
            definition: def,
            runs: [],
            runs_in_window: 0,
            steps: [],
            raw: [],
            freshness: { last_day: null, final_to: null, fetched_at: null, next_run_at: null },
            corrections: [],
            parts: [],
            records: [],
            marks: [],
          }),
        ),
      },
      params: { metric: 'answers.named', product: 'pad', window: '28d' },
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('9 of 38');
    expect(page.getByTestId('lineage-hero').textContent).toContain('9 of 38');
    expect(page.getByTestId('lineage-hero').textContent).toContain('was 5 of 20');
  });
});
