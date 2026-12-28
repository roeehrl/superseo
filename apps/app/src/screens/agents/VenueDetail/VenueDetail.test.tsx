import type { DataOf } from '@superseo/screens/define';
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
import { screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const hnId = fixedId('venue', 'hn');
const accId = fixedId('account', 'dana_hn');
const mrfixId = fixedId('product', 'mrfix');
const placeId = fixedId('placement', 'hn_1');
const now = '2027-01-12T09:00:00.000Z';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };

type VenueFull = DataOf<'main', 'venue.get'>;

const hnFull: VenueFull = {
  id: hnId,
  name: 'Hacker News',
  network: 'hacker_news',
  community: null,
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
      text: 'No automated posting or generated comments.',
      source_url: 'https://news.ycombinator.com/newsguidelines.html',
    },
  ],
  pacing: {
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
  },
  account_gates: { age_days: 30, karma: 50 },
  verification: {
    state: 'verified',
    last_verified_at: '2027-01-05T09:00:00.000Z',
    every_days: 30,
    next_at: '2027-02-04T09:00:00.000Z',
    due_at: null,
    provisional_since: null,
  },
  override: null,
  is_paused: false,
  pause_of: null,
  posts_as_you: false,
  posts_as: [],
  changes: [],
  waiting_for_reading: [],
  ties: [],
  tier_reason: 'HN prohibits generated comments.',
  rules_source: 'own_page',
  works_there: 'Plain maker notes.',
  gets_removed: 'Vote asks and generated text.',
  disclosure_maker: { required: true },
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
  automation_rule: 'Do not use automated software to post comments.',
  automation_rule_read_on: '2027-01-05',
  account_risk: 'Removed post or banned account.',
  unexplained_removals: { count: 0, last_on: null },
  version: 2,
  last_check: { run_id: null, result: 'no_change', at: '2027-01-05T09:00:00.000Z' },
  pace_left: {
    community: { most: 1, days: 30, used: 0, left: 1, free_at: null },
    community_links: null,
    accounts: [
      {
        account: { id: accId, handle: 'danareyes', label: 'Dana HN' },
        per_day: { most: 1, days: 1, used: 0, left: 1, free_at: null },
        per_week: { most: 2, days: 7, used: 0, left: 2, free_at: null },
        community: null,
        community_links: null,
        posts_as_you: null,
        gap_until: null,
        share_percent: 10,
        share_percent_most: 20,
      },
    ],
  },
  autopost: {
    what: 'Posts and replies on Hacker News',
    accounts: [
      {
        account: { id: accId, handle: 'danareyes', label: 'Dana HN' },
        is_on: false,
        is_of_network: false,
        set_by: null,
        set_at: null,
      },
    ],
    automation_rule: 'Do not use automated software to post comments.',
    automation_rule_read_on: '2027-01-05',
    account_risk: 'Removed post or banned account.',
    pace: {
      account_per_day: 1,
      account_per_week: { posts: 1, days: 7 },
      community: { posts: 1, days: 30 },
    },
  },
  reports: [],
};

const baseAnswers = (extra: Answers<'main'> = {}): Answers<'main'> => ({
  'product.list': () =>
    ok({
      items: [
        {
          id: mrfixId,
          key: 'mrfix',
          name: 'MrFix',
          type: 'business_platform',
          one_line: 'Reviews plan sets',
          state: 'planned',
          state_reason: null,
          state_changed_at: now,
          onboarding: null,
          paused: false,
          paused_by: null,
          paused_at: null,
          waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 0, total: 0 },
          created_at: '2026-12-01T00:00:00.000Z',
        },
      ],
      next_cursor: null,
    }),
  'venue.get': () => ok(hnFull),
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
  'account.list': () => ok({ items: [], next_cursor: null }),
  'task.list': () => ok({ items: [], next_cursor: null }),
  'standing.list': () =>
    ok({
      items: [],
      next_cursor: null,
      counts: { proposed: 0, active: 0, paused: 0, ended: 0, declined: 0 },
      approver: { rule: 'any_member', members: [dana] },
      choices: null,
    }),
  'placement.list': () =>
    ok({
      items: [
        {
          id: placeId,
          product: { id: mrfixId, name: 'MrFix' },
          campaign: null,
          task_id: null,
          task_kind: null,
          opportunity_id: null,
          title: 'Show HN post',
          venue_id: hnId,
          place: { id: hnId, name: 'Hacker News', network: 'hacker_news', community: null },
          account: { id: accId, handle: 'danareyes', label: 'Dana HN' },
          route: 'by_hand',
          url: 'https://news.ycombinator.com/item?id=1',
          is_shared_url: false,
          parent_placement_id: null,
          is_promotional: true,
          posted_at: '2027-01-10T09:00:00.000Z',
          posted_by: dana,
          released: { how: 'by_hand', approval_id: null, standing_approval: null },
          state: 'live',
          verified_by: 'person',
          live_verified_at: '2027-01-10T10:00:00.000Z',
          last_checked_at: null,
          next_check_at: null,
          differs_from_approved: null,
          removed: null,
          pull_request: null,
          link_id: null,
          link: null,
          clicks: { value: 12, counted_by: 'platform', why_none: null },
          conversations: 0,
        },
      ],
      next_cursor: null,
      summary: null,
    }),
  ...extra,
});

conformsToList('VenueDetail', {
  params: { venue: hnId },
  answers: baseAnswers(),
});

describe('VenueDetail', () => {
  it('shows D60 autopost rule, risk, pace, and placements', async () => {
    await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers(),
    });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toBe('Hacker News: Brief only');
    expect(await page.findByText('Do not use automated software to post comments.')).not.toBeNull();
    expect(await page.findByText('Removed post or banned account.')).not.toBeNull();
    expect(await page.findByText('Show HN post')).not.toBeNull();
  });

  it('confirms venue.autopost_set DANGER before sending confirm: true', async () => {
    let calls = 0;
    const drawn = await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers({
        'venue.autopost_set': (_input, meta) => {
          calls += 1;
          if (!meta.confirm) {
            return needsConfirm(
              'HN says: Do not use automated software to post comments. Risk: Removed post or banned account.',
            );
          }
          return ok({
            venue: { id: hnId, name: 'Hacker News', network: 'hacker_news', community: null },
            account: { id: accId, handle: 'danareyes', label: 'Dana HN' },
            is_on: true,
            post_route: 'browser',
            reply_route: 'browser',
            text_tier: 'draft_ok',
            standing_paused: [],
            requests_withdrawn: 0,
            drafts_checked_again: 0,
          });
        },
      }),
    });

    await drawn.user.click(await page.findByTestId(`autopost-toggle-${accId}`));
    await waitFor(() => expect(calls).toBe(1));
    expect(drawn.api.callsOf('venue.autopost_set')[0]?.confirm).toBe(false);
    expect((await page.findByRole('alertdialog')).textContent).toContain('Removed post or banned account.');

    await drawn.user.click(page.getByTestId('confirm-yes'));
    await waitFor(() => expect(calls).toBe(2));
    expect(drawn.api.callsOf('venue.autopost_set')[1]?.confirm).toBe(true);
    expect(drawn.api.callsOf('venue.autopost_set')[1]?.input).toEqual({
      venue_id: hnId,
      account_id: accId,
      is_on: true,
    });
  });

  it('handles loading, not_found, refused, broken, and away states', async () => {
    const s = await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers({ 'venue.get': stuck }),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('One place');
    s.unmount();

    const nf = await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers({ 'venue.get': () => refused('not_found', 'Not found.') }),
    });
    expect((await page.findAllByText('This place is not in the rulebook.')).length).toBeGreaterThan(0);
    nf.unmount();

    const b = await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers({ 'venue.get': broken }),
    });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
    b.unmount();

    await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers({ 'venue.get': away }),
    });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
  });

  it('submits venue.report and refetches on venue events', async () => {
    const drawn = await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers({
        'venue.report': () =>
          ok({
            request: {
              id: fixedId('venue_request', 'r1'),
              kind: 'report',
              venue: { id: hnId, name: 'Hacker News', network: 'hacker_news', community: null },
              name: 'Hacker News',
              url: null,
              detail: 'New guideline updated.',
              state: 'asked',
              answer: null,
              answered_at: null,
              asked: { by: dana, at: now },
            },
            verify_state: 'due',
          }),
      }),
    });

    await drawn.user.type(await page.findByTestId('report-rule'), 'New guideline updated.');
    await drawn.user.click(page.getByTestId('report-submit'));
    await waitFor(() =>
      expect(drawn.api.callsOf('venue.report')[0]?.input).toEqual({
        venue_id: hnId,
        rule: 'New guideline updated.',
      }),
    );

    const before = drawn.api.callsOf('venue.get').length;
    await drawn.event('venue.verified');
    await waitFor(() => expect(drawn.api.callsOf('venue.get').length).toBeGreaterThan(before));
  });

  it('navigates to StandingApprovalDetail when standing.propose succeeds (#1)', async () => {
    const newStandingId = fixedId('standing', 'proposed_hn');
    const standingApproval: DataOf<'main', 'standing.list'>['items'][number] = {
      id: newStandingId,
      state: 'proposed',
      kind: 'browser_post',
      product_id: mrfixId,
      product: { id: mrfixId, name: 'MrFix' },
      venue_id: hnId,
      place: { id: hnId, name: 'Hacker News', network: 'hacker_news', community: null },
      text_tier: 'brief_only',
      account_id: accId,
      account: { id: accId, handle: 'danareyes', label: 'Dana HN' },
      mailbox_id: null,
      mailbox: null,
      route: 'browser',
      campaign_id: null,
      campaign: null,
      text_kind: 'post',
      scope: { text_kinds: ['post'] },
      sentence: 'Weekly Show HN updates',
      scope_hash: 'hash_123456789012',
      fingerprint: 'fp_123456789012',
      caps: { per_day: 1, per_week: 2 },
      caps_count: 'items',
      used: { today: 0, this_week: 0 },
      budget_cents: 500,
      spent_cents: 0,
      starts_at: null,
      ends_at: '2027-02-12T09:00:00.000Z',
      ends_soon: false,
      hold_minutes: 30,
      proposed: { kind: 'person', by: dana, run_id: null, at: now, reason: 'Weekly maker notes' },
      given_at: null,
      given_by: null,
      declined_at: null,
      declined_by: null,
      decline_reason: null,
      tightened_at: null,
      tightened_by: null,
      renewed_at: null,
      renewed_by: null,
      resumed_at: null,
      resumed_by: null,
      paused: null,
      ended: null,
      went_out: { count: 0, last_at: null },
      leaves_later: 0,
      held: 0,
      stopped_by: null,
      no_longer_possible: null,
      left_until: null,
      notice: null,
      may_approve: null,
      created_at: now,
    };
    const drawn = await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers({
        'standing.propose': () =>
          ok({
            standing_approval: standingApproval,
            is_new: true,
            examples_missing: 0,
            examples_started: 0,
          }),
      }),
    });

    await drawn.user.type(await page.findByTestId('propose-reason'), 'Weekly maker notes');
    await drawn.user.click(page.getByTestId('propose-submit'));
    await waitFor(() => expect(drawn.address()).toContain(`/standing/${newStandingId}`));
  });

  it('shows turn-off DANGER confirmation label when disabling autopost (#2)', async () => {
    if (hnFull.autopost === null) throw new Error('Expected hnFull.autopost');
    const onVenue: VenueFull = {
      ...hnFull,
      posts_as_you: true,
      autopost: {
        ...hnFull.autopost,
        accounts: [
          {
            account: { id: accId, handle: 'danareyes', label: 'Dana HN' },
            is_on: true,
            is_of_network: false,
            set_by: dana,
            set_at: now,
          },
        ],
      },
    };
    const drawn = await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers({
        'venue.get': () => ok(onVenue),
        'venue.autopost_set': (_input, meta) => {
          if (!meta.confirm) return needsConfirm('This stops posting here as you.');
          return ok({
            venue: { id: hnId, name: 'Hacker News', network: 'hacker_news', community: null },
            account: { id: accId, handle: 'danareyes', label: 'Dana HN' },
            is_on: false,
            post_route: 'by_hand',
            reply_route: 'by_hand',
            text_tier: 'brief_only',
            standing_paused: [],
            requests_withdrawn: 0,
            drafts_checked_again: 0,
          });
        },
      }),
    });

    await drawn.user.click(await page.findByTestId(`autopost-toggle-${accId}`));
    const dialog = await page.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Stop posting here as me');
    expect(dialog.textContent).not.toContain('Let the platform post here as me');

    await drawn.user.click(page.getByTestId('confirm-yes'));
    await waitFor(() => expect(drawn.api.callsOf('venue.autopost_set')[1]?.confirm).toBe(true));
    expect(drawn.api.callsOf('venue.autopost_set')[1]?.input).toEqual({
      venue_id: hnId,
      account_id: accId,
      is_on: false,
    });
  });

  it('hides route-override-clear when venue.override is null and shows it when routes override exists (#3)', async () => {
    const first = await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers(),
    });
    await page.findByTestId('route-override-submit');
    expect(page.queryByTestId('route-override-clear')).toBeNull();
    first.unmount();

    const withRoute: VenueFull = {
      ...hnFull,
      override: {
        text_tier: null,
        pacing: null,
        tightened: null,
        paused: null,
        routes: { post_route: 'by_hand' },
        routes_set: { by: dana, at: now },
        review_asked_at: null,
      },
    };
    await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers({ 'venue.get': () => ok(withRoute) }),
    });
    expect(await page.findByTestId('route-override-clear')).not.toBeNull();
  });

  it('validates pacing override integers and submits valid venue.override_set (#12)', async () => {
    const drawn = await renderScreen('VenueDetail', {
      params: { venue: hnId },
      answers: baseAnswers({
        'venue.override_set': () =>
          ok({
            venue: { id: hnId, name: 'Hacker News', network: 'hacker_news', community: null },
            override: {
              text_tier: null,
              pacing: { account_per_day: 2 },
              tightened: { by: dana, at: now },
              paused: null,
              routes: null,
              routes_set: null,
              review_asked_at: null,
            },
            is_paused: false,
            pause_of: null,
            text_tier: 'brief_only',
            pacing: hnFull.pacing,
            drafts_checked_again: 0,
          }),
      }),
    });

    const dayInput = await page.findByTestId('override-day');
    await drawn.user.type(dayInput, '0');
    expect(await page.findByText('Enter a whole number of at least 1, or leave empty.')).not.toBeNull();
    expect((page.getByTestId('override-submit') as HTMLButtonElement).disabled).toBe(true);

    await drawn.user.clear(dayInput);
    await drawn.user.type(dayInput, '2');
    await drawn.user.click(page.getByTestId('override-submit'));
    await waitFor(() =>
      expect(drawn.api.callsOf('venue.override_set')[0]?.input).toEqual({
        venue_id: hnId,
        text_tier: null,
        pacing: { account_per_day: 2 },
        paused: false,
      }),
    );
  });

  it('fetches every page of standing.list and renders all paused standing banners and account/check details (#11, #13, #26)', async () => {
    const s1 = fixedId('standing', 'p1');
    const s2 = fixedId('standing', 'p2');
    const checkRunId = fixedId('run', 'check1');
    const makeStanding = (
      id: string,
      trip: 'rule_changed' | 'removed',
    ): DataOf<'main', 'standing.list'>['items'][number] => ({
      id,
      state: 'paused',
      kind: 'browser_post',
      product_id: mrfixId,
      product: { id: mrfixId, name: 'MrFix' },
      venue_id: hnId,
      place: { id: hnId, name: 'Hacker News', network: 'hacker_news', community: null },
      text_tier: 'brief_only',
      account_id: accId,
      account: { id: accId, handle: 'danareyes', label: 'Dana HN' },
      mailbox_id: null,
      mailbox: null,
      route: 'browser',
      campaign_id: null,
      campaign: null,
      text_kind: 'post',
      scope: { text_kinds: ['post'] },
      sentence: 'Weekly notes',
      scope_hash: 'hash_123456789012',
      fingerprint: 'fp_123456789012',
      caps: { per_day: 1, per_week: 2 },
      caps_count: 'items',
      used: { today: 0, this_week: 0 },
      budget_cents: 500,
      spent_cents: 0,
      starts_at: now,
      ends_at: '2027-02-12T09:00:00.000Z',
      ends_soon: false,
      hold_minutes: 30,
      proposed: { kind: 'person', by: dana, run_id: null, at: now, reason: 'Weekly notes' },
      given_at: now,
      given_by: dana,
      declined_at: null,
      declined_by: null,
      decline_reason: null,
      tightened_at: null,
      tightened_by: null,
      renewed_at: null,
      renewed_by: null,
      resumed_at: null,
      resumed_by: null,
      paused: {
        at: now,
        by: null,
        reason: null,
        trip,
        says: trip === 'rule_changed' ? 'Rule changed.' : 'Post removed.',
        record: null,
        resume_refused_while: null,
        rule_read_at: null,
      },
      ended: null,
      went_out: { count: 0, last_at: null },
      leaves_later: 0,
      held: 0,
      stopped_by: null,
      no_longer_possible: null,
      left_until: null,
      notice: null,
      may_approve: null,
      created_at: now,
    });

    const drawn = await renderScreen('VenueDetail', {
      params: { venue: hnId, action: 'post' },
      answers: baseAnswers({
        'venue.get': () =>
          ok({
            ...hnFull,
            last_check: { run_id: checkRunId, result: 'no_change', at: '2027-01-05T09:00:00.000Z' },
          }),
        'standing.list': (input) => {
          const cursor = (input as { cursor?: string }).cursor;
          if (!cursor) {
            return ok({
              items: [makeStanding(s1, 'rule_changed')],
              next_cursor: 'page2',
              counts: { proposed: 0, active: 0, paused: 2, ended: 0, declined: 0 },
              approver: { rule: 'any_member', members: [dana] },
              choices: null,
            });
          }
          return ok({
            items: [makeStanding(s2, 'removed')],
            next_cursor: null,
            counts: { proposed: 0, active: 0, paused: 2, ended: 0, declined: 0 },
            approver: { rule: 'any_member', members: [dana] },
            choices: null,
          });
        },
        'account.list': () =>
          ok({
            items: [
              {
                id: accId,
                venue_id: hnId,
                place: { id: hnId, name: 'Hacker News', network: 'hacker_news', community: null },
                handle: 'danareyes',
                label: 'Dana HN',
                note: '',
                owner: dana,
                owner_id: dana.id,
                is_brand_account: false,
                connection_id: null,
                created_on: '2025-01-01',
                age_days: 365,
                karma: 420,
                standing: 'good',
                standing_reason: null,
                standing_at: now,
                activity_read_at: null,
                promotional_share: 0.1,
                promotional_limit: { percent: 20, is_under: false, days: 30, is_over: false },
                pacing: {
                  day: { used: 0, most: 1, left: 1 },
                  week: { used: 0, most: 2, left: 2 },
                  gap_minutes: 60,
                  last_post_at: null,
                  is_halved: false,
                  young_until: null,
                  next_free_at: now,
                  held_by: [],
                },
                stopped: null,
                paused: null,
                over_pace_at: null,
                unchanged_suggestion_at: null,
                route: { post: 'by_hand', reply: 'by_hand' },
                posts_as_you: [],
                runs_on: 'runner_first',
                code_source: 'none',
                sign_ins: [],
                first_used_at: null,
                added: { by: dana, at: now },
                removed: null,
              },
            ],
            next_cursor: null,
          }),
        'task.list': () =>
          ok({
            items: [
              {
                id: fixedId('task', 't1'),
                product_id: mrfixId,
                campaign_id: null,
                plan_item_id: null,
                opportunity_id: null,
                after_task_id: null,
                kind: 'communities.community_post',
                engine: 'communities',
                title: 'Draft Show HN',
                reason: 'Launch note',
                state: 'scheduled',
                group: null,
                route: 'by_hand',
                text_tier: 'brief_only',
                language: 'en',
                venue_id: hnId,
                venue: { id: hnId, name: 'Hacker News', network: 'hacker_news', community: null },
                account_id: accId,
                url: null,
                record: null,
                draft_id: null,
                minutes: 10,
                due_date: '2027-01-20',
                due_time: null,
                window_ends_at: null,
                moved: null,
                owner: null,
                owner_id: null,
                needs_person_at: null,
                remind_at: null,
                held_reason: null,
                gates_unmet: 0,
                completed_at: null,
                created_at: now,
                updated_at: now,
                leaves: { how: 'by_hand', standing_approval_id: null },
              },
            ],
            next_cursor: null,
          }),
      }),
    });

    await waitFor(() => expect(drawn.api.callsOf('standing.list').length).toBeGreaterThanOrEqual(2));
    expect(await page.findByText(/Rule changed/)).not.toBeNull();
    expect(await page.findByText(/Post removed/)).not.toBeNull();
    expect(await page.findByText(/Age: 365 days/)).not.toBeNull();
    expect(await page.findByText(/Karma: 420/)).not.toBeNull();
    expect(await page.findByText(/Scheduled/)).not.toBeNull();
    expect(await page.findByText('Selected action')).not.toBeNull();
    expect((await page.findByText('Open check run')).closest('a')?.getAttribute('href')).toContain(
      checkRunId,
    );
  });
});
