import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type { VenueDetailAnswer, VenueList, VenueRow } from './parts/types.ts';

const mastodonId = fixedId('venue', 'mastodon_social');
const redditId = fixedId('venue', 'r_commandline');
const changeId = fixedId('venue_verification', 'mastodon_tightened');

const pacingInForce = {
  account_per_day: 1,
  account_per_week: 3,
  minutes_after_last_post: null,
  community: null,
  promotional_share: { percent: 25, is_under: false, days: 28 },
  brand_share_percent: null,
  listing_change: null,
  open_pull_requests_most: null,
  messages_most: null,
  days_between_messages: null,
  is_stated: true,
};

const mastodon: VenueRow = {
  id: mastodonId,
  name: 'Mastodon',
  network: 'mastodon',
  community: 'mastodon.social',
  url: 'https://mastodon.social',
  is_network: false,
  listen_route: 'api',
  post_route: 'api',
  reply_route: 'api',
  text_tier: 'assisted_draft',
  tier_reason: 'Generative AI disclosure required.',
  self_promotion: 'limited',
  pacing: { account_per_week: 3 },
  pacing_in_force: pacingInForce,
  verification: {
    state: 'due',
    last_verified_at: '2027-01-11T03:12:00.000Z',
    every_days: 90,
    next_at: null,
    due_at: '2027-01-11T03:12:00.000Z',
    provisional_since: '2027-01-11T03:12:00.000Z',
  },
  is_overdue: false,
  automation_rule: 'Disclose generative AI.',
  automation_rule_read_on: '2027-01-11',
  account_risk: 'Account suspension.',
  version: 2,
  overrides: { organizations: 1, routes: 1, tighter: 1, paused: 0, posts_as_you: 0 },
  waiting_changes: [changeId],
  open_reports: 0,
};

const reddit: VenueRow = {
  ...mastodon,
  id: redditId,
  name: 'Reddit',
  network: 'reddit',
  community: 'r/commandline',
  url: 'https://www.reddit.com/r/commandline/',
  listen_route: 'browser',
  post_route: 'by_hand',
  reply_route: 'by_hand',
  verification: {
    state: 'due',
    last_verified_at: '2026-12-12T03:00:00.000Z',
    every_days: 30,
    next_at: null,
    due_at: '2027-01-11T03:00:00.000Z',
    provisional_since: null,
  },
  is_overdue: true,
  waiting_changes: [],
};

const proposal = {
  id: changeId,
  venue: { id: mastodonId, name: 'Mastodon', network: 'mastodon', community: 'mastodon.social' },
  name: 'mastodon.social',
  result: 'tightened' as const,
  trigger: 'removal' as const,
  is_provisional: true,
  applied_at: '2027-01-11T03:12:00.000Z',
  diff: [{ field: 'text_tier', before: 'draft_ok', after: 'assisted_draft' }],
  proposed_by: null,
  run_id: fixedId('run', 'verify_1'),
  proposed_at: '2027-01-11T03:12:00.000Z',
};

const venueList: VenueList = {
  items: [mastodon, reddit],
  next_cursor: null,
  waiting_changes: [proposal],
  dated_changes: [
    {
      id: fixedId('dated', 'reddit_api'),
      title: 'Reddit public API closes',
      summary: 'Listening moves to browser.',
      effective_on: '2027-03-01',
    },
  ],
};

const venueDetail: VenueDetailAnswer = {
  venue: {
    ...mastodon,
    rules_source: 'own_page',
    works_there: 'Maker updates.',
    gets_removed: 'Pure advertisements.',
    disclosure_maker: { required: true },
    disclosure_ai: { required: true },
    fields: {},
    browser_rule: {
      hosts: ['mastodon.social'],
      search_fields: [],
      may_write: false,
      reads_per_hour_most: 20,
      code_sender: null,
    },
    tags: [],
    title_form: null,
    links_max: 2,
    language: 'en',
    stale_after_hours: 48,
    directory_kind: null,
    sign_in_required: true,
    hosts: ['mastodon.social'],
    unexplained_removals: { count: 0, last_on: null },
    rules: [{ text: 'Disclose generative AI.', source_url: 'https://mastodon.social/about' }],
    account_gates: {},
    created_at: '2026-12-14T09:00:00.000Z',
    updated_at: '2027-01-11T03:12:00.000Z',
  },
  proposed: [
    {
      id: changeId,
      result: 'tightened',
      trigger: 'removal',
      is_provisional: true,
      applied_at: '2027-01-11T03:12:00.000Z',
      diff: [{ field: 'text_tier', before: 'draft_ok', after: 'assisted_draft' }],
      proposed_by: null,
      run_id: fixedId('run', 'verify_1'),
      proposed_at: '2027-01-11T03:12:00.000Z',
      pages_read: [
        { url: 'https://mastodon.social/about', read_at: '2027-01-11T03:12:00.000Z', capture_url: null },
      ],
      finished_at: '2027-01-11T03:12:00.000Z',
      decision: null,
      decided_by: null,
      decided_at: null,
      decision_note: null,
    },
  ],
  checks: [],
  reports: [],
  check_cost_most_micros: 30_000,
};

const answers: Answers<'admin'> = {
  'venue.list': ok(venueList),
  'venue.due': ok({ items: [reddit], next_cursor: null }),
  'venue.get': ok(venueDetail),
  'venue.request_list': ok({ items: [], next_cursor: null }),
};

const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminRulebook'>>[1]>, 'answers'> = {},
) => renderScreen('AdminRulebook', { ...options, answers: { ...answers, ...more } });

conformsToList('AdminRulebook', {
  params: { filter: 'all', venue: mastodonId, change: changeId },
  answers,
});

describe('AdminRulebook', () => {
  it('shows places, due queue, provisional tightening banner and diff', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '2 places are in the rulebook. 2 due for verification, and 1 waiting for review.',
    );
    expect(page.getByTestId(`venue-${mastodonId}`)).not.toBeNull();
    expect(page.getByTestId('due')).not.toBeNull();
    expect(page.getByTestId(`change-${changeId}`)).not.toBeNull();
    expect(page.getByTestId('diff-1')).not.toBeNull();
    expect(page.getByText('Tightening applied provisionally')).not.toBeNull();
  });

  it('requires DANGER confirm before approving a rulebook change', async () => {
    const firstProposed = venueDetail.proposed[0];
    if (firstProposed === undefined) throw new Error('Expected proposed change');
    const drawn = await draw({
      'venue.change_approve': [
        needsConfirm('Confirm change for mastodon.social.'),
        ok({
          change: { ...firstProposed, decision: 'approved' },
          venue: venueDetail.venue,
          requests_answered: 1,
        }),
      ],
    });
    await drawn.press('Confirm the change');
    expect(drawn.api.callsOf('venue.change_approve').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('venue.change_approve').map((c) => c.confirm)).toEqual([false, true]);
  });

  it('handles loading, empty, refused, broken states and event refetch', async () => {
    const loading = await draw({ 'venue.list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Rulebook');
    loading.unmount();

    const empty = await draw({
      'venue.list': ok({ items: [], next_cursor: null, waiting_changes: [], dated_changes: [] }),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('No places are in the rulebook yet.');
    empty.unmount();

    const ref = await draw({ 'venue.list': refused('scope', 'Not permitted.') });
    expect(page.getByText('Not permitted.')).not.toBeNull();
    ref.unmount();

    const fail = await draw({ 'venue.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    fail.unmount();

    const drawn = await draw();
    const before = drawn.api.callsOf('venue.list').length;
    await drawn.event('venue.provisional', { kind: 'venue', id: mastodonId });
    expect(drawn.api.callsOf('venue.list').length).toBeGreaterThan(before);
  });

  it('guards verify for support and approve for scoped', async () => {
    const support = await draw({}, { person: 'support' });
    expect(page.getByTestId(`verify-${redditId}`).getAttribute('aria-disabled')).toBe('true');
    support.unmount();

    await draw({}, { person: 'scoped' });
    expect(page.getByTestId('change-approve').getAttribute('aria-disabled')).toBe('true');
  });
});
