import { approvalSchema } from '@superseo/api-contract/ops/main/approval';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import {
  storeExperimentSchema,
  storeListingSchema,
  storeReviewSchema,
  storeTermSchema,
} from '@superseo/api-contract/ops/main/store';
import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { cleanup, fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const padId = fixedId('product', 'pad');
const termId = fixedId('term', 'ipad');
const expId = fixedId('exp', 'shots');
const reviewId = fixedId('review', 'r1');
const approvalId = fixedId('approval', 'r1');
const standingId = fixedId('standing', 'play');
const draftId = fixedId('draft', 'r1');
const at = '2027-01-12T09:00:00.000Z';

const padRow = record(productRowSchema, {
  id: padId,
  key: 'pad',
  name: 'Pad',
  type: 'store_app',
  state: 'planned',
  paused: false,
  one_line: 'Pen tablet for PC.',
  created_at: '2026-10-01T09:00:00.000Z',
});

const appleListing = record(storeListingSchema, {
  product_id: padId,
  fields: [
    {
      field: 'subtitle',
      label: 'Subtitle',
      value: { text: 'Drawing tablet', media: null },
      characters: 14,
      count: null,
      characters_least: null,
      characters_most: 30,
      count_most: null,
      rules: [],
    },
  ],
});

const playListing = record(storeListingSchema, {
  product_id: padId,
  fields: [
    {
      field: 'short_description',
      label: 'Short description',
      value: { text: 'Use tablet as pen display', media: null },
      characters: 25,
      count: null,
      characters_least: null,
      characters_most: 80,
      count_most: null,
      rules: [],
    },
  ],
});

const reviewRow = record(storeReviewSchema, {
  id: reviewId,
  product_id: padId,
  store: 'google_play',
  stars: 2,
  written_at: at,
  reply: {
    state: 'waiting_approval',
    task: null,
    draft: {
      id: draftId,
      version_id: null,
      state: 'ready',
      text: 'Thank you for writing to us.',
      characters: 28,
      characters_most: 350,
      check_state: 'passed',
      checks_passed: 8,
      checks: 8,
    },
    request: {
      id: approvalId,
      state: 'pending',
      waits_because: null,
      waits_check: null,
      second_reader: null,
      standing_approval_id: null,
      expires_at: '2027-01-19T09:00:00.000Z',
    },
    placement: null,
    shown_at: null,
  },
});

const standingRow = record(standingApprovalSchema, {
  id: standingId,
  state: 'active',
  kind: 'review_reply',
  product_id: padId,
  product: { id: padId, name: 'Pad' },
  scope: { listing: { store: 'google_play', product_source_id: null }, star_range: { from: 4, to: 5 } },
  caps: { per_day: 5, per_week: null },
  ends_at: '2027-02-01T09:00:00.000Z',
});

const expRow = record(storeExperimentSchema, {
  id: expId,
  product_id: padId,
  store: 'google_play',
  element: 'screenshots',
  route: 'browser',
  state: 'planned',
  variant: {
    name: 'Experiment B',
    note: null,
    text: null,
    characters: null,
    characters_most: null,
    app_icon_name: null,
    assets: [],
    draft: null,
  },
});

const baseAnswers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [padRow], next_cursor: null })),
  'metric.query': ok(sample('metric.query', { items: [], next_cursor: null })),
  'store.listing_get': (input: { store?: string }) =>
    ok(input.store === 'google_play' ? playListing : appleListing),
  'standing.list': ok(sample('standing.list', { items: [standingRow], next_cursor: null, choices: null })),
  'standing.release_list': ok(sample('standing.release_list', { items: [], next_cursor: null })),
  'store.keyword_list': ok(
    sample('store.keyword_list', {
      items: [
        record(storeTermSchema, {
          id: termId,
          product_id: padId,
          store: 'app_store',
          text: 'ipad pen tablet',
          days: [
            {
              on: '2027-01-11',
              last_read_at: at,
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
        }),
      ],
      next_cursor: null,
    }),
  ),
  'store.experiment_list': ok(sample('store.experiment_list', { items: [expRow], next_cursor: null })),
  'store.experiment_get': ok(expRow),
  'approval.list': ok(
    sample('approval.list', {
      items: [record(approvalSchema, { id: approvalId, state: 'pending', fingerprint: 'abcdef1234567890' })],
      next_cursor: null,
      summary: null,
    }),
  ),
  'store.review_list': ok(sample('store.review_list', { items: [reviewRow], next_cursor: null }), {
    outside: [
      {
        from: 'Google Play',
        source: `store_review:${reviewId}`,
        read_at: at,
        text: 'Pressure dropped over wifi.',
      },
    ],
  }),
  'metric.source_list': ok(sample('metric.source_list', { items: [], next_cursor: null })),
  'approval.give': needsConfirm('Send reply to Google Play', 0),
  'store.experiment_start': needsConfirm('Start Experiment B on Google Play', 0),
};

describe('ProductStores', () => {
  conformsToList('ProductStores', {
    params: { product: 'pad' },
    answers: baseAnswers,
  });

  it('shows review_reply standing context, listings, terms, experiments, and confirms DANGER acts before send', async () => {
    const drawn = await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      answers: baseAnswers,
    });
    expect(await page.findByTestId('listing-app_store')).toBeTruthy();
    expect(page.getByTestId('listing-google_play')).toBeTruthy();
    expect(page.getByTestId(`standing-${standingId}`)).toBeTruthy();
    expect(page.getByText('Stars 4 to 5')).toBeTruthy();
    expect(page.getByTestId(`term-${termId}`)).toBeTruthy();
    expect(page.getByTestId(`experiment-${expId}`)).toBeTruthy();
    expect(page.getByTestId(`review-${reviewId}`)).toBeTruthy();

    fireEvent.click(page.getByTestId(`start-exp-${expId}`));
    await waitFor(() => expect(drawn.api.callsOf('store.experiment_start')).toHaveLength(1));
    expect(drawn.api.callsOf('store.experiment_start')[0]?.confirm).toBe(false);

    fireEvent.click(page.getByTestId(`approve-reply-${reviewId}`));
    await waitFor(() => expect(drawn.api.callsOf('approval.give')).toHaveLength(1));
    expect(drawn.api.callsOf('approval.give')[0]?.confirm).toBe(false);
    expect(drawn.api.callsOf('approval.give')[0]?.input).toEqual({
      approval_id: approvalId,
      fingerprint: 'abcdef1234567890',
    });
  });

  it('renders loading, empty, refused, fault states, and refetches on approval event', async () => {
    await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      answers: { ...baseAnswers, 'store.review_list': stuck },
    });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      answers: {
        ...baseAnswers,
        'store.review_list': ok(sample('store.review_list', { items: [], next_cursor: null })),
      },
    });
    expect(await page.findByText('No store reviews found in this window.')).toBeTruthy();
    cleanup();

    await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      answers: { ...baseAnswers, 'store.review_list': refused('not_found', 'Not found') },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      answers: { ...baseAnswers, 'store.review_list': broken },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    const live = await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      answers: baseAnswers,
    });
    const before = live.api.callsOf('approval.list').length;
    live.event('approval.approved', { kind: 'approvals', id: approvalId });
    await waitFor(() => expect(live.api.callsOf('approval.list').length).toBeGreaterThan(before));
  });
});
