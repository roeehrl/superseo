import { accountSchema } from '@superseo/api-contract/ops/main/account';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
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
    young_until: null,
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
    await live.event('venue.verified', { kind: 'venues', id: venueId });
    await waitFor(() => expect(live.api.callsOf('venue.list').length).toBeGreaterThan(before));
    await live.settle();
  });

  it('surfaces paused standing approval distinctly, shows truncated KPIs, and preserves product filter on opportunity link', async () => {
    const pausedStandingId = fixedId('standing', 'paused1');
    await renderScreen('ProductCommunities', {
      address: '/p/hopsesh/communities',
      answers: {
        ...baseAnswers,
        'standing.list': ok(
          sample('standing.list', {
            items: [
              record(standingApprovalSchema, {
                id: pausedStandingId,
                venue_id: venueId,
                product_id: hopseshId,
                state: 'paused',
                paused: {
                  at: '2027-01-11T09:00:00.000Z',
                  by: null,
                  reason: null,
                  trip: 'account_warning',
                  says: 'Account warned',
                  record: null,
                  resume_refused_while: null,
                  rule_read_at: null,
                },
                ends_at: '2027-02-01T09:00:00.000Z',
              }),
            ],
            next_cursor: null,
            choices: null,
          }),
        ),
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
            next_cursor: 'cur-2',
            has_source: true,
          }),
        ),
      },
    });
    expect(await page.findByText('Paused (account warning)')).toBeTruthy();
    expect(page.queryByText(/By itself · ends/)).toBeNull();
    expect(page.getByText('1+')).toBeTruthy();
    expect(page.getByText('showing 1')).toBeTruthy();
    const oppLink =
      page.getByTestId(`opportunity-${oppId}`).querySelector('a') ?? page.getByTestId(`opportunity-${oppId}`);
    expect(oppLink.getAttribute('href') ?? '').toContain('product=hopsesh');
  });

  it('gates Member and Viewer roles properly on override and write buttons', async () => {
    await renderScreen('ProductCommunities', {
      address: '/p/hopsesh/communities',
      person: 'member',
      answers: baseAnswers,
    });
    expect((await page.findByTestId(`override-${venueId}`)).getAttribute('aria-disabled')).toBe('true');
    expect(page.getAllByText('Needs an admin').length).toBeGreaterThan(0);
    expect(page.getByTestId(`manage-${venueId}`).getAttribute('aria-disabled')).not.toBe('true');
    cleanup();

    await renderScreen('ProductCommunities', {
      address: '/p/hopsesh/communities',
      person: 'viewer',
      answers: baseAnswers,
    });
    expect((await page.findByTestId(`manage-${venueId}`)).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId(`override-${venueId}`).getAttribute('aria-disabled')).toBe('true');
    expect(page.getAllByText('Needs a member').length).toBeGreaterThan(0);
    expect(page.getAllByText('Needs an admin').length).toBeGreaterThan(0);
  });

  it('validates TieDialog closing reason, OverrideDialog unchanged/invalid pacing, and navigates after standing.propose', async () => {
    const newStandingId = fixedId('standing', 'comm1');
    const drawn = await renderScreen('ProductCommunities', {
      address: '/p/hopsesh/communities',
      person: 'admin',
      answers: {
        ...baseAnswers,
        'standing.propose': ok(
          sample('standing.propose', {
            standing_approval: record(standingApprovalSchema, { id: newStandingId, state: 'proposed' }),
            is_new: true,
            examples_missing: 0,
            examples_started: 0,
          }),
        ),
      },
    });
    // OverrideDialog: Save disabled when unchanged
    fireEvent.click(await page.findByTestId(`override-${venueId}`));
    expect((await page.findByTestId('override-save')).getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(page.getByTestId('override-per-day'), { target: { value: '0' } });
    expect(page.getByTestId('override-save').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByText('Enter a whole number of at least 1.')).toBeTruthy();
    fireEvent.click(page.getByTestId('override-cancel'));

    // TieDialog: closing requires state_reason >= 3 chars
    fireEvent.click(page.getByTestId(`manage-${venueId}`));
    const reasonBox = await page.findByTestId('tie-reason');
    // Select closed
    const stateSelect = page.getByTestId('tie-state').querySelector('select');
    if (stateSelect === null) throw new Error('Expected tie-state select');
    await drawn.user.selectOptions(stateSelect, 'closed');
    await waitFor(() => expect(page.getByTestId('tie-save').getAttribute('aria-disabled')).toBe('true'));
    fireEvent.change(reasonBox, { target: { value: 'Rules forbid makers' } });
    await waitFor(() => expect(page.getByTestId('tie-save').getAttribute('aria-disabled')).not.toBe('true'));
    fireEvent.click(page.getByTestId('tie-cancel'));

    // ProposeStandingDialog navigates to StandingApprovalDetail
    fireEvent.click(page.getByTestId(`propose-${venueId}`));
    fireEvent.change(await page.findByTestId('propose-reason'), {
      target: { value: 'Well known community with clear guidelines.' },
    });
    fireEvent.click(page.getByTestId('propose-send'));
    await waitFor(() => expect(drawn.address()).toBe(`/standing/${newStandingId}`));
  });
});
