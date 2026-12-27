import { accountSchema } from '@superseo/api-contract/ops/main/account';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { opportunityRowSchema, venueRowSchema } from '@superseo/api-contract/ops/main/venue';
import { type Answers, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { cleanup, fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const hopseshId = fixedId('product', 'hopsesh');
const venueId = fixedId('venue', 'hn');
const accountId = fixedId('account', 'hn');
const oppId = fixedId('opportunity', 'hn1');

const hopseshRow = record(productRowSchema, {
  id: hopseshId,
  key: 'hopsesh',
  name: 'hopsesh',
  type: 'open_source',
  state: 'planned',
  paused: false,
  one_line: 'Move agent sessions across machines.',
  created_at: '2026-10-01T09:00:00.000Z',
});

const venueRow = record(venueRowSchema, {
  id: venueId,
  name: 'Hacker News',
  network: 'hacker_news',
  community: null,
  post_route: 'by_hand',
  reply_route: 'by_hand',
  text_tier: 'brief_only',
  posts_as_you: false,
  verification: {
    state: 'verified',
    last_verified_at: '2027-01-10T09:00:00.000Z',
    every_days: 30,
    next_at: '2027-02-09T09:00:00.000Z',
    due_at: null,
    provisional_since: null,
  },
  ties: [
    {
      id: fixedId('tie', 'hn'),
      product_id: hopseshId,
      venue: { id: venueId, name: 'Hacker News', network: 'hacker_news', community: null },
      fit: 0.88,
      fit_reason: 'Developer audience',
      state: 'active',
      state_reason: null,
      account: { id: accountId, handle: 'danareyes', label: 'Dana' },
      posts_this_week: 0,
      last_activity_at: null,
      next_listen_at: null,
      set_by: null,
      updated_at: '2027-01-10T09:00:00.000Z',
    },
  ],
});

const accountRow = record(accountSchema, {
  id: accountId,
  venue_id: venueId,
  place: { id: venueId, name: 'Hacker News', network: 'hacker_news', community: null },
  handle: 'danareyes',
  standing: 'good',
  promotional_share: 0.05,
  promotional_limit: { percent: 10, is_under: false, days: 30, is_over: false },
  pacing: {
    day: { used: 0, most: 1, left: 1 },
    week: { used: 0, most: 1, left: 1 },
    gap_minutes: 60,
    last_post_at: null,
    is_halved: false,
    next_free_at: null,
    held_by: [],
  },
});

const baseAnswers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [hopseshRow], next_cursor: null })),
  'product.diagram_get': ok(
    sample('product.diagram_get', {
      product_id: hopseshId,
      diagram: 'communities',
      nodes: [
        {
          id: venueId,
          title: 'Hacker News',
          detail: 'Show HN',
          kind: 'outside',
          column: null,
          route: 'by_hand',
          text_tier: 'brief_only',
          state: null,
          holds: null,
          too_small: false,
          not_connected: false,
          record: null,
          keyword: null,
          community: { fit: 0.88, openness: 0.65, taking: 'part' },
        },
      ],
    }),
  ),
  'venue.list': ok(sample('venue.list', { items: [venueRow], next_cursor: null, requests: [] })),
  'account.list': ok(sample('account.list', { items: [accountRow], next_cursor: null })),
  'placement.list': ok(sample('placement.list', { items: [], next_cursor: null, summary: null })),
  'standing.list': ok(sample('standing.list', { items: [], next_cursor: null, choices: null })),
  'venue.opportunity_list': ok(
    sample('venue.opportunity_list', {
      items: [
        record(opportunityRowSchema, {
          id: oppId,
          product: { id: hopseshId, name: 'hopsesh' },
          venue: { id: venueId, name: 'Hacker News', network: 'hacker_news', community: null },
          fit: 88,
          route: 'by_hand',
          text_tier: 'brief_only',
        }),
      ],
      next_cursor: null,
      has_source: true,
    }),
  ),
  'account.standing_check': ok(sample('account.standing_check', { account_id: accountId })),
};

describe('ProductCommunities', () => {
  conformsToList('ProductCommunities', {
    params: { product: 'hopsesh' },
    answers: baseAnswers,
  });

  it('renders community map, account promo share, active venue row, and triggers standing check', async () => {
    const drawn = await renderScreen('ProductCommunities', {
      address: '/p/hopsesh/communities',
      answers: baseAnswers,
    });
    expect(await page.findByTestId('map')).toBeTruthy();
    expect(page.getByTestId(`venue-${venueId}`)).toBeTruthy();
    expect(page.getByTestId(`account-${accountId}`)).toBeTruthy();
    expect(page.getByText(/5% of 10%/)).toBeTruthy();

    fireEvent.click(page.getByTestId(`check-standing-${accountId}`));
    await waitFor(() => expect(drawn.api.callsOf('account.standing_check')).toHaveLength(1));
    expect(drawn.api.callsOf('account.standing_check')[0]?.input).toEqual({ account_id: accountId });
  });

  it('renders loading, empty, refused, fault states, and refetches on venue event', async () => {
    await renderScreen('ProductCommunities', {
      address: '/p/hopsesh/communities',
      answers: { ...baseAnswers, 'venue.list': stuck },
    });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    await renderScreen('ProductCommunities', {
      address: '/p/hopsesh/communities',
      answers: {
        ...baseAnswers,
        'venue.list': ok(sample('venue.list', { items: [], next_cursor: null, requests: [] })),
      },
    });
    expect(
      await page.findByText('No active or watching communities yet. Map a place or ask for one to be added.'),
    ).toBeTruthy();
    cleanup();

    await renderScreen('ProductCommunities', {
      address: '/p/hopsesh/communities',
      answers: { ...baseAnswers, 'venue.list': refused('not_found', 'Not found') },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    await renderScreen('ProductCommunities', {
      address: '/p/hopsesh/communities',
      answers: { ...baseAnswers, 'venue.list': broken },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

    const live = await renderScreen('ProductCommunities', {
      address: '/p/hopsesh/communities',
      answers: baseAnswers,
    });
    const before = live.api.callsOf('venue.list').length;
    live.event('venue.verified', { kind: 'venues', id: venueId });
    await waitFor(() => expect(live.api.callsOf('venue.list').length).toBeGreaterThan(before));
    void oppId;
  });
});
