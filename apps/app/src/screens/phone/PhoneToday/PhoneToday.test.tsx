import { approvalSchema } from '@superseo/api-contract/ops/main/approval';
import { decisionSchema } from '@superseo/api-contract/ops/main/decision';
import { noticeSchema } from '@superseo/api-contract/ops/main/notification';
import { releasedItemSchema } from '@superseo/api-contract/ops/main/standing';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { fireEvent, screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import {
  brief,
  code,
  gate,
  groups,
  handoff,
  lin,
  lost,
  mrfix,
  noGroups,
  noticeOf,
  noticesOf,
  paused,
  pausedOne,
  products,
  questionRow,
  queueOf,
  runwayWith,
  session,
  standingOne,
  standingsOf,
  thread,
  wave,
  waveRow,
  weekly,
} from './sample.ts';

const heldBack = fixedId('approval', 'held');
const expired = fixedId('approval', 'expired');
const replaced = fixedId('approval', 'replaced');
const withdrawn = fixedId('approval', 'withdrawn');
const left = fixedId('approval', 'left');
const placement = fixedId('placement', 'note');
const lesson = fixedId('lesson', 'short');

const text = (subject: string) => ({ ...record(noticeSchema, {}).text, subject, line: 'One line about it.' });
const mailbox = noticeOf('mailbox', {
  event: 'mailbox.paused_itself',
  urgency: 'stop',
  text: text('A mailbox paused itself'),
  record: { kind: 'mailbox', id: fixedId('mailbox', 'dana'), state: 'paused', is_gone: false },
});
const ask = noticeOf('ask', {
  urgency: 'needs_you',
  text: text('A yes is asked'),
  record: { kind: 'approval', id: wave, state: 'pending', is_gone: false },
});

const released = record(releasedItemSchema, {
  id: left,
  kind: 'standing',
  state: 'used',
  title: 'The weekly note',
  route: 'api',
  left_at: '2027-01-11T14:00:00.000Z',
  placement: {
    id: placement,
    state: 'live',
    url: 'https://bsky.app/1',
    posted_at: '2027-01-11T14:00:00.000Z',
    seen_live_at: '2027-01-11T14:05:00.000Z',
    last_checked_at: null,
    removed: null,
  },
});
const releases = (items: (typeof released)[], next_cursor: string | null = null) =>
  ok({
    items,
    next_cursor,
    standing_approval: { id: weekly, kind: 'post_api' as const, sentence: standingOne.sentence },
    counts: { left: 11, leaves_later: 1, cancelled: 0, held: 0 },
  });
const placements = (total: number, live: number) =>
  ok({
    ...sample('placement.list', {}),
    summary: {
      total,
      recorded: 0,
      live,
      not_found: 0,
      removed: 0,
      clicks: null,
      conversations: 0,
      routes: [],
    },
  });
const decision = record(decisionSchema, {
  id: `lesson:${lesson}`,
  record_kind: 'org_lesson',
  record_id: lesson,
  title: 'Keep notes short',
  default_action: 'apply',
  answer_by: '2027-01-14T09:00:00.000Z',
});
const decisions = (items: (typeof decision)[]) =>
  ok({ items, next_cursor: null, waiting: items.length, decided_by_default: 0, default_wait_hours: 72 });

const approvals: Answers<'main'>['approval.list'] = ({ states }) =>
  ok({
    items: states?.includes('expired')
      ? [
          record(approvalSchema, {
            id: expired,
            title: 'A reply that nobody answered',
            state: 'expired',
            expired_at: '2027-01-12T04:00:00.000Z',
          }),
          record(approvalSchema, {
            id: withdrawn,
            title: 'An answer to an old thread',
            state: 'cancelled',
            cancelled: {
              at: '2027-01-11T10:00:00.000Z',
              by: null,
              reason: 'The conversation went stale.',
              replaced_by_id: null,
            },
          }),
          record(approvalSchema, {
            id: replaced,
            title: 'Released by itself after all',
            state: 'cancelled',
            cancelled: {
              at: '2027-01-11T11:00:00.000Z',
              by: null,
              reason: 'Released under a standing approval',
              replaced_by_id: left,
            },
          }),
          record(approvalSchema, {
            id: fixedId('approval', 'old'),
            title: 'Expired last week',
            state: 'expired',
            expired_at: '2027-01-05T04:00:00.000Z',
          }),
        ]
      : [
          record(approvalSchema, {
            id: heldBack,
            title: 'A note that a check held',
            waits: {
              because: 'check',
              says: 'It names a rival.',
              check: null,
              breakpoint: null,
              held_under: { id: weekly, kind: 'post_api', sentence: standingOne.sentence },
            },
          }),
          record(approvalSchema, { id: wave, title: 'Second wave of emails' }),
        ],
    next_cursor: null,
    summary: null,
    approver: { rule: 'any_member', members: [] },
  });

const answers: Answers<'main'> = {
  'product.list': ok(products),
  'queue.runway_get': ok(runwayWith([lost])),
  'notification.list': ({ urgencies }) => ok(noticesOf(urgencies?.includes('stop') ? [mailbox] : [ask])),
  'standing.list': ok(standingsOf([standingOne, pausedOne])),
  'standing.release_list': releases([released]),
  'placement.list': placements(4, 3),
  'approval.list': approvals,
  'queue.get': ok(queueOf(groups)),
  'decision.list': decisions([decision]),
  'task.get': ok(
    sample('task.get', {
      id: thread,
      title: 'Post in the weekly thread',
      reason: 'It is the day of the thread.',
      note: 'Keep it to one line.',
      url: 'https://www.reddit.com/r/ipad',
      gates: [gate],
      steps: [{ says: 'Read the pinned post', url: 'https://www.reddit.com/r/ipad/pinned' }],
      after: ['The agents look whether it is live.'],
    }),
  ),
};

type Drawn = Awaited<ReturnType<typeof renderScreen<'PhoneToday'>>>;
const draw = (change: Answers<'main'> = {}, params: { group?: 'approve' | 'by_hand' | 'unblock' } = {}) =>
  renderScreen('PhoneToday', {
    params,
    answers: { ...answers, ...change },
    person: 'member',
    onPhone: true,
  });
const press = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};
/** The name of a row is what is pressed. */
const pressRow = async (drawn: Drawn, anchor: string) => {
  const [name] = within(page.getByTestId(anchor)).getAllByRole('button');
  if (name === undefined) throw new Error(`Nothing to press in ${anchor}`);
  await drawn.user.click(name);
  await drawn.settle();
};
const said = (anchor: string) => page.getByTestId(anchor).textContent ?? '';
const hrefOf = (anchor: string) => {
  const found = page.getByTestId(anchor);
  return (
    (found.matches('a') ? found : (found.querySelector('a') ?? found.closest('a')))?.getAttribute('href') ??
    ''
  );
};
const dayField = () => {
  const field = page.getByTestId('leave-day').querySelector('input');
  if (field === null) throw new Error('The day has a field');
  return field;
};
const all = () => document.body.textContent ?? '';

conformsToList('PhoneToday', { params: {}, answers });

describe('how long it runs alone', () => {
  it('begins with the day and the days from today', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Runs alone until Mon 8 Feb');
    expect(all()).toContain('27 days from today');
  });

  it('names the first stop, why it stops, and the move that is open to a person', async () => {
    await draw();
    const row = said('first-stop');
    expect(row).toContain('MrFix email outreach stops there');
    expect(row).toContain('What was approved for it has all gone out by then.');
    expect(row).toContain('Answer the request that waits.');
    expect(hrefOf('first-stop')).toBe(`/approvals/${wave}`);
    expect(within(page.getByTestId('first-stop')).queryByText('Stop')).toBeNull();
  });

  it('marks a first stop that is under two days away', async () => {
    const near = runwayWith([], { first_stop_at: '2027-01-13T09:00:00.000Z' });
    await draw({ 'queue.runway_get': ok(near) });
    expect(within(page.getByTestId('first-stop')).getByText('Stop')).not.toBeNull();
  });

  it('says that nothing runs alone, and offers the first standing approval', async () => {
    await draw({
      'queue.runway_get': ok(
        runwayWith([], { runs_alone_until: null, first_stop_at: null, first_stop: null }),
      ),
      'standing.list': ok(standingsOf([], { active: 0, paused: 0 })),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Nothing runs alone');
    expect(said('runs-alone')).toContain('Nothing goes out by itself now.');
    expect(said('proposed')).toContain('No standing approval is active.');
    expect(hrefOf('proposed')).toContain('state=proposed');
  });
});

describe('what runs with no end that is known', () => {
  it('is never said to have stopped', async () => {
    await draw({
      'queue.runway_get': ok(
        runwayWith([{ stopped: false, until: null }], {
          runs_alone_until: null,
          first_stop_at: null,
          first_stop: null,
        }),
      ),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Runs alone, with no end known');
    expect(said('runs-alone')).toContain('Nothing that runs has an end.');
  });

  it('does not contradict the end date when no single first stop is named', async () => {
    await draw({
      'queue.runway_get': ok(
        runwayWith([], {
          runs_alone_until: '2027-02-08T09:00:00.000Z',
          first_stop_at: null,
          first_stop: null,
        }),
      ),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Runs alone until Mon 8 Feb');
    expect(said('alone')).toContain('No one stop comes first before then.');
    expect(said('alone')).not.toContain('Nothing that runs has an end.');
  });
});

describe('what has stopped', () => {
  it('stands first, once for each thing, and leads to where it is repaired', async () => {
    await draw();
    expect(said(`stop-${mailbox.id}`)).toContain('A mailbox paused itself');
    expect(hrefOf(`stop-${mailbox.id}`)).toContain(`notice=${mailbox.id}`);
    expect(said(`paused-${paused}`)).toContain('Two posts were removed there.');
    expect(hrefOf(`paused-${paused}`)).toContain(paused);
    expect(said('stream-search')).toContain('A connection it needs is lost.');
    expect(said('stream-search')).toContain('It waits for an Admin.');
  });

  it('does not repeat a standing approval whose notice is there', async () => {
    const notice = noticeOf('standing', {
      urgency: 'stop',
      text: text('Mastodon paused itself'),
      record: { kind: 'standing_approval', id: paused, state: 'paused', is_gone: false },
    });
    await draw({
      'notification.list': ({ urgencies }) => ok(noticesOf(urgencies?.includes('stop') ? [notice] : [])),
    });
    expect(page.queryByTestId(`paused-${paused}`)).toBeNull();
    expect(hrefOf(`stop-${notice.id}`)).toContain(paused);
  });

  it('is not there while nothing has', async () => {
    await draw({
      'notification.list': ok(noticesOf([])),
      'standing.list': ok(standingsOf([standingOne])),
      'queue.runway_get': ok(runwayWith([])),
    });
    expect(page.queryByTestId('stopped')).toBeNull();
  });
});

describe('what went out by itself', () => {
  it('counts the posts since yesterday and names each place, with what was seen live', async () => {
    const drawn = await draw();
    expect(said('went-out')).toContain('Since Mon 11 Jan');
    expect(said('went-out')).toContain('4 posts, 3 seen live');
    expect(drawn.api.callsOf('placement.list')[0]?.input).toMatchObject({
      released: 'standing',
      posted_from: '2027-01-11',
    });
    expect(drawn.api.callsOf('standing.release_list').map(({ input }) => input)).toMatchObject([
      { standing_approval_id: weekly, state: 'left', since: '2027-01-11T00:00:00.000Z' },
    ]);
    expect(said(`under-${weekly}`)).toContain('1 more leaves later');
    expect(said(`released-${left}`)).toContain('Seen live');
    expect(hrefOf(`released-${left}`)).toContain(placement);
  });

  it('never calls live what nobody saw', async () => {
    const { placement: posted } = released;
    if (posted === null) throw new Error('The sample has a placement');
    await draw({
      'standing.release_list': releases([{ ...released, placement: { ...posted, seen_live_at: null } }]),
    });
    expect(said(`released-${left}`)).toContain('Not seen live yet');
  });

  it('shows more of one place', async () => {
    const second = fixedId('approval', 'second');
    const drawn = await draw({
      'standing.release_list': ({ cursor }) =>
        cursor === undefined
          ? releases([released], 'next')
          : releases([{ ...released, id: second, title: 'The note before' }]),
    });
    expect(page.queryByTestId(`released-${second}`)).toBeNull();
    expect(within(page.getByTestId(`under-${weekly}`)).getByText('1+')).not.toBeNull();
    await drawn.user.click(within(page.getByTestId(`under-${weekly}`)).getByRole('button'));
    await drawn.settle();
    expect(said(`released-${second}`)).toContain('The note before');
    expect(within(page.getByTestId(`under-${weekly}`)).getByText('2')).not.toBeNull();
  });

  it('names what is held for the person, with why', async () => {
    await draw();
    expect(said('held-for-you')).toContain('1 item is held for you');
    expect(said(`held-${heldBack}`)).toContain('It names a rival.');
    expect(hrefOf(`held-${heldBack}`)).toBe(`/approvals/${heldBack}`);
  });

  it('counts what is held only once every page of what waits was read', async () => {
    const more = fixedId('approval', 'more');
    const lists = answers['approval.list'];
    if (typeof lists !== 'function') throw new Error('The sample answers by state');
    const heldToo = record(approvalSchema, {
      id: more,
      title: 'Another that a check held',
      waits: {
        because: 'check',
        says: 'It names a price.',
        check: null,
        breakpoint: null,
        held_under: { id: weekly, kind: 'post_api', sentence: standingOne.sentence },
      },
    });
    const listed = (items: (typeof heldToo)[], next_cursor: string | null) =>
      ok({ items, next_cursor, summary: null, approver: { rule: 'any_member' as const, members: [] } });
    await draw({
      'approval.list': ({ states, cursor }) =>
        states?.includes('expired')
          ? listed([], null)
          : cursor === undefined
            ? listed([{ ...heldToo, id: heldBack }], 'next')
            : listed([heldToo], null),
    });
    expect(said('held-for-you')).toContain('2 items are held for you');
    expect(said(`held-${more}`)).toContain('It names a price.');
  });

  it('says so when nothing did', async () => {
    await draw({
      'standing.list': ok(standingsOf([])),
      'placement.list': placements(0, 0),
    });
    expect(said('went-out')).toContain('Nothing went out by itself since Mon 11 Jan.');
  });
});

describe('the queue', () => {
  it('has the three groups, each row with why it asks and its own screen', async () => {
    await draw();
    expect(said(`request-${wave}`)).toContain('No standing approval covers it');
    expect(said(`request-${wave}`)).toContain('6 min');
    expect(said(`request-${wave}`)).toContain('Expires');
    expect(hrefOf(`request-${wave}`)).toBe(`/approvals/${wave}`);
    expect(hrefOf(`task-${thread}`)).toBe(`/briefs/${brief}`);
    expect(said(`handoff-${handoff}`)).toContain('Hand-off');
    expect(hrefOf(`handoff-${handoff}`)).toBe(`/sessions/${session}`);
    expect(said('question-price')).toContain('1 text went on without the claim.');
    expect(hrefOf('question-price')).toBe('/chats?q=Is+the+price+per+seat+public%3F');
    expect(said(`decision-${decision.id}`)).toContain('Keep notes short');
    expect(said(`decision-${decision.id}`)).toContain('Applied');
  });

  it('sums the minutes and offers the first item, for the walk', async () => {
    await draw();
    expect(all()).toContain('16 min');
    expect(all()).toContain('for all 6');
    expect(hrefOf('start')).toBe(`/approvals/${wave}?walk=queue`);
  });

  it('shows one group, which the address keeps', async () => {
    const drawn = await draw({}, { group: 'by_hand' });
    expect(page.queryByTestId('group-approve')).toBeNull();
    expect(page.getByTestId(`task-${thread}`)).not.toBeNull();
    await press(drawn, 'show-all');
    expect(drawn.address()).toBe('/today');
    expect(page.getByTestId('group-approve')).not.toBeNull();
    await drawn.user.click(within(page.getByTestId('groups')).getByText('Faster with you'));
    await drawn.settle();
    expect(drawn.address()).toBe('/today?group=unblock');
  });

  it('says when nothing would move faster, and offers no walk', async () => {
    await draw({ 'queue.get': ok(queueOf(noGroups)), 'decision.list': decisions([]) });
    expect(said('nothing-yours')).toContain('Nothing would move faster with you now.');
    expect(page.queryByTestId('start')).toBeNull();
  });

  it('says how long a question waits, and never that a text went on which did not', async () => {
    const [approve, byHand, unblock] = groups;
    if (approve === undefined || byHand === undefined || unblock === undefined)
      throw new Error('Three groups');
    await draw({
      'queue.get': ok(
        queueOf([
          approve,
          byHand,
          {
            ...unblock,
            others: [{ ...questionRow, went_on: false, answer_by: '2027-01-13T09:00:00.000Z', drafts: [] }],
          },
        ]),
      ),
    });
    expect(said('question-price')).toContain('Texts go on without the claim from');
  });

  it('names what left the list since yesterday, with why, and nothing older', async () => {
    await draw();
    expect(said(`gone-${expired}`)).toContain('Nothing was sent.');
    expect(said(`gone-${withdrawn}`)).toContain('The conversation went stale.');
    expect(all()).not.toContain('Expired last week');
    expect(page.queryByTestId(`gone-${replaced}`)).toBeNull();
  });
});

describe('later', () => {
  it('reminds of a task at the moment that was shown', async () => {
    const drawn = await draw({
      'task.snooze': ok(sample('task.snooze', { remind_at: '2027-01-13T09:00:00.000Z' })),
    });
    await press(drawn, `remind-${code}`);
    await drawn.user.click(within(page.getByTestId('sheet')).getByText('Tomorrow'));
    await press(drawn, 'remind-do');
    expect(drawn.api.callsOf('task.snooze').map(({ input }) => input)).toEqual([
      { task_id: code, until: '2027-01-13T09:00:00.000Z' },
    ]);
    expect(page.queryByTestId('sheet')).toBeNull();
    expect(said('told')).toContain('It comes back');
  });

  it('keeps the sheet and says why where it was refused', async () => {
    const drawn = await draw({ 'task.snooze': refused('state', 'The task is done already.') });
    await press(drawn, `remind-${code}`);
    await press(drawn, 'remind-do');
    expect(said('sheet')).toContain('The task is done already.');
  });

  it('keeps the sheet where no answer came', async () => {
    const drawn = await draw({ 'task.snooze': broken });
    await press(drawn, `remind-${code}`);
    await press(drawn, 'remind-do');
    expect(page.getByTestId('sheet')).not.toBeNull();
    expect(page.queryByTestId('told')).toBeNull();
  });

  it('leaves a stop until a day, and only once there is one', async () => {
    const drawn = await draw({ 'notification.snooze': ok(mailbox) });
    await press(drawn, `leave-${mailbox.id}`);
    expect(page.getByTestId('leave-do').getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(dayField(), { target: { value: '2027-01-14' } });
    await press(drawn, 'leave-do');
    expect(drawn.api.callsOf('notification.snooze')[0]?.input).toEqual({
      notification_id: mailbox.id,
      until: '2027-01-14',
    });
    expect(said('leave')).toContain('Left until Thu 14 Jan. It stays as it is.');
  });

  it('leaves the nudges of a request, and takes it back', async () => {
    const leftAsk = { ...ask, left: { until: '2027-01-14T09:00:00.000Z', by: lin, is_on: true } };
    const drawn = await draw({
      'notification.list': ({ urgencies }) => ok(noticesOf(urgencies?.includes('stop') ? [] : [leftAsk])),
      'notification.snooze': ok(ask),
    });
    expect(said(`request-${wave}`)).toContain('Lin Park');
    await press(drawn, `leave-end-${ask.id}`);
    expect(drawn.api.callsOf('notification.snooze')[0]?.input).toEqual({
      notification_id: ask.id,
      until: null,
    });
  });
});

describe('what an item asks', () => {
  it('opens on this page, with its steps and the way to the place', async () => {
    const drawn = await draw();
    await pressRow(drawn, `gate-${gate.id}`);
    const sheet = said('sheet');
    expect(drawn.api.callsOf('task.get')[0]?.input).toEqual({ task_id: thread });
    expect(sheet).toContain('It is the day of the thread.');
    expect(sheet).toContain('Keep it to one line.');
    expect(sheet).toContain('You looked at the rules. It needs: Open the page and look.');
    expect(sheet).toContain('Read the pinned post');
    expect(sheet).toContain('The agents look whether it is live.');
    await press(drawn, 'open-page');
    expect(drawn.platform.seen.opened).toEqual(['https://www.reddit.com/r/ipad']);
  });

  it('says what the server says of a task that is gone', async () => {
    const drawn = await draw({ 'task.get': refused('not_found', 'There is no such task.') });
    await pressRow(drawn, `task-${code}`);
    expect(said('sheet')).toContain('There is no such task.');
  });
});

describe('the states', () => {
  it('is a page with its name while nothing has come', async () => {
    await draw({ 'queue.runway_get': stuck, 'queue.get': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Today');
    expect(all()).not.toContain('Nothing runs alone');
    expect(all()).not.toContain('Nothing would move faster');
  });

  it('shows the refusal of one part, and the others', async () => {
    await draw({ 'queue.runway_get': refused('role', 'Only a member sees this.') });
    expect(all()).toContain('Only a member sees this.');
    expect(page.getByTestId(`request-${wave}`)).not.toBeNull();
  });

  it('keeps what was read when it cannot be read again', async () => {
    const drawn = await draw();
    drawn.api.answer({ 'queue.get': away });
    await drawn.event('task.created');
    expect(page.getByTestId(`request-${wave}`)).not.toBeNull();
    expect(page.getAllByRole('button', { name: /Retry|Try again/ }).length).toBeGreaterThan(0);
  });

  it('can be read offline, and changes nothing', async () => {
    const drawn = await draw();
    drawn.platform.setOnline(false);
    await drawn.settle();
    expect(page.getByTestId(`request-${wave}`)).not.toBeNull();
    await press(drawn, `remind-${code}`);
    expect(page.getByTestId('remind-do').getAttribute('aria-disabled')).toBe('true');
  });

  it('reads each part again after the events that make it old', async () => {
    const drawn = await draw();
    const count = (
      operation: 'queue.get' | 'queue.runway_get' | 'standing.list' | 'approval.list' | 'decision.list',
    ) => drawn.api.callsOf(operation).length;
    const before = [count('queue.get'), count('queue.runway_get'), count('approval.list')];
    await drawn.event('approval.requested');
    expect(count('queue.get')).toBeGreaterThan(before[0] ?? 0);
    expect(count('queue.runway_get')).toBeGreaterThan(before[1] ?? 0);
    expect(count('approval.list')).toBeGreaterThan(before[2] ?? 0);
    const standings = count('standing.list');
    await drawn.event('standing.paused');
    expect(count('standing.list')).toBeGreaterThan(standings);
  });

  it('shows the way of a request without the time where none is known', async () => {
    const [approve] = groups;
    if (approve === undefined) throw new Error('The first group');
    await draw({
      'queue.get': ok(queueOf([{ ...approve, others: [{ ...waveRow, minutes: 0 }] }])),
    });
    expect(said(`request-${wave}`)).not.toContain('min');
  });

  it('routes every decision record kind to its own screen', async () => {
    const mrfixProduct = { id: mrfix, name: 'MrFix' };
    const cases = [
      ['plan_item', fixedId('plan_item', 'p1'), `/p/mrfix/plan/${fixedId('plan_item', 'p1')}`],
      ['campaign', fixedId('campaign', 'c1'), `/p/mrfix/campaigns/${fixedId('campaign', 'c1')}`],
      ['audience', fixedId('audience', 'a1'), '/p/mrfix/profile'],
      ['revision', fixedId('revision', 'r1'), `/revisions/${fixedId('revision', 'r1')}`],
      ['org_lesson', fixedId('lesson', 'l1'), `/lessons/${fixedId('lesson', 'l1')}`],
      ['prompt_set', fixedId('prompt_set', 'ps1'), '/p/mrfix/answers/prompts'],
      ['product_profile', fixedId('profile', 'pp1'), '/p/mrfix/profile'],
    ] as const;
    await draw({
      'decision.list': ok({
        items: cases.map(([kind, record_id]) =>
          record(decisionSchema, {
            id: `${kind}:${record_id}`,
            record_kind: kind,
            record_id,
            product_id: mrfix,
            product: mrfixProduct,
            title: `Decision ${kind}`,
          }),
        ),
        next_cursor: null,
        waiting: cases.length,
        decided_by_default: 0,
        default_wait_hours: 72,
      }),
    });
    for (const [kind, record_id, expected] of cases) {
      expect(hrefOf(`decision-${kind}:${record_id}`), kind).toBe(expected);
    }
  });

  it('surfaces a failure reading asks with Retry instead of hiding it', async () => {
    await draw({
      'notification.list': ({ urgencies }) =>
        urgencies?.includes('needs_you') ? away : ok(noticesOf([mailbox])),
    });
    expect(page.getAllByRole('button', { name: /Retry|Try again/ }).length).toBeGreaterThan(0);
  });

  it('reads every page of standing approvals and stopped notices', async () => {
    const secondStanding = {
      ...pausedOne,
      id: fixedId('standing', 'paused2'),
      sentence: 'Second page paused standing',
    };
    const secondStop = noticeOf('stop2', {
      event: 'mailbox.paused_itself',
      urgency: 'stop',
      text: text('Second page stop notice'),
      record: { kind: 'mailbox', id: fixedId('mailbox', 'm2'), state: 'paused', is_gone: false },
    });
    await draw({
      'standing.list': ({ cursor }) =>
        cursor === undefined
          ? ok({ ...standingsOf([standingOne]), next_cursor: 'p2' })
          : ok({ ...standingsOf([secondStanding]), next_cursor: null }),
      'notification.list': ({ urgencies, cursor }) =>
        urgencies?.includes('stop')
          ? cursor === undefined
            ? ok({ ...noticesOf([mailbox]), next_cursor: 'p2' })
            : ok({ ...noticesOf([secondStop]), next_cursor: null })
          : ok(noticesOf([])),
    });
    expect(said(`paused-${secondStanding.id}`)).toContain('Second page paused standing');
    expect(said(`stop-${secondStop.id}`)).toContain('Second page stop notice');
  });

  it('computes Leave until min and max dates in the caller timezone', async () => {
    const drawn = await draw();
    // The fake stream sends no keepalives, so stop it before advancing 18 hours.
    drawn.engine.live.stop();
    // 2027-01-13T03:00Z is still Tue 12 Jan in America/Los_Angeles (UTC-8).
    await drawn.pass(18 * 3_600_000);
    (drawn.platform.device as { timeZone: string }).timeZone = 'America/Los_Angeles';
    await press(drawn, `leave-${mailbox.id}`);
    const field = dayField();
    expect(field.getAttribute('min')).toBe('2027-01-13');
    expect(field.getAttribute('max')).toBe('2027-02-09');
  });
});
