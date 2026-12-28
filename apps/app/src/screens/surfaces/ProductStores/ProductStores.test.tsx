import { approvalSchema } from '@superseo/api-contract/ops/main/approval';
import { draftSchema, draftVersionSchema } from '@superseo/api-contract/ops/main/draft';
import { metricValueSchema } from '@superseo/api-contract/ops/main/metric';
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
    await live.event('approval.approved', { kind: 'approvals', id: approvalId });
    await waitFor(() => expect(live.api.callsOf('approval.list').length).toBeGreaterThan(before));

    const beforeExp = live.api.callsOf('store.experiment_list').length;
    const beforeListing = live.api.callsOf('store.listing_get').length;
    await live.event('experiment.started', { kind: 'store_experiments', id: expId });
    await waitFor(() => expect(live.api.callsOf('store.experiment_list').length).toBeGreaterThan(beforeExp));
    await waitFor(() => expect(live.api.callsOf('store.listing_get').length).toBeGreaterThan(beforeListing));
    await live.settle();
  });

  it('maps window=3m to 12w, translates two-date windows, and matches exact store metrics including Rating', async () => {
    const drawn = await renderScreen('ProductStores', {
      address: '/p/pad/stores?window=3m',
      answers: {
        ...baseAnswers,
        'metric.query': ok(
          sample('metric.query', {
            items: [
              {
                ...record(metricValueSchema, {
                  metric: 'play.installs',
                  value: 120,
                  state: 'ok',
                }),
                series: null,
              },
              {
                ...record(metricValueSchema, {
                  metric: 'store.page_to_install',
                  value: 0.25,
                  state: 'ok',
                }),
                series: null,
              },
              {
                ...record(metricValueSchema, {
                  metric: 'store.rating',
                  value: null,
                  state: 'under_floor',
                }),
                series: null,
              },
            ],
            next_cursor: null,
          }),
        ),
      },
    });
    await waitFor(() => expect(drawn.api.callsOf('metric.query').length).toBeGreaterThanOrEqual(1));
    expect(drawn.api.callsOf('metric.query')[0]?.input).toMatchObject({ window: '12w' });
    expect(await page.findByText('120')).toBeTruthy();
    expect(page.getByText('25%')).toBeTruthy();
    expect(page.getByText('under 5')).toBeTruthy();
    cleanup();

    const range = await renderScreen('ProductStores', {
      address: '/p/pad/stores?window=2027-01-01..2027-01-14',
      answers: baseAnswers,
    });
    await waitFor(() => expect(range.api.callsOf('metric.query').length).toBeGreaterThanOrEqual(1));
    expect(range.api.callsOf('metric.query')[0]?.input).toMatchObject({ window: '2027-01-01_2027-01-14' });
  });

  it('renders google_play listing card once when filtered to store=google_play', async () => {
    await renderScreen('ProductStores', {
      address: '/p/pad/stores?store=google_play',
      answers: baseAnswers,
    });
    expect(await page.findAllByTestId('listing-google_play')).toHaveLength(1);
    expect(page.queryByTestId('listing-app_store')).toBeNull();
  });

  it('confirms DANGER acts through to confirm: true and supports stop experiment', async () => {
    const runningExp = record(storeExperimentSchema, {
      ...expRow,
      id: fixedId('exp', 'run1'),
      state: 'running',
      result: {
        verdict: 'worse',
        figures_until: '2027-01-10',
        current: null,
        variant: null,
        difference_percent: null,
        file_id: null,
        recorded: null,
      },
    });
    const drawn = await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      answers: {
        ...baseAnswers,
        'store.experiment_list': ok(
          sample('store.experiment_list', { items: [runningExp], next_cursor: null }),
        ),
        'store.experiment_get': ok(runningExp, {
          outside: [
            {
              from: 'Google Play Console',
              source: `store_experiment:${runningExp.id}`,
              read_at: at,
              text: 'Variant performed worse by 4%',
            },
          ],
        }),
        'store.experiment_stop': (_input: unknown, opts?: { confirm?: boolean }) =>
          opts?.confirm === true
            ? ok(
                sample('store.experiment_stop', {
                  experiment: record(storeExperimentSchema, { ...runningExp, state: 'stopped' }),
                }),
              )
            : needsConfirm('Stop Experiment B', 0),
        'approval.give': (_input: unknown, opts?: { confirm?: boolean }) =>
          opts?.confirm === true
            ? ok(
                sample('approval.give', {
                  approval: record(approvalSchema, { id: approvalId, state: 'approved' }),
                }),
              )
            : needsConfirm('Send reply to Google Play', 0),
      },
    });
    expect(await page.findByText('Worse')).toBeTruthy();
    expect(page.getByText('Variant performed worse by 4%')).toBeTruthy();

    fireEvent.click(page.getByTestId(`stop-exp-${runningExp.id}`));
    await waitFor(() => expect(drawn.api.callsOf('store.experiment_stop')).toHaveLength(1));
    expect(drawn.api.callsOf('store.experiment_stop')[0]?.confirm).toBe(false);
    fireEvent.click(await page.findByTestId('confirm-yes'));
    await waitFor(() => expect(drawn.api.callsOf('store.experiment_stop')).toHaveLength(2));
    expect(drawn.api.callsOf('store.experiment_stop')[1]?.confirm).toBe(true);
    await waitFor(() => expect(page.queryByTestId('confirm-yes')).toBeNull());

    fireEvent.click(page.getByTestId(`approve-reply-${reviewId}`));
    await waitFor(() => expect(drawn.api.callsOf('approval.give')).toHaveLength(1));
    fireEvent.click(await page.findByTestId('confirm-yes'));
    await waitFor(() => expect(drawn.api.callsOf('approval.give')).toHaveLength(2));
    expect(drawn.api.callsOf('approval.give')[1]?.confirm).toBe(true);
  });

  it('prefers active replyStanding, shows listing standing, wait reasons, store_reply outside, and term change/low_conf', async () => {
    const endedId = fixedId('standing', 'ended');
    const listingStandingId = fixedId('standing', 'list');
    if (reviewRow.reply.request === null) throw new Error('Expected review reply request');
    const richReview = record(storeReviewSchema, {
      ...reviewRow,
      kind: 'fault',
      hostile: true,
      reply_until: '2027-01-20T09:00:00.000Z',
      reply: {
        ...reviewRow.reply,
        request: {
          ...reviewRow.reply.request,
          waits_because: 'Stars below threshold',
          waits_check: 'check_promise',
        },
      },
    });
    await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      answers: {
        ...baseAnswers,
        'standing.list': ok(
          sample('standing.list', {
            items: [
              record(standingApprovalSchema, {
                ...standingRow,
                id: endedId,
                state: 'ended',
              }),
              standingRow,
              record(standingApprovalSchema, {
                ...standingRow,
                id: listingStandingId,
                kind: 'listing_change',
                state: 'active',
                scope: {
                  listing: { store: 'google_play', product_source_id: null },
                  fields: ['short_description'],
                },
              }),
            ],
            next_cursor: null,
            choices: null,
          }),
        ),
        'store.review_list': ok(sample('store.review_list', { items: [richReview], next_cursor: null }), {
          outside: [
            {
              from: 'Google Play',
              source: `store_review:${reviewId}`,
              read_at: at,
              text: 'App crashed twice.',
            },
            {
              from: 'Google Play',
              source: `store_reply:${reviewId}`,
              read_at: at,
              text: 'We are looking into it.',
            },
          ],
        }),
        'store.keyword_list': ok(
          sample('store.keyword_list', {
            items: [
              record(storeTermSchema, {
                id: termId,
                product_id: padId,
                store: 'app_store',
                text: 'ipad pen tablet',
                change: { state: 'better', places: 3, since: '2027-01-08' },
                days: [
                  {
                    on: '2027-01-11',
                    last_read_at: at,
                    readings: 8,
                    found: 8,
                    place: 14,
                    best: 12,
                    worst: 16,
                    depth: 40,
                    low_confidence: true,
                    approximate: true,
                  },
                ],
              }),
            ],
            next_cursor: null,
          }),
        ),
      },
    });
    expect(await page.findByTestId(`standing-${standingId}`)).toBeTruthy();
    expect(page.queryByTestId(`standing-${endedId}`)).toBeNull();
    expect(page.getByTestId(`standing-${listingStandingId}`)).toBeTruthy();
    expect(page.getByText('Hostile')).toBeTruthy();
    expect(page.getByText('We are looking into it.')).toBeTruthy();
    expect(page.getByText(/Stars below threshold/)).toBeTruthy();
    expect(page.getByText('low confidence')).toBeTruthy();
    expect(page.getByText('approximate')).toBeTruthy();
    expect(page.getByText(/Up 3 since/)).toBeTruthy();
  });

  it('paginates approval.list past page 1 and keeps Approve button visible', async () => {
    const otherApprovalId = fixedId('approval', 'other');
    await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      answers: {
        ...baseAnswers,
        'approval.list': (input: { cursor?: string }) =>
          input.cursor
            ? ok(
                sample('approval.list', {
                  items: [
                    record(approvalSchema, { id: approvalId, state: 'pending', fingerprint: 'page2fp' }),
                  ],
                  next_cursor: null,
                  summary: null,
                }),
              )
            : ok(
                sample('approval.list', {
                  items: [
                    record(approvalSchema, { id: otherApprovalId, state: 'pending', fingerprint: 'page1fp' }),
                  ],
                  next_cursor: 'cur-2',
                  summary: null,
                }),
              ),
      },
    });
    expect(await page.findByTestId(`approve-reply-${reviewId}`)).toBeTruthy();
  });

  it('allows clearing EditReplyDialog textarea, navigates after standing.propose, and gates Viewer role', async () => {
    const drawn = await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      person: 'member',
      answers: {
        ...baseAnswers,
        'draft.get': ok(
          sample('draft.get', {
            id: draftId,
            versions: [
              record(draftVersionSchema, {
                id: fixedId('version', 'v1'),
                version: 1,
                body: 'Original server reply.',
              }),
            ],
          }),
        ),
        'standing.propose': ok(
          sample('standing.propose', {
            standing_approval: record(standingApprovalSchema, {
              id: fixedId('standing', 'new1'),
              state: 'proposed',
            }),
            is_new: true,
            examples_missing: 0,
            examples_started: 0,
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId(`edit-reply-${reviewId}`));
    const box = (await page.findByTestId('reply-body')) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: '' } });
    expect(box.value).toBe('');
    expect(page.getByTestId('reply-save').getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(page.getByText('Close'));

    fireEvent.click(page.getByTestId('propose-store-standing'));
    fireEvent.change(await page.findByTestId('store-propose-reason'), {
      target: { value: 'Five star replies are safe and consistent.' },
    });
    fireEvent.click(page.getByTestId('store-propose-submit'));
    await waitFor(() => expect(drawn.address()).toBe(`/standing/${fixedId('standing', 'new1')}`));
    cleanup();

    await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      person: 'viewer',
      answers: baseAnswers,
    });
    expect(await page.findByTestId('add-term')).toBeTruthy();
    expect(page.getByTestId('add-term').getAttribute('aria-disabled')).toBe('true');
    expect(page.getAllByText('Needs a member').length).toBeGreaterThan(0);
    void draftSchema;
  });

  it('shows Record result on ended experiments without result, partitions answered reviews, and fetches extra store listings', async () => {
    const endedNoResult = record(storeExperimentSchema, {
      ...expRow,
      id: fixedId('exp', 'ended1'),
      state: 'ended',
      result: null,
    });
    const answeredReview = record(storeReviewSchema, {
      ...reviewRow,
      id: fixedId('review', 'ans1'),
      store: 'firefox_addons',
      reply: {
        ...reviewRow.reply,
        state: 'answered',
        request: null,
      },
    });
    const drawn = await renderScreen('ProductStores', {
      address: '/p/pad/stores',
      answers: {
        ...baseAnswers,
        'store.experiment_list': ok(
          sample('store.experiment_list', { items: [endedNoResult], next_cursor: null }),
        ),
        'store.review_list': ok(
          sample('store.review_list', { items: [reviewRow, answeredReview], next_cursor: null }),
        ),
      },
    });
    expect(await page.findByTestId(`record-exp-${endedNoResult.id}`)).toBeTruthy();
    expect(page.getByTestId('reviews-waiting')).toBeTruthy();
    expect(page.getByTestId('reviews-answered')).toBeTruthy();
    expect(
      drawn.api
        .callsOf('store.listing_get')
        .some((c) => (c.input as { store?: string }).store === 'firefox_addons'),
    ).toBe(true);
  });
});
