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
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type { VenueDetailAnswer, VenueList, VenueRow } from './parts/types.ts';

const mastodonId = fixedId('venue', 'mastodon_social');
const redditId = fixedId('venue', 'r_commandline');
const changeId = fixedId('venue_verification', 'mastodon_tightened');
const decidedChangeId = fixedId('venue_verification', 'mastodon_old');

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
  is_overdue: true,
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
        {
          url: 'https://mastodon.social/about',
          read_at: '2027-01-11T03:12:00.000Z',
          capture_url: 'https://captures.example.com/mastodon-about',
        },
      ],
      finished_at: '2027-01-11T03:12:00.000Z',
      decision: null,
      decided_by: null,
      decided_at: null,
      decision_note: null,
    },
  ],
  checks: [
    {
      id: decidedChangeId,
      result: 'loosened',
      trigger: 'account_warning',
      is_provisional: false,
      applied_at: null,
      diff: [{ field: 'post_route', before: 'by_hand', after: 'api' }],
      proposed_by: null,
      run_id: null,
      proposed_at: '2027-01-05T03:12:00.000Z',
      pages_read: [],
      finished_at: '2027-01-05T03:12:00.000Z',
      decision: 'approved',
      decided_by: { id: fixedId('staff', 'ada'), name: 'Ada Berg' },
      decided_at: '2027-01-06T09:00:00.000Z',
      decision_note: 'Confirmed against new API doc',
    },
  ],
  reports: [],
  check_cost_most_micros: 30_000,
};

const reqId1 = fixedId('venue_request', 'r1');
const reqId2 = fixedId('venue_request', 'r2');
const reqId3 = fixedId('venue_request', 'r3');

const answers: Answers<'admin'> = {
  'venue.list': ok(venueList),
  'venue.due': ok({ items: [reddit], next_cursor: 'due-page-2' }),
  'venue.get': ok(venueDetail),
  'venue.request_list': ok({
    items: [
      {
        id: reqId1,
        venue: null,
        name: 'Lobste.rs',
        url: 'https://lobste.rs',
        organizations: 2,
        requests: 3,
        first_asked_at: '2027-01-01T00:00:00.000Z',
        last_asked_at: '2027-01-09T00:00:00.000Z',
        details: [
          { id: reqId1, url: 'https://lobste.rs', asked_at: '2027-01-09T00:00:00.000Z', has_words: true },
          { id: reqId2, url: 'https://lobste.rs', asked_at: '2027-01-08T00:00:00.000Z', has_words: true },
          { id: reqId3, url: 'https://lobste.rs', asked_at: '2027-01-07T00:00:00.000Z', has_words: true },
        ],
      },
    ],
    next_cursor: 'req-page-2',
  }),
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
  it('shows places with BOTH Provisional and Overdue chips, 30d/90d schedule, capture link, and translated trigger/diff', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      '2 places are in the rulebook. 2 due for verification, and 1 waiting for review.',
    );
    expect(page.getByText('up to 1 on one place (counts only)')).not.toBeNull();

    // Mastodon row is both provisional and overdue — neither hides the other!
    const mastodonRow = page.getByTestId(`venue-${mastodonId}`);
    expect(within(mastodonRow).getByText('Provisional')).not.toBeNull();
    expect(within(mastodonRow).getByText('Due for re-check')).not.toBeNull();

    // 30d/90d breakdown in ScheduleCard
    const schedule = page.getByTestId('schedule');
    expect(within(schedule).getByText('Every 30 days')).not.toBeNull();
    expect(within(schedule).getByText('Every 90 days')).not.toBeNull();

    // ChangeReviewBody translates trigger, field name, enum values, and exposes capture link
    const changeCard = page.getByTestId(`change-${changeId}`);
    expect(within(changeCard).getByText(/Trigger: Removal/)).not.toBeNull();
    expect(within(changeCard).getByText('Text tier')).not.toBeNull();
    expect(within(changeCard).getByTestId('page-capture-1')).not.toBeNull();
    expect(page.getByText('Tightening applied provisionally')).not.toBeNull();
  });

  it('shows single Show more in DueCard and RequestsCard, + badge when hasMore, +1 more quotes, and real verify cost', async () => {
    const drawn = await draw({
      'venue.verify': ok({
        venue: { id: redditId, name: 'Reddit', network: 'reddit', community: 'r/commandline' },
        verification: reddit.verification,
        queued_at: '2027-01-11T12:00:00.000Z',
        cost_most_micros: 45_000,
      }),
    });
    const dueCard = page.getByTestId('due');
    expect(within(dueCard).getByText('1+')).not.toBeNull();
    expect(within(dueCard).getAllByRole('button', { name: 'Show more' })).toHaveLength(1);

    await drawn.user.click(page.getByTestId(`verify-${redditId}`));
    await drawn.settle();
    expect(page.getByTestId('due-verified-note').textContent).toContain('$0.05');

    const reqCard = page.getByTestId('customer-requests');
    expect(within(reqCard).getAllByRole('button', { name: 'Show more' })).toHaveLength(1);
    expect(within(reqCard).getByText('+1 more quotes')).not.toBeNull();
  });

  it('shows actual requests_answered count after DANGER confirm approval (never hardcoded 0)', async () => {
    const firstProposed = venueDetail.proposed[0];
    if (firstProposed === undefined) throw new Error('Expected proposed change');
    const drawn = await draw({
      'venue.change_approve': [
        needsConfirm('Confirm change for mastodon.social.'),
        ok({
          change: { ...firstProposed, decision: 'approved' },
          venue: venueDetail.venue,
          requests_answered: 4,
        }),
      ],
    });
    await drawn.press('Confirm the change');
    expect(drawn.api.callsOf('venue.change_approve').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('venue.change_approve').map((c) => c.confirm)).toEqual([false, true]);
    expect(page.getByTestId('change-approved-note').textContent).toContain('4 requests answered.');
  });

  it('shows already-decided summary when ?change points to a decided check', async () => {
    await draw(
      { 'venue.get': ok({ ...venueDetail, proposed: [] }) },
      { params: { change: decidedChangeId } },
    );
    expect(page.getByTestId(`change-decided-${decidedChangeId}`)).not.toBeNull();
    expect(page.getByText('Already decided')).not.toBeNull();
    expect(page.getByText('Note: Confirmed against new API doc')).not.toBeNull();
  });

  it('shows VenueDrawer with listen_route, post_route, reply_route and translated check triggers', async () => {
    await draw({}, { params: { venue: mastodonId } });
    const drawer = page.getByTestId('venue-drawer');
    expect(within(drawer).getByText('Listen')).not.toBeNull();
    expect(within(drawer).getByText('Post')).not.toBeNull();
    expect(within(drawer).getByText('Reply')).not.toBeNull();
    expect(within(drawer).getByText(/Account warning/)).not.toBeNull();
  });

  it('opens ProposeVenueModal via useForm with validation, translated options, extra fields, and useHold', async () => {
    const drawn = await draw({
      'venue.propose': ok(proposal),
    });
    await drawn.user.click(page.getByTestId('add-place'));
    await drawn.settle();
    expect(drawn.engine.holds.has('dialog')).toBe(true);

    await drawn.user.type(page.getByTestId('propose-network'), 'lobsters');
    await drawn.user.type(page.getByTestId('propose-name'), 'Lobste.rs');
    await drawn.user.clear(page.getByTestId('propose-verify-every'));
    await drawn.user.type(page.getByTestId('propose-verify-every'), '0');
    await drawn.settle();
    expect(page.getAllByText('Enter a whole number between 1 and 365.').length).toBeGreaterThan(0);
    expect(page.getByTestId('propose-venue-submit').getAttribute('aria-disabled')).toBe('true');

    await drawn.user.clear(page.getByTestId('propose-verify-every'));
    await drawn.user.type(page.getByTestId('propose-verify-every'), '30');
    await drawn.user.type(page.getByTestId('propose-works-there'), 'Deep technical posts.');
    await drawn.user.click(page.getByTestId('propose-venue-submit'));
    await drawn.settle();
    expect(drawn.api.callsOf('venue.propose')).toHaveLength(1);
    const proposeInput = drawn.api.callsOf('venue.propose')[0]?.input as {
      entry?: { works_there?: string };
    };
    expect(proposeInput.entry?.works_there).toBe('Deep technical posts.');
  });

  it('pushes due and changed filters server-side to venue.list', async () => {
    const drawn = await draw({}, { params: { filter: 'due' } });
    const dueInput = drawn.api.callsOf('venue.list')[0]?.input as { verify_states?: string[] };
    expect(dueInput.verify_states).toEqual(['due', 'unverified']);
    drawn.unmount();

    const changed = await draw({}, { params: { filter: 'changed' } });
    const changedInput = changed.api.callsOf('venue.list')[0]?.input as { waiting?: boolean };
    expect(changedInput.waiting).toBe(true);
  });

  it('handles loading, empty, refused, broken, offline states and event refetch', async () => {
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

    const offline = await draw({ 'venue.list': away });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    offline.unmount();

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
