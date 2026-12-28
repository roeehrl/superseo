import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const hnId = fixedId('venue', 'hn');
const bskyId = fixedId('venue', 'bluesky');
const changeId = fixedId('venue_change', 'hn_tight');
const reqId = fixedId('venue_request', 'one');
const accId = fixedId('account', 'dana_hn');
const now = '2027-01-12T09:00:00.000Z';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };

type VenueRow = DataOf<'main', 'venue.list'>['items'][number];
type VenueFull = DataOf<'main', 'venue.get'>;

const hnRef = { id: hnId, name: 'Hacker News', network: 'hacker_news', community: null };
const bskyRef = { id: bskyId, name: 'Bluesky', network: 'bluesky', community: null };

const basePacing = {
  account_per_day: 1,
  account_per_week: 2,
  minutes_after_last_post: 60,
  community: { posts: 1, days: 30, links: null },
  promotional_share: { percent: 20, is_under: false, days: 30 },
  brand_share_percent: 10,
  listing_change: null,
  open_pull_requests_most: null,
  messages_most: null,
  days_between_messages: null,
  is_stated: true,
};

const hnRow: VenueRow = {
  ...hnRef,
  url: 'https://news.ycombinator.com',
  is_network: true,
  listen_route: 'api',
  post_route: 'by_hand',
  reply_route: 'by_hand',
  text_tier: 'brief_only',
  rulebook: {
    listen_route: 'api',
    post_route: 'by_hand',
    reply_route: 'by_hand',
    text_tier: 'brief_only',
  },
  self_promotion: 'limited',
  rules: [
    {
      text: 'No automated or generated posting.',
      source_url: 'https://news.ycombinator.com/newsguidelines.html',
    },
  ],
  pacing: basePacing,
  account_gates: { age_days: 30, karma: 50 },
  verification: {
    state: 'verified',
    last_verified_at: '2027-01-05T09:00:00.000Z',
    every_days: 30,
    next_at: '2027-02-04T09:00:00.000Z',
    due_at: null,
    provisional_since: null,
  },
  override: {
    text_tier: 'brief_only',
    pacing: null,
    tightened: { by: dana, at: '2027-01-02T09:00:00.000Z' },
    paused: null,
    routes: null,
    routes_set: null,
    review_asked_at: null,
  },
  is_paused: false,
  pause_of: null,
  posts_as_you: true,
  posts_as: [
    {
      account: { id: accId, handle: 'danareyes', label: 'Dana HN' },
      is_of_network: false,
      set_by: dana,
      set_at: '2027-01-10T09:00:00.000Z',
    },
  ],
  changes: [
    {
      id: changeId,
      at: '2027-01-08T09:00:00.000Z',
      what: 'tightened',
      in_review: true,
      fields: [{ field: 'pacing', before: '2/week', after: '1/week' }],
    },
  ],
  waiting_for_reading: [fixedId('standing', 'hn')],
  ties: [],
};

const bskyRow: VenueRow = {
  ...bskyRef,
  url: 'https://bsky.app',
  is_network: true,
  listen_route: 'api',
  post_route: 'api',
  reply_route: 'api',
  text_tier: 'draft_ok',
  rulebook: {
    listen_route: 'api',
    post_route: 'api',
    reply_route: 'api',
    text_tier: 'draft_ok',
  },
  self_promotion: 'welcome',
  rules: [],
  pacing: basePacing,
  account_gates: {},
  verification: {
    state: 'verified',
    last_verified_at: '2027-01-01T09:00:00.000Z',
    every_days: 90,
    next_at: '2027-04-01T09:00:00.000Z',
    due_at: null,
    provisional_since: null,
  },
  override: null,
  is_paused: false,
  pause_of: null,
  posts_as_you: null,
  posts_as: [],
  changes: [],
  waiting_for_reading: [],
  ties: [],
};

const hnFull: VenueFull = {
  ...hnRow,
  tier_reason: 'HN moderators remove generated prose.',
  rules_source: 'own_page',
  works_there: 'Maker notes with concrete details.',
  gets_removed: 'Promotional pitches and vote asks.',
  disclosure_maker: { required: true, how: 'State you built it' },
  disclosure_ai: null,
  fields: {},
  browser_rule: {
    hosts: ['news.ycombinator.com'],
    search_fields: [],
    may_write: false,
    reads_per_hour_most: 30,
    code_sender: null,
  },
  tags: [],
  title_form: 'Show HN:',
  links_max: 1,
  language: 'en',
  stale_after_hours: 12,
  directory_kind: null,
  sign_in_required: true,
  hosts: ['news.ycombinator.com'],
  automation_rule: 'Do not post generated comments.',
  automation_rule_read_on: '2027-01-05',
  account_risk: 'Post removal or account ban.',
  unexplained_removals: { count: 0, last_on: null },
  version: 3,
  last_check: { run_id: null, result: 'tightened', at: '2027-01-05T09:00:00.000Z' },
  pace_left: null,
  autopost: null,
  reports: [],
};

const baseAnswers = (extra: Answers<'main'> = {}): Answers<'main'> => ({
  'venue.list': () =>
    ok({
      items: [hnRow, bskyRow],
      next_cursor: null,
      requests: [
        {
          id: reqId,
          kind: 'add',
          venue: null,
          name: 'Lobsters',
          url: 'https://lobste.rs',
          detail: 'Invite-only link aggregator.',
          state: 'asked',
          answer: null,
          answered_at: null,
          asked: { by: dana, at: now },
        },
      ],
    }),
  'venue.get': () => ok(hnFull),
  'queue.calendar': () =>
    ok({ from: '2027-01-12', to: '2027-02-16', today: '2027-01-12', time_zone: 'UTC', days: [] }),
  'draft.summary': () =>
    ok({
      role: null,
      from: '2026-12-15',
      to: '2027-01-12',
      drafts: 10,
      approved_as_written: 6,
      edited: 2,
      sent_back: 1,
      released_under_standing: 2,
      checks: [
        { key: 'text_tier', number: 1, name: 'Text tier', stopped: 1 },
        { key: 'rulebook', number: 5, name: 'Rulebook', stopped: 3 },
      ],
      second_reader: { read: 2, stopped: 0 },
    }),
  'settings.get': () =>
    ok({
      general: {
        time_zone: 'UTC',
        default_language: 'en',
        other_languages: [],
        reminder_times: [],
        lesson_review: 'review',
        share_lessons: false,
      },
      approver_rule: 'any_member',
      approval_expiry_days: 7,
      default_wait_hours: 24,
      backup_person: null,
      signin_from_vault: false,
      kept: [],
      level: { ceiling: 'read', own: null, subjects: [] },
      autonomy: [],
      breakpoints: [],
      route_overrides: [],
    }),
  ...extra,
});

conformsToList('Rulebook', {
  params: {},
  answers: baseAnswers(),
});

describe('Rulebook', () => {
  it('shows count, 30/90 day schedule, checks, overrides, and preview drawer via venue.get', async () => {
    const drawn = await renderScreen('Rulebook', { answers: baseAnswers() });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toBe(
      '2 places, each with its own rules.',
    );
    expect(
      await page.findByText('Every 30 days for a By hand place or one with a dated change ahead.'),
    ).not.toBeNull();
    expect(await page.findByText('Every 90 days for every other place.')).not.toBeNull();
    expect((await page.findAllByText('Hacker News')).length).toBeGreaterThan(0);

    await drawn.user.click(page.getByTestId(`preview-${hnId}`));
    await waitFor(() => expect(drawn.api.callsOf('venue.get')[0]?.input).toEqual({ venue_id: hnId }));
    expect(await page.findByText('HN moderators remove generated prose.')).not.toBeNull();
  });

  it('handles loading, empty, part, refused, and failed refresh states', async () => {
    const s = await renderScreen('Rulebook', { answers: baseAnswers({ 'venue.list': stuck }) });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Places and their rules');
    s.unmount();

    const e = await renderScreen('Rulebook', {
      answers: baseAnswers({ 'venue.list': () => ok({ items: [], next_cursor: null, requests: [] }) }),
    });
    expect(await page.findByText('No places are in the rulebook yet.')).not.toBeNull();
    e.unmount();

    const p = await renderScreen('Rulebook', {
      answers: baseAnswers({
        'venue.list': () =>
          ok(
            { items: [hnRow], next_cursor: null, requests: [] },
            { part: { n: 1, of: 2, narrow: 'Filter by route' } },
          ),
      }),
    });
    expect((await page.findAllByText(/Part 1 of 2/i)).length).toBeGreaterThan(0);
    p.unmount();

    const r = await renderScreen('Rulebook', {
      answers: baseAnswers({ 'venue.list': () => refused('role', 'Needs a viewer.') }),
    });
    expect((await page.findAllByText('Needs a viewer.')).length).toBeGreaterThan(0);
    r.unmount();

    const b = await renderScreen('Rulebook', { answers: baseAnswers({ 'venue.list': broken }) });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
    b.unmount();

    await renderScreen('Rulebook', { answers: baseAnswers({ 'venue.list': away }) });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
  });

  it('submits venue.request_add with exact input and refetches on venue events', async () => {
    const drawn = await renderScreen('Rulebook', {
      answers: baseAnswers({
        'venue.request_add': (input) =>
          ok({
            id: fixedId('venue_request', 'new'),
            kind: 'add',
            venue: null,
            name: (input as { name: string }).name,
            url: null,
            detail: '',
            state: 'asked',
            answer: null,
            answered_at: null,
            asked: { by: dana, at: now },
          }),
      }),
    });

    await drawn.user.type(page.getByTestId('request-name'), 'Indie Hackers');
    await drawn.user.click(page.getByTestId('request-submit'));
    await waitFor(() =>
      expect(drawn.api.callsOf('venue.request_add')[0]?.input).toEqual({
        name: 'Indie Hackers',
      }),
    );

    const before = drawn.api.callsOf('venue.list').length;
    await drawn.event('venue.changed');
    await waitFor(() => expect(drawn.api.callsOf('venue.list').length).toBeGreaterThan(before));
  });

  it('renders dated_changes, field diffs, and posts_as metadata (#10, #17, #18)', async () => {
    const drawn = await renderScreen('Rulebook', {
      answers: baseAnswers({
        'queue.calendar': () =>
          ok({
            from: '2027-01-12',
            to: '2027-02-16',
            today: '2027-01-12',
            time_zone: 'UTC',
            days: [
              {
                date: '2027-01-20',
                tasks: [],
                leaving: [],
                gates: [],
                readings: [],
                moves: [],
                dated_changes: [
                  {
                    id: fixedId('knowledge_item', 'dc1'),
                    surface: 'Reddit API',
                    in_plans: true,
                    what: {
                      title: 'Rate limit update',
                      summary: 'Stricter per-minute cap starting Jan 20.',
                    },
                  },
                ],
              },
            ],
          }),
      }),
    });

    await drawn.settle();
    expect(page.getByText('Rate limit update')).not.toBeNull();
    expect(page.getByText('Stricter per-minute cap starting Jan 20.')).not.toBeNull();
    expect(page.getByText('pacing: 2/week → 1/week')).not.toBeNull();
    expect(page.getByText(/danareyes: switched on by Dana Reyes/)).not.toBeNull();
  });

  it('offers Ask for a place on empty filtered search and prefills request name (#15)', async () => {
    const drawn = await renderScreen('Rulebook', {
      params: { q: 'Lobsters' },
      answers: baseAnswers({
        'venue.list': (input) => {
          if ((input as { q?: string }).q === 'Lobsters') {
            return ok({ items: [], next_cursor: null, requests: [] });
          }
          return ok({ items: [hnRow], next_cursor: null, requests: [] });
        },
      }),
    });

    await drawn.settle();
    const askBtn = page.getByTestId('empty-ask-place');
    await drawn.user.click(askBtn);
    await waitFor(() =>
      expect((page.getByTestId('request-name') as HTMLInputElement).value).toBe('Lobsters'),
    );
  });
});
