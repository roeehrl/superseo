import { agentRowSchema } from '@superseo/api-contract/ops/main/agent';
import { approvalSchema } from '@superseo/api-contract/ops/main/approval';
import { decisionSchema } from '@superseo/api-contract/ops/main/decision';
import { metricValueSchema } from '@superseo/api-contract/ops/main/metric';
import { noticeSchema } from '@superseo/api-contract/ops/main/notification';
import { placementSchema } from '@superseo/api-contract/ops/main/placement';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { queueTaskSchema } from '@superseo/api-contract/ops/main/queue';
import { sampleShareSchema } from '@superseo/api-contract/ops/main/sample';
import { releasedItemSchema, standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import { taskListedSchema } from '@superseo/api-contract/ops/main/task';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { fireEvent, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { record, sample } from '../ApprovalDetail/sample.ts';
import type { Group, Other, Task } from './parts/today.ts';
import { startOfYesterday } from './parts/today.ts';

const mrfix = fixedId('product', 'mrfix');
const pad = fixedId('product', 'pad');
const weekly = fixedId('standing', 'weekly');
const paused = fixedId('standing', 'paused');
const left = fixedId('approval', 'left');
const later = fixedId('approval', 'later');
const wave = fixedId('approval', 'wave');
const heldBack = fixedId('approval', 'held');
const thread = fixedId('task', 'thread');
const code = fixedId('task', 'code');
const missed = fixedId('task', 'missed');
const brief = fixedId('draft', 'brief');
const session = fixedId('session', 'console');
const handoff = fixedId('handoff', 'console');
const gate = fixedId('gate', 'rules');
const stopNotice = fixedId('notice', 'stop');
const decided = `insight:${fixedId('insight', 'one')}` as const;
const waiting = `lesson:${fixedId('lesson', 'two')}` as const;
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };

const move = {
  words: 'Answer the request that waits.',
  operation: 'approval.give',
  record: { kind: 'approval', id: wave },
};
const stop = {
  product_id: mrfix,
  stream: 'email',
  name: 'Email outreach of MrFix',
  why: 'approvals_run_out' as const,
  at: '2027-01-14T09:00:00.000Z',
  move,
};
const dates = { runs_alone_until: '2027-02-01T09:00:00.000Z', first_stop_at: stop.at, first_stop: stop };
const runway = {
  time_zone: 'UTC',
  ...dates,
  products: [{ product_id: mrfix, key: 'mrfix', name: 'MrFix', ...dates, streams: [] }],
};

const standing = record(standingApprovalSchema, {
  id: weekly,
  state: 'active',
  sentence: 'Weekly notes on Bluesky.',
  ends_at: '2027-02-01T09:00:00.000Z',
  went_out: { count: 11, last_at: '2027-01-11T14:00:00.000Z' },
  leaves_later: 1,
});
const pausedOne = record(standingApprovalSchema, {
  id: paused,
  state: 'paused',
  sentence: 'Notes on Mastodon.',
  ends_at: '2027-02-01T09:00:00.000Z',
  paused: {
    at: '2027-01-09T09:00:00.000Z',
    by: null,
    reason: null,
    trip: null,
    says: 'Two posts were removed there.',
    record: null,
    resume_refused_while: null,
    rule_read_at: null,
  },
  left_until: { until: '2027-01-14T12:00:00.000Z', by: dana },
});

const task = (id: string, change: Partial<Task>): Task =>
  record(queueTaskSchema, {
    id,
    product_id: pad,
    state: 'needs_person',
    title: 'Answer a question in r/ipad',
    reason: 'They ask what Pad does.',
    due_date: '2027-01-12',
    minutes: 5,
    ...change,
  });
const threadTask = task(thread, {
  route: 'by_hand',
  text_tier: 'assisted_draft',
  url: 'https://www.reddit.com/r/ipad/comments/1',
  draft_id: brief,
  draft_kind: 'brief',
  points: ['Say that you make Pad.'],
  pace_left: { account_today: 1, account_this_week: 2, place: { left: 1, of: 2, days: 7 } },
});
const codeTask = task(code, {
  title: 'Merge the pull request',
  url: 'https://github.com/codonic/site/pull/4',
});

const question: Extract<Other, { what: 'question' }> = {
  what: 'question',
  id: 'price',
  title: 'Is the price per seat public?',
  product_id: mrfix,
  minutes: 1,
  claim: 'The price of a seat',
  choices: ['Yes, it is public', 'Never say it'],
  answer_by: null,
  went_on: true,
  drafts: [{ id: fixedId('draft', 'went'), title: 'Comparison page' }],
};
const groups: Group[] = [
  {
    key: 'approve',
    name: 'Approve',
    optional: false,
    tasks: [],
    others: [
      {
        what: 'approval',
        id: wave,
        title: 'Second wave of emails',
        product_id: mrfix,
        minutes: 6,
        task_id: null,
        venue: null,
        route: 'api',
        text_tier: null,
        approval: {
          id: wave,
          operation: 'outreach.sequence_start',
          waits_because: 'no_standing',
          waits_check: null,
          second_reader_reason: null,
          held_under_id: null,
          asked_at: '2027-01-12T07:00:00.000Z',
          expires_at: '2027-01-19T07:00:00.000Z',
        },
      },
    ],
  },
  { key: 'post_by_hand', name: 'Post by hand', optional: true, tasks: [threadTask], others: [] },
  {
    key: 'unblock',
    name: 'Would move faster with you',
    optional: false,
    tasks: [codeTask],
    others: [
      {
        what: 'handoff',
        id: handoff,
        title: 'Play Console asks for a code',
        product_id: pad,
        minutes: 1,
        task_id: null,
        assigned_to: null,
        route: null,
        text_tier: null,
        handoff: {
          id: handoff,
          session_id: session,
          reason: 'sms_code',
          detail: 'The code came by SMS to your phone.',
          state: 'open',
          opened_at: '2027-01-12T08:40:00.000Z',
          lapses_at: '2027-01-12T09:40:00.000Z',
        },
      },
      question,
      {
        what: 'gate',
        id: gate,
        title: 'Post in the weekly thread',
        product_id: pad,
        minutes: null,
        task_id: thread,
        gate: {
          id: gate,
          key: 'person',
          says: 'You looked at the rules',
          state: 'unknown',
          needs: 'Open the page and look.',
          opens_on: null,
          value: null,
          record: null,
          evidence: null,
          checked_at: null,
          answered_by: null,
        },
      },
    ],
  },
];
const queue = {
  day: '2027-01-12',
  member_id: null,
  groups,
  week: { from: '2027-01-11', to: '2027-01-17', tasks: 3, by_itself: 1, faster_with_you: 2, first: [] },
};

const released = (id: string, change: object) =>
  record(releasedItemSchema, {
    id,
    kind: 'standing',
    state: 'used',
    title: 'The weekly note',
    route: 'api',
    ...change,
  });
const counted = { left: 11, leaves_later: 1, cancelled: 0, held: 0 };
const ref = { id: weekly, kind: 'post_api' as const, sentence: 'Weekly notes on Bluesky.' };

const metric = (key: string, product_id: string, change: object) => ({
  ...record(metricValueSchema, {
    metric: key,
    name: key === 'search.clicks' ? 'Search clicks' : key,
    product_id,
    window: { from: '2026-12-15', to: '2027-01-11' },
    source: 'Search Console',
    last_day: '2027-01-09',
    ...change,
  }),
  series: null,
});

const product = (id: string, key: string, name: string) => record(productRowSchema, { id, key, name });

const sampleOrg = {
  org_id: fixedId('org', 'codonic'),
  name: 'Codonic',
  plan: 'starter',
  time_zone: 'UTC',
  default_language: 'en',
  other_languages: ['he'],
  created_at: '2027-01-01T00:00:00.000Z',
  pauses: {
    agents: { is_on: false, changed_by: null, changed_at: null },
    outbound: { is_on: false, changed_by: null, changed_at: null },
  },
  platform_stops: [],
};

const sampleSettings = {
  general: {
    time_zone: 'UTC',
    default_language: 'en',
    other_languages: ['he'],
    reminder_times: [],
    lesson_review: 'review' as const,
    share_lessons: false,
  },
  approver_rule: 'any_member' as const,
  approval_expiry_days: 7,
  default_wait_hours: 72,
  backup_person: null,
  signin_from_vault: false,
  kept: [],
  level: { ceiling: 'full' as const, own: null, subjects: [] },
  autonomy: [],
  breakpoints: [],
  route_overrides: [],
};

const sampleBudget = {
  budgets: [],
  spent: { day_micros: 0, month_micros: 0 },
  by_product: [],
  days: [],
  run_defaults: [],
  plan_day_limit_micros: 50_000_000,
  reserve_percent: 10,
  time_zone: 'UTC',
  read_at: '2027-01-12T09:00:00.000Z',
};

const answers: Answers<'main'> = {
  'queue.runway_get': ok(runway),
  'notification.list': ok({
    items: [
      record(noticeSchema, {
        id: stopNotice,
        urgency: 'stop',
        can_leave: true,
        text: { ...record(noticeSchema, {}).text, subject: 'Mastodon paused itself' },
        at: '2027-01-09T09:00:00.000Z',
      }),
    ],
    next_cursor: null,
    counts: { new: 0, open: { stop: 1, needs_you: 0 } },
  }),
  'standing.list': ok({
    items: [standing, pausedOne],
    next_cursor: null,
    counts: { proposed: 0, active: 1, paused: 1, ended: 0, declined: 0 },
    approver: { rule: 'any_member', members: [] },
    choices: null,
  }),
  'browser.handoff_list': ok({ items: [], next_cursor: null }),
  'standing.release_list': ({ standing_approval_id, state }) =>
    ok({
      items:
        standing_approval_id !== weekly
          ? []
          : state === 'leaves_later'
            ? [
                released(later, {
                  title: 'A reply that has not left',
                  state: 'approved',
                  release_state: 'leaves_later',
                  leaves_at: '2027-01-12T14:20:00.000Z',
                }),
              ]
            : [
                released(left, {
                  left_at: '2027-01-11T14:00:00.000Z',
                  placement: {
                    id: fixedId('placement', 'note'),
                    state: 'live',
                    url: 'https://bsky.app/1',
                    posted_at: '2027-01-11T14:00:00.000Z',
                    seen_live_at: '2027-01-11T14:05:00.000Z',
                    last_checked_at: null,
                    removed: null,
                  },
                }),
              ],
      next_cursor: null,
      standing_approval: ref,
      counts: counted,
    }),
  'placement.list': ok({
    items: [
      record(placementSchema, {
        id: fixedId('placement', 'guide'),
        title: 'Guide: iPad as a pen tablet',
        route: 'by_hand',
        state: 'live',
        posted_by: dana,
        posted_at: '2027-01-11T12:00:00.000Z',
        released: { how: 'by_hand', approval_id: null, standing_approval: null },
        clicks: { value: 12, counted_by: 'platform', why_none: null },
      }),
      record(placementSchema, {
        id: fixedId('placement', 'note'),
        title: 'By itself, and listed above',
        released: { how: 'standing', approval_id: left, standing_approval: { id: weekly, kind: 'post_api' } },
      }),
    ],
    next_cursor: null,
    summary: null,
  }),
  'approval.list': ok({
    items: [
      record(approvalSchema, {
        id: heldBack,
        title: 'A note that a check held',
        waits: {
          because: 'check',
          says: 'It names a rival.',
          check: null,
          breakpoint: null,
          held_under: ref,
        },
      }),
      record(approvalSchema, { id: wave, title: 'Second wave of emails', waits: null }),
    ],
    next_cursor: null,
    summary: null,
    approver: { rule: 'any_member', members: [] },
  }),
  'queue.get': ok(queue),
  'decision.list': ({ state }) =>
    ok({
      items:
        state === 'waiting'
          ? [
              record(decisionSchema, {
                id: waiting,
                record_kind: 'org_lesson',
                title: 'Keep notes short',
                default_action: 'apply',
                answer_by: '2027-01-14T09:00:00.000Z',
              }),
            ]
          : [
              record(decisionSchema, {
                id: decided,
                state: 'decided_by_default',
                title: 'Write the comparison page',
                record_kind: 'plan_item',
                default_action: null,
                defaulted_at: '2027-01-12T03:00:00.000Z',
                can_undo: true,
              }),
            ],
      next_cursor: null,
      waiting: 1,
      decided_by_default: 1,
      default_wait_hours: 72,
    }),
  'metric.query': ok({
    items: [
      metric('search.clicks', mrfix, { value: 1840, percent_change: 0.12, state: 'ok' }),
      metric('search.clicks', pad, { value: null, state: 'no_data', state_text: 'Nothing is read yet.' }),
      metric('play.installs', pad, { value: 612, difference: -4, state: 'ok', name: 'Installs' }),
      metric('github.stars', pad, { value: null, state: 'not_connected' }),
      metric('conversations.started', mrfix, { value: null, state: 'not_connected', name: 'Conversations' }),
    ],
    next_cursor: null,
    window: { from: '2026-12-15', to: '2027-01-11' },
    previous_window: null,
  }),
  'sample.share': ok(
    sample('sample.share', {
      items: [
        record(sampleShareSchema, {
          product_id: mrfix,
          metric: 'answers.named',
          engine: null,
          value: 0.27,
          low: 0.21,
          high: 0.34,
          base: 392,
          count: 106,
        }),
        record(sampleShareSchema, { product_id: mrfix, metric: 'answers.named', engine: 'chatgpt' }),
      ],
    }),
  ),
  'agent.list': ok({
    items: [
      record(agentRowSchema, {
        id: fixedId('agent', 'mrfix'),
        kind: 'supervisor',
        name: 'MrFix supervisor',
        state: 'working',
        runs: [
          {
            ...emptyRun(),
            agent_name: 'Outreach',
            what: 'Writes replies to 2 studios',
            started_at: '2027-01-12T08:56:00.000Z',
          },
        ],
        today: {
          cost_micros: 1_840_000,
          runs: 3,
          model_calls: 9,
          budget_micros: 6_000_000,
          subagents: [],
        },
      }),
    ],
    day_started_at: '2027-01-12T00:00:00.000Z',
    read_at: '2027-01-12T09:00:00.000Z',
  }),
  'queue.calendar': ok(
    sample('queue.calendar', {
      today: '2027-01-12',
      days: [
        {
          date: '2027-01-11',
          tasks: [record(taskListedSchema, { id: missed, title: 'A post nobody made', state: 'not_posted' })],
          leaving: [],
          gates: [],
          readings: [],
          moves: [],
          dated_changes: [],
        },
        {
          date: '2027-01-14',
          tasks: [
            record(taskListedSchema, {
              id: fixedId('task', 'show'),
              title: 'Show HN',
              product_id: pad,
              state: 'held',
              held_reason: 'The release is not tagged.',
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
  'task.get': ok(
    sample('task.get', {
      id: thread,
      steps: [{ says: 'Open the thread', url: 'https://www.reddit.com/r/ipad/comments/1' }],
      after: ['The Listener reads the answers.'],
      note: 'They use Windows.',
    }),
    {
      outside: [
        {
          from: 'penfan',
          source: 'https://www.reddit.com/r/ipad/comments/1',
          read_at: '2027-01-12T06:00:00.000Z',
          text: 'Does pressure work?',
        },
      ],
    },
  ),
  'product.list': ok({
    items: [product(pad, 'pad', 'Pad'), product(mrfix, 'mrfix', 'MrFix')],
    next_cursor: null,
  }),
  'org.get': ok(sampleOrg),
  'org.update': (input) =>
    ok({
      ...sampleOrg,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.time_zone !== undefined ? { time_zone: input.time_zone } : {}),
      ...(input.default_language !== undefined ? { default_language: input.default_language } : {}),
    }),
  'settings.get': ok(sampleSettings),
  'settings.update': (input) =>
    ok({
      general: {
        ...sampleSettings.general,
        ...(input.other_languages !== undefined ? { other_languages: input.other_languages } : {}),
      },
      level: sampleSettings.level,
    }),
  'budget.get': ok(sampleBudget),
  'budget.set': (input) =>
    ok({
      budget:
        input.amount_micros === null
          ? null
          : {
              id: fixedId('budget', input.period),
              subject: input.subject,
              subject_id: input.subject_id ?? null,
              name: 'Organization',
              product_id: null,
              period: input.period,
              amount_micros: input.amount_micros,
              spent_micros: 0,
              left_micros: input.amount_micros,
              percent: 0,
              state: 'open',
              period_starts_at: '2027-01-12T00:00:00.000Z',
              period_ends_at: '2027-01-13T00:00:00.000Z',
              pace_micros: 0,
              set_by: dana,
              set_at: '2027-01-12T09:00:00.000Z',
            },
    }),
  'notification.pref_get': ok({ switches: [], push_devices: 0 }),
  'notification.test_send': ok({ devices: [] }),
  'connection.list': ok({ items: [], next_cursor: null }),
};

function emptyRun() {
  return record(agentRowSchema.shape.runs.element, { id: fixedId('run', 'one') });
}

type Drawn = Awaited<ReturnType<typeof renderScreen<'Main'>>>;
type Params = { group?: 'approve' | 'by_hand' | 'unblock'; product?: string; setup?: boolean };
const draw = (
  more: Answers<'main'> = {},
  params: Params = {},
  person: 'viewer' | 'member' | 'admin' = 'member',
) => renderScreen('Main', { params, answers: { ...answers, ...more }, person });
const at = (anchor: string) => page.getByTestId(anchor);
const press = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(at(anchor));
  await drawn.settle();
};
const text = () => document.body.textContent ?? '';
const changed = (id: string, more: object = {}) => ok(sample('task.skip', { id, ...more }));

conformsToList('Main', { answers });

describe('what runs alone', () => {
  it('leads with the date and never with a count', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Runs alone until Mon 1 Feb');
    expect(at('runs-alone')).not.toBeNull();
  });

  it('names the first stop, why, and where it is moved', async () => {
    await draw();
    const first = at('first-stop');
    expect(first.textContent).toContain('First stop: Thu 14 Jan');
    expect(first.textContent).toContain('Email outreach of MrFix');
    expect(first.textContent).toContain('What has your yes is used up then.');
    expect(first.textContent).toContain('Answer the request that waits.');
    expect(at('move-stop').getAttribute('href')).toBe(`/approvals/${wave}`);
  });

  it.each([
    ['standing_approval', '/standing/'],
    ['mailbox', '/mailboxes'],
    ['connection', '/connections'],
    ['product', '/agents/control'],
    ['campaign', '/p/mrfix/plan'],
  ])('leads to the page of a %s', async (kind, address) => {
    const other = { ...stop, move: { ...move, record: { kind, id: weekly } } };
    await draw({ 'queue.runway_get': ok({ ...runway, first_stop: other }) });
    expect(at('move-stop').getAttribute('href')).toContain(address);
  });

  it('says what stopped, and who left it until when', async () => {
    const drawn = await draw({
      'notification.snooze': ok(sample('notification.snooze', { id: stopNotice })),
    });
    expect(at('stopped').textContent).toContain('Mastodon paused itself');
    const one = at(`paused-${paused}`);
    expect(one.textContent).toContain('Two posts were removed there.');
    expect(one.textContent).toContain('Dana Reyes');
    expect(one.textContent).toContain('Thu 14 Jan');
    await drawn.press(/^Leave it until/);
    fireEvent.change(at('stopped').querySelector('input') as HTMLInputElement, {
      target: { value: '2027-01-15' },
    });
    await drawn.press(/^Leave it$/);
    expect(drawn.api.callsOf('notification.snooze')[0]?.input).toEqual({
      notification_id: stopNotice,
      until: '2027-01-15',
    });
  });

  it('offers what is proposed while none is given', async () => {
    await draw({
      'standing.list': ok({
        items: [{ ...standing, state: 'proposed' }],
        next_cursor: null,
        counts: { proposed: 1, active: 0, paused: 0, ended: 0, declined: 0 },
        approver: { rule: 'any_member', members: [] },
        choices: null,
      }),
    });
    expect(at('proposed').textContent).toContain('Weekly notes on Bluesky.');
    expect(within(at('proposed')).getAllByRole('link')[0]?.getAttribute('href')).toBe(`/standing/${weekly}`);
    expect(at('went-out').textContent).toContain('Nothing goes out by itself yet.');
  });
});

describe('what went out', () => {
  it('names the place, the standing approval, and whether it was seen', async () => {
    const drawn = await draw();
    const one = at(`released-${left}`);
    expect(one.textContent).toContain('left Mon 11 Jan, 14:00');
    expect(one.textContent).toContain('seen live Mon 11 Jan, 14:05');
    expect(one.textContent).toContain('Weekly notes on Bluesky.');
    expect(at('went-out').textContent).toContain('11 in all');
    expect(drawn.api.callsOf('standing.release_list')[0]?.input).toMatchObject({
      since: '2027-01-11T00:00:00.000Z',
    });
    expect(at('all-by-itself').getAttribute('href')).toBe('/standing');
  });

  it('stops what has not left yet', async () => {
    const drawn = await draw({ 'approval.cancel': ok(record(approvalSchema, { id: later })) });
    expect(at(`leaves-${later}`).textContent).toContain('Leaves Tue 12 Jan, 14:20');
    await press(drawn, `stop-${later}`);
    expect(drawn.api.callsOf('approval.cancel')[0]?.input).toEqual({ approval_id: later });
    expect(text()).toContain('Stopped. It waits for a yes now.');
  });

  it('keeps apart what a person did, and what was held for one', async () => {
    await draw();
    expect(at('by-a-person').textContent).toContain('Guide: iPad as a pen tablet');
    expect(at('by-a-person').textContent).toContain('posted by Dana Reyes');
    expect(at('by-a-person').textContent).toContain('12 clicks');
    expect(at('by-a-person').textContent).not.toContain('By itself, and listed above');
    expect(at(`held-${heldBack}`).textContent).toContain('It names a rival.');
    expect(page.queryByTestId(`held-${wave}`)).toBeNull();
  });
});

describe('the queue', () => {
  it('has three groups, each with its count, and no total of minutes', async () => {
    await draw();
    expect(at('queue-head').textContent).toContain('none of them stops the rest');
    expect(at('groups').textContent).toContain('All 6');
    expect(at('queue-approve').textContent).toContain('No standing approval covers it.');
    expect(at('queue-approve').textContent).toContain('6 min');
    expect(at('queue-post_by_hand').textContent).toContain('Optional');
    expect(text()).not.toContain('13 min');
  });

  it('shows one group alone, in the address', async () => {
    const drawn = await draw();
    await drawn.user.click(within(at('groups')).getByText(/^Post by hand/));
    await drawn.settle();
    expect(drawn.address()).toBe('/today?group=by_hand');
    expect(page.queryByTestId('queue-approve')).toBeNull();
    expect(at('queue-post_by_hand')).not.toBeNull();
  });

  it('starts at the first task, and leads each row to its page', async () => {
    await draw();
    expect(at('start-queue').getAttribute('href')).toBe(`/approvals/${wave}?walk=queue`);
    expect(at(`review-${wave}`).getAttribute('href')).toBe(`/approvals/${wave}`);
    expect(at(`write-${thread}`).textContent).toBe('Read the brief');
    expect(at(`write-${thread}`).getAttribute('href')).toContain(brief);
    expect(at(`take-over-${handoff}`).getAttribute('href')).toBe(`/sessions/${session}`);
    expect(at(`look-${gate}`).getAttribute('href')).toBe('/calendar?product=pad');
  });

  it('says of a post by hand what to say and what room is left', async () => {
    await draw();
    const row = at(`task-${thread}`);
    expect(row.textContent).toContain('Say that you make Pad.');
    expect(row.textContent).toContain('1 more today and 2 more this week');
    expect(row.textContent).toContain('1 of 2 left in 7 days');
    expect(row.textContent).toContain('5 min');
  });

  it('shows the thread as outside text, the steps and what follows', async () => {
    const drawn = await draw();
    expect(drawn.api.callsOf('task.get')).toHaveLength(0);
    await press(drawn, `expand-${thread}`);
    const more = at(`more-${thread}`);
    expect(more.textContent).toContain('Does pressure work?');
    expect(more.textContent).toContain('Open the thread');
    expect(more.textContent).toContain('The Listener reads the answers.');
    expect(more.textContent).toContain('They use Windows.');
  });

  it('names what a hand-off asks and the last try of it', async () => {
    const drawn = await draw();
    expect(at(`handoff-${handoff}`).textContent).toContain('Left alone, it closes at 09:40');
    drawn.api.answer({
      'browser.handoff_list': ok({
        items: [
          {
            ...(sample('browser.handoff_assign', { id: handoff, session_id: session }) as object),
            try_number: 3,
            tries_most: 3,
            product_id: pad,
            task: null,
            account: null,
            place: null,
          } as never,
        ],
        next_cursor: null,
      }),
    });
    await drawn.event('handoff.opened', { kind: 'handoff', id: handoff });
    expect(at(`handoff-${handoff}`).textContent).toContain('This is the last try.');
  });

  it('says of a post nobody made that it blocked nothing, and takes it up again', async () => {
    const drawn = await draw({ 'task.reopen': ok(sample('task.reopen', { id: missed })) });
    expect(at(`not-posted-${missed}`).textContent).toContain('It blocked nothing');
    await press(drawn, `reopen-${missed}`);
    expect(drawn.api.callsOf('task.reopen')[0]?.input).toEqual({ task_id: missed });
  });
});

describe('the acts on a task', () => {
  it('records a post by its address, with the limits it went over', async () => {
    const drawn = await draw({
      'placement.record': ok(
        sample('placement.record', {
          over_pace: [{ limit: 'account_day', says: 'That is one more than a day allows.' }],
          tasks_held: 2,
        }),
      ),
    });
    await press(drawn, `posted-${thread}`);
    expect(at('ask-act').getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(at('ask-url'), 'https://www.reddit.com/r/ipad/comments/1/a');
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('placement.record')[0]?.input).toEqual({
      url: 'https://www.reddit.com/r/ipad/comments/1/a',
      task_id: thread,
    });
    expect(at('told').textContent).toContain('That is one more than a day allows. 2 tasks wait now.');
    expect(page.queryByTestId('ask')).toBeNull();
  });

  it('skips with a reason, and takes it back', async () => {
    const drawn = await draw({ 'task.skip': changed(thread), 'task.reopen': ok(sample('task.reopen', {})) });
    await press(drawn, `skip-${thread}`);
    expect(at('ask-act').getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(at('ask-reason'), 'Too old');
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('task.skip')[0]?.input).toEqual({ task_id: thread, reason: 'Too old' });
    expect(at('told').textContent).toContain('Skipped: Answer a question in r/ipad');
    await press(drawn, 'reopen');
    expect(drawn.api.callsOf('task.reopen')[0]?.input).toEqual({ task_id: thread });
    expect(text()).toContain('It is in the queue again.');
  });

  it('comes back at the time that was shown', async () => {
    const drawn = await draw({
      'task.snooze': ok(sample('task.snooze', { remind_at: '2027-01-13T09:00:00.000Z' })),
    });
    await press(drawn, `remind-${thread}`);
    await drawn.user.click(page.getByText('Tomorrow'));
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('task.snooze')[0]?.input).toEqual({
      task_id: thread,
      until: '2027-01-13T09:00:00.000Z',
    });
    expect(at('told').textContent).toContain('It comes back Wed 13 Jan, 09:00.');
  });

  it('is done with words or with none', async () => {
    const drawn = await draw({ 'task.complete': ok(sample('task.complete', { id: code })) });
    await press(drawn, `done-${code}`);
    await drawn.user.type(at('ask-found'), 'Merged');
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('task.complete')[0]?.input).toEqual({
      task_id: code,
      proof: { answer: 'Merged' },
    });
    await press(drawn, `done-${code}`);
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('task.complete')[1]?.input).toEqual({ task_id: code });
  });

  const only = (one: Task): Answers<'main'> => ({
    'queue.get': ok({
      ...queue,
      groups: groups.map((g) => (g.key === 'unblock' ? { ...g, tasks: [one] } : g)),
    }),
    'task.complete': ok(sample('task.complete', { id: code })),
  });

  it('asks the day an experiment was started', async () => {
    const drawn = await draw(only({ ...codeTask, kind: 'stores.listing_experiment' }));
    await press(drawn, `done-${code}`);
    fireEvent.change(at('ask-day').querySelector('input') as HTMLInputElement, {
      target: { value: '2027-01-11' },
    });
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('task.complete')[0]?.input).toEqual({
      task_id: code,
      proof: { started_on: '2027-01-11' },
    });
  });

  it('asks the labels that a maintainer accepts', async () => {
    const drawn = await draw(only({ ...codeTask, kind: 'oss.first_issues' }));
    await press(drawn, `done-${code}`);
    expect(at('ask-act').getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(at('ask-found'), { target: { value: '12: good first issue, docs\n#14: docs' } });
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('task.complete')[0]?.input).toEqual({
      task_id: code,
      proof: {
        issues: [
          { number: 12, add: ['good first issue', 'docs'] },
          { number: 14, add: ['docs'] },
        ],
      },
    });
  });

  it('needs words where a list was read', async () => {
    const drawn = await draw(only({ ...codeTask, kind: 'outreach.list_review' }));
    await press(drawn, `done-${code}`);
    expect(at('ask-act').getAttribute('aria-disabled')).toBe('true');
  });

  it('changes its day, and cancels it with a reason', async () => {
    const drawn = await draw({
      'task.update': ok(sample('task.update', {})),
      'task.cancel': ok(sample('task.cancel', {})),
    });
    await press(drawn, `expand-${thread}`);
    await press(drawn, `change-${thread}`);
    fireEvent.change(at('ask-day').querySelector('input') as HTMLInputElement, {
      target: { value: '2027-01-15' },
    });
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('task.update')[0]?.input).toMatchObject({
      task_id: thread,
      due_date: '2027-01-15',
    });
    await press(drawn, `cancel-${thread}`);
    await drawn.user.type(at('ask-reason'), 'Not ours');
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('task.cancel')[0]?.input).toEqual({ task_id: thread, reason: 'Not ours' });
  });

  it('answers a question, and names the drafts that went on', async () => {
    const drawn = await draw({
      'product.question_answer': ok(sample('product.question_answer', { product_id: mrfix })),
    });
    expect(at('question-price').textContent).toContain('One draft went on without it');
    expect(at('question-price').textContent).toContain('Comparison page');
    await press(drawn, 'answer-price');
    await drawn.user.click(page.getByText('Never say it'));
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('product.question_answer')[0]?.input).toEqual({
      product_id: mrfix,
      question_id: 'price',
      answer: 'Never say it',
    });
    expect(at('told').textContent).toContain('Answered. The question is closed.');
  });

  it('adds a task of the person', async () => {
    const drawn = await draw({ 'task.create': ok(sample('task.create', { title: 'Write to Lin' })) });
    await press(drawn, 'add-task');
    await drawn.user.type(at('ask-title'), 'Write to Lin');
    await drawn.user.type(at('ask-reason'), 'She asked');
    await drawn.user.click(page.getByText('A person, to finish it'));
    await press(drawn, 'ask-act');
    expect(drawn.api.callsOf('task.create')[0]?.input).toMatchObject({
      product_id: mrfix,
      title: 'Write to Lin',
      why: 'She asked',
      due_date: '2027-01-12',
      kind: 'other',
      group: 'unblock',
    });
    expect(at('told').textContent).toContain('Added: Write to Lin');
  });

  it('prepares the queue again, and names a product left out', async () => {
    const drawn = await draw({
      'queue.refresh': ok({
        products: [{ id: pad, name: 'Pad' }],
        left_out: [{ id: mrfix, name: 'MrFix', why: 'It is paused.' }],
        asked_at: '2027-01-12T09:00:00.000Z',
      }),
    });
    await press(drawn, 'prepare-again');
    expect(drawn.api.callsOf('queue.refresh')[0]?.input).toEqual({});
    expect(text()).toContain('The queue is prepared again for Pad.');
    expect(text()).toContain('MrFix: It is paused.');
  });

  it('keeps what was typed where the server refuses, and through an event', async () => {
    const drawn = await draw({ 'task.skip': refused('state', 'It is done already.') });
    await press(drawn, `skip-${thread}`);
    await drawn.user.type(at('ask-reason'), 'Too old');
    await drawn.event('task.done', { kind: 'task', id: thread });
    await press(drawn, 'ask-act');
    expect(at('ask').textContent).toContain('It is done already.');
    expect((at('ask-reason') as HTMLTextAreaElement).value).toBe('Too old');
  });

  it('says to a viewer what they need', async () => {
    const drawn = await draw({}, {}, 'viewer');
    await press(drawn, `skip-${thread}`);
    expect(at('ask-act').getAttribute('aria-disabled')).toBe('true');
    expect(at('ask').textContent).toContain('Needs');
  });
});

describe('decided without a person', () => {
  it('is undone, and says what is decided next and when', async () => {
    const drawn = await draw({ 'decision.undo': ok(sample('decision.undo', { id: decided })) });
    const one = at(`decided-${decided}`);
    expect(one.textContent).toContain('Accepted automatically');
    expect(at(`waits-${waiting}`).textContent).toContain('Thu 14 Jan, 09:00');
    expect(at(`waits-${waiting}`).textContent).toContain(
      'If nobody answers by then, the platform applies it.',
    );
    await drawn.user.click(within(one).getByRole('button', { name: /Undo/ }));
    await drawn.settle();
    expect(drawn.api.callsOf('decision.undo')[0]?.input).toEqual({ decision_id: decided });
    expect(drawn.api.callsOf('decision.list')[0]?.input).toMatchObject({
      defaulted_since: '2027-01-11T00:00:00.000Z',
    });
  });

  it('shows the first of a long list, and then all of it', async () => {
    const ids = Array.from({ length: 6 }, (_, index) => `insight:${fixedId('next', `${index}`)}`);
    const drawn = await draw({
      'decision.list': ({ state }) =>
        ok({
          items:
            state === 'waiting'
              ? ids.map((id) =>
                  record(decisionSchema, {
                    id,
                    default_action: 'accept',
                    answer_by: '2027-01-14T09:00:00.000Z',
                  }),
                )
              : [],
          next_cursor: null,
          waiting: state === 'waiting' ? 6 : 0,
          decided_by_default: 0,
          default_wait_hours: 24,
        }),
    });
    expect(page.queryByTestId(`waits-${ids[5]}`)).toBeNull();
    expect(at('decides-next').textContent).toContain('Showing 4 of 6');
    await press(drawn, 'decides-all');
    expect(at(`waits-${ids[5]}`)).not.toBeNull();
    expect(page.queryByTestId('decides-all')).toBeNull();
  });

  it('links each waiting decision record kind to its owning screen', async () => {
    const kinds = [
      { kind: 'plan_item', expected: `/p/mrfix/plan/${fixedId('d', 'plan_item')}` },
      { kind: 'campaign', expected: `/p/mrfix/campaigns/${fixedId('d', 'campaign')}` },
      { kind: 'audience', expected: '/p/mrfix/profile' },
      { kind: 'product_profile', expected: '/p/mrfix/profile' },
      { kind: 'prompt_set', expected: '/p/mrfix/answers' },
      { kind: 'revision', expected: `/revisions/${fixedId('d', 'revision')}` },
      { kind: 'org_lesson', expected: `/lessons/${fixedId('d', 'org_lesson')}` },
    ] as const;
    const drawn = await draw({
      'decision.list': ({ state }) =>
        ok({
          items:
            state === 'waiting'
              ? kinds.map(({ kind }) =>
                  record(decisionSchema, {
                    id: `${kind}:${fixedId('d', kind)}`,
                    record_kind: kind,
                    record_id: fixedId('d', kind),
                    product_id: mrfix,
                    default_action: 'accept',
                    answer_by: '2027-01-14T09:00:00.000Z',
                  }),
                )
              : [],
          next_cursor: null,
          waiting: state === 'waiting' ? kinds.length : 0,
          decided_by_default: 0,
          default_wait_hours: 24,
        }),
    });
    await press(drawn, 'decides-all');
    for (const { kind, expected } of kinds) {
      const row = at(`waits-${kind}:${fixedId('d', kind)}`);
      expect(within(row).getByText('Open it').getAttribute('href')).toBe(expected);
    }
  });

  it('reads every page of pending approvals for Held for you', async () => {
    const onPageTwo = fixedId('approval', 'page-two');
    await draw({
      'approval.list': ({ cursor }) =>
        ok({
          items:
            cursor === undefined
              ? [record(approvalSchema, { id: heldBack, title: 'First held', waits: null })]
              : [
                  record(approvalSchema, {
                    id: onPageTwo,
                    title: 'Second page held',
                    waits: {
                      because: 'check',
                      says: 'A check flagged it.',
                      check: 'rulebook',
                      breakpoint: null,
                      held_under: { id: weekly, kind: 'post_api', sentence: 'Weekly notes on Bluesky.' },
                    },
                  }),
                ],
          next_cursor: cursor === undefined ? 'p2' : null,
          summary: null,
          approver: { rule: 'any_member', members: [] },
        }),
    });
    expect(at(`held-${onPageTwo}`).textContent).toContain('Second page held');
  });

  it('computes startOfYesterday at local midnight across DST transitions', () => {
    // Day after US spring-forward (2027-03-14): yesterday started at 05:00Z (00:00 EST).
    expect(startOfYesterday(new Date('2027-03-15T14:00:00.000Z'), 'America/New_York')).toBe(
      '2027-03-14T05:00:00.000Z',
    );
    // Day after US fall-back (2027-11-07): yesterday started at 04:00Z (00:00 EDT).
    expect(startOfYesterday(new Date('2027-11-08T14:00:00.000Z'), 'America/New_York')).toBe(
      '2027-11-07T04:00:00.000Z',
    );
  });

  it('renders multiple outside excerpts from the same source without dropping any', async () => {
    const drawn = await draw({
      'task.get': ok(sample('task.get', {}), {
        outside: [
          {
            source: 'https://example.com/thread',
            from: 'Reddit',
            read_at: '2027-01-12T08:00:00.000Z',
            text: 'First excerpt from outside.',
          },
          {
            source: 'https://example.com/thread',
            from: 'Reddit',
            read_at: '2027-01-12T08:00:00.000Z',
            text: 'Second excerpt from outside.',
          },
        ],
      }),
    });
    await press(drawn, `expand-${thread}`);
    const more = at(`more-${thread}`);
    expect(more.textContent).toContain('First excerpt from outside.');
    expect(more.textContent).toContain('Second excerpt from outside.');
  });
});

describe('beside the work', () => {
  it('has a figure for each surface in use, with its change and its source', async () => {
    await draw();
    expect(at('figure-answers.named').textContent).toContain('27%');
    expect(at('figure-answers.named').textContent).toContain('392 answers');
    const lineageLink = within(at('figure-answers.named')).getByRole('link');
    expect(lineageLink.getAttribute('href')).toContain('/numbers/lineage');
    expect(lineageLink.getAttribute('href')).toContain('answers.named');
    expect(at('figure-search.clicks').textContent).toContain('1,840');
    expect(at('figure-search.clicks').textContent).toContain('up 12%');
    expect(at('figure-search.clicks').textContent).toContain('Search Console');
    expect(at('figure-search.clicks').textContent).toContain('Nothing is read yet.');
    expect(at('figure-play.installs').textContent).toContain('down 4');
    expect(page.queryByTestId('figure-github.stars')).toBeNull();
    expect(at('figure-conversations.started').textContent).not.toMatch(/\b0\b/);
  });

  it('says what each agent does, for how long and at what cost', async () => {
    await draw();
    const agents = at('agents-at-work');
    expect(agents.textContent).toMatch(/Outreach: Writes replies to 2 studios, for 4 min/);
    expect(agents.textContent).toContain('$1.84 of $6.00 today');
  });

  it('has the next dated things, with the gate of what is held', async () => {
    await draw();
    expect(at('this-week').textContent).toContain('Show HN');
    expect(at('this-week').textContent).toContain('Held · Pad · The release is not tagged.');
    expect(at('this-week').textContent).not.toContain('A post nobody made');
  });
});

describe('the states of the page', () => {
  const emptyQueue = ok({ ...queue, groups: groups.map((one) => ({ ...one, tasks: [], others: [] })) });

  it('has an empty queue as a normal day', async () => {
    await draw({ 'queue.get': emptyQueue });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Runs alone until Mon 1 Feb');
    expect(at('queue-head').textContent).toContain('Nothing waits for you.');
    expect(page.queryByTestId('start-queue')).toBeNull();
  });

  it('asks a new organization for its first product', async () => {
    await draw({
      'product.list': ok({ items: [], next_cursor: null }),
      'queue.runway_get': ok({
        time_zone: 'UTC',
        runs_alone_until: null,
        first_stop_at: null,
        first_stop: null,
        products: [],
      }),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Nothing runs alone now.');
    expect(at('register').getAttribute('href')).toBe('/products/new');
  });

  it('shows more of a long list', async () => {
    const drawn = await draw({
      'standing.release_list': ({ standing_approval_id, state, cursor }) =>
        ok({
          items:
            standing_approval_id !== weekly || state === 'leaves_later'
              ? []
              : [released(cursor === undefined ? left : later, {})],
          next_cursor:
            standing_approval_id === weekly && state !== 'leaves_later' && cursor === undefined
              ? 'two'
              : null,
          standing_approval: ref,
          counts: counted,
        }),
    });
    expect(page.queryByTestId(`released-${later}`)).toBeNull();
    await drawn.user.click(within(at('went-out')).getByRole('button', { name: /more/i }));
    await drawn.settle();
    expect(at(`released-${left}`)).not.toBeNull();
  });

  it('is loading without a date', async () => {
    await draw({ 'queue.runway_get': stuck, 'queue.get': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Today');
    expect(page.queryByTestId('queue-head')).toBeNull();
  });

  it('is refused in the words of the server', async () => {
    await draw({ 'queue.get': refused('role', 'Your role does not read this.') });
    expect(at('queue').textContent).toContain('Your role does not read this.');
  });

  it('keeps the last reading where it could not refresh, and offline', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'queue.get': broken });
    await drawn.event('task.done', { kind: 'task', id: code });
    expect(page.getAllByTestId('not-refreshed').length).toBeGreaterThan(0);
    expect(at(`task-${thread}`)).not.toBeNull();
    drawn.api.answer({ 'queue.get': away });
    drawn.api.isAway = true;
    drawn.platform.setOnline(false);
    await drawn.event('task.done', { kind: 'task', id: code });
    expect(at(`task-${thread}`)).not.toBeNull();
    expect(at('prepare-again').getAttribute('aria-disabled')).toBe('true');
  });

  it('asks for one product alone', async () => {
    const drawn = await draw({}, { product: 'pad' });
    for (const operation of ['queue.get', 'queue.runway_get', 'metric.query', 'placement.list'] as const)
      expect(drawn.api.callsOf(operation).at(-1)?.input).toMatchObject({ product_id: pad });
  });
});

describe('organization setup wizard', () => {
  it('renders all 5 steps when an organization has no products and keeps no-product/register hooks', async () => {
    await draw(
      {
        'product.list': ok({ items: [], next_cursor: null }),
        'queue.runway_get': ok({
          time_zone: 'UTC',
          runs_alone_until: null,
          first_stop_at: null,
          first_stop: null,
          products: [],
        }),
      },
      {},
      'admin',
    );
    expect(at('no-product')).not.toBeNull();
    const wizard = at('org-setup-wizard');
    expect(wizard.textContent).toContain('1 · Workspace & languages');
    expect(wizard.textContent).toContain('2 · Daily & monthly model budget');
    expect(wizard.textContent).toContain('$0.60/day');
    expect(wizard.textContent).toContain('3 · Notifications');
    expect(wizard.textContent).toContain('Email alerts work without a push device.');
    expect(wizard.textContent).toContain('4 · Shared connections');
    expect(wizard.textContent).toContain('5 · Register your first product');
    expect(at('register').getAttribute('href')).toBe('/products/new');
  });

  it('opens on setup=true and saves workspace, other languages, budget preset, test notification, and skips connections', async () => {
    const drawn = await draw({}, { setup: true }, 'admin');
    expect(at('org-setup-wizard')).not.toBeNull();
    expect(page.queryByTestId('no-product')).toBeNull();

    await drawn.user.clear(at('setup-org-name'));
    await drawn.user.type(at('setup-org-name'), 'Acme Labs');
    await press(drawn, 'setup-save-workspace');
    expect(drawn.api.callsOf('org.update').at(-1)?.input).toMatchObject({
      name: 'Acme Labs',
      time_zone: 'UTC',
      default_language: 'en',
    });

    await press(drawn, 'setup-lang-de');
    await press(drawn, 'setup-save-languages');
    expect(drawn.api.callsOf('settings.update').at(-1)?.input).toEqual({
      other_languages: ['he', 'de'],
    });

    await press(drawn, 'setup-budget-preset-30');
    await press(drawn, 'setup-budget-save-day');
    expect(drawn.api.callsOf('budget.set').at(-1)?.input).toEqual({
      subject: 'organization',
      period: 'day',
      amount_micros: 30_000_000,
    });

    await press(drawn, 'setup-notifications-test');
    expect(drawn.api.callsOf('notification.test_send').length).toBe(1);

    await press(drawn, 'setup-connections-skip');
    expect(at('org-setup-wizard').textContent).toContain('Skipped for now.');
  });

  it('disables setup write actions cleanly for viewers', async () => {
    await draw(
      {
        'product.list': ok({ items: [], next_cursor: null }),
        'queue.runway_get': ok({
          time_zone: 'UTC',
          runs_alone_until: null,
          first_stop_at: null,
          first_stop: null,
          products: [],
        }),
      },
      {},
      'viewer',
    );
    expect(at('setup-save-workspace').getAttribute('aria-disabled')).toBe('true');
    expect(at('setup-budget-save-day').getAttribute('aria-disabled')).toBe('true');
    expect(at('org-setup-wizard').textContent).toContain(
      'Only admins and owners can change organization settings or budgets.',
    );
  });
});
