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
import { screen as page, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfixId = fixedId('product', 'mrfix');
const venueId = fixedId('venue', 'bluesky');
const placementOneId = fixedId('placement', 'bluesky_thread');
const placementStandingId = fixedId('placement', 'bluesky_reply');
const linkOneId = fixedId('link', 'bluesky');
const unplacedLinkId = fixedId('link', 'unplaced');
const approvalOneId = fixedId('approval', 'bluesky_thread');
const standingOneId = fixedId('standing', 'hopsesh_bluesky');
const taskOneId = fixedId('task', 'hand_post');
const replyOppId = fixedId('opportunity', 'reply_one');
const now = '2027-01-12T09:00:00.000Z';
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };

type PlacementRow = DataOf<'main', 'placement.list'>['items'][number];
type PlacementFull = DataOf<'main', 'placement.get'>;
type PlacementSummary = NonNullable<DataOf<'main', 'placement.list'>['summary']>;
type LinkRow = DataOf<'main', 'link.list'>['items'][number];
type LinkStatsRow = DataOf<'main', 'link.stats'>['items'][number];
type ApprovalData = DataOf<'main', 'approval.get'>;
type TaskRow = DataOf<'main', 'task.list'>['items'][number];

const place = { id: venueId, name: 'Bluesky', network: 'bluesky', community: null };
const linkOne: LinkRow = {
  id: linkOneId,
  product: { id: mrfixId, name: 'MrFix' },
  campaign: null,
  task: { id: taskOneId, title: 'Bluesky thread' },
  placement: { id: placementOneId, url: 'https://bsky.example/post/1', state: 'live', place },
  form: 'short',
  tag: 'pl-8f2a',
  destination: 'https://mrfix.example/',
  parameters: { utm_source: 'bluesky', utm_content: 'pl-8f2a' },
  url: 'https://go.example/pl-8f2a',
  short_host: 'go.example',
  store: null,
  channel: null,
  minted: { by: dana, at: '2027-01-11T08:00:00.000Z' },
  retired: null,
};

const placementOne: PlacementRow = {
  id: placementOneId,
  product: { id: mrfixId, name: 'MrFix' },
  campaign: null,
  task_id: taskOneId,
  task_kind: null,
  opportunity_id: null,
  title: 'Bluesky thread on session hand-off',
  venue_id: venueId,
  place,
  account: { id: fixedId('account', 'bsky'), handle: '@mrfix.example', label: 'MrFix on Bluesky' },
  route: 'api',
  url: 'https://bsky.example/post/1',
  is_shared_url: false,
  parent_placement_id: null,
  is_promotional: true,
  posted_at: '2027-01-11T09:12:00.000Z',
  posted_by: dana,
  released: { how: 'item', approval_id: approvalOneId, standing_approval: null },
  state: 'live',
  verified_by: 'listener',
  live_verified_at: '2027-01-11T09:14:00.000Z',
  last_checked_at: '2027-01-12T06:00:00.000Z',
  next_check_at: '2027-01-13T06:00:00.000Z',
  differs_from_approved: false,
  removed: null,
  pull_request: null,
  link_id: linkOneId,
  link: { id: linkOneId, form: 'short', tag: 'pl-8f2a', url: 'https://go.example/pl-8f2a' },
  clicks: { value: 31, counted_by: 'platform', why_none: null },
  conversations: 2,
};

const placementStanding: PlacementRow = {
  ...placementOne,
  id: placementStandingId,
  title: 'Reply in the thread on session hand-off',
  released: {
    how: 'standing',
    approval_id: null,
    standing_approval: { id: standingOneId, kind: 'reply_api' },
  },
  clicks: { value: null, counted_by: null, why_none: 'no_link' },
  link_id: null,
  link: null,
};

const summary: PlacementSummary = {
  total: 2,
  recorded: 0,
  live: 2,
  not_found: 0,
  removed: 0,
  clicks: 31,
  conversations: 2,
  routes: [
    {
      route: 'api',
      total: 2,
      recorded: 0,
      live: 2,
      not_found: 0,
      removed: 0,
      clicks: 31,
      conversations: 2,
    },
  ],
};

const fullOne: PlacementFull = {
  ...placementOne,
  text: {
    draft_id: fixedId('draft', 'one'),
    version_id: fixedId('draft_version', 'one'),
    version: 1,
    kind: 'text',
    body: 'Three ways to move a coding-agent session to another machine.',
    fields: null,
  },
  has_live_text: true,
  suggestion_distance: null,
  capture_id: null,
  evidence: { url: 'https://bsky.example/post/1', run_id: fixedId('run', 'listener') },
  checks: [
    {
      at: '2027-01-12T06:00:00.000Z',
      found: true,
      by: 'listener',
      note: 'Public and matches approved text.',
    },
  ],
  missed_checks: 0,
  first_missed_at: null,
  whole_link: linkOne,
  replies: [],
  replies_until: '2027-02-08T09:12:00.000Z',
  recorded: { by: dana, at: '2027-01-11T09:12:00.000Z' },
  verified: { by: dana, at: '2027-01-11T09:14:00.000Z' },
  history: [
    {
      at: '2027-01-11T09:12:00.000Z',
      what: 'Posted through Bluesky API',
      from: null,
      to: 'recorded',
      by: dana,
    },
  ],
};

const approvalOne: ApprovalData = {
  id: approvalOneId,
  kind: 'item',
  state: 'approved',
  operation: 'approval.request',
  title: 'Bluesky thread on session hand-off',
  product_id: mrfixId,
  product: { id: mrfixId, name: 'MrFix' },
  campaign_id: null,
  campaign: null,
  task_id: taskOneId,
  draft_id: null,
  draft_version_id: null,
  draft_version: null,
  newer_version: null,
  record: null,
  standing_kind: null,
  text_kind: 'post',
  language: 'en',
  route: 'api',
  venue_id: venueId,
  place,
  text_tier: 'draft_ok',
  account_id: null,
  account: null,
  mailbox_id: null,
  mailbox: null,
  author_kind: 'person',
  author: dana,
  payload_hash: '9d3a0000000000000000000000000000000000000000000000000000000041c7',
  fingerprint: '9d3a 0000 41c7',
  text: null,
  sends: { total: 1, done: 1 },
  asked: { kind: 'person', by: dana, run_id: null, at: '2027-01-11T08:50:00.000Z', note: null },
  waits: null,
  second_reader: null,
  standing_approval: null,
  proposed_standing: null,
  checks: null,
  may_approve: null,
  expires_at: null,
  leaves_at: null,
  use_by: null,
  decided: { by: dana, at: '2027-01-11T08:58:00.000Z', channel: 'app', note: null },
  decision_note: null,
  used_at: '2027-01-11T09:12:00.000Z',
  refused: { at: '2027-01-11T09:12:00.000Z', reason: 'Temporary error' },
  cancelled: null,
  voided: null,
  expired_at: null,
  placement: null,
  left_until: null,
  notice: null,
  created_at: '2027-01-11T08:50:00.000Z',
  payload: {},
  check_results: [],
  position: null,
  after_yes: null,
  if_nobody: null,
  answer: { status: 'pending_approval', released_under: null },
  approver: { rule: 'any_member', members: [dana] },
};

const statsOne: LinkStatsRow = {
  link: linkOne,
  clicks: {
    value: 31,
    why_none: null,
    is_least: false,
    floor: null,
    sources: ['platform'],
    last_day: '2027-01-12',
    read_at: now,
  },
  automatic_clicks: 3,
  visits: null,
  installs: null,
};

const handTask: TaskRow = {
  id: taskOneId,
  product_id: mrfixId,
  campaign_id: null,
  plan_item_id: null,
  opportunity_id: null,
  after_task_id: null,
  kind: 'communities.launch_post',
  engine: 'communities',
  title: 'Answer in a drawing forum',
  reason: 'Fits the product.',
  state: 'needs_person',
  group: 'post_by_hand',
  route: 'by_hand',
  text_tier: 'assisted_draft',
  language: 'en',
  venue_id: venueId,
  venue: place,
  account_id: null,
  url: null,
  record: null,
  draft_id: null,
  minutes: 5,
  due_date: '2027-01-11',
  due_time: null,
  window_ends_at: null,
  moved: null,
  owner: dana,
  owner_id: dana.id,
  needs_person_at: '2027-01-11T08:00:00.000Z',
  remind_at: null,
  held_reason: null,
  gates_unmet: 0,
  completed_at: null,
  created_at: '2027-01-11T08:00:00.000Z',
  updated_at: '2027-01-11T08:00:00.000Z',
  leaves: null,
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
  'placement.list': (input) =>
    ok({
      items:
        (input as { released?: string }).released === 'standing'
          ? [placementStanding]
          : [placementOne, placementStanding],
      next_cursor: null,
      summary,
    }),
  'placement.get': () => ok(fullOne),
  'placement.reply_list': () =>
    ok(
      {
        items: [
          {
            opportunity_id: replyOppId,
            placement_id: placementOneId,
            kind: 'question',
            state: 'new',
            url: 'https://bsky.example/reply/1',
            language: 'en',
            posted_at: '2027-01-11T11:00:00.000Z',
            seen_at: '2027-01-11T11:05:00.000Z',
            task_id: null,
          },
        ],
        next_cursor: null,
      },
      {
        outside: [
          {
            from: 'Bluesky',
            source: 'https://bsky.example/reply/1',
            read_at: '2027-01-11T11:05:00.000Z',
            text: 'Does it work with Windows?',
          },
        ],
      },
    ),
  'link.list': () => ok({ items: [linkOne], next_cursor: null }),
  'link.get': () => ok(linkOne),
  'link.stats': () =>
    ok({
      items: [statsOne],
      next_cursor: null,
      window: { from: '2026-12-15', to: '2027-01-11' },
    }),
  'approval.get': () => ok(approvalOne),
  'task.list': () => ok({ items: [handTask], next_cursor: null }),
  ...extra,
});

conformsToList('Placements', {
  params: { placement: placementOneId },
  answers: baseAnswers(),
});

describe('Placements', () => {
  it('shows route figures, standing placements, and the open placement drawer', async () => {
    await renderScreen('Placements', {
      params: { placement: placementOneId },
      answers: baseAnswers(),
    });
    expect((await page.findByRole('heading', { level: 1 })).textContent).toBe(
      '2 things went out. 2 are live, 0 are waiting, 0 were removed.',
    );
    expect(await page.findByText('Does it work with Windows?')).not.toBeNull();
    expect((await page.findAllByText('pl-8f2a')).length).toBeGreaterThan(0);
  });

  it('handles loading, empty, part, refused, and failed refresh states', async () => {
    const stuckDrawn = await renderScreen('Placements', {
      answers: baseAnswers({ 'placement.list': stuck }),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Placements');
    stuckDrawn.unmount();

    const emptyDrawn = await renderScreen('Placements', {
      answers: baseAnswers({
        'placement.list': () =>
          ok({ items: [], next_cursor: null, summary: { ...summary, total: 0, live: 0, routes: [] } }),
      }),
    });
    expect(await page.findByText('Nothing has gone out in this window yet.')).not.toBeNull();
    emptyDrawn.unmount();

    const partDrawn = await renderScreen('Placements', {
      answers: baseAnswers({
        'placement.list': () =>
          ok(
            { items: [placementOne], next_cursor: null, summary },
            { part: { n: 1, of: 2, narrow: 'Filter by product' } },
          ),
      }),
    });
    expect(await page.findByText(/Showing 1 of 2/i)).not.toBeNull();
    partDrawn.unmount();

    const refusedDrawn = await renderScreen('Placements', {
      answers: baseAnswers({
        'placement.list': () => refused('role', 'Needs a member.'),
      }),
    });
    expect((await page.findAllByText('Needs a member.')).length).toBeGreaterThan(0);
    refusedDrawn.unmount();

    const brokenDrawn = await renderScreen('Placements', {
      answers: baseAnswers({
        'placement.list': broken,
      }),
    });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
    brokenDrawn.unmount();

    await renderScreen('Placements', {
      answers: baseAnswers({
        'placement.list': away,
      }),
    });
    expect((await page.findAllByText(/Could not reach/i)).length).toBeGreaterThan(0);
  });

  it('confirms DANGER operations before sending confirm: true', async () => {
    let calls = 0;
    const drawn = await renderScreen('Placements', {
      params: { placement: placementOneId },
      answers: baseAnswers({
        'placement.send_retry': (_input, meta) => {
          calls += 1;
          if (!meta.confirm) return needsConfirm('Retry sending this approved placement.');
          return ok({
            approval_id: approvalOneId,
            task_id: taskOneId,
            state: 'sending',
            use_by: '2027-01-13T09:00:00.000Z',
          });
        },
        'link.retire': (_input, meta) => {
          if (!meta.confirm) return needsConfirm('Retire short link pl-8f2a.');
          return ok({ ...linkOne, retired: { by: dana, at: now } });
        },
      }),
    });

    const retryBtn = await page.findByRole('button', { name: 'Try sending again' });
    await drawn.user.click(retryBtn);
    await waitFor(() => expect(calls).toBe(1));
    expect(drawn.api.callsOf('placement.send_retry')[0]?.confirm).toBe(false);
    expect((await page.findByRole('alertdialog')).textContent).toContain(
      'Retry sending this approved placement.',
    );

    const confirmBtn = page.getByTestId('confirm-yes');
    await drawn.user.click(confirmBtn);
    await waitFor(() => expect(calls).toBe(2));
    expect(drawn.api.callsOf('placement.send_retry')[1]?.confirm).toBe(true);
    expect(drawn.api.callsOf('placement.send_retry')[1]?.input).toEqual({ approval_id: approvalOneId });

    const retireBtn = await page.findByTestId(`retire-link-${linkOneId}`);
    await drawn.user.click(retireBtn);
    await waitFor(() => expect(drawn.api.callsOf('link.retire').length).toBe(1));
    expect(drawn.api.callsOf('link.retire')[0]?.confirm).toBe(false);
    expect((await page.findByRole('alertdialog')).textContent).toContain('Retire short link pl-8f2a.');

    await drawn.user.click(page.getByTestId('confirm-yes'));
    await waitFor(() => expect(drawn.api.callsOf('link.retire').length).toBe(2));
    expect(drawn.api.callsOf('link.retire')[1]?.confirm).toBe(true);
  });

  it('hides retry when approval is not approved and renders localized enums and evidence passage', async () => {
    await renderScreen('Placements', {
      params: { placement: placementOneId },
      answers: baseAnswers({
        'approval.get': () => ok({ ...approvalOne, state: 'used' }),
        'placement.get': () =>
          ok(
            {
              ...fullOne,
              pull_request: { number: 42, state: 'open', closes_at: null },
              evidence: { url: 'https://bsky.example/evidence/1', run_id: fixedId('run', 'listener') },
            },
            {
              outside: [
                {
                  from: '@mrfix.example',
                  source: fullOne.url,
                  read_at: now,
                  text: 'Live post text on Bluesky.',
                },
                {
                  from: 'Listener',
                  source: 'https://bsky.example/evidence/1',
                  read_at: now,
                  text: 'Captured evidence passage.',
                },
              ],
            },
          ),
      }),
    });

    expect(await page.findByText('State: Used')).not.toBeNull();
    expect(page.queryByRole('button', { name: 'Try sending again' })).toBeNull();
    expect(await page.findByText('#42 · Open')).not.toBeNull();
    expect(await page.findByText('Live text as found')).not.toBeNull();
    expect(await page.findByText('Live post text on Bluesky.')).not.toBeNull();
    expect(await page.findByText('Evidence passage')).not.toBeNull();
    expect(await page.findByText('Captured evidence passage.')).not.toBeNull();
  });

  it('passes window dates to placement.list, standing list, and placement.export, and keeps anchors unique', async () => {
    const drawn = await renderScreen('Placements', {
      params: { window: '2026-12-01..2026-12-28' },
      answers: baseAnswers({
        'placement.export': () =>
          ok({
            name: 'placements.csv',
            content_type: 'text/csv',
            size_bytes: 128,
            row_count: 2,
            link: 'https://files.example/placements.csv',
            link_expires_at: '2027-01-13T09:00:00.000Z',
          }),
      }),
    });

    await waitFor(() => expect(drawn.api.callsOf('placement.list').length).toBeGreaterThanOrEqual(2));
    for (const call of drawn.api.callsOf('placement.list')) {
      expect(call.input).toMatchObject({
        posted_from: '2026-12-01',
        posted_to: '2026-12-28',
      });
    }

    expect(page.getAllByTestId(`placement-${placementStandingId}`)).toHaveLength(1);
    expect(page.getAllByTestId(`standing-placement-${placementStandingId}`)).toHaveLength(1);
    expect(page.getByRole('columnheader', { name: 'Short-link clicks' })).not.toBeNull();
    expect(page.getByRole('columnheader', { name: 'Visits' })).not.toBeNull();
    expect(page.getByRole('columnheader', { name: 'Installs' })).not.toBeNull();
    expect(page.getAllByRole('columnheader', { name: 'State' })).toHaveLength(1);
    expect(page.getByRole('columnheader', { name: 'Actions' })).not.toBeNull();

    await drawn.user.click(await page.findByTestId('export-csv'));
    await waitFor(() =>
      expect(drawn.api.callsOf('placement.export')[0]?.input).toMatchObject({
        posted_from: '2026-12-01',
        posted_to: '2026-12-28',
        format: 'csv',
      }),
    );
  });

  it('counts only by-hand tasks and validates snooze timestamp and skip reason length', async () => {
    const apiTask: TaskRow = {
      ...handTask,
      id: fixedId('task', 'api_post'),
      title: 'Auto API task',
      route: 'api',
      group: 'approve',
    };
    const { leaves: _leaves, ...handTaskChanged } = handTask;
    const drawn = await renderScreen('Placements', {
      answers: baseAnswers({
        'task.list': () => ok({ items: [handTask, apiTask], next_cursor: null }),
        'task.skip': () =>
          ok({ ...handTaskChanged, state: 'skipped', note: null, gates: [], gates_checked_at: null }),
        'task.snooze': () =>
          ok({
            ...handTaskChanged,
            remind_at: '2027-01-15T09:00:00Z',
            note: null,
            gates: [],
            gates_checked_at: null,
          }),
      }),
    });

    expect(await page.findByText('1 by-hand task is waiting to be confirmed.')).not.toBeNull();

    // Select the by-hand task first.
    const handCard = page.getByTestId('record-by-hand');
    await drawn.user.selectOptions(page.getByRole('combobox', { name: 'Which task was it' }), taskOneId);

    // Later (snooze): empty input disables submit instead of sending null.
    await drawn.user.click(page.getByRole('button', { name: 'Not yet' }));
    expect((await page.findByTestId('hand-snooze-submit')).getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(page.getByTestId('hand-snooze-at'), '2027-01-15T09:00:00Z');
    await waitFor(() =>
      expect(page.getByTestId('hand-snooze-submit').getAttribute('aria-disabled')).not.toBe('true'),
    );
    await drawn.user.click(page.getByTestId('hand-snooze-submit'));
    await waitFor(() =>
      expect(drawn.api.callsOf('task.snooze')[0]?.input).toEqual({
        task_id: taskOneId,
        until: '2027-01-15T09:00:00Z',
      }),
    );

    // Skip: fewer than 3 chars disables submit; >= 3 chars enables it.
    await drawn.user.click(page.getByRole('button', { name: 'I decided not to' }));
    expect((await page.findByTestId('hand-skip-submit')).getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(page.getByTestId('hand-skip-reason'), 'no');
    expect(page.getByTestId('hand-skip-submit').getAttribute('aria-disabled')).toBe('true');
    expect(handCard.textContent).toContain('Enter at least 3 characters.');
    await drawn.user.type(page.getByTestId('hand-skip-reason'), 't relevant');
    await waitFor(() =>
      expect(page.getByTestId('hand-skip-submit').getAttribute('aria-disabled')).not.toBe('true'),
    );
    await drawn.user.click(page.getByTestId('hand-skip-submit'));
    await waitFor(() =>
      expect(drawn.api.callsOf('task.skip')[0]?.input).toEqual({
        task_id: taskOneId,
        reason: 'not relevant',
      }),
    );
  });

  it('discloses unknown product filter and disables write actions for viewer role', async () => {
    const unknownDrawn = await renderScreen('Placements', {
      params: { product: 'ghost' },
      answers: baseAnswers(),
    });
    expect(await page.findByText('Product "ghost" was not found.')).not.toBeNull();
    expect(unknownDrawn.api.callsOf('placement.list')).toHaveLength(0);
    unknownDrawn.unmount();

    await renderScreen('Placements', {
      person: 'viewer',
      answers: baseAnswers(),
    });
    expect((await page.findByTestId('export-csv')).getAttribute('aria-disabled')).toBe('true');
  });

  it('shows placeholder state when observability hides content', async () => {
    await renderScreen('Placements', {
      answers: baseAnswers({
        'placement.list': () =>
          ok(
            { items: [], next_cursor: null, summary: { ...summary, total: 0, live: 0, routes: [] } },
            { placeholder: [{ subject: 'Placements', level_needed: 'read' }] },
          ),
      }),
    });
    expect(await page.findByTestId('hidden-Placements')).not.toBeNull();
  });

  it('refetches on placement events and calls placement.check with exact input', async () => {
    const drawn = await renderScreen('Placements', {
      params: { placement: placementOneId },
      answers: baseAnswers({
        'placement.check': () =>
          ok({
            placement_id: placementOneId,
            state: 'live',
            asked_at: now,
            last_checked_at: '2027-01-12T06:00:00.000Z',
            next_check_at: '2027-01-13T06:00:00.000Z',
          }),
      }),
    });

    const before = drawn.api.callsOf('placement.list').length;
    await drawn.event('placement.live');
    await waitFor(() => expect(drawn.api.callsOf('placement.list').length).toBeGreaterThan(before));

    const checkBtn = await page.findByRole('button', { name: 'Check now' });
    await drawn.user.click(checkBtn);
    await waitFor(() =>
      expect(drawn.api.callsOf('placement.check')[0]?.input).toEqual({ placement_id: placementOneId }),
    );
  });

  it('lists minted links from link.list, scopes by product, shows unplaced links, and refetches on placement events', async () => {
    const unplacedLink: LinkRow = {
      ...linkOne,
      id: unplacedLinkId,
      task: null,
      placement: null,
      tag: 'pl-9x1c',
      destination: 'https://mrfix.example/pricing',
      url: 'https://go.example/pl-9x1c',
      minted: { by: dana, at: '2027-01-12T07:30:00.000Z' },
      retired: null,
    };

    const drawn = await renderScreen('Placements', {
      params: { product: 'mrfix' },
      answers: baseAnswers({
        'link.list': () => ok({ items: [linkOne, unplacedLink], next_cursor: null }),
      }),
    });

    await waitFor(() =>
      expect(drawn.api.callsOf('link.list')[0]?.input).toEqual({ limit: 50, product_id: mrfixId }),
    );
    const mintedSection = await page.findByTestId('minted-links');
    expect(within(mintedSection).getByText('Minted links')).not.toBeNull();
    expect(within(mintedSection).getByText('1 not placed yet')).not.toBeNull();

    const unplacedRow = within(mintedSection).getByTestId(`minted-link-${unplacedLinkId}`);
    expect(within(unplacedRow).getByText('pl-9x1c')).not.toBeNull();
    expect(within(unplacedRow).getByText('https://go.example/pl-9x1c')).not.toBeNull();
    expect(within(unplacedRow).getByText('https://mrfix.example/pricing')).not.toBeNull();
    expect(within(unplacedRow).getByText('Not placed yet')).not.toBeNull();
    expect(unplacedRow.textContent).toMatch(/12/);

    const placedRow = within(mintedSection).getByTestId(`minted-link-${linkOneId}`);
    expect(within(placedRow).getByText('Placed')).not.toBeNull();
    await drawn.user.click(within(placedRow).getByTestId(`open-minted-placement-${linkOneId}`));
    await waitFor(() =>
      expect(drawn.api.callsOf('placement.get')[0]?.input).toEqual({ placement_id: placementOneId }),
    );

    const beforeEvent = drawn.api.callsOf('link.list').length;
    await drawn.event('placement.live');
    await waitFor(() => expect(drawn.api.callsOf('link.list').length).toBeGreaterThan(beforeEvent));
    drawn.unmount();

    const unplacedOnlyDrawn = await renderScreen('Placements', {
      answers: baseAnswers({
        'link.stats': () =>
          ok({ items: [], next_cursor: null, window: { from: '2026-12-15', to: '2027-01-11' } }),
        'link.list': () =>
          ok({
            items: [{ ...unplacedLink, retired: { by: dana, at: now } }],
            next_cursor: null,
          }),
      }),
    });
    expect(await page.findByText('No click statistics recorded yet.')).not.toBeNull();
    expect(unplacedOnlyDrawn.api.callsOf('link.list')[0]?.input).toEqual({ limit: 50 });
    const retiredRow = await page.findByTestId(`minted-link-${unplacedLinkId}`);
    expect(within(retiredRow).getByText('Not placed yet')).not.toBeNull();
    expect(within(retiredRow).getByText('Retired')).not.toBeNull();
    unplacedOnlyDrawn.unmount();

    const unknownDrawn = await renderScreen('Placements', {
      params: { product: 'ghost' },
      answers: baseAnswers(),
    });
    await page.findByText('Product "ghost" was not found.');
    expect(unknownDrawn.api.callsOf('link.list')).toHaveLength(0);
  });
});
