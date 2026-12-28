import { factSchema } from '@superseo/api-contract/ops/main/fact';
import { lessonSchema } from '@superseo/api-contract/ops/main/lesson';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { opportunityRowSchema, opportunitySchema } from '@superseo/api-contract/ops/main/venue';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const padId = fixedId('product', 'pad');
const oppId = fixedId('opportunity', 'ipad');
const venueId = fixedId('venue', 'reddit');
const accountId = fixedId('account', 'reddit');
const runId = fixedId('run', 'listener');
const factId = fixedId('fact', 'free');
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

const oppRow = record(opportunityRowSchema, {
  id: oppId,
  product: { id: padId, name: 'Pad' },
  venue: { id: venueId, name: 'r/digitalart', network: 'reddit', community: 'r/digitalart' },
  url: 'https://reddit.com/r/digitalart/comments/abc',
  origin: 'found',
  kind: 'comparison',
  state: 'new',
  fit: 91,
  scored_at: at,
  reason: 'Asks for an Android drawing tablet alternative.',
  risks: [{ risk: 'Near duplicate of last week', is_blocking: false }],
  missing_fact: 'Does wireless pressure work on Linux?',
  freshness: 'fresh',
  stale_at: '2027-01-12T15:00:00.000Z',
  posted_at: '2027-01-12T08:13:00.000Z',
  seen_at: at,
  language: 'en',
  route: 'by_hand',
  text_tier: 'assisted_draft',
  account: { id: accountId, handle: 'u/dana-reyes', label: 'Dana' },
  posts_as_you: false,
  paid_reads_spent: false,
  task_id: null,
  dismissal: null,
});

const oppFull = record(opportunitySchema, {
  ...oppRow,
  reasons: [{ reason: 'Direct comparison question', evidence: null }],
  author: 'artist123',
  account_standing: { standing: 'good', reason: null, is_paused: false },
  cannot_queue: null,
  found_by: {
    run_id: runId,
    query: { id: fixedId('query', 'q1'), query: 'drawing tablet' },
    added_by: null,
    placement_id: null,
  },
});

const baseAnswers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [padRow], next_cursor: null })),
  'venue.opportunity_list': ok(
    sample('venue.opportunity_list', { items: [oppRow], next_cursor: null, has_source: true }),
    {
      outside: [
        {
          from: 'r/digitalart',
          source: `opportunity:${oppId}`,
          read_at: at,
          text: 'Inkbridge or TabDraw for Android?',
        },
      ],
    },
  ),
  'venue.opportunity_get': ok(oppFull, {
    outside: [
      {
        from: 'r/digitalart',
        source: `opportunity:${oppId}`,
        read_at: at,
        text: 'Looking for a free drawing tablet app with pressure.',
      },
    ],
  }),
  'venue.get': ok(
    sample('venue.get', { id: venueId, name: 'r/digitalart', network: 'reddit', community: 'r/digitalart' }),
  ),
  'account.get': ok(
    sample('account.get', {
      id: accountId,
      venue_id: venueId,
      place: { id: venueId, name: 'r/digitalart', network: 'reddit', community: 'r/digitalart' },
      handle: 'u/dana-reyes',
      standing: 'good',
      promotional_share: 0.18,
      promotional_limit: { percent: 25, is_under: false, days: 30, is_over: false },
      pacing: {
        day: { used: 0, most: 1, left: 1 },
        week: { used: 1, most: 2, left: 1 },
        gap_minutes: 60,
        last_post_at: null,
        is_halved: false,
        young_until: null,
        next_free_at: null,
        held_by: [],
      },
      has_mailbox: true,
      has_code_sender: true,
    }),
  ),
  'fact.list': ok(
    sample('fact.list', {
      items: [{ ...record(factSchema, { id: factId, statement: 'Pad is free.' }), standing_approvals: [] }],
      next_cursor: null,
      stopped_28_days: 0,
    }),
  ),
  'run.get': ok(sample('run.get', { id: runId, cost_micros: 10_000 })),
  'lesson.list': ok(
    sample('lesson.list', {
      items: [
        record(lessonSchema, {
          id: fixedId('lesson', 'l1'),
          statement: 'Skip student questions.',
          state: 'applied',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'venue.listen_get': ok(sample('venue.listen_get', { product_id: padId })),
  'venue.opportunity_queue': ok(
    sample('venue.opportunity_queue', { opportunity: { ...oppRow, state: 'queued' } }),
  ),
  'venue.opportunity_dismiss': ok(
    sample('venue.opportunity_dismiss', {
      opportunity: { ...oppRow, state: 'dismissed' },
      task_cancelled: null,
      dismissed_for_this: 1,
    }),
  ),
};

describe('Opportunities', () => {
  conformsToList('Opportunities', {
    params: { opportunity: oppId },
    answers: baseAnswers,
  });

  it('shows fit 0-100 apart from freshness and risks, missing_fact, and exact 6 dismissal reasons', async () => {
    await renderScreen('Opportunities', {
      address: `/opportunities/${oppId}`,
      answers: baseAnswers,
    });
    expect(await page.findByText('91 of 100')).toBeTruthy();
    expect(page.getByText('Does wireless pressure work on Linux?')).toBeTruthy();
    expect(page.getByText('Not a fit')).toBeTruthy();
    expect(page.getByText('Wrong audience')).toBeTruthy();
    expect(page.getByText('The place would not welcome it')).toBeTruthy();
    expect(page.getByText('Too late')).toBeTruthy();
    expect(page.getByText('Already answered')).toBeTruthy();
    expect(page.getByText('Not now')).toBeTruthy();
  });

  it('shows no-source banner linking to Connections when has_source is false', async () => {
    await renderScreen('Opportunities', {
      address: '/opportunities',
      answers: {
        ...baseAnswers,
        'venue.opportunity_list': ok(
          sample('venue.opportunity_list', { items: [], next_cursor: null, has_source: false }),
        ),
      },
    });
    expect(await page.findByTestId('no-source-note')).toBeTruthy();
    expect(page.getByTestId('no-source-connect')).toBeTruthy();
  });

  it('queues and dismisses with exact operation inputs', async () => {
    const drawn = await renderScreen('Opportunities', {
      address: `/opportunities/${oppId}`,
      answers: baseAnswers,
    });
    fireEvent.click(await page.findByTestId('queue-btn'));
    await waitFor(() => expect(drawn.api.callsOf('venue.opportunity_queue')).toHaveLength(1));
    expect(drawn.api.callsOf('venue.opportunity_queue')[0]?.input).toEqual({ opportunity_id: oppId });

    fireEvent.click(page.getByTestId('dismiss-reason-wrong_audience'));
    fireEvent.click(page.getByTestId('dismiss-btn'));
    await waitFor(() => expect(drawn.api.callsOf('venue.opportunity_dismiss')).toHaveLength(1));
    expect(drawn.api.callsOf('venue.opportunity_dismiss')[0]?.input).toEqual({
      opportunity_id: oppId,
      reason: 'wrong_audience',
    });
  });

  it('renders loading state', async () => {
    await renderScreen('Opportunities', {
      address: '/opportunities',
      answers: { ...baseAnswers, 'venue.opportunity_list': stuck },
    });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('renders empty state', async () => {
    await renderScreen('Opportunities', {
      address: '/opportunities',
      answers: {
        ...baseAnswers,
        'venue.opportunity_list': ok(
          sample('venue.opportunity_list', { items: [], next_cursor: null, has_source: true }),
        ),
      },
    });
    expect(
      await page.findByText('No conversations match yet. Connect a listening source or add one by hand.'),
    ).toBeTruthy();
  });

  it('renders refused state', async () => {
    await renderScreen('Opportunities', {
      address: '/opportunities',
      answers: { ...baseAnswers, 'venue.opportunity_list': refused('not_found', 'Not found') },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('renders fault state', async () => {
    await renderScreen('Opportunities', {
      address: '/opportunities',
      answers: { ...baseAnswers, 'venue.opportunity_list': broken },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('renders offline state with visible connection message', async () => {
    const offline = await renderScreen('Opportunities', {
      address: `/opportunities/${oppId}`,
      answers: { ...baseAnswers, 'venue.opportunity_list': away },
    });
    expect(offline.api.callsOf('venue.opportunity_list').length).toBeGreaterThanOrEqual(1);
    expect(await page.findByText(/No connection|Could not reach|offline/i)).toBeTruthy();
  });

  it('refetches on opportunity event', async () => {
    const live = await renderScreen('Opportunities', {
      address: '/opportunities',
      answers: baseAnswers,
    });
    const before = live.api.callsOf('venue.opportunity_list').length;
    await live.event('opportunity.found', { kind: 'opportunities', id: oppId });
    await waitFor(() => expect(live.api.callsOf('venue.opportunity_list').length).toBeGreaterThan(before));
    await live.settle();
  });

  it('uses single more-rows button on hasMore, shows accurate footer count, and avoids spoofing URL as post text', async () => {
    const opp2Id = fixedId('opportunity', 'opp2');
    await renderScreen('Opportunities', {
      address: `/opportunities/${oppId}`,
      answers: {
        ...baseAnswers,
        'venue.opportunity_list': ok(
          sample('venue.opportunity_list', {
            items: [oppRow],
            next_cursor: 'cur-2',
            has_source: true,
          }),
        ),
        'venue.opportunity_get': ok(
          record(opportunitySchema, {
            ...oppFull,
            reasons: [
              {
                reason: 'Direct comparison question',
                evidence: { from: 'r/digitalart', source: 'quote:1', read_at: at },
              },
            ],
          }),
          {
            outside: [
              {
                from: 'r/digitalart',
                source: 'quote:1',
                read_at: at,
                text: 'Quoted proof next to reason.',
              },
            ],
          },
        ),
      },
    });
    expect(await page.findByText('Showing 1 (more available)')).toBeTruthy();
    expect(page.queryByTestId('show-more')).toBeNull();
    expect(page.getByTestId('more-rows')).toBeTruthy();
    expect(
      page.getByText('No thread text stored. Open the thread link to read the original post.'),
    ).toBeTruthy();
    expect(page.getByText('Quoted proof next to reason.')).toBeTruthy();
    // Ensure raw enum strings are localized
    expect(page.getByText('Applied')).toBeTruthy();
    expect(page.getByText('Standing: Good')).toBeTruthy();
    void opp2Id;
  });

  it('renders outside text in ListeningTermsDialog for failing query and live search', async () => {
    const qId = fixedId('query', 'qfail');
    await renderScreen('Opportunities', {
      address: `/opportunities/${oppId}`,
      answers: {
        ...baseAnswers,
        'venue.listen_get': ok(
          sample('venue.listen_get', {
            product_id: padId,
            queries: [
              {
                id: qId,
                query: 'tablet app',
                language: 'en',
                state: 'active',
                health: 'failing',
                next_poll_at: null,
                last_polled_at: at,
                last_ok_at: null,
                reads_this_month: 1,
                cost_this_month_micros: 0,
                set_by: null,
                updated_at: at,
              },
            ],
          }),
          {
            outside: [
              {
                from: 'Reddit',
                source: `listening_query:${qId}`,
                read_at: at,
                text: 'Rate limited by upstream',
              },
            ],
          },
        ),
        'venue.search': ok(
          sample('venue.search', {
            results: [
              {
                position: 1,
                url: 'https://reddit.com/r/digitalart/comments/xyz',
                kind: 'post',
                posted_at: at,
                replies: 3,
                score: 5,
              },
            ],
            has_more: false,
          }),
          {
            outside: [
              {
                from: 'Reddit',
                source: 'search:0',
                read_at: at,
                text: 'Best drawing app for Android?',
              },
            ],
          },
        ),
      },
    });
    fireEvent.click(await page.findByTestId('open-listening'));
    expect(await page.findByText('Rate limited by upstream')).toBeTruthy();

    fireEvent.change(page.getByTestId('terms-search-input'), { target: { value: 'drawing app' } });
    fireEvent.click(page.getByTestId('terms-search-btn'));
    expect(await page.findByText('Best drawing app for Android?')).toBeTruthy();
    expect(page.getByText('Post')).toBeTruthy();
  });

  it('gates Viewer role on add and listening buttons', async () => {
    await renderScreen('Opportunities', {
      address: '/opportunities',
      person: 'viewer',
      answers: baseAnswers,
    });
    expect((await page.findByTestId('open-add')).getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('open-listening').getAttribute('aria-disabled')).toBe('true');
    expect(page.getAllByText('Needs a member').length).toBeGreaterThan(0);
  });
});
