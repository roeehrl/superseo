import {
  annotationSchema,
  earnedLinkSchema,
  queryGroupSchema,
  searchReportRowSchema,
} from '@superseo/api-contract/ops/main/metric';
import { planItemSchema } from '@superseo/api-contract/ops/main/plan';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { trackedQuerySchema } from '@superseo/api-contract/ops/main/sample';
import {
  auditSchema,
  feltSpeedSchema,
  findingSchema,
  pageSetSchema,
  pullRequestSchema,
  sitePageSchema,
} from '@superseo/api-contract/ops/main/source';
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
import { fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfix = fixedId('product', 'mrfix');
const sourceId = fixedId('source', 'site');
const auditId = fixedId('audit', 'search');
const runId = fixedId('run', 'audit');
const groupId = fixedId('group', 'tools');
const pageId = fixedId('page', 'guide');
const findingId = fixedId('finding', 'meta');
const prId = fixedId('placement', 'pr1');
const draftId = fixedId('draft', 'pr1');
const itemId = fixedId('plan_item', 'compare');
const linkId = fixedId('earned_link', 'blog');
const trackedId = fixedId('tracked', 'q1');
const setId = fixedId('page_set', 'cities');

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
});

const groupRow = record(queryGroupSchema, {
  id: groupId,
  product_id: mrfix,
  label: 'Choosing a tool',
  intent: 'comparison',
  branded: false,
  page: { id: pageId, url: 'https://mrfix.example/guide', title: 'Checklist guide' },
  queries: 4,
  numbers: { clicks: 240, impressions: 4200, click_rate: 0.057, position: 8.2 },
  previous: null,
  share_of_clicks: 0.4,
  top_queries: [{ id: fixedId('query', '1'), outside_line: 0, numbers: null, results_page: null }],
});

const pageRow = record(sitePageSchema, {
  id: pageId,
  product_id: mrfix,
  source_id: sourceId,
  url: 'https://mrfix.example/guide',
  title: 'Checklist guide',
  kind: 'guide',
  state: 'ok',
  state_reason: '',
  left_alone: false,
  repo_path: 'content/guide.md',
  index: {
    state: 'Indexed',
    is_indexed: true,
    checked_at: '2027-01-12T08:00:00.000Z',
    last_crawled_at: '2027-01-11T08:00:00.000Z',
    chosen_canonical_url: 'https://mrfix.example/guide',
  },
  open_findings: 1,
  numbers: { clicks: 240, impressions: 4200, click_rate: 0.057, position: 8.2 },
});

const findingRow = record(findingSchema, {
  id: findingId,
  product_id: mrfix,
  audit_id: auditId,
  engine: 'search',
  check: 'meta_description',
  result: 'fail',
  state: 'open',
  severity: 'medium',
  what: 'Missing meta description on the guide page.',
  address: 'https://mrfix.example/guide',
  fix: 'pull_request',
});

const prRow = record(pullRequestSchema, {
  placement_id: prId,
  draft_id: draftId,
  product_id: mrfix,
  repository: 'codonic/mrfix-site',
  number: 42,
  title: 'Add meta descriptions',
  url: 'https://github.com/codonic/mrfix-site/pull/42',
  state: 'refused',
  reason: 'Needs retry',
  files: 2,
});

const speedRows = [
  record(feltSpeedSchema, {
    site: 'mrfix.example',
    device: 'phone',
    measure: 'largest_paint',
    value: 2100,
    good_up_to: 2500,
    is_good: true,
    source: 'Chrome UX Report',
    last_day: '2027-01-11',
    lineage: 'speed.lcp?device=phone',
  }),
  record(feltSpeedSchema, {
    site: 'mrfix.example',
    device: 'phone',
    measure: 'layout_shift',
    value: 0.14,
    good_up_to: 0.1,
    is_good: false,
    source: 'Chrome UX Report',
    last_day: '2027-01-11',
    lineage: 'speed.cls?device=phone',
  }),
];

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'metric.search_report': ok(
    sample('metric.search_report', {
      engine: 'google',
      source: 'Google Search Console',
      state: 'ok',
      window: { from: '2026-12-15', to: '2027-01-11' },
      previous_window: { from: '2026-11-17', to: '2026-12-14' },
      not_compared_because: null,
      not_final: null,
      totals: { clicks: 940, impressions: 18500, click_rate: 0.051, position: 9.4 },
      previous_totals: { clicks: 720, impressions: 14000, click_rate: 0.051, position: 10.2 },
      not_reported: { clicks: 120, impressions: 2000, share_of_clicks: 0.13 },
      queries: { shown: 48, in_top20: 12 },
      marks: [
        record(annotationSchema, {
          id: fixedId('annotation', '1'),
          starts_on: '2027-01-05',
          kind: 'page_live',
          note: 'Guide published',
        }),
      ],
      items: [
        record(searchReportRowSchema, {
          key: '2027-01-10',
          numbers: { clicks: 45, impressions: 900, click_rate: 0.05, position: 9.1 },
          is_provisional: false,
        }),
        record(searchReportRowSchema, {
          key: '2027-01-11',
          numbers: { clicks: 52, impressions: 980, click_rate: 0.053, position: 8.8 },
          is_provisional: true,
        }),
      ],
      next_cursor: null,
    }),
  ),
  'metric.annotation_list': ok(sample('metric.annotation_list', { items: [], next_cursor: null })),
  'metric.query_group_list': ok(
    sample('metric.query_group_list', {
      items: [groupRow],
      next_cursor: null,
      ungrouped: { queries: 3, numbers: null, top_queries: [] },
    }),
    {
      outside: [
        {
          from: 'Search Console',
          source: 'query_line:0',
          read_at: '2027-01-12T08:00:00.000Z',
          text: 'best drawing checker tool',
        },
      ],
    },
  ),
  'source.page_list': ok(sample('source.page_list', { items: [pageRow], next_cursor: null })),
  'source.page_set_list': ok(
    sample('source.page_set_list', {
      items: [record(pageSetSchema, { id: setId, product_id: mrfix, name: 'City guides', state: 'pilot' })],
      next_cursor: null,
    }),
  ),
  'source.audit_get': ok(
    sample('source.audit_get', {
      audit: record(auditSchema, {
        id: auditId,
        product_id: mrfix,
        source_id: sourceId,
        engine: 'search',
        run_id: runId,
        state: 'finished',
        pages_read: 42,
        cost_micros: 200_000,
        finished_at: '2027-01-12T07:30:00.000Z',
        counts: { pass: 38, fail: 1, warn: 2, not_applicable: 1, could_not_check: 0 },
      }),
      findings: [findingRow],
      findings_total: 1,
      estimate: { cost_micros: 200_000, from_audits: 3 },
      speed: speedRows,
    }),
  ),
  'source.finding_list': ok(sample('source.finding_list', { items: [findingRow], next_cursor: null }), {
    outside: [
      {
        from: 'Auditor',
        source: `finding:${findingId}`,
        read_at: '2027-01-12T07:30:00.000Z',
        text: '<meta name="description" content="">',
      },
    ],
  }),
  'source.pull_request_list': ok(sample('source.pull_request_list', { items: [prRow], next_cursor: null })),
  'plan.get': ok(
    sample('plan.get', {
      product_id: mrfix,
      counts: {
        by_state: { proposed: 1, accepted: 0, running: 0, done: 0, disputed: 0, withdrawn: 0 },
        by_surface: [],
      },
      items: [
        record(planItemSchema, {
          id: itemId,
          product_id: mrfix,
          title: 'MrFix vs Sheetwise',
          reason: 'Searchers compare both tools.',
          surface: 'search',
          state: 'proposed',
          route: 'pull_request',
          text_tier: 'draft_ok',
        }),
      ],
    }),
  ),
  'metric.earned_link_list': ok(
    sample('metric.earned_link_list', {
      items: [
        {
          ...record(earnedLinkSchema, {
            id: linkId,
            product_id: mrfix,
            from_url: 'https://blog.example/review',
            is_link: false,
            about_product: null,
          }),
          visits: 0,
        },
      ],
      counts: { sites: 5, new_sites: 1, links: 4, mentions: 1, not_ours: 0 },
      next_cursor: null,
    }),
  ),
  'sample.tracked_query_list': ok(
    sample('sample.tracked_query_list', {
      items: [
        record(trackedQuerySchema, {
          id: trackedId,
          product_id: mrfix,
          text: 'drawing checker',
          state: 'active',
        }),
      ],
      next_cursor: null,
    }),
  ),
};

describe('ProductSearch', () => {
  conformsToList('ProductSearch', {
    params: { product: 'mrfix' },
    answers,
  });

  it('shows key figures, Core Web Vitals speed rows, and outside query text', async () => {
    await renderScreen('ProductSearch', { params: { product: 'mrfix' }, answers });
    expect(await page.findByRole('heading', { level: 1, name: /940 clicks/i })).toBeTruthy();
    expect(page.getByText('best drawing checker tool')).toBeTruthy();
    expect(page.getByText('Speed, as visitors felt it')).toBeTruthy();
    expect(page.getByText('Largest paint (LCP)')).toBeTruthy();
    expect(page.getByText('Over threshold')).toBeTruthy();
  });

  it('runs the audit immediately without confirm dialog (settled row 29)', async () => {
    const drawn = await renderScreen('ProductSearch', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'source.audit_start': ok({ audit_id: auditId, run_id: runId, engine: 'search' }),
      },
    });
    const runBtn = await page.findByRole('button', { name: /Run the audit/i });
    fireEvent.click(runBtn);
    await waitFor(() => {
      expect(drawn.api.callsOf('source.audit_start')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('source.audit_start')[0]?.input).toEqual({
      source_id: sourceId,
      engine: 'search',
    });
    expect(page.getByText('Audit started.')).toBeTruthy();
  });

  it('asks confirmation before sending source.pull_request_open with confirm', async () => {
    const drawn = await renderScreen('ProductSearch', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'source.pull_request_open': needsConfirm('Open PR on codonic/mrfix-site', 0),
      },
    });
    const openBtn = await page.findByTestId(`pr-open-${draftId}`);
    fireEvent.click(openBtn);
    await waitFor(() => {
      expect(page.getByTestId('confirm-yes')).toBeTruthy();
    });
    expect(drawn.api.callsOf('source.pull_request_open')[0]?.confirm).not.toBeTruthy();
  });

  it('handles loading state', async () => {
    await renderScreen('ProductSearch', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'metric.search_report': stuck },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles empty state', async () => {
    await renderScreen('ProductSearch', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'source.page_list': ok(sample('source.page_list', { items: [], next_cursor: null })),
      },
    });
    expect(await page.findByText('No site pages recorded for this product yet.')).toBeTruthy();
  });

  it('handles refused state', async () => {
    await renderScreen('ProductSearch', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'metric.search_report': refused('not_found', 'Search report not found.'),
      },
    });
    expect(await page.findByText('Search report not found.')).toBeTruthy();
  });

  it('handles broken state', async () => {
    await renderScreen('ProductSearch', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'metric.search_report': broken,
      },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles offline state', async () => {
    await renderScreen('ProductSearch', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'metric.search_report': away,
      },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('refetches on round.* event', async () => {
    const drawn = await renderScreen('ProductSearch', { params: { product: 'mrfix' }, answers });
    await page.findByRole('heading', { level: 1, name: /940 clicks/i });
    const before = drawn.api.callsOf('metric.search_report').length;
    drawn.event('round.closed', { kind: 'sample_rounds', id: runId });
    await waitFor(() => {
      expect(drawn.api.callsOf('metric.search_report').length).toBeGreaterThan(before);
    });
  });
});
