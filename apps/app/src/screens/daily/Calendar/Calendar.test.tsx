import { accountSchema } from '@superseo/api-contract/ops/main/account';
import { decisionSchema } from '@superseo/api-contract/ops/main/decision';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { calendarDaySchema } from '@superseo/api-contract/ops/main/queue';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import { taskListedSchema } from '@superseo/api-contract/ops/main/task';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { fireEvent, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { record, sample } from '../ApprovalDetail/sample.ts';
import { spanOf } from './parts/alone.tsx';
import type { Day, Gate, Task } from './parts/days.ts';

const pad = fixedId('product', 'pad');
const hopsesh = fixedId('product', 'hopsesh');
const bluesky = fixedId('venue', 'bluesky');
const weekly = fixedId('standing', 'weekly');
const holding = fixedId('approval', 'holding');
const one = fixedId('approval', 'one');
const draft = fixedId('draft', 'note');
const brief = fixedId('draft', 'brief');
const item = fixedId('plan_item', 'form');
const change = fixedId('change', 'reddit');
const reading = fixedId('reading', 'pad');
const id = (word: string) => fixedId('task', word);

const task = (word: string, more: Partial<Task>): Task =>
  record(taskListedSchema, {
    id: id(word),
    title: word,
    product_id: hopsesh,
    state: 'scheduled',
    due_date: '2027-01-14',
    text_tier: 'draft_ok',
    ...more,
  });
const byItself = { how: 'by_itself', standing_approval_id: weekly } as const;

const gate = (word: string, more: Partial<Gate>): Gate => ({
  id: fixedId('gate', word),
  key: 'install_tested',
  says: word,
  state: 'not_met',
  needs: 'Two of three systems are tested.',
  opens_on: null,
  value: null,
  record: null,
  evidence: null,
  checked_at: null,
  answered_by: null,
  task_id: id('Show HN'),
  product_id: hopsesh,
  holds: 'Show HN',
  ...more,
});

const full: Readonly<Record<string, Partial<Day>>> = {
  '2027-01-11': {
    tasks: [
      task('Weekly note', { state: 'done', due_date: '2027-01-11', leaves: null }),
      task('Reddit post', { state: 'not_posted', route: 'by_hand', due_date: '2027-01-11', leaves: null }),
      task('Old idea', { state: 'skipped', due_date: '2027-01-11', leaves: null }),
    ],
  },
  '2027-01-12': {
    moves: [
      {
        task_id: id('LinkedIn post'),
        product_id: pad,
        title: 'LinkedIn post',
        from: '2027-01-14',
        to: '2027-01-13',
        at: '2027-01-12T06:00:00.000Z',
        reason: 'Nothing competes with Show HN.',
      },
    ],
  },
  '2027-01-13': {
    tasks: [
      task('LinkedIn post', {
        product_id: pad,
        due_date: '2027-01-13',
        due_time: '08:30',
        draft_id: draft,
        leaves: { how: 'needs_yes', standing_approval_id: null },
      }),
    ],
  },
  '2027-01-14': {
    tasks: [
      task('Bluesky note', { venue_id: bluesky, leaves: byItself, draft_id: draft }),
      task('Show HN', {
        state: 'held',
        held_reason: 'The install line is not tested on Windows.',
        gates_unmet: 1,
        draft_id: brief,
        text_tier: 'brief_only',
      }),
      task('Directory form', {
        route: 'by_hand',
        leaves: { how: 'by_hand', standing_approval_id: null },
        plan_item_id: item,
      }),
    ],
    leaving: [
      {
        approval_id: holding,
        title: 'Bluesky note',
        product_id: hopsesh,
        task_id: id('Bluesky note'),
        venue: null,
        leaves_at: '2027-01-14T14:20:00.000Z',
        standing_approval_id: weekly,
      },
      {
        approval_id: one,
        title: 'A reply to a review',
        product_id: pad,
        task_id: null,
        venue: null,
        leaves_at: '2027-01-14T16:00:00.000Z',
        standing_approval_id: null,
      },
    ],
    gates: [
      gate('Install line tested', { evidence: 'Windows is not run.' }),
      gate('You looked at the rules', { key: 'person' }),
      gate('Release tagged', { key: 'release_tagged' }),
    ],
  },
  '2027-01-22': {
    readings: [
      { id: reading, product_id: pad, block_start: '2026-12-25', block_end: '2027-01-21', state: 'due' },
    ],
  },
  '2027-02-02': {
    tasks: [task('Late note', { venue_id: bluesky, due_date: '2027-02-02', leaves: byItself })],
  },
  '2027-02-04': {
    dated_changes: [
      {
        id: change,
        surface: 'reddit',
        in_plans: true,
        what: { title: 'The public API closes', summary: 'Listening moves.' },
      },
      { id: fixedId('change', 'chrome'), surface: 'chrome_web_store', in_plans: false, what: null },
    ],
  },
};

const plus = (from: string, days: number) =>
  new Date(Date.parse(`${from}T12:00:00.000Z`) + days * 86_400_000).toISOString().slice(0, 10);
const calendarOf =
  (days: Readonly<Record<string, Partial<Day>>>): Answers<'main'>['queue.calendar'] =>
  ({ from = '2027-01-11', to = plus(from, 34) }) => {
    const all: Day[] = [];
    for (let date = from; date <= to; date = plus(date, 1))
      all.push({
        date,
        tasks: [],
        leaving: [],
        gates: [],
        readings: [],
        moves: [],
        dated_changes: [],
        ...days[date],
      });
    return ok({ from, to, today: '2027-01-12', time_zone: 'UTC', days: all });
  };

const stop = {
  product_id: hopsesh,
  stream: 'bluesky',
  name: 'hopsesh on Bluesky',
  why: 'standing_approval_ends' as const,
  at: '2027-02-01T09:00:00.000Z',
  move: {
    words: 'Give it again',
    operation: 'standing.give',
    record: { kind: 'standing_approval', id: weekly },
  },
};
const dates = {
  runs_alone_until: '2027-02-05T09:00:00.000Z',
  first_stop_at: stop.at,
  first_stop: stop,
};
const standing = record(standingApprovalSchema, {
  id: weekly,
  state: 'active',
  product: { id: hopsesh, name: 'hopsesh' },
  sentence: 'Weekly notes of hopsesh on Bluesky.',
  ends_at: stop.at,
  ends_soon: false,
});

const answers: Answers<'main'> = {
  'queue.calendar': calendarOf(full),
  'queue.runway_get': ok({
    time_zone: 'UTC',
    ...dates,
    products: [
      {
        product_id: hopsesh,
        key: 'hopsesh',
        name: 'hopsesh',
        ...dates,
        streams: [
          {
            key: 'bluesky',
            name: 'hopsesh on Bluesky',
            work: 'post_api',
            until: stop.at,
            stopped: false,
            why: 'standing_approval_ends',
            waits_for: null,
            venue_id: bluesky,
            account_id: null,
            mailbox_id: null,
            move: stop.move,
            ends: [],
            held: [],
          },
        ],
      },
    ],
  }),
  'standing.list': ok({
    items: [standing],
    next_cursor: null,
    counts: { proposed: 0, active: 1, paused: 0, ended: 0, declined: 0 },
    approver: { rule: 'any_member', members: [] },
    choices: null,
  }),
  'decision.list': ok({
    items: [
      record(decisionSchema, {
        id: `insight:${fixedId('insight', 'one')}`,
        state: 'waiting',
        title: 'Use the new title in the store',
        default_action: 'accept',
        answer_by: '2027-01-15T09:00:00.000Z',
      }),
    ],
    next_cursor: null,
    waiting: 1,
    decided_by_default: 0,
    default_wait_hours: 72,
  }),
  'task.list': ok({
    items: [
      task('A far task', { state: 'held', held_reason: 'The connection was lost.', due_date: '2027-04-01' }),
      task('Show HN', { state: 'held' }),
    ],
    next_cursor: null,
  }),
  'account.list': ok({
    items: [
      record(accountSchema, {
        id: fixedId('account', 'pad'),
        handle: 'codonic',
        place: { ...record(accountSchema, {}).place, name: 'Bluesky' },
        pacing: {
          ...record(accountSchema, {}).pacing,
          week: { used: 3, most: 4, left: 1 },
          held_by: ['share'],
        },
      }),
    ],
    next_cursor: null,
  }),
  'product.list': ok({
    items: (
      [
        [pad, 'pad', 'Pad'],
        [hopsesh, 'hopsesh', 'hopsesh'],
      ] as const
    ).map(([product, key, name]) => record(productRowSchema, { id: product, key, name })),
    next_cursor: null,
  }),
};

type Drawn = Awaited<ReturnType<typeof renderScreen<'Calendar'>>>;
type Params = { view?: 'month' | 'week' | 'list'; from?: string; product?: string };
const draw = (more: Answers<'main'> = {}, params: Params = {}, person: 'viewer' | 'member' = 'member') =>
  renderScreen('Calendar', { params, answers: { ...answers, ...more }, person });
const press = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
const text = () => document.body.textContent ?? '';
const field = (anchor: string) => page.getByTestId(anchor).querySelector('input') as HTMLInputElement;
const day = (date: string) => page.getByTestId(`day-${date}`);
const line = (word: string) => page.getByTestId(`task-${id(word)}`);
const href = (within_: HTMLElement) => within(within_).getAllByRole('link')[0]?.getAttribute('href');

conformsToList('Calendar', { answers });

describe('the days', () => {
  it('says what goes out by itself this week and what waits', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'One thing goes out by itself this week. One waits for a yes.',
    );
    expect(text()).toContain('Mon 11 Jan to Sun 14 Feb · Today is Tue 12 Jan');
    expect(page.getAllByTestId(/^day-/)).toHaveLength(35);
    expect(day('2027-01-12').textContent).toContain('today');
  });

  it('draws what goes by itself apart from what waits for a yes, and says the hour it leaves', async () => {
    await draw();
    expect(line('Bluesky note').textContent).toContain('14:20 · Goes by itself · hopsesh');
    expect(line('LinkedIn post').textContent).toContain('08:30 · Waits for a yes · Pad');
    expect(line('Directory form').textContent).toContain('By hand, optional');
    expect(line('Weekly note').textContent).toContain('Done');
    expect(line('Old idea').textContent).toContain('Closed');
  });

  it('leads each item to its own screen', async () => {
    await draw();
    expect(href(line('Bluesky note'))).toBe(`/approvals/${holding}`);
    expect(href(line('LinkedIn post'))).toBe(`/drafts/${draft}`);
    expect(href(line('Show HN'))).toContain(brief);
    expect(href(line('Show HN'))).toContain('brief');
    expect(href(line('Directory form'))).toContain('/hopsesh');
    expect(within(day('2027-01-14')).getByText('A reply to a review').getAttribute('href')).toBe(
      `/approvals/${one}`,
    );
  });

  it('shows the gate of a held task, and that what was not posted blocked nothing', async () => {
    await draw();
    expect(line('Show HN').textContent).toContain(
      'Held · hopsesh · The install line is not tested on Windows.',
    );
    expect(line('Reddit post').textContent).toContain('Not posted · hopsesh · It blocked nothing');
  });

  it('marks the first stop with its reason, the end of the standing approval and the last day', async () => {
    await draw();
    const stopped = within(day('2027-02-01')).getByTestId('first-stop');
    expect(stopped.textContent).toContain('hopsesh on Bluesky. Give it again');
    expect(href(stopped)).toBe(`/standing/${weekly}`);
    expect(day('2027-02-01').textContent).toContain('This standing approval ends');
    expect(day('2027-02-05').textContent).toContain('Runs alone until this day');
  });

  it('lays the horizon over the weeks: how far it runs alone, and what goes by itself', async () => {
    const drawn = await draw();
    const lines = page.getAllByText(/^Runs alone until Fri 5 Feb/);
    expect(lines).toHaveLength(4);
    expect(lines[0]?.textContent).toContain('Goes by itself: Weekly notes of hopsesh on Bluesky.');
    drawn.unmount();
    await draw({
      'queue.runway_get': ok(sample('queue.runway_get', { runs_alone_until: null, time_zone: 'UTC' })),
    });
    expect(page.queryByText(/^Runs alone until Fri 5 Feb/)).toBeNull();
  });

  it('ends the line on the last day, and marks the first stop on its own', () => {
    const week = (from: string) =>
      Array.from({ length: 7 }, (_, at) => record(calendarDaySchema, { date: plus(from, at) }));
    const beside = {
      runway: sample('queue.runway_get', { ...dates, time_zone: 'UTC' }),
      today: '2027-01-12',
      zone: 'UTC',
    };
    expect(spanOf(week('2027-01-04'), beside)).toBeNull();
    expect(spanOf(week('2027-01-11'), beside)).toEqual({ from: 1, to: 6, stop: null, ends: false });
    expect(spanOf(week('2027-02-01'), beside)).toEqual({ from: 0, to: 4, stop: 0, ends: true });
    expect(spanOf(week('2027-02-08'), beside)).toBeNull();
  });

  it('says of an item after its stop that it waits for a yes', async () => {
    await draw();
    expect(line('Late note').textContent).toContain('Waits for a yes');
  });

  it('has the readings, the dated changes and the time a decision is taken', async () => {
    await draw();
    expect(day('2027-01-22').textContent).toContain('28-day reading of Pad');
    expect(day('2027-02-04').textContent).toContain('The public API closes');
    expect(day('2027-02-04').textContent).toContain('A dated change of Chrome Web Store');
    expect(day('2027-01-15').textContent).toContain(
      '09:00 · If nobody answers by then, the platform accepts it.',
    );
  });

  it('has the decisions of one day in one line of the month, and each by itself in the list', async () => {
    const two = ok({
      items: ['Take the first', 'Take the second'].map((title) =>
        record(decisionSchema, {
          id: `insight:${fixedId('insight', title)}`,
          state: 'waiting',
          title,
          default_action: 'accept',
          answer_by: '2027-01-15T09:00:00.000Z',
        }),
      ),
      next_cursor: null,
      waiting: 2,
      decided_by_default: 0,
      default_wait_hours: 72,
    });
    await draw({ 'decision.list': two });
    expect(day('2027-01-15').textContent).toContain('2 decisions without you');
    expect(day('2027-01-15').textContent).not.toContain('Take the first');
    expect(day('2027-01-15').querySelector('a[href^="/review"]')).not.toBeNull();
    page.getByRole('button', { name: 'List' }).click();
    expect((await page.findByText('Take the second')).textContent).toBe('Take the second');
  });
});

describe('the ways to look', () => {
  it('has a week and a list, in the address', async () => {
    const drawn = await draw();
    await drawn.user.click(within(page.getByTestId('view')).getByText('Week'));
    await drawn.settle();
    expect(drawn.address()).toBe('/calendar?view=week');
    expect(page.getAllByTestId(/^day-/)).toHaveLength(7);
    await drawn.user.click(within(page.getByTestId('view')).getByText('List'));
    await drawn.settle();
    expect(drawn.address()).toBe('/calendar?view=list');
    expect(page.queryByTestId('day-2027-01-12')).toBeNull();
    expect(day('2027-01-14')).not.toBeNull();
  });

  it('goes a week on, back, and to today', async () => {
    const drawn = await draw({}, { view: 'week' });
    expect(page.getByTestId('to-today').getAttribute('aria-disabled')).toBe('true');
    await press(drawn, 'later');
    expect(drawn.address()).toBe('/calendar?view=week&from=2027-01-18');
    expect(drawn.api.callsOf('queue.calendar').at(-1)?.input).toMatchObject({
      from: '2027-01-18',
      to: '2027-02-21',
    });
    await press(drawn, 'to-today');
    expect(drawn.address()).toBe('/calendar?view=week');
    await press(drawn, 'earlier');
    expect(drawn.address()).toBe('/calendar?view=week&from=2027-01-04');
  });

  it('asks for one product alone', async () => {
    const drawn = await draw();
    await drawn.user.click(within(page.getByTestId('products')).getByText('Pad'));
    await drawn.settle();
    expect(drawn.address()).toBe('/calendar?product=pad');
    for (const operation of ['queue.calendar', 'standing.list', 'queue.runway_get', 'account.list'] as const)
      expect(drawn.api.callsOf(operation).at(-1)?.input).toMatchObject({ product_id: pad });
  });
});

describe('around the grid', () => {
  it('has the rest of the week by the hour, without what is over', async () => {
    await draw();
    const week = page.getByTestId('this-week');
    expect(week.textContent).toMatch(/Wed 13 Jan · 08:30.*Thu 14 Jan · 14:20.*Thu 14 Jan · 16:00.*any time/);
    expect(week.textContent).not.toContain('Weekly note');
  });

  it('says what was moved, and why', async () => {
    await draw();
    expect(page.getByTestId('moved').textContent).toContain(
      'LinkedIn post: from Thu 14 Jan to Wed 13 Jan. Nothing competes with Show HN.',
    );
  });

  it('has the ends of the standing approvals, the room of an account and the readings', async () => {
    await draw();
    const end = page.getByTestId(`standing-${weekly}`);
    expect(end.textContent).toContain('Weekly notes of hopsesh on Bluesky.');
    expect(end.textContent).toContain('Mon 1 Feb');
    expect(href(end)).toBe(`/standing/${weekly}`);
    expect(page.getByTestId('room').textContent).toContain('Bluesky, codonic');
    expect(page.getByTestId('room').textContent).toContain('3 of 4');
    expect(page.getByTestId('room').textContent).toContain('promotes too much already');
    expect(page.getByTestId('readings').textContent).toContain('Fri 22 Jan · due');
  });

  it('says of no standing approval that everything waits for a yes', async () => {
    await draw({
      'standing.list': ok({
        items: [],
        next_cursor: null,
        counts: { proposed: 0, active: 0, paused: 0, ended: 0, declined: 0 },
        approver: { rule: 'any_member', members: [] },
        choices: null,
      }),
    });
    expect(text()).toContain('No standing approval is active. Everything that goes out waits for a yes.');
  });

  it('links non-standing first stops to the screen that moves them', async () => {
    const mailboxId = fixedId('mailbox', 'one');
    await draw({
      'queue.runway_get': ok(
        sample('queue.runway_get', {
          time_zone: 'UTC',
          runs_alone_until: '2027-02-05T09:00:00.000Z',
          first_stop_at: '2027-01-14T09:00:00.000Z',
          first_stop: {
            product_id: hopsesh,
            stream: 'mail',
            name: 'Email outreach',
            why: 'sign_in_lapses',
            at: '2027-01-14T09:00:00.000Z',
            move: {
              words: 'Reconnect the mailbox.',
              operation: 'outreach.mailbox_resume',
              record: { kind: 'mailbox', id: mailboxId },
            },
          },
          products: [],
        }),
      ),
    });
    const stopped = within(day('2027-01-14')).getByTestId('first-stop');
    expect(href(stopped)).toBe(`/mailboxes?mailbox=${mailboxId}`);
  });

  it('sorts ByTheHour numerically using 24-hour zone time regardless of display format', async () => {
    await draw({
      'queue.calendar': calendarOf({
        '2027-01-13': {
          tasks: [
            task('Nine AM task', { due_time: '09:00' }),
            task('Late night task', { due_time: '23:15' }),
          ],
          leaving: [
            {
              approval_id: fixedId('approval', 'morning'),
              title: 'Two PM release',
              product_id: hopsesh,
              task_id: null,
              venue: null,
              leaves_at: '2027-01-13T14:20:00.000Z',
              standing_approval_id: null,
            },
          ],
        },
      }),
    });
    const week = page.getByTestId('this-week').textContent ?? '';
    expect(week.indexOf('Nine AM task')).toBeLessThan(week.indexOf('Two PM release'));
    expect(week.indexOf('Two PM release')).toBeLessThan(week.indexOf('Late night task'));
  });
});

describe('gates', () => {
  it('names each with what would meet it and what it holds, and a held task of another day', async () => {
    await draw();
    const install = page.getByTestId(`gate-${fixedId('gate', 'Install line tested')}`);
    expect(install.textContent).toContain('Two of three systems are tested.');
    expect(install.textContent).toContain('Windows is not run.');
    expect(install.textContent).toContain('Holds: Show HN');
    expect(page.getByTestId(`held-${id('A far task')}`).textContent).toContain('The connection was lost.');
    expect(page.queryByTestId(`held-${id('Show HN')}`)).toBeNull();
  });

  it('looks again, takes the answer of a person, and the tag of a release', async () => {
    const drawn = await draw({ 'task.gate_check': ok(sample('task.gate_check', { id: id('Show HN') })) });
    const task_id = id('Show HN');
    await press(drawn, `look-${fixedId('gate', 'Install line tested')}`);
    expect(drawn.api.callsOf('task.gate_check').at(-1)?.input).toEqual({ task_id, answers: [] });
    const person = fixedId('gate', 'You looked at the rules');
    await press(drawn, `met-${person}`);
    expect(drawn.api.callsOf('task.gate_check').at(-1)?.input).toEqual({
      task_id,
      answers: [{ gate_id: person, met: true }],
    });
    await press(drawn, `not-met-${person}`);
    expect(drawn.api.callsOf('task.gate_check').at(-1)?.input).toEqual({
      task_id,
      answers: [{ gate_id: person, met: false }],
    });
    const release = fixedId('gate', 'Release tagged');
    expect(page.getByTestId(`set-tag-${release}`).getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(page.getByTestId(`tag-${release}`), 'v0.9.0');
    await press(drawn, `set-tag-${release}`);
    expect(drawn.api.callsOf('task.gate_check').at(-1)?.input).toEqual({
      task_id,
      answers: [{ gate_id: release, tag: 'v0.9.0' }],
    });
  });
});

describe('moving a task', () => {
  const open = async (drawn: Drawn) => {
    await press(drawn, `move-${id('LinkedIn post')}`);
    fireEvent.change(field('move-day'), { target: { value: '2027-01-15' } });
    await drawn.user.type(page.getByTestId('move-reason'), 'A holiday');
  };

  it('sends the new day and why, and says it is moved', async () => {
    const drawn = await draw({
      'task.update': ok(sample('task.update', { id: id('LinkedIn post'), due_date: '2027-01-15' })),
    });
    await open(drawn);
    const before = drawn.api.callsOf('queue.calendar').length;
    await press(drawn, 'move-act');
    expect(drawn.api.callsOf('task.update')[0]?.input).toEqual({
      task_id: id('LinkedIn post'),
      due_date: '2027-01-15',
      reason: 'A holiday',
    });
    expect(text()).toContain('Moved to Fri 15 Jan.');
    expect(page.queryByTestId('move')).toBeNull();
    expect(drawn.api.callsOf('queue.calendar').length).toBeGreaterThan(before);
  });

  it('names the limit that refused it, and keeps what was typed', async () => {
    const drawn = await draw({ 'task.update': refused('limit', 'Friday has no room on LinkedIn.') });
    await open(drawn);
    await press(drawn, 'move-act');
    expect(page.getByTestId('move').textContent).toContain('Friday has no room on LinkedIn.');
    expect((page.getByTestId('move-reason') as HTMLInputElement).value).toBe('A holiday');
  });

  it('is not overwritten while it is edited', async () => {
    const drawn = await draw();
    await open(drawn);
    await drawn.event('task.moved', { kind: 'task', id: id('LinkedIn post') });
    expect(field('move-day').value).toBe('2027-01-15');
  });

  it('is offered only where the day can still change, and needs a member', async () => {
    const drawn = await draw({}, {}, 'viewer');
    expect(page.queryByTestId(`move-${id('Weekly note')}`)).toBeNull();
    await press(drawn, `move-${id('LinkedIn post')}`);
    expect(page.getByTestId('move').textContent).toContain('Needs');
    expect(page.getByTestId('move-act').getAttribute('aria-disabled')).toBe('true');
  });
});

describe('the states of the page', () => {
  it('has an empty stretch that says so and leads to the plans', async () => {
    await draw({ 'queue.calendar': calendarOf({}) }, { from: '2027-03-15' });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Mon 15 Mar to Sun 18 Apr');
    expect(page.getByTestId('nothing').textContent).toContain('Nothing is planned on these days.');
    expect(page.getByText('The plan of Pad').getAttribute('href')).toBe('/p/pad/plan');
  });

  it('shows more of a long list of accounts', async () => {
    const account = record(accountSchema, { id: fixedId('account', 'two'), handle: 'second' });
    const drawn = await draw({
      'account.list': ({ cursor }) =>
        cursor === undefined
          ? ok({ items: [record(accountSchema, { handle: 'first' })], next_cursor: 'two' })
          : ok({ items: [account], next_cursor: null }),
    });
    await drawn.press(/more/i);
    expect(page.getByTestId('room').textContent).toContain('second');
  });

  it('is loading without a figure', async () => {
    await draw({ 'queue.calendar': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Calendar');
    expect(page.queryByTestId('nothing')).toBeNull();
  });

  it('is refused in the words of the server', async () => {
    await draw({ 'queue.calendar': refused('role', 'Your role does not read this.') });
    expect(text()).toContain('Your role does not read this.');
  });

  it('reads again on its events, and keeps the last reading where that fails', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'queue.calendar': broken });
    await drawn.event('task.done', { kind: 'task', id: id('Bluesky note') });
    expect(page.getAllByTestId('not-refreshed').length).toBeGreaterThan(0);
    expect(line('Bluesky note')).not.toBeNull();
    const before = drawn.api.callsOf('standing.list').length;
    await drawn.event('standing.given', { kind: 'standing_approval', id: weekly });
    expect(drawn.api.callsOf('standing.list').length).toBeGreaterThan(before);
  });

  it('can be read offline, and cannot move a task', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'queue.calendar': away });
    drawn.api.isAway = true;
    drawn.platform.setOnline(false);
    await drawn.event('task.done', { kind: 'task', id: id('Bluesky note') });
    expect(line('Bluesky note')).not.toBeNull();
    await press(drawn, `move-${id('LinkedIn post')}`);
    fireEvent.change(page.getByTestId('move-day').querySelector('input') as HTMLInputElement, {
      target: { value: '2027-01-15' },
    });
    expect(page.getByTestId('move-act').getAttribute('aria-disabled')).toBe('true');
  });

  it('keeps the grid where a part beside it could not be read', async () => {
    await draw({ 'standing.list': broken, 'queue.runway_get': broken, 'account.list': broken });
    expect(line('Bluesky note')).not.toBeNull();
  });
});
