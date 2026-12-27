import { accountSchema } from '@superseo/api-contract/ops/main/account';
import { audienceSchema } from '@superseo/api-contract/ops/main/audience';
import { campaignSchema } from '@superseo/api-contract/ops/main/campaign';
import { placementSchema } from '@superseo/api-contract/ops/main/placement';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { revisionSchema } from '@superseo/api-contract/ops/main/revision';
import { runRowSchema } from '@superseo/api-contract/ops/main/run';
import { taskListedSchema } from '@superseo/api-contract/ops/main/task';
import { type Answers, away, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfix = fixedId('product', 'mrfix');
const campaignId = fixedId('campaign', 'studios');
const secondCampaignId = fixedId('campaign', 'nordic');
const audienceId = fixedId('audience', 'studios');
const venueId = fixedId('venue', 'linkedin');
const accountId = fixedId('account', 'dana');
const taskOpenId = fixedId('task', 'open');
const taskDoneId = fixedId('task', 'done');
const revisionId = fixedId('revision', 'title');
const discardRevisionId = fixedId('revision', 'discard');
const insightId = fixedId('insight', 'ctr');
const placementId = fixedId('placement', 'post1');
const runId = fixedId('run', 'analyst');

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
});

const audienceRecord = record(audienceSchema, {
  id: audienceId,
  product_id: mrfix,
  name: 'Small studios',
  description: 'Architecture studios of 3 to 20 people.',
  traits: ['3 to 20 people'],
  roles: ['Partner'],
  signals: ['Hiring QA'],
  disqualifiers: [],
  state: 'confirmed',
  leads: 18,
  campaigns: [{ id: campaignId, name: 'Small studios QA', state: 'active' }],
});

const campaignRow = record(campaignSchema, {
  id: campaignId,
  product_id: mrfix,
  name: 'Small studios QA',
  short_name: 'studios-qa',
  kind: 'ongoing',
  state: 'active',
  audience: { id: audienceId, name: 'Small studios', state: 'confirmed' },
  venues: [{ id: venueId, name: 'LinkedIn', network: 'linkedin', community: null }],
  tasks: { total: 2, open: 1, done: 1, needs_person: 1 },
  results: {
    placements: 1,
    placements_live: 1,
    clicks: { value: 41, why_none: null, not_counted: 0 },
    conversations: 2,
    first_due_on: '2027-01-13',
  },
  revisions_open: 2,
});

const campaignFull = sample('campaign.get', {
  ...campaignRow,
  brief: 'Show how small studios check a plan set before submission.',
  language: 'en',
  goal: '10 demos booked',
  audience: audienceRecord,
  venues: [
    {
      venue: { id: venueId, name: 'LinkedIn', network: 'linkedin', community: null },
      account: {
        id: accountId,
        handle: 'dana-reyes',
        label: 'Dana Reyes',
        is_paused: false,
        is_removed: false,
      },
      route: 'api',
      text_tier: 'draft_ok',
      pacing: {
        account_per_day: 1,
        account_per_week: 3,
        minutes_after_last_post: null,
        community: null,
        promotional_share: null,
        brand_share_percent: null,
        listing_change: null,
        open_pull_requests_most: null,
        messages_most: null,
        days_between_messages: null,
        is_stated: true,
      },
      is_paused: false,
      is_connected: true,
      rules_changed_at: '2027-01-10T09:00:00.000Z',
      placements: 1,
      standing_approvals: [],
    },
  ],
  plan_items: [{ id: fixedId('plan_item', 'linkedin'), title: 'LinkedIn series', state: 'running' }],
  revisions: [
    { id: revisionId, subject: 'Tighten QA checklist title', state: 'proposed' },
    { id: discardRevisionId, subject: 'Stop campaign after review', state: 'proposed' },
  ],
  budget: { budgets: [], spent_micros: 980_000, runs: 6 },
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'campaign.list': ok(
    sample('campaign.list', {
      items: [
        campaignRow,
        record(campaignSchema, {
          id: secondCampaignId,
          product_id: mrfix,
          name: 'Nordic studios',
          state: 'paused',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'campaign.get': ok(campaignFull),
  'audience.get': ok(audienceRecord),
  'account.list': ok(
    sample('account.list', {
      items: [
        record(accountSchema, {
          id: accountId,
          venue_id: venueId,
          handle: 'dana-reyes',
          standing: 'good',
          age_days: 420,
        }),
      ],
      next_cursor: null,
    }),
  ),
  'standing.list': ok(sample('standing.list', { items: [], next_cursor: null })),
  'task.list': ok(
    sample('task.list', {
      items: [
        record(taskListedSchema, {
          id: taskOpenId,
          product_id: mrfix,
          campaign_id: campaignId,
          title: 'LinkedIn post 4',
          state: 'needs_person',
          due_date: '2027-01-13',
          route: 'api',
          leaves: { how: 'needs_yes', standing_approval_id: null },
        }),
        record(taskListedSchema, {
          id: taskDoneId,
          product_id: mrfix,
          campaign_id: campaignId,
          title: 'LinkedIn post 1',
          state: 'done',
          due_date: '2027-01-05',
          route: 'api',
          leaves: { how: 'approved', standing_approval_id: null },
        }),
      ],
      next_cursor: null,
    }),
  ),
  'revision.list': ok(
    sample('revision.list', {
      items: [
        {
          ...record(revisionSchema, {
            id: revisionId,
            product_id: mrfix,
            campaign: { id: campaignId, name: 'Small studios QA', state: 'active' },
            subject: 'Tighten QA checklist title',
            state: 'proposed',
            expected_effect: 'Higher click-through rate on five-person studio searches.',
            risk: 'Low risk.',
            discards_campaign: false,
            default_action: 'accept',
            answer_by: '2027-01-13T17:30:00.000Z',
            changes: { added: 0, removed: 0, changed: 1 },
          }),
          rests_on: [
            {
              insight_id: insightId,
              sentence: '212 impressions and 3 clicks for five-person office queries.',
              confidence: 'measured',
              sources: ['Search Console'],
              window: { from: '2026-12-15', to: '2027-01-11' },
            },
          ],
        },
        {
          ...record(revisionSchema, {
            id: discardRevisionId,
            product_id: mrfix,
            campaign: { id: campaignId, name: 'Small studios QA', state: 'active' },
            subject: 'Stop campaign after review',
            state: 'proposed',
            expected_effect: 'Frees weekly capacity.',
            risk: 'Ends ongoing tasks.',
            discards_campaign: true,
            default_action: 'wait',
            answer_by: null,
            changes: { added: 0, removed: 1, changed: 0 },
          }),
          rests_on: [],
        },
      ],
      next_cursor: null,
    }),
  ),
  'decision.list': ok(sample('decision.list', { items: [], next_cursor: null })),
  'run.list': ok(
    sample('run.list', {
      items: [
        record(runRowSchema, {
          id: runId,
          agent_type: 'analyst',
          agent_name: 'Analyst',
          state: 'done',
          created_at: '2027-01-11T17:00:00.000Z',
        }),
      ],
      counts: {
        queued: 0,
        running: 0,
        waiting: 0,
        done: 1,
        failed: 0,
        stopped_budget: 0,
        stopped: 0,
      },
      next_cursor: null,
    }),
  ),
  'queue.calendar': ok(
    sample('queue.calendar', {
      from: '2027-01-12',
      to: '2027-02-08',
      today: '2027-01-12',
      time_zone: 'UTC',
      days: [
        {
          date: '2027-01-13',
          tasks: [
            record(taskListedSchema, {
              id: taskOpenId,
              product_id: mrfix,
              campaign_id: campaignId,
              title: 'LinkedIn post 4',
              state: 'needs_person',
              due_date: '2027-01-13',
              route: 'api',
            }),
          ],
          leaving: [],
          gates: [],
          readings: [],
          moves: [],
          dated_changes: [],
        },
      ],
    }),
  ),
  'placement.list': ok(
    sample('placement.list', {
      items: [
        record(placementSchema, {
          id: placementId,
          title: 'LinkedIn post 1: night before submission',
          place: { id: venueId, name: 'LinkedIn', network: 'linkedin', community: null },
          route: 'api',
          live_verified_at: '2027-01-05T10:00:00.000Z',
          removed: null,
          clicks: { value: 41, counted_by: 'platform', why_none: null },
          conversations: 2,
        }),
      ],
      next_cursor: null,
      summary: {
        total: 1,
        recorded: 1,
        live: 1,
        not_found: 0,
        removed: 0,
        clicks: 41,
        conversations: 2,
        routes: [],
      },
    }),
  ),
  'link.stats': ok(sample('link.stats', { items: [], next_cursor: null })),
};

const draw = (
  change: Answers<'main'> = {},
  person: 'viewer' | 'member' | 'admin' = 'member',
  params: { product: string; campaign?: string; tasks?: 'open' | 'done' | 'all' } = {
    product: 'mrfix',
    campaign: campaignId,
  },
) => renderScreen('Campaign', { params, answers: { ...answers, ...change }, person });

conformsToList('Campaign', { params: { product: 'mrfix', campaign: campaignId }, answers });

describe('Campaign', () => {
  it('renders KPIs, venues, tasks, audience, revisions with rests_on, work, calendar and results', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('1 placement is live.');
    expect(page.getByTestId(`venue-${venueId}`).textContent).toContain('LinkedIn');
    expect(page.getByTestId(`task-${taskOpenId}`).textContent).toContain('LinkedIn post 4');
    expect(page.queryByTestId(`task-${taskDoneId}`)).toBeNull();
    expect(page.getByTestId('audience').textContent).toContain('Small studios');
    expect(page.getByTestId(`revision-${revisionId}`).textContent).toContain(
      '212 impressions and 3 clicks for five-person office queries.',
    );
    expect(page.getByTestId(`revision-${revisionId}`).textContent).toContain('Search Console');
    expect(page.getByTestId(`revision-${discardRevisionId}`).textContent).toContain(
      'Discards the whole campaign.',
    );
    expect(page.getByTestId('work').textContent).toContain('Analyst');
    expect(page.getByTestId('calendar').textContent).toContain('LinkedIn post 4');
    expect(page.getByTestId('results').textContent).toContain('LinkedIn post 1: night before submission');
  });

  it('filters tasks via address param', async () => {
    const drawn = await draw();
    await drawn.user.click(within(page.getByTestId('tasks-filter')).getByText(/Done/));
    await drawn.settle();
    expect(drawn.address()).toContain('tasks=done');
    expect(page.getByTestId(`task-${taskDoneId}`)).not.toBeNull();
    expect(page.queryByTestId(`task-${taskOpenId}`)).toBeNull();
  });

  it('asks before discarding a campaign (DANGER) and sends confirm only after yes', async () => {
    const drawn = await draw({
      'campaign.discard': needsConfirm('Cancels open tasks for Small studios QA.'),
    });
    await drawn.user.click(page.getByTestId('discard-campaign'));
    await drawn.settle();
    expect(drawn.api.callsOf('campaign.discard').map(({ confirm }) => confirm)).toEqual([false]);
    drawn.api.answer({
      'campaign.discard': ok(sample('campaign.get', { ...campaignFull, state: 'discarded' })),
    });
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('campaign.discard').at(-1)).toMatchObject({
      input: { campaign_id: campaignId },
      confirm: true,
    });
  });

  it('accepts a regular revision and opens venue drawer calling venue.get', async () => {
    const drawn = await draw({
      'revision.accept': ok(sample('revision.get', { id: revisionId, state: 'accepted' })),
      'venue.get': ok(
        sample('venue.get', {
          id: venueId,
          name: 'LinkedIn',
          rules: [{ text: 'One post a week', source_url: null }],
        }),
      ),
    });
    await drawn.user.click(page.getByTestId(`accept-revision-${revisionId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('revision.accept').at(-1)?.input).toEqual({ revision_id: revisionId });

    await drawn.user.click(page.getByTestId(`venue-details-${venueId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('venue.get').at(-1)?.input).toEqual({ venue_id: venueId });
    expect(page.getByTestId('venue-drawer').textContent).toContain('One post a week');
  });

  it('handles loading, empty, refused and offline states', async () => {
    await draw({ 'campaign.get': stuck });
    expect(page.getByTestId('campaign-switcher')).not.toBeNull();

    await draw({ 'campaign.list': ok(sample('campaign.list', { items: [], next_cursor: null })) });
    expect(page.getByTestId('no-campaign')).not.toBeNull();

    await draw({ 'campaign.get': refused('not_found', 'Not found.') });
    expect(document.body.textContent).toContain('Not found.');

    await draw({ 'campaign.get': away });
    expect(document.body.textContent).toContain('Retry');
  });

  it('refetches on campaign events', async () => {
    const drawn = await draw();
    const before = drawn.api.callsOf('campaign.get').length;
    await drawn.event('campaign.updated');
    await drawn.settle();
    expect(drawn.api.callsOf('campaign.get').length).toBeGreaterThan(before);
  });
});
