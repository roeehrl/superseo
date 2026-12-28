import { metricValueSchema } from '@superseo/api-contract/ops/main/metric';
import { placementSummarySchema } from '@superseo/api-contract/ops/main/placement';
import { productQuestionSchema } from '@superseo/api-contract/ops/main/product';
import { taskListedSchema } from '@superseo/api-contract/ops/main/task';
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
import { fireEvent, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { record, sample } from '../ApprovalDetail/sample.ts';
import {
  blueskyPlace,
  dana,
  horizon,
  ids,
  listed,
  paused,
  products,
  proposed,
  releasedOf,
  releases,
  requestOf,
  working,
} from '../StandingApprovals/samples.ts';

type Week = DataOf<'main', 'weekly.get'>;
type Item = Week['went_out']['items'][number];
type Queried = DataOf<'main', 'metric.query'>['items'][number];
type Decision = Week['decided_without']['items'][number];

const standing = { id: ids.bluesky, kind: 'post_api' as const, sentence: working.sentence };
const itemOf = (more: Partial<Item>): Item => ({
  approval_id: ids.note,
  title: 'What is in 0.9, and when',
  product_id: ids.hopsesh,
  place: blueskyPlace,
  route: 'api',
  text_kind: 'weekly_note',
  left_at: '2027-01-08T09:05:00.000Z',
  standing_approval: standing,
  placement: {
    id: ids.notePlaced,
    state: 'live',
    url: 'https://bsky.example/post/1',
    seen_live_at: '2027-01-08T09:06:00.000Z',
    removed: null,
  },
  answered: 2,
  ...more,
});
const removedPlacementId = fixedId('placement', 'removed');
const removalSource = `placement:${removedPlacementId}:removal`;
const removalOutside = {
  from: 'The moderators of the instance',
  source: removalSource,
  read_at: '2027-01-09T16:36:00.000Z',
  text: 'No links in answers\nLinks are for your own posts',
};
const removedItem = itemOf({
  approval_id: fixedId('approval', 'removed'),
  title: 'A reply about hop schedules',
  standing_approval: { id: ids.mastodon, kind: 'reply_api' as const, sentence: paused.sentence },
  left_at: '2027-01-09T12:00:00.000Z',
  answered: 0,
  placement: {
    id: removedPlacementId,
    state: 'removed',
    url: 'https://masto.example/2',
    seen_live_at: null,
    removed: {
      at: '2027-01-09T16:36:00.000Z',
      by_whom: 'moderators',
      source: removalSource,
    },
  },
});
const opened: Week['went_out']['opened'] = [
  {
    ...itemOf({}),
    why: 'most_answered',
    body: 'This week in hopsesh: 0.9 is planned for Thu 14 Jan.',
    fields: null,
    answers_url: 'https://bsky.example/post/1#replies',
    subject: null,
    answers: null,
    checks: { passed: 8, of: 8 },
    second_reader: { said: 'agreed', reason: 'It says what the fact sheet says.', words: [] },
  },
];

const decisionOf = (more: Partial<Decision>): Decision => ({
  id: `plan_item:${fixedId('item', 'one')}`,
  state: 'decided_by_default',
  record_kind: 'plan_item',
  record_id: fixedId('item', 'one'),
  question_id: null,
  title: 'Move the launch post to Thursday',
  product_id: ids.hopsesh,
  product: { id: ids.hopsesh, name: 'hopsesh' },
  record_state: 'confirmed',
  asked_at: '2027-01-05T09:00:00.000Z',
  answer_by: null,
  default_action: null,
  says: 'Nobody answered, so the platform accepted it.',
  decided_by: null,
  defaulted_at: '2027-01-08T09:00:00.000Z',
  can_undo: true,
  operation: 'decision.undo',
  ...more,
});
const decision = decisionOf({});
const spent = { went_out: 9, still_up: 8, removed: 1, answered: 5, held: 2 };
const question = {
  id: 'windows',
  what: 'question' as const,
  title: 'Does it run on Windows?',
  product_id: ids.hopsesh,
  minutes: null,
  claim: 'It runs on Windows.',
  choices: [] as string[],
  answer_by: '2027-01-08T09:00:00.000Z',
  went_on: true,
  drafts: [{ id: ids.draft, title: 'The release note' }],
};
const task: Week['only_you']['tasks'][number] = {
  ...record(taskListedSchema, {
    id: fixedId('task', 'reddit'),
    title: 'Answer the thread about homebrew logs',
    product_id: ids.hopsesh,
    due_date: '2027-01-13',
    minutes: 10,
    route: 'by_hand',
    text_tier: 'brief_only',
    draft_id: ids.draft,
  }),
  draft_kind: 'brief',
  draft_state: null,
  points: [],
  pace_left: null,
  approval: null,
  handoff: null,
};
const handoff: Week['only_you']['others'][number] = {
  id: fixedId('handoff', 'store'),
  what: 'handoff',
  title: 'Sign in to the store',
  product_id: ids.mrfix,
  minutes: 2,
  task_id: null,
  assigned_to: null,
  route: null,
  text_tier: null,
  handoff: {
    id: fixedId('handoff', 'store'),
    session_id: fixedId('session', 'store'),
    reason: 'sign_in',
    detail: 'The store asks for the password of the account.',
    state: 'open',
    opened_at: '2027-01-12T08:00:00.000Z',
    lapses_at: '2027-01-13T08:00:00.000Z',
  },
};

const days = ['04', '05', '06', '07', '08', '09', '10'].map((day, n) => ({
  date: `2027-01-${day}`,
  went_out: n,
  held: 0,
  removed: 0,
  stopped: 0,
  decided_without: 0,
}));
const review = {
  day: 'tuesday' as const,
  opened_at: '2027-01-12T09:00:00.000Z',
  closed_at: null,
  closed_by: null,
  minutes: null,
  next_on: '2027-01-19',
};
const ending = {
  ...working,
  ends_soon: true,
  ends_at: '2027-01-14T12:00:00.000Z',
  notice: {
    notification_id: fixedId('notification', 'bluesky'),
    event: 'standing.ending_soon',
    urgency: 'needs_you' as const,
  },
};
const week: Week = sample('weekly.get', {
  week: '2027-01-04',
  ends_on: '2027-01-10',
  time_zone: 'UTC',
  review,
  is_due: true,
  counts: { went_out: 9, decided_without: 1, asked: 2 },
  went_out: { items: [itemOf({}), removedItem], opened, why_none: null },
  how_it_did: {
    ...spent,
    held_by_a_check: 1,
    held_by_the_second_reader: 1,
    held_by_writer: 0,
    request_wait_hours: null,
    complaints: 0,
    account_warnings: 1,
    spent_micros: 520_000,
    budget_cents: 300,
    by_standing: [{ standing_approval: standing, ...spent }],
    lessons_applied: [],
    days,
  },
  held: [
    {
      approval: requestOf({
        id: fixedId('approval', 'held'),
        title: 'A note with a number',
        state: 'pending',
        waits: {
          because: 'second_reader',
          says: 'The second reader found a number that is not in the fact sheet.',
          check: null,
          breakpoint: null,
          held_under: standing,
        },
      }),
      because: 'second_reader',
      still_waits: true,
    },
  ],
  decided_without: { items: [decision], default_wait_hours: 72 },
  standing: { working: [ending], paused: [paused], ending: [ids.bluesky], proposed: [proposed] },
  questions: [question],
  only_you: { tasks: [task], others: [handoff] },
  runs_alone: {
    until: '2027-02-01T12:00:00.000Z',
    first_stop_at: '2027-01-14T12:00:00.000Z',
    first_stop: null,
  },
});

const visits = (more: Partial<Queried>): Queried => ({
  ...record(metricValueSchema, {
    metric: 'placement.visits',
    name: 'Visits from placements',
    product_id: ids.hopsesh,
    value: 41,
    previous: 12,
    source: 'Google Analytics 4',
    last_day: '2027-01-10',
    ...more,
  }),
  series: null,
});
const queried = (more: Partial<Queried>) => ok(sample('metric.query', { items: [visits(more)] }));

const answers: Answers<'main'> = {
  'weekly.get': ok(week, { outside: [removalOutside] }),
  'queue.runway_get': horizon,
  'standing.release_list': releases([releasedOf({})]),
  'metric.query': queried({}),
  'placement.list': ok(
    sample('placement.list', {
      items: [],
      next_cursor: null,
      summary: record(placementSummarySchema, { total: 9, live: 8, not_found: 0, removed: 1, clicks: 41 }),
    }),
  ),
  'decision.list': ok({
    items: [
      decisionOf({
        id: `revision:${fixedId('revision', 'one')}`,
        record_kind: 'revision',
        record_id: fixedId('revision', 'one'),
        title: 'Shorten the store listing',
        state: 'waiting',
        answer_by: '2027-01-14T09:00:00.000Z',
        default_action: 'apply',
        defaulted_at: null,
        can_undo: false,
        says: 'If nobody answers in time, the platform applied it.',
      }),
      decisionOf({
        id: `campaign:${fixedId('campaign', 'wait')}`,
        record_kind: 'campaign',
        record_id: fixedId('campaign', 'wait'),
        title: 'A campaign that waits for ever',
        state: 'waiting',
        answer_by: '2027-01-15T09:00:00.000Z',
        default_action: 'wait',
        defaulted_at: null,
        can_undo: false,
        says: 'It waits for a person. The platform never decides it by itself.',
      }),
    ],
    next_cursor: null,
    waiting: 2,
    decided_by_default: 1,
    default_wait_hours: 72,
  }),
  'standing.list': listed([working]),
  'product.profile_get': ok(
    sample('product.profile_get', {
      open_questions: [
        record(productQuestionSchema, {
          id: 'windows',
          place: 'the release note',
          asked_at: '2027-01-05T09:00:00.000Z',
        }),
      ],
    }),
  ),
  'queue.get': ok(
    sample('queue.get', {
      week: { from: '2027-01-12', to: '2027-01-18', tasks: 14, by_itself: 9, faster_with_you: 3, first: [] },
    }),
  ),
  'product.list': products,
};

const draw = (more: Answers<'main'> = {}, params: { week?: string } = {}, person?: string) =>
  renderScreen('WeeklyReview', {
    params,
    answers: { ...answers, ...more },
    ...(person === undefined ? {} : { person }),
  });
type Drawn = Awaited<ReturnType<typeof draw>>;
const part = (anchor: string) => within(page.getByTestId(anchor));
const click = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const type = (drawn: Drawn, anchor: string, text: string) => drawn.user.type(page.getByTestId(anchor), text);
const title = () => page.getByRole('heading', { level: 1 }).textContent;
const isOff = (anchor: string) => page.getByTestId(anchor).getAttribute('aria-disabled') === 'true';

conformsToList('WeeklyReview', { answers });

describe('the page', () => {
  it('has the seven parts in the order of the chapter', async () => {
    const drawn = await draw();
    expect(title()).toBe('Runs alone until Mon 1 Feb');
    const headings = page.getAllByRole('heading', { level: 2 }).map((one) => one.textContent);
    const inOrder = [
      'What went out by itself',
      'How it did',
      'Decided without you',
      'Standing approvals',
      'Open questions',
      'Only you can do these',
      'After this review',
    ];
    const places = inOrder.map((words) => headings.findIndex((one) => one?.includes(words) === true));
    expect(places).not.toContain(-1);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
    expect(drawn.api.callsOf('weekly.get')[0]?.input).not.toHaveProperty('week');
  });

  it('lists each item in the order it left, and shows outside removal words', async () => {
    await draw();
    expect(page.getByTestId('all-of-it').getAttribute('href')).toContain('2027-01-04..2027-01-10');
    expect(part(`release-${ids.note}`).getByText(/2 people answered/)).not.toBeNull();
    const removed = part(`release-${removedItem.approval_id}`);
    expect(removed.getByText(/^Removed Sat 9 Jan/)).not.toBeNull();
    expect(removed.getByText('moderators')).not.toBeNull();
    expect(removed.getByTestId(`removed-${removedItem.approval_id}`).textContent).toContain(
      'No links in answers',
    );
    expect(removed.getByTestId(`removed-${removedItem.approval_id}`).textContent).toContain(
      'Links are for your own posts',
    );
  });

  it('shows the opened ones whole with a plural heading, and what was held for a person', async () => {
    await draw();
    expect(page.getByText('One opened for a closer look')).not.toBeNull();
    const whole = part(`opened-${ids.note}`);
    expect(whole.getByText('Most answered')).not.toBeNull();
    expect(whole.getByText('This week in hopsesh: 0.9 is planned for Thu 14 Jan.')).not.toBeNull();
    expect(whole.getByText('8 of 8, and the second reader agreed')).not.toBeNull();
    expect(whole.getByRole('link', { name: 'Read the answers' }).getAttribute('href')).toBe(
      'https://bsky.example/post/1#replies',
    );
    expect(part('held').getByText(/The second reader found a number/)).not.toBeNull();
    expect(part('held').getByText('It still waits')).not.toBeNull();
  });

  it('opens an item in its place by approval_id, and does not offer Pause on a paused one', async () => {
    const drawn = await draw();
    expect(drawn.api.callsOf('standing.release_list')).toHaveLength(0);
    await click(drawn, `open-${ids.note}`);
    expect(drawn.api.callsOf('standing.release_list')[0]?.input).toEqual({
      approval_id: ids.note,
      state: 'left',
    });
    const row = part(`release-${ids.note}`);
    expect(row.getByText('This week in hopsesh: 0.9 is planned for Thu 14 Jan.')).not.toBeNull();
    expect(row.getByText('255 characters')).not.toBeNull();
    expect(row.getByRole('link', { name: 'Open the post' }).getAttribute('href')).toContain(ids.notePlaced);

    await click(drawn, `open-${removedItem.approval_id}`);
    const pausedRow = part(`release-${removedItem.approval_id}`);
    expect(pausedRow.queryByTestId(`pause-${removedItem.approval_id}`)).toBeNull();
    expect(pausedRow.getByText('Its standing approval is paused.')).not.toBeNull();
  });

  it('gives counts with their source, and never a rate', async () => {
    const drawn = await draw();
    const did = part('how-it-did');
    expect(did.getByText('8 still up')).not.toBeNull();
    expect(did.getByText('1 by a check, 1 by the second reader, 0 by a writer')).not.toBeNull();
    expect(did.getByText('$0.52')).not.toBeNull();
    expect(did.getByText('41')).not.toBeNull();
    expect(page.getByTestId('how-it-did').textContent).not.toContain('%');
    expect(drawn.api.callsOf('metric.query')[0]?.input).toMatchObject({
      metrics: ['placement.visits', 'conversations.started'],
      window: '2027-01-04_2027-01-10',
    });
    expect(drawn.api.callsOf('placement.list')[0]?.input).toMatchObject({
      released: 'standing',
      posted_from: '2027-01-04',
      posted_to: '2027-01-10',
    });
  });

  it('says why a number is missing, including for the week before', async () => {
    await draw({
      'metric.query': queried({
        value: null,
        previous: null,
        state: 'not_connected',
        state_text: 'No site is connected.',
      }),
    });
    const did = part('how-it-did');
    expect(did.getByText(/No site is connected/)).not.toBeNull();
    expect(did.getAllByText('Not connected').length).toBeGreaterThanOrEqual(2);
    expect(did.queryByText('Not in yet')).toBeNull();
  });

  it('excludes decisions that wait for ever from What is decided next, and shows no raw ISO timestamp', async () => {
    await draw();
    const next = part('decided-next');
    expect(next.getByText('Shorten the store listing')).not.toBeNull();
    expect(next.queryByText('A campaign that waits for ever')).toBeNull();
    expect(document.body.textContent ?? '').not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
  });

  it('shows Runs alone until and First stop as visible text in part 7', async () => {
    await draw();
    const summary = part('runs-alone-summary');
    expect(
      summary.getByText('Runs alone until Mon 1 Feb. First stop: Thu 14 Jan (MrFix · Email outreach)'),
    ).not.toBeNull();
    expect(
      summary.getByText('MrFix: Runs alone until Mon 1 Feb. First stop: Thu 14 Jan (Email outreach)'),
    ).not.toBeNull();
    expect(summary.getByText('hopsesh: Runs alone until Mon 1 Feb.')).not.toBeNull();
  });

  it('leads to what only a person can do with right plural forms', async () => {
    await draw();
    expect(page.getByTestId(`do-${task.id}`).getAttribute('href')).toBe(`/briefs/${ids.draft}`);
    expect(page.getByTestId(`do-${handoff.id}`).getAttribute('href')).toContain(fixedId('session', 'store'));
    expect(
      page.getByText(
        'From Tue 12 Jan to Mon 18 Jan: 14 tasks, 9 go out by themselves, 3 would move faster with you.',
      ),
    ).not.toBeNull();
  });

  it('uses singular words when counts are 1', async () => {
    await draw({
      'queue.get': ok(
        sample('queue.get', {
          week: {
            from: '2027-01-12',
            to: '2027-01-18',
            tasks: 1,
            by_itself: 0,
            faster_with_you: 1,
            first: [],
          },
        }),
      ),
    });
    expect(
      page.getByText(
        'From Tue 12 Jan to Mon 18 Jan: one task, 0 go out by themselves, one would move faster with you.',
      ),
    ).not.toBeNull();
  });
});

describe('the week', () => {
  it('goes to the one before, in the address, and back', async () => {
    const drawn = await draw();
    expect(page.queryByTestId('week-after')).toBeNull();
    await click(drawn, 'week-before');
    expect(drawn.address()).toBe('/review?week=2026-12-28');
    expect(drawn.api.callsOf('weekly.get').at(-1)?.input).toMatchObject({ week: '2026-12-28' });
  });

  it('offers the week after where its review has begun', async () => {
    const drawn = await draw(
      { 'weekly.get': ok({ ...week, week: '2026-12-28', ends_on: '2027-01-03' }) },
      { week: '2026-12-28' },
    );
    await click(drawn, 'week-after');
    expect(drawn.address()).toBe('/review?week=2027-01-04');
  });

  it('says that the first review of a whole week is to come', async () => {
    await draw({ 'weekly.get': ok({ ...week, is_first: true, first_full_review_on: '2027-01-19' }) });
    expect(page.getByText(/The first review of a whole week is on Tue 19 Jan\.$/)).not.toBeNull();
  });
});

describe('what a person does', () => {
  it('pauses the standing approval that an item went out under', async () => {
    const drawn = await draw({ 'standing.pause': ok({ ...working, state: 'paused' }) });
    await click(drawn, `open-${ids.note}`);
    const [first] = page.getAllByTestId(`pause-${ids.note}`);
    if (first === undefined) throw new Error('There is no Pause');
    await drawn.user.click(first);
    await drawn.settle();
    expect(drawn.api.callsOf('standing.pause')[0]?.input).toEqual({ standing_approval_id: ids.bluesky });
    expect(page.getByText('It is paused. Nothing more leaves under it.')).not.toBeNull();
  });

  it('undoes a decision, and says so after it left the list', async () => {
    const drawn = await draw({ 'decision.undo': ok(sample('decision.undo', { id: decision.id })) });
    drawn.api.answer({
      'weekly.get': ok({ ...week, decided_without: { items: [], default_wait_hours: 72 } }),
    });
    await click(drawn, `undo-${decision.id}`);
    expect(drawn.api.callsOf('decision.undo')[0]?.input).toEqual({ decision_id: decision.id });
    expect(page.getByText('It is undone, and waits for a person again.')).not.toBeNull();
    expect(page.getByText('Nothing was decided without you in this week.')).not.toBeNull();
  });

  it('says why it cannot be undone, and offers no Undo once it is closed', async () => {
    const drawn = await draw({ 'decision.undo': refused('state', 'The post has gone out already.') });
    await click(drawn, `undo-${decision.id}`);
    expect(page.getByText('The post has gone out already.')).not.toBeNull();
    drawn.unmount();
    await draw({
      'weekly.get': ok({
        ...week,
        decided_without: { items: [decisionOf({ can_undo: false })], default_wait_hours: 72 },
      }),
    });
    expect(page.queryByTestId(`undo-${decision.id}`)).toBeNull();
    expect(page.getByText('It can no longer be undone')).not.toBeNull();
  });

  it('renews one that ends, with a chosen date up to 90 days on, after a person confirmed', async () => {
    const ends_at = '2027-03-01T12:00:00.000Z';
    const drawn = await draw({
      'standing.renew': [
        needsConfirm('Dana Reyes renews it: until 2027-03-01.'),
        ok({ ...working, ends_at }),
      ],
    });
    const renewCard = part(`standing-${ids.bluesky}`);
    fireEvent.change(renewCard.getByLabelText(/^New end date/), {
      target: { value: '2027-03-01' },
    });
    await drawn.settle();
    await click(drawn, `renew-${ids.bluesky}`);
    expect(drawn.api.callsOf('standing.renew').map(({ confirm }) => confirm)).toEqual([false]);
    expect(part('confirm').getByText(/Dana Reyes renews it/)).not.toBeNull();
    await click(drawn, 'confirm-yes');
    expect(drawn.api.callsOf('standing.renew').at(-1)).toMatchObject({
      input: { standing_approval_id: ids.bluesky, ends_at },
      confirm: true,
    });
    expect(page.getByText('It is renewed.')).not.toBeNull();
  });

  it('leaves an ending notice until a day and stops leaving a paused one', async () => {
    const drawn = await draw({
      'notification.snooze': ok(sample('notification.snooze', {})),
    });
    await click(drawn, `leave-${ids.bluesky}`);
    fireEvent.change(part('leave').getByLabelText(/^Until/), { target: { value: '2027-01-20' } });
    await drawn.settle();
    await click(drawn, 'leave-do');
    expect(drawn.api.callsOf('notification.snooze')[0]?.input).toEqual({
      notification_id: ending.notice.notification_id,
      until: '2027-01-20',
    });
    expect(page.getByText('Left until Wed 20 Jan.')).not.toBeNull();

    await click(drawn, `leave-end-${ids.mastodon}`);
    expect(drawn.api.callsOf('notification.snooze').at(-1)?.input).toEqual({
      notification_id: paused.notice?.notification_id,
      until: null,
    });
  });

  it('opens a paused one and a proposed one where they are read, and never acts on them here', async () => {
    await draw();
    expect(page.getByTestId(`resume-${ids.mastodon}`).getAttribute('href')).toBe(`/standing/${ids.mastodon}`);
    expect(page.getByTestId(`give-${ids.nordic}`).getAttribute('href')).toBe(`/standing/${ids.nordic}`);
    expect(page.getByTestId(`left-until-${ids.mastodon}`).textContent).toContain(
      'Left by Dana Reyes until Thu 14 Jan',
    );
  });

  it('declines a proposal with a reason, which it needs', async () => {
    const drawn = await draw({ 'standing.decline': ok({ ...proposed, state: 'declined' }) });
    expect(isOff(`decline-${ids.nordic}`)).toBe(true);
    await type(drawn, `decline-reason-${ids.nordic}`, 'Not this month');
    await click(drawn, `decline-${ids.nordic}`);
    expect(drawn.api.callsOf('standing.decline')[0]?.input).toEqual({
      standing_approval_id: ids.nordic,
      reason: 'Not this month',
    });
    expect(page.getByText('It is declined.')).not.toBeNull();
  });

  it('answers a question, with the statement a draft may make', async () => {
    const drawn = await draw({
      'product.question_answer': ok(sample('product.question_answer', { product_id: ids.hopsesh })),
    });
    expect(part('question-windows').getByText(/^the release note · Asked Tue 5 Jan/)).not.toBeNull();
    expect(part('question-windows').getByText('The release note')).not.toBeNull();
    expect(isOff('send-windows')).toBe(true);
    await type(drawn, 'answer-windows', 'Yes, as experimental');
    await type(drawn, 'fact-windows', 'It runs on Windows, as experimental');
    drawn.api.answer({ 'weekly.get': ok({ ...week, questions: [] }) });
    await click(drawn, 'send-windows');
    expect(drawn.api.callsOf('product.question_answer')[0]?.input).toEqual({
      product_id: ids.hopsesh,
      question_id: 'windows',
      answer: 'Yes, as experimental',
      fact: 'It runs on Windows, as experimental',
    });
    expect(page.getByText(/^It is answered\./)).not.toBeNull();
  });

  it('offers the choices of a question that has them, and does not overwrite what is typed', async () => {
    const drawn = await draw({
      'weekly.get': ok({ ...week, questions: [{ ...question, choices: ['Yes', 'No'] }] }),
    });
    await drawn.user.click(part('question-windows').getByRole('radio', { name: 'Yes' }));
    await type(drawn, 'fact-windows', 'It runs on Windows');
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    await drawn.event('standing.paused', { kind: 'standing_approval', id: ids.bluesky });
    expect((page.getByTestId('fact-windows') as HTMLInputElement).value).toBe('It runs on Windows');
  });

  it('closes the review, and says until when it runs alone', async () => {
    const closed = { ...review, closed_at: '2027-01-12T09:14:00.000Z', closed_by: dana, minutes: 14 };
    const drawn = await draw({
      'weekly.close': ok({
        week: '2027-01-04',
        review: closed,
        counts: week.counts,
        runs_alone: { until: '2027-02-01T12:00:00.000Z', first_stop_at: null, first_stop: null },
      }),
    });
    drawn.api.answer({ 'weekly.get': ok({ ...week, review: closed, is_due: false }) });
    await click(drawn, 'close-review');
    expect(drawn.api.callsOf('weekly.close')[0]?.input).toEqual({ week: '2027-01-04' });
    expect(page.getByText('The review is closed.')).not.toBeNull();
    expect(page.getByTestId('last-line').textContent).toContain('1 Feb');
    expect(part('review').getByText(/^Closed Tue 12 Jan.*in 14 minutes$/)).not.toBeNull();
  });

  it('says when the review was closed with the last line, and why it could not be', async () => {
    const drawn = await draw({ 'weekly.close': refused('state', 'That week is not over.') });
    await click(drawn, 'close-review');
    expect(page.getByText('That week is not over.')).not.toBeNull();
    drawn.unmount();
    await draw({
      'weekly.get': ok({ ...week, review: { ...review, closed_at: '2027-01-11T09:00:00.000Z' } }),
    });
    expect(part('close').getByText(/^You closed it Mon 11 Jan/)).not.toBeNull();
    expect(page.getByTestId('last-line').textContent).toBe('Runs alone until Mon 1 Feb.');
    expect(page.queryByTestId('close-review')).toBeNull();
  });

  it('is off, with the rule in words, for whom the rule leaves out', async () => {
    const why = 'Only an owner or an admin may answer.';
    const may_approve = { allowed: false, why };
    await draw(
      {
        'weekly.get': ok({
          ...week,
          standing: { ...week.standing, working: [{ ...ending, may_approve }] },
        }),
      },
      {},
      'member',
    );
    expect(isOff(`renew-${ids.bluesky}`)).toBe(true);
    expect(page.getAllByText(why).length).toBeGreaterThan(0);
  });
});

describe('the states', () => {
  it('waits with its own title and no zero', async () => {
    await draw({ 'weekly.get': stuck });
    expect(title()).toBe('Runs alone until Mon 1 Feb');
    expect(page.queryByTestId('went-out')).toBeNull();
  });

  it('says in each part that there is nothing', async () => {
    await draw({
      'weekly.get': ok(
        sample('weekly.get', {
          week: '2027-01-04',
          ends_on: '2027-01-10',
          time_zone: 'UTC',
          review,
          went_out: { items: [], opened: [], why_none: 'No standing approval works yet.' },
          standing: { working: [], paused: [], ending: [], proposed: [proposed] },
        }),
      ),
    });
    expect(title()).toBe('Runs alone until Mon 1 Feb');
    expect(page.getByText('No standing approval works yet.')).not.toBeNull();
    expect(page.getByRole('link', { name: 'Read what is proposed' }).getAttribute('href')).toBe(
      '/standing?state=proposed',
    );
    expect(page.getByText('Nothing inside a scope was held for you in this week.')).not.toBeNull();
    expect(page.getByText('No question is open.')).not.toBeNull();
    expect(page.getByText('Nothing here needs your own hands.')).not.toBeNull();
    expect(page.queryByTestId('week-chart')).toBeNull();
  });

  it('says why it cannot be read, and that no answer came', async () => {
    const drawn = await draw({ 'weekly.get': refused('invalid', 'A week begins on a Monday.') });
    expect(page.getByText('A week begins on a Monday.')).not.toBeNull();
    drawn.unmount();
    await draw({ 'weekly.get': broken });
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it('keeps the rest of the page when one part cannot be read', async () => {
    await draw({ 'metric.query': broken, 'queue.runway_get': broken });
    expect(page.getByTestId(`release-${ids.note}`)).not.toBeNull();
    expect(isOff('close-review')).toBe(false);
  });

  it('keeps the last reading when it cannot be refreshed, and reads again on an event', async () => {
    const drawn = await draw();
    const asked = drawn.api.callsOf('weekly.get').length;
    drawn.api.answer({ 'weekly.get': away });
    await drawn.event('standing.paused', { kind: 'standing_approval', id: ids.bluesky });
    expect(drawn.api.callsOf('weekly.get').length).toBeGreaterThan(asked);
    expect(page.getByTestId('went-out')).not.toBeNull();
  });

  it('is off for what changes something while the page is offline', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(isOff('close-review')).toBe(true);
    expect(isOff(`undo-${decision.id}`)).toBe(true);
  });

  it('draws the week with what left, what was held, what was removed and what was decided', async () => {
    await draw();
    const chart = part('week-chart').getByRole('table', { name: 'The week on the chart' });
    const says = chart.textContent ?? '';
    expect(says).toContain('Fri 8 Jan, 09:05: What is in 0.9, and when');
    expect(says).toContain('Sat 9 Jan, 16:36: removed, A reply about hop schedules');
    expect(says).toContain('held for you, A note with a number');
    expect(says).toContain('1 out, 1 held');
    expect(says).toContain('1 out, 0 held');
    expect(says).toContain('Fri 8 Jan, 09:00: Move the launch post to Thursday');
  });

  it('draws no chart of a week in which nothing worked by itself', async () => {
    await draw({
      'weekly.get': ok({
        ...week,
        went_out: { items: [], opened: [], why_none: 'No standing approval was active.' },
        held: [],
        decided_without: { items: [], default_wait_hours: 72 },
        standing: { ...week.standing, working: [], paused: [], ending: [] },
      }),
    });
    expect(page.queryByTestId('week-chart')).toBeNull();
  });

  it('is in one column on a phone, with the chart as words instead of a table', async () => {
    const drawn = await draw();
    await drawn.resize('phone');
    expect(part('week-chart').queryByRole('table')).toBeNull();
    expect(part('week-chart').getByText(/events happened across the week\./)).not.toBeNull();
  });
});
