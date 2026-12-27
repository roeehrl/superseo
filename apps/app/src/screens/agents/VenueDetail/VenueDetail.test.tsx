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
    drawn.event('venue.verified');
    await waitFor(() => expect(drawn.api.callsOf('venue.get').length).toBeGreaterThan(before));
  });
});
