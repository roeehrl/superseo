import type { DataOf } from '@superseo/screens/define';
import type { ChatAnswer } from '@superseo/screens/live';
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
import { act, screen as page, within } from '@testing-library/react';
import { useSyncExternalStore } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { type Agent, type Message, type Row, type Run, type Thread, turnsOf } from './parts/chats.ts';

let fakeChatAnswer: ChatAnswer | null = null;
const chatAnswerListeners = new Set<() => void>();
const setFakeChatAnswer = (next: ChatAnswer | null) => {
  fakeChatAnswer = next;
  for (const listener of chatAnswerListeners) listener();
};

vi.mock('@superseo/screens/live', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@superseo/screens/live')>();
  return {
    ...actual,
    useChatAnswer(runId: string | null) {
      const overridden = useSyncExternalStore(
        (listener) => {
          chatAnswerListeners.add(listener);
          return () => chatAnswerListeners.delete(listener);
        },
        () => fakeChatAnswer,
      );
      const real = actual.useChatAnswer(overridden === null ? runId : null);
      return overridden ?? real;
    },
  };
});

afterEach(() => {
  fakeChatAnswer = null;
  chatAnswerListeners.clear();
});

const mrfix = fixedId('product', 'mrfix');
const [seats, week, lins] = ['seats', 'week', 'lins'].map((name) => fixedId('thread', name)) as [
  string,
  string,
  string,
];
const orchestrator = fixedId('agent', 'orchestrator');
const supervisor = fixedId('agent', 'mrfix');
const run = fixedId('run', 'answer');
const child = fixedId('run', 'child');
const [asked, wrote, answered] = ['asked', 'wrote', 'answered'].map((name) => fixedId('message', name)) as [
  string,
  string,
  string,
];
const fact = fixedId('fact', 'price');
const draft = fixedId('draft', 'forum');
const item = fixedId('plan-item', 'pricing');
const phrase = fixedId('never-say', 'price');
const standing = fixedId('standing', 'posts');
const note = fixedId('note', 'price');
const task = fixedId('task', 'connect');
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };
const lin = { id: fixedId('membership', 'lin'), name: 'Lin Wei', via: null };
const now = '2027-01-12T09:00:00.000Z';
const mine = 'Pricing is on request. Never quote a number.';

type Product = DataOf<'main', 'product.list'>['items'][number];
const productOf = (name: string, id: string): Product => ({
  id,
  key: name,
  name,
  type: null,
  one_line: null,
  state: 'planned',
  state_reason: null,
  state_changed_at: now,
  onboarding: null,
  paused: false,
  paused_by: null,
  paused_at: null,
  waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 0, total: 0 },
  created_at: now,
});

type Standing = DataOf<'main', 'standing.list'>['items'][number];
const standingOf = (more: Partial<Standing> = {}): Standing => ({
  id: standing,
  state: 'proposed',
  kind: 'email_answer',
  product_id: mrfix,
  product: { id: mrfix, name: 'MrFix' },
  venue_id: null,
  place: null,
  text_tier: 'draft_ok',
  account_id: null,
  account: null,
  mailbox_id: null,
  mailbox: null,
  route: 'api',
  campaign_id: null,
  campaign: null,
  text_kind: null,
  scope: { reply_details: ['later'], campaign_id: null },
  sentence: 'Answers to "later" for MrFix',
  scope_hash: 'a',
  fingerprint: 'a',
  caps: { per_day: 1, per_week: 2 },
  caps_count: 'posts',
  used: { today: 0, this_week: 0 },
  budget_cents: 0,
  spent_cents: 0,
  starts_at: now,
  ends_at: '2027-04-12T09:00:00.000Z',
  ends_soon: false,
  hold_minutes: 0,
  proposed: { kind: 'person', by: dana, run_id: null, at: now, reason: 'Two a week' },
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
  ...more,
});

const rowOf = (id: string, more: Partial<Row> = {}): Row => ({
  id,
  title: 'Is the price per seat public?',
  agent: { id: supervisor, type: 'supervisor', name: 'MrFix supervisor' },
  product: { id: mrfix, key: 'mrfix', name: 'MrFix' },
  anchor: { kind: 'draft', id: draft, name: 'The forum reply' },
  owner: dana,
  is_mine: true,
  is_shared: false,
  opened_by_agent: true,
  answered_at: null,
  last_message: { id: answered, author: 'agent', line: 'Understood. I did three things.', at: now },
  message_count: 3,
  is_summarized: false,
  created_at: '2027-01-12T08:37:00.000Z',
  last_at: now,
  archived_at: null,
  ...more,
});
const rows = [
  rowOf(seats),
  rowOf(week, {
    title: 'This week across the three products',
    agent: { id: orchestrator, type: 'orchestrator', name: 'Orchestrator' },
    product: null,
    anchor: null,
    opened_by_agent: false,
    is_summarized: true,
    last_at: '2027-01-04T09:00:00.000Z',
  }),
  rowOf(lins, {
    title: 'The install line',
    owner: lin,
    is_mine: false,
    is_shared: true,
    opened_by_agent: false,
  }),
];
const messageOf = (id: string, more: Partial<Message> = {}): Message => ({
  id,
  author: 'agent',
  by: null,
  run_id: null,
  body: 'Two forum threads ask what it costs.',
  refs: [],
  created_at: now,
  ...more,
});
const changedBy = (operation: string, kind: string, id: string, name: string): Run['changed'][number] => ({
  operation,
  record: { kind, id, name },
  at: now,
});
const runOf = (more: Partial<Run> = {}): Run => ({
  id: run,
  state: 'done',
  state_reason: null,
  queued_for: null,
  paused_by: null,
  wait: null,
  now: null,
  subagents: [],
  cost_with_subagents_micros: 40_000,
  created_at: now,
  finished_at: now,
  active_ms: 11_000,
  did: [
    {
      seq: 1,
      operation: 'fact.list',
      effect: 'READ',
      state: 'done',
      line: 'Looked for a price on the fact sheet.',
      child_run_id: null,
    },
    {
      seq: 2,
      operation: 'fact.propose',
      effect: 'WRITE',
      state: 'done',
      line: 'Proposed a fact.',
      child_run_id: child,
    },
  ],
  changed: [
    changedBy('fact.propose', 'fact', fact, 'Pricing is on request.'),
    changedBy('fact.never_say_propose', 'never_say', phrase, 'A price for a seat'),
    changedBy('draft.save', 'draft', draft, 'Reply in a drawing forum'),
    changedBy('plan.item_save', 'plan_item', item, 'A pricing page'),
    changedBy('standing.propose', 'standing_approval', standing, 'Posts on LinkedIn'),
  ],
  ...more,
});
const messages = [
  messageOf(asked),
  messageOf(wrote, { author: 'person', by: dana, run_id: run, body: mine }),
  messageOf(answered, { run_id: run, body: 'Understood. I did three things.' }),
];
const threadOf = (more: Partial<Thread> = {}): Thread => ({
  ...rowOf(seats),
  may_write: true,
  paused_by: null,
  messages,
  runs: [runOf()],
  cost_micros: 90_000,
  loaded: {
    product: { id: mrfix, key: 'mrfix', name: 'MrFix', profile_version: 7 },
    facts: 13,
    never_say: 7,
    reads: [{ operation: 'fact.list', times: 2 }],
  },
  notes: [],
  ...more,
});
/** The person wrote, and no answer is there yet. */
const unanswered = (more: Partial<Run>, of: Partial<Thread> = {}) =>
  ok(threadOf({ messages: messages.slice(0, 2), runs: [runOf({ changed: [], did: [], ...more })], ...of }));

const agentOf = (id: string, name: string, more: Partial<Agent> = {}): Agent => ({
  id,
  kind: 'supervisor',
  name,
  product_id: mrfix,
  product: { id: mrfix, key: 'mrfix', name: 'MrFix' },
  state: 'idle',
  since: null,
  paused_by: null,
  pause: null,
  runs: [],
  subagents: [],
  waits_for_person: [],
  last_run: null,
  today: { cost_micros: 400_000, runs: 3, model_calls: 9, budget_micros: 5_000_000, subagents: [] },
  next_turn_at: null,
  directives: [],
  escalations: [],
  ...more,
});
const escalation = {
  id: fixedId('escalation', 'budget'),
  product_id: mrfix,
  question: 'Move budget to the launch?',
  subject: null,
  created_at: now,
  expires_at: null,
  run_id: null,
  asked_by: { id: null, name: 'MrFix supervisor', via: null },
};
const agentsOf = (more: Partial<Agent> = {}) =>
  ok({
    items: [
      agentOf(orchestrator, 'Orchestrator', {
        kind: 'orchestrator',
        product: null,
        product_id: null,
        escalations: [escalation],
      }),
      agentOf(supervisor, 'MrFix supervisor', more),
    ],
    day_started_at: now,
    read_at: now,
  });
type OneNote = DataOf<'main', 'agent.note_list'>['items'][number];
const noteOf = (more: Partial<OneNote> = {}): OneNote => ({
  note_id: note,
  version: 1,
  is_current: true,
  agent: { id: supervisor, kind: 'supervisor', name: 'MrFix supervisor' },
  product: { id: mrfix, key: 'mrfix', name: 'MrFix' },
  body: 'The price per seat is not public.',
  source: 'chat',
  thread: { id: seats, title: 'Is the price per seat public?' },
  written_by: null,
  created_at: now,
  removed_at: null,
  ...more,
});
const notes = (items: readonly OneNote[]) => ok({ items: [...items], next_cursor: null });
type Task = DataOf<'main', 'task.list'>['items'][number];
const taskOf = (id: string, more: Partial<Task> = {}): Task => ({
  id,
  product_id: mrfix,
  campaign_id: null,
  plan_item_id: null,
  opportunity_id: null,
  after_task_id: null,
  kind: 'measure.connect',
  engine: 'measure',
  title: 'Connect the search console',
  reason: 'Without it no ranking is read.',
  state: 'needs_person',
  group: 'unblock',
  route: null,
  text_tier: null,
  language: null,
  venue_id: null,
  venue: null,
  account_id: null,
  url: null,
  record: null,
  draft_id: draft,
  minutes: 5,
  due_date: '2027-01-12',
  due_time: null,
  window_ends_at: null,
  moved: null,
  owner: null,
  owner_id: null,
  needs_person_at: now,
  remind_at: null,
  held_reason: null,
  gates_unmet: 0,
  completed_at: null,
  created_at: now,
  updated_at: now,
  leaves: null,
  ...more,
});
const settings: DataOf<'main', 'settings.get'> = {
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
  default_wait_hours: 4,
  backup_person: null,
  signin_from_vault: false,
  kept: [],
  level: { ceiling: 'full', own: null, subjects: [] },
  autonomy: [
    {
      row: 'research_and_drafts',
      what: 'Research and drafts',
      by_default: 'The platform does it',
      may_set: 'A person starts each',
      is_floor: false,
      value: 'default',
      over_micros: null,
      account_ids: null,
      set_by: null,
      set_at: null,
    },
    {
      row: 'own_pull_request',
      what: 'A pull request in your own repository',
      by_default: 'The supervisor opens it',
      may_set: 'It waits',
      is_floor: false,
      value: 'wait',
      over_micros: null,
      account_ids: null,
      set_by: null,
      set_at: null,
    },
  ],
  breakpoints: [],
  route_overrides: [],
};
const answers: Answers<'main'> = {
  'product.list': ok({ items: [productOf('mrfix', mrfix)], next_cursor: null }),
  'chat.thread_list': (input) =>
    'opened_by' in input
      ? ok({ items: [rowOf(seats)], next_cursor: null })
      : ok({ items: rows, next_cursor: null }),
  'agent.list': agentsOf(),
  'task.list': ok({
    items: [taskOf(task), taskOf(fixedId('task', 'approve'), { group: 'approve', title: 'Approve a post' })],
    next_cursor: null,
  }),
  'chat.thread_get': ok(threadOf()),
  'agent.note_list': notes([noteOf()]),
  'settings.get': ok(settings),
  'standing.list': ok({
    items: [
      standingOf(),
      standingOf({ id: fixedId('standing', 'given'), state: 'active', sentence: 'Posts of Pad' }),
    ],
    next_cursor: null,
    counts: { proposed: 1, active: 1, paused: 0, ended: 0, declined: 0 },
    choices: null,
    approver: { rule: 'any_member' as const, members: [] },
  }),
};

conformsToList('Chats', { params: { thread: seats }, answers });

interface Options {
  readonly params?: Record<string, string>;
  readonly person?: 'viewer';
  readonly mode?: 'power';
}
const open = (more: Answers<'main'> = {}, { params = { thread: seats }, person, mode }: Options = {}) =>
  renderScreen('Chats', {
    params,
    answers: {
      ...answers,
      ...(mode === undefined
        ? {}
        : { 'gui.prefs_get': ok({ showing_level: 'checkpoints', mode, theme: 'day' }) }),
      ...more,
    } as Answers<'main'>,
    ...(person === undefined ? {} : { person }),
  });
const list = { params: {} };
const title = () => page.getByRole('heading', { level: 1 }).textContent;
const text = (anchor: string) => page.getByTestId(anchor).textContent ?? '';
const href = (anchor: string) => page.getByTestId(anchor).getAttribute('href');
const isOff = (anchor: string) => page.getByTestId(anchor).getAttribute('aria-disabled') === 'true';
type Drawn = Awaited<ReturnType<typeof open>>;
const click = async (drawn: Drawn, anchor: string) => {
  await drawn.user.click(page.getByTestId(anchor));
  await drawn.settle();
};

describe('the runs of a thread', () => {
  it('stand under the answer, and under the question while no answer is there', () => {
    expect(turnsOf(threadOf()).map((turn) => turn.run?.id ?? null)).toEqual([null, null, run]);
    expect(turnsOf(threadOf({ messages: messages.slice(0, 2) })).map((turn) => turn.run?.id ?? null)).toEqual(
      [null, run],
    );
    expect(turnsOf(threadOf({ runs: [] })).every((turn) => turn.run === null)).toBe(true);
  });
});

describe('the list', () => {
  it('leads with what an agent asked and opens the most recent thread by default', async () => {
    await open({}, list);
    expect(title()).toBe('An agent asked you something.');
    expect(page.getByTestId('open-thread')).not.toBeNull();
  });

  it('shows each thread with its agent, its record and who reads it', async () => {
    await open({}, list);
    const row = page.getByTestId(`thread-${seats}`);
    expect(row.textContent).toContain('MrFix supervisor');
    expect(row.textContent).toContain('About The forum reply');
    expect(row.textContent).toContain('Waits for your answer');
    expect(within(row).getAllByRole('link')[0]?.getAttribute('href')).toBe(`/chats/${seats}`);
    expect(text(`thread-${week}`)).toContain('summarised and continued');
    expect(text(`thread-${lins}`)).toContain('Shared');
    expect(text(`thread-${lins}`)).toContain('Of Lin Wei');
    expect(text('threads')).toContain('Today');
    expect(text('threads')).toContain('Earlier');
  });

  it('is narrowed by the agent and the words of the address', async () => {
    const drawn = await open({}, { params: { agent: supervisor, q: 'price' } });
    expect(drawn.api.callsOf('chat.thread_list').map(({ input }) => input)).toContainEqual({
      agent_id: supervisor,
      search: 'price',
    });
  });

  it('puts what is typed into the address once the person rests', async () => {
    const drawn = await open({}, list);
    await drawn.user.type(page.getByTestId('search'), 'price');
    expect(drawn.address()).toBe('/chats');
    await drawn.pass(300);
    expect(drawn.address()).toBe('/chats?q=price');
  });

  it('says what goes here, and another sentence where the search empties it', async () => {
    const none = { 'chat.thread_list': ok({ items: [], next_cursor: null }) };
    const first = await open(none, list);
    expect(title()).toBe('Talk to an agent, and see what it did.');
    expect(page.getByText(/You have no thread yet\./u)).toBeTruthy();
    expect(page.getByText('No agent asked you anything.')).toBeTruthy();
    first.unmount();
    const drawn = await open(none, { params: { q: 'price' } });
    expect(text('none-here')).toContain('No thread has these words');
    await drawn.press('Show every thread');
    expect(drawn.address()).toBe('/chats');
  });

  it('shows the next page', async () => {
    const drawn = await open(
      {
        'chat.thread_list': (input) =>
          'opened_by' in input
            ? ok({ items: [], next_cursor: null })
            : 'cursor' in input
              ? ok({ items: [rows[1] as Row], next_cursor: null })
              : ok({ items: [rows[0] as Row], next_cursor: 'next' }),
      },
      list,
    );
    await drawn.press('Show more');
    expect(page.getByTestId(`thread-${week}`)).toBeTruthy();
    expect(page.queryByTestId('more-rows')).toBeNull();
  });
});

const opened = ok<DataOf<'main', 'chat.thread_open'>>({
  thread_id: week,
  title: '',
  agent: { id: orchestrator, type: 'orchestrator', name: 'Orchestrator' },
  product_id: null,
  anchor: null,
  joined: false,
  message_id: null,
});

describe('starting a thread', () => {
  it('opens an empty one with the Orchestrator, and goes to it', async () => {
    const drawn = await open({ 'chat.thread_open': opened }, list);
    await click(drawn, 'new-thread');
    expect(drawn.api.callsOf('chat.thread_open')).toMatchObject([{ input: { agent_type: 'orchestrator' } }]);
    expect(drawn.address()).toBe(`/chats/${week}`);
  });

  it('opens it with the agent that the list is narrowed to, or with the one that is chosen', async () => {
    const drawn = await open(
      { 'chat.thread_open': refused('state', 'The product is archived.') },
      { params: { agent: supervisor } },
    );
    await click(drawn, 'new-thread');
    expect(page.getByText(/The product is archived\./u)).toBeTruthy();
    await click(drawn, `start-${orchestrator}`);
    expect(drawn.api.callsOf('chat.thread_open').map(({ input }) => input)).toEqual([
      { agent_id: supervisor },
      { agent_id: orchestrator },
    ]);
  });

  it('offers a subagent in Power mode alone', async () => {
    const simple = await open({}, list);
    expect(page.queryByTestId('subagent')).toBeNull();
    expect(text('start')).toContain('In Power mode you can also talk to one subagent.');
    simple.unmount();
    const drawn = await open({ 'chat.thread_open': opened }, { params: {}, mode: 'power' });
    expect(isOff('start-subagent')).toBe(true);
    await drawn.user.selectOptions(
      within(page.getByTestId('subagent-type')).getByRole('combobox'),
      'Researcher',
    );
    await drawn.user.selectOptions(
      within(page.getByTestId('subagent-product')).getByRole('combobox'),
      'mrfix',
    );
    await click(drawn, 'start-subagent');
    expect(drawn.api.callsOf('chat.thread_open')).toMatchObject([
      { input: { agent_type: 'researcher', product_id: mrfix } },
    ]);
  });
});

describe('what agents asked', () => {
  it('lists the threads they opened, and the tasks that a person unblocks with their draft', async () => {
    const drawn = await open({}, list);
    expect(text(`asked-${seats}`)).toContain('Is the price per seat public?');
    const waits = page.getByTestId(`task-${task}`);
    expect(waits.textContent).toContain('Without it no ranking is read.');
    expect(within(waits).getByRole('link').getAttribute('href')).toBe(`/drafts/${draft}`);
    expect(text('asked')).not.toContain('Approve a post');
    expect(drawn.api.callsOf('task.list')).toMatchObject([{ input: { states: ['needs_person'] } }]);
  });

  it('is read again when an agent asks', async () => {
    let isAsked = false;
    const drawn = await open(
      {
        'chat.thread_list': () => ok({ items: isAsked ? [rowOf(seats)] : [], next_cursor: null }),
      },
      list,
    );
    expect(text('asked')).toContain('No agent asked you anything.');
    isAsked = true;
    await drawn.event('chat.question_asked', { kind: 'chat_threads', id: seats });
    expect(text(`asked-${seats}`)).toContain('Is the price per seat public?');
    expect(title()).toBe('An agent asked you something.');
  });

  it('puts the open questions first, however many pages there are, and the last three answers', async () => {
    const answeredOnes = ['a', 'b', 'c', 'd'].map((name) =>
      rowOf(fixedId('thread', name), { answered_at: now }),
    );
    await open(
      {
        'chat.thread_list': (input) =>
          'cursor' in input
            ? ok({ items: [rowOf(seats)], next_cursor: null })
            : ok({ items: answeredOnes, next_cursor: 'opened_by' in input ? 'next' : null }),
      },
      list,
    );
    const shown = [...page.getByTestId('asked').querySelectorAll('[data-testid^="asked-"]')];
    expect(shown[0]?.getAttribute('data-testid')).toBe(`asked-${seats}`);
    expect(page.queryByTestId(`asked-${fixedId('thread', 'd')}`)).toBeNull();
    expect(title()).toBe('An agent asked you something.');
  });

  it('says when one was answered', async () => {
    await open(
      { 'chat.thread_list': ok({ items: [rowOf(seats, { answered_at: now })], next_cursor: null }) },
      list,
    );
    expect(text(`asked-${seats}`)).toContain('You answered');
    expect(title()).toBe('Talk to an agent, and see what it did.');
  });
});

describe('asking the Orchestrator', () => {
  const said = (joined: boolean, read_at: string | null) =>
    ok<DataOf<'main', 'agent.escalate'>>({ escalation, joined, read_at });

  it('needs a product and a question, and says when it is read', async () => {
    const drawn = await open({ 'agent.escalate': said(true, '2027-01-12T10:00:00.000Z') }, list);
    expect(text('escalate')).toContain('Move budget to the launch?');
    expect(isOff('escalate-send')).toBe(true);
    await drawn.user.selectOptions(
      within(page.getByTestId('escalate-product')).getByRole('combobox'),
      'mrfix',
    );
    await drawn.user.type(page.getByTestId('escalate-question'), 'May MrFix wait a week?');
    await click(drawn, 'escalate-send');
    expect(drawn.api.callsOf('agent.escalate').map(({ input }) => input)).toEqual([
      { product_id: mrfix, question: 'May MrFix wait a week?' },
    ]);
    expect(text('escalated')).toContain('It joined an open question');
    expect(text('escalated')).toContain('10:00');
    expect((page.getByTestId('escalate-question') as HTMLTextAreaElement).value).toBe('');
  });
});

describe('the open thread', () => {
  it('shows each message, and under an answer what was done, in how long and at what cost', async () => {
    await open();
    expect(text(`message-${asked}`)).toContain('Asked you');
    expect(text(`message-${wrote}`)).toContain('Dana Reyes');
    expect(text(`message-${wrote}`)).toContain(mine);
    const work = text(`run-${run}`);
    expect(work).toContain('2 operations');
    expect(work).toContain('11 s');
    expect(work).toContain('$0.04');
    expect(work).toContain('Looked for a price on the fact sheet.');
    const links = within(page.getByTestId(`run-${run}`))
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(links).toContain(`/runs/${run}`);
    expect(links).toContain(`/runs/${child}`);
    expect(links).toContain(`/drafts/${draft}`);
    expect(links).toContain(`/p/mrfix/plan/${item}`);
    expect(links).toContain('/p/mrfix/profile');
    expect(href('anchored')).toBe(`/drafts/${draft}`);
  });

  it('shows a proposed standing approval with its scope, and gives none', async () => {
    await open();
    const card = page.getByTestId(`changed-${standing}`);
    expect(card.textContent).toContain('Answers to');
    expect(card.textContent).toContain('No chat gives one.');
    expect(page.getByTestId(`read-${standing}`).textContent).toContain('Read and give');
    expect(href(`read-${standing}`)).toBe(`/standing/${standing}`);
  });

  it('shows what is loaded, the notes, what the agent may do and the figures', async () => {
    const drawn = await open();
    expect(text('loaded')).toContain('Version 7');
    expect(text('loaded')).toContain('13 confirmed facts');
    expect(text('loaded')).toContain('7 entries');
    expect(text('loaded')).toContain('2 times');
    expect(text(`note-${note}`)).toContain('The price per seat is not public.');
    expect(drawn.api.callsOf('agent.note_list')).toMatchObject([{ input: { thread_id: seats } }]);
    expect(text('may-research_and_drafts')).toContain('As it is set for everyone: The platform does it');
    expect(text('may-own_pull_request')).toContain('It waits for a yes');
    expect(text('may')).toContain('Posts of Pad');
    expect(text('figures')).toContain('$0.09');
    expect(text('figures')).toContain('By the agent');
  });

  it('is one empty thread before anything is written', async () => {
    await open({ 'chat.thread_get': ok(threadOf({ messages: [], runs: [], title: '', anchor: null })) });
    expect(text('open-thread')).toContain('An empty thread');
    expect(text('open-thread')).toContain('Nothing is written yet.');
    expect(page.queryByTestId('anchored')).toBeNull();
  });

  it('says that a long one is summarised', async () => {
    await open({ 'chat.thread_get': ok(threadOf({ is_summarized: true })) });
    expect(text('summarized')).toContain('works with a summary');
  });

  it('keeps a place for what was done where the level hides it', async () => {
    const hidden = { subject: 'run_trace', level_needed: 'summaries' } as const;
    await open({
      'chat.thread_get': ok(
        threadOf({ runs: [runOf({ did: hidden })], loaded: { ...threadOf().loaded, reads: hidden } }),
      ),
    });
    expect(page.getAllByTestId('hidden-run_trace')).toHaveLength(2);
    expect(text(`run-${run}`)).not.toContain('operations');
    expect(text(`run-${run}`)).toContain('$0.04');
  });
});

describe('writing', () => {
  const sent = ok({ thread_id: seats, message_id: wrote, run_id: run, sent_at: now });

  it('sends what was written, holds every show while it is typed, and empties the field', async () => {
    const drawn = await open({ 'chat.send': sent });
    expect(isOff('send')).toBe(true);
    await drawn.user.type(page.getByTestId('composer-text'), 'What else is missing? ');
    expect(drawn.engine.holds.get()).toContain('typing');
    await click(drawn, 'send');
    expect(drawn.api.callsOf('chat.send').map(({ input }) => input)).toEqual([
      { thread_id: seats, body: 'What else is missing?' },
    ]);
    expect((page.getByTestId('composer-text') as HTMLTextAreaElement).value).toBe('');
    expect(drawn.engine.holds.get()).not.toContain('typing');
    expect(drawn.api.callsOf('chat.thread_get').length).toBeGreaterThan(1);
  });

  it('keeps the words where the send was refused, and while the thread is read again', async () => {
    const drawn = await open({ 'chat.send': refused('limit', 'Too many messages in a minute.') });
    await drawn.user.type(page.getByTestId('composer-text'), 'Again');
    await click(drawn, 'send');
    expect(text('composer')).toContain('Too many messages in a minute.');
    await drawn.event('run.done', { kind: 'runs', id: run });
    expect((page.getByTestId('composer-text') as HTMLTextAreaElement).value).toBe('Again');
  });

  const step = { seq: 3, name: 'fact.list', provider: null, tier: null, started_at: now };
  it('offers Stop while an answer is written, with a question first', async () => {
    const drawn = await open({
      'chat.thread_get': unanswered({ state: 'running', finished_at: null, now: step }),
      'run.stop': [
        needsConfirm('The run stops. What it recorded stays.'),
        ok({ run_id: run, state: 'stopped' as const, stopped_run_ids: [run] }),
      ],
    });
    expect(text(`run-${run}`)).toContain('It is writing the answer. Now: fact.list');
    expect(isOff('send')).toBe(true);
    await click(drawn, 'stop');
    expect(drawn.api.callsOf('run.stop')).toMatchObject([{ input: { run_id: run } }]);
    expect(drawn.api.callsOf('run.stop')[0]?.confirm).not.toBe(true);
    const dialog = page.getByTestId('confirm');
    expect(dialog.textContent).toContain('What it recorded stays.');
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('run.stop')[1]?.confirm).toBe(true);
    expect(text('composer')).toContain('It stops where it is.');
  });

  it('says that a run failed, and tries again with the same words', async () => {
    const drawn = await open({
      'chat.thread_get': unanswered({ state: 'failed', state_reason: 'The model gave no answer.' }),
      'chat.send': sent,
    });
    expect(text(`run-${run}`)).toContain('This run failed');
    expect(text(`run-${run}`)).toContain('The model gave no answer.');
    await click(drawn, 'try-again');
    expect(drawn.api.callsOf('chat.send').map(({ input }) => input)).toEqual([
      { thread_id: seats, body: mine },
    ]);
  });

  it('is read again at each step of a run, which only the stream tells of', async () => {
    const writes = (name: string) =>
      unanswered({ state: 'running', finished_at: null, now: { ...step, name } });
    const drawn = await open({ 'chat.thread_get': [writes('fact.list'), writes('draft.save')] });
    drawn.api.stream.progress({ kind: 'run', id: run });
    await drawn.pass(300);
    expect(text(`run-${run}`)).toContain('Now: draft.save');
  });

  it.each([
    ['queued', 'It waits for its turn.'],
    ['stopped', 'You stopped this run.'],
    ['stopped_budget', 'It stopped at its budget.'],
  ] as const)('says what became of a run that is %s', async (state, sentence) => {
    await open({ 'chat.thread_get': unanswered({ state }) });
    expect(text(`run-${run}`)).toContain(sentence);
  });

  it.each([
    [{ paused_by: 'organization' }, 'All agents of your organization are paused.'],
    [{ paused_by: 'agent' }, 'This agent is paused.'],
    [{ may_write: false, is_mine: false }, 'Only the owner of this thread writes in it.'],
    [{ may_write: false, archived_at: now }, 'This thread is archived.'],
    [{ may_write: false }, 'The product of this thread is archived'],
  ] as const)('is closed, and says why: %o', async (more, sentence) => {
    await open({ 'chat.thread_get': ok(threadOf(more)) });
    expect(text('composer-closed')).toContain(sentence);
    expect(isOff('send')).toBe(true);
    expect(page.queryByTestId('composer-text')).toBeNull();
  });

  it('is closed once the budget of the day is spent', async () => {
    await open({
      'agent.list': agentsOf({
        today: { cost_micros: 5_000_000, runs: 9, model_calls: 90, budget_micros: 5_000_000, subagents: [] },
      }),
    });
    expect(text('composer-closed')).toContain('budget for today is spent');
  });

  it('is out of reach for a viewer', async () => {
    await open(
      { 'chat.thread_get': ok(threadOf({ may_write: false, is_mine: false, is_shared: true })) },
      {
        person: 'viewer',
      },
    );
    for (const anchor of ['send', 'new-thread', `confirm-${fact}`, `edit-${note}`, 'add-note'])
      expect(isOff(anchor)).toBe(true);
    expect(page.queryByTestId('share')).toBeNull();
    expect(page.queryByTestId('delete')).toBeNull();
  });
});

describe('confirming a fact', () => {
  const confirmed = ok<DataOf<'main', 'fact.confirm'>>({
    fact: {
      id: fact,
      product_id: mrfix,
      statement: 'Pricing is on request.',
      state: 'confirmed',
      is_public: true,
      valid_until: null,
      source: { source_id: null, url: null, place: 'A chat', from_outside: false, changed_at: null },
      replaces_fact_id: null,
      proposed: { by: null, at: now },
      confirmed: { by: dana, at: now },
      rejected: null,
      retired: null,
    },
    drafts_checked_again: 2,
  });

  it('is the person’s own act, and asks first', async () => {
    const drawn = await open({
      'fact.confirm': [needsConfirm('Drafts may state it from now on.'), confirmed],
    });
    await click(drawn, `confirm-${fact}`);
    expect(drawn.api.callsOf('fact.confirm')).toMatchObject([{ input: { fact_id: fact } }]);
    expect(drawn.api.callsOf('fact.confirm')[0]?.confirm).not.toBe(true);
    const dialog = page.getByTestId('confirm');
    expect(dialog.textContent).toContain('Drafts may state it from now on.');
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('fact.confirm')[1]?.confirm).toBe(true);
    expect(text(`changed-${fact}`)).toContain('2 drafts are checked again.');
  });

  it('says that it was confirmed already', async () => {
    const drawn = await open({ 'fact.confirm': refused('state', 'Only a proposed fact can be confirmed.') });
    await click(drawn, `confirm-${fact}`);
    expect(text(`changed-${fact}`)).toContain('Only a proposed fact can be confirmed.');
  });
});

describe('the notes', () => {
  it('are changed in place', async () => {
    const drawn = await open({ 'agent.note_save': ok(noteOf({ version: 2 })) });
    await click(drawn, `edit-${note}`);
    expect(isOff('save-note')).toBe(true);
    await drawn.user.type(page.getByTestId('note-text'), ' Say so.');
    await click(drawn, 'save-note');
    expect(drawn.api.callsOf('agent.note_save').map(({ input }) => input)).toEqual([
      { note_id: note, body: 'The price per seat is not public. Say so.' },
    ]);
    expect(page.queryByTestId('note-text')).toBeNull();
  });

  it('keep an edit while they are read again', async () => {
    const drawn = await open({
      'agent.note_list': [notes([noteOf()]), notes([noteOf({ body: 'Another.' })])],
    });
    await click(drawn, `edit-${note}`);
    await drawn.user.type(page.getByTestId('note-text'), ' Mine.');
    await drawn.event('run.done', { kind: 'runs', id: run });
    expect((page.getByTestId('note-text') as HTMLTextAreaElement).value).toBe(
      'The price per seat is not public. Mine.',
    );
    await click(drawn, 'cancel-note');
    expect(text(`note-${note}`)).toContain('Another.');
  });

  it('take a new one from this thread', async () => {
    const drawn = await open({ 'agent.note_list': notes([]), 'agent.note_save': ok(noteOf()) });
    expect(text('notes')).toContain('It kept nothing from this thread yet.');
    await click(drawn, 'add-note');
    await drawn.user.type(page.getByTestId('note-text'), 'Short sentences.');
    await click(drawn, 'save-note');
    expect(drawn.api.callsOf('agent.note_save').map(({ input }) => input)).toEqual([
      { thread_id: seats, agent_id: supervisor, body: 'Short sentences.' },
    ]);
  });

  it('are removed', async () => {
    const drawn = await open({
      'agent.note_list': [notes([noteOf()]), notes([])],
      'agent.note_remove': ok({ note_id: note, version: 1, removed_at: now }),
    });
    await click(drawn, `remove-${note}`);
    expect(drawn.api.callsOf('agent.note_remove')).toMatchObject([{ input: { note_id: note } }]);
    expect(page.queryByTestId(`note-${note}`)).toBeNull();
    expect(text('notes')).toContain('The note is gone from its memory.');
  });
});

describe('keeping the thread', () => {
  it('shares it, and makes it private', async () => {
    const drawn = await open({ 'chat.thread_share': ok({ thread_id: seats, is_shared: true as const }) });
    expect(text('sharing')).toContain('Only you read this thread.');
    await click(drawn, 'share');
    expect(drawn.api.callsOf('chat.thread_share')).toMatchObject([{ input: { thread_id: seats } }]);
    expect(text('sharing')).toContain('Everyone in the organization reads it now.');
    drawn.unmount();
    const other = await open({
      'chat.thread_get': ok(threadOf({ is_shared: true })),
      'chat.thread_unshare': ok({ thread_id: seats, is_shared: false as const }),
    });
    await click(other, 'unshare');
    expect(other.api.callsOf('chat.thread_unshare')).toMatchObject([{ input: { thread_id: seats } }]);
    expect(text('sharing')).toContain('Only you read it now.');
  });

  it('archives it, and goes back to the list', async () => {
    const drawn = await open({ 'chat.thread_archive': ok({ thread_id: seats, archived_at: now }) });
    await click(drawn, 'archive');
    expect(drawn.api.callsOf('chat.thread_archive')).toMatchObject([{ input: { thread_id: seats } }]);
    expect(drawn.address()).toBe('/chats');
  });

  it('deletes it after a question', async () => {
    const drawn = await open({
      'chat.thread_delete': [
        needsConfirm('This chat goes for good, with 3 messages.'),
        ok({ thread_id: seats, deleted_at: now, messages: 3, stopped_run_ids: [] }),
      ],
    });
    await click(drawn, 'delete');
    expect(drawn.api.callsOf('chat.thread_delete')[0]?.confirm).not.toBe(true);
    expect(drawn.address()).toBe(`/chats/${seats}`);
    const dialog = page.getByTestId('confirm');
    expect(dialog.textContent).toContain('This chat goes for good');
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('chat.thread_delete')[1]).toMatchObject({
      confirm: true,
      input: { thread_id: seats },
    });
    expect(drawn.address()).toBe('/chats');
  });
});

describe('the states of the page', () => {
  it('shows its shape while it reads', async () => {
    await open({ 'chat.thread_get': stuck });
    expect(page.queryByTestId('open-thread')).toBeNull();
    expect(page.queryByTestId('figures')).toBeNull();
  });

  it('says that a thread is not there', async () => {
    await open({ 'chat.thread_get': refused('not_found', 'There is no such chat.') });
    expect(page.getByText(/There is no such chat\./u)).toBeTruthy();
  });

  it('says that the server gave no answer', async () => {
    await open({ 'chat.thread_get': broken });
    expect(page.getAllByRole('button', { name: /again|retry/iu }).length).toBeGreaterThan(0);
  });

  it('keeps the last reading while the server is away', async () => {
    const drawn = await open({ 'chat.thread_get': [ok(threadOf()), away] });
    await drawn.event('run.done', { kind: 'runs', id: run });
    expect(text(`message-${answered}`)).toContain('I did three things.');
  });

  it.each(['run.started', 'run.done', 'run.failed'])('reads the thread again on %s', async (event) => {
    const drawn = await open();
    const before = drawn.api.callsOf('chat.thread_get').length;
    await drawn.event(event);
    expect(drawn.api.callsOf('chat.thread_get').length).toBeGreaterThan(before);
  });

  it('is one column on a phone, with the way back to the threads', async () => {
    await renderScreen('Chats', { params: { thread: seats }, answers, width: 'phone' });
    expect(page.getByTestId('open-thread')).toBeTruthy();
    expect(page.queryByTestId('threads')).toBeNull();
    expect(href('back-to-list')).toBe('/chats');
  });
});

describe('review fixes', () => {
  const standingList = (items: readonly Standing[]) =>
    ok({
      items: [...items],
      next_cursor: null,
      counts: { proposed: 0, active: 0, paused: 0, ended: 0, declined: 0 },
      choices: null,
      approver: { rule: 'any_member' as const, members: [] },
    });

  it.each([
    ['paused', 'It is paused.'],
    ['ended', 'It has ended.'],
    ['declined', 'It was declined.'],
  ] as const)('reports a %s standing approval honestly, not as an open proposal', async (state, copy) => {
    const drawn = await open({
      'standing.list': standingList([standingOf({ state })]),
    });
    const card = page.getByTestId(`changed-${standing}`);
    expect(card.textContent).toContain(copy);
    expect(card.textContent).not.toContain('No chat gives one.');
    expect(page.getByTestId(`read-${standing}`).textContent).toBe('Read it');
    const calls = drawn.api.callsOf('standing.list');
    for (const call of calls) {
      expect(call.input).not.toHaveProperty('product_id');
    }
    expect(
      calls.some(({ input }) => typeof input === 'object' && input !== null && !('states' in input)),
    ).toBe(true);
  });

  it('never presents a missing or loading standing approval as an open proposal', async () => {
    const drawn = await open({ 'standing.list': standingList([]) });
    const card = page.getByTestId(`changed-${standing}`);
    expect(card.textContent).toContain('Open it to see whether it still waits for a yes.');
    expect(card.textContent).not.toContain('No chat gives one.');
    expect(page.getByTestId(`read-${standing}`).textContent).toBe('Read it');
    drawn.unmount();

    await open({ 'standing.list': stuck });
    expect(page.getByTestId(`changed-${standing}`).textContent).not.toContain('No chat gives one.');
    expect(page.getByTestId(`read-${standing}`).textContent).toBe('Read it');
  });

  it('includes org-wide standing approvals in MayDo when filtered by thread product', async () => {
    const orgWide = standingOf({
      id: fixedId('standing', 'org-wide'),
      product_id: null,
      state: 'active',
      sentence: 'Org-wide replies across products',
    });
    const otherProd = standingOf({
      id: fixedId('standing', 'other-prod'),
      product_id: fixedId('product', 'other'),
      state: 'active',
      sentence: 'Other product replies',
    });
    await open({ 'standing.list': standingList([orgWide, otherProd]) });
    expect(text('may')).toContain('Org-wide replies across products');
    expect(text('may')).not.toContain('Other product replies');
  });

  it('announces live chat answer state transitions politely without per-token churn and translates refusal reasons', async () => {
    setFakeChatAnswer({ state: 'streaming', text: '', refusal: null });
    await open({ 'chat.thread_get': unanswered({ state: 'running', finished_at: null }) });
    const statuses = () =>
      within(page.getByTestId(`run-${run}`))
        .getAllByRole('status')
        .filter((el) => el.getAttribute('aria-live') === 'polite');
    const live = statuses().find((el) => el.textContent === 'It is writing the answer.');
    expect(live).toBeDefined();

    await act(async () => setFakeChatAnswer({ state: 'streaming', text: 'Draft ', refusal: null }));
    expect(live?.textContent).toBe('It is writing the answer.');
    expect(page.getByTestId(`chat-stream-${run}`).textContent).toContain('Draft');

    await act(async () => setFakeChatAnswer({ state: 'streaming', text: 'Draft answer', refusal: null }));
    expect(live?.textContent).toBe('It is writing the answer.');
    expect(page.getByTestId(`chat-stream-${run}`).textContent).toContain('Draft answer');

    await act(async () => setFakeChatAnswer({ state: 'done', text: 'Draft answer', refusal: null }));
    expect(live?.textContent).toBe('Done');

    await act(async () =>
      setFakeChatAnswer({ state: 'ended', text: 'Draft answer', refusal: { reason: 'guardrail' } }),
    );
    expect(live?.textContent).toBe('A check stopped this');
    expect(page.getByTestId(`chat-stream-${run}`).textContent).toContain('A check stopped this');
    expect(page.getByTestId(`chat-stream-${run}`).textContent).not.toContain('guardrail');
  });
});
