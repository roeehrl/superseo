import { refuse } from '@superseo/api-contract/ops';
import queueContracts from '@superseo/api-contract/ops/main/queue';
import { strangeIn } from '@superseo/testing/answers';
import { expect, test } from 'vitest';
import { connect, createPlatform } from './host.ts';

const id = (n: number) => `0b8f8a52-6f0c-4b8e-9a55-${String(n).padStart(12, '0')}`;

const approval = (n: number) => ({
  id: id(n),
  operation: 'approval.request',
  waits_because: 'no_standing',
  asked_at: '2027-01-12T08:00:00.000Z',
});
/** The queue as `queue.get` answers it: the tasks, and beside them what waits for the person and is no task. */
const queueOf = (...tasks: object[]) => ({
  day: '2027-01-12',
  member_id: null,
  groups: [
    {
      key: 'approve',
      name: 'Approve',
      optional: false,
      tasks: [],
      others: [
        {
          what: 'approval',
          id: id(21),
          title: 'A sequence for makers',
          product_id: id(1),
          minutes: 2,
          route: 'api',
          approval: approval(21),
        },
      ],
    },
    { key: 'post_by_hand', name: 'Post by hand (optional)', optional: true, tasks, others: [] },
    {
      key: 'unblock',
      name: 'Would move faster with you',
      optional: false,
      tasks: [],
      others: [
        {
          what: 'question',
          id: 'price',
          title: 'Is it free for a team?',
          product_id: id(1),
          minutes: null,
          choices: ['Yes', 'No'],
          went_on: false,
          drafts: [],
        },
        { what: 'handoff', id: id(22), title: 'Sign in', product_id: null, minutes: 1, task_id: id(4) },
      ],
    },
  ],
});
const answersOf = (group: { operations: Record<string, unknown> }, name: string) =>
  (group.operations[name] as { output: Parameters<typeof strangeIn>[1] }).output;

const orientation = {
  'mcp.whoami': { person: 'Dana', level: 'operate' },
  'org.get': { name: 'Codonic' },
  'product.list': { items: [{ id: id(1) }] },
  'run.list': { items: [] },
  'queue.runway_get': { runs_alone_until: '2027-02-01', first_stop: { product: 'MrFix' } },
  'approval.list': { items: [{ id: id(2), state: 'pending' }] },
  'decision.list': { items: [] },
  'browser.handoff_list': { items: [] },
  'standing.list': { items: [{ id: id(3), state: 'active' }] },
  'queue.get': queueOf({
    id: id(4),
    title: 'Post to HN',
    route: 'by_hand',
    points: ['Long words'],
    approval: approval(23),
  }),
};

test('the queue of these tests is one that its operation could answer', () => {
  expect(strangeIn(orientation['queue.get'], answersOf(queueContracts, 'queue.get'), 'queue')).toEqual([]);
});

test('the overview says until when the platform runs alone, and what waits', async () => {
  const platform = createPlatform();
  platform.answers(orientation);
  const { use } = await connect(platform);
  const { answer } = await use('superseo_overview');
  expect(answer.data).toMatchObject({
    you: { person: 'Dana' },
    runs_alone: { runs_alone_until: '2027-02-01', first_stop: { product: 'MrFix' } },
    waits_for_a_person: { approvals: { items: [{ id: id(2) }] } },
    may_leave_by_itself: { items: [{ id: id(3) }] },
  });
  // An entry says what it is, whether anybody has to do it, and the ids of the request and the task behind it.
  expect(answer.data.queue.groups).toMatchObject([
    { others: [{ what: 'approval', id: id(21), route: 'api', approval_id: id(21) }] },
    { optional: true, tasks: [{ id: id(4), title: 'Post to HN', route: 'by_hand', approval_id: id(23) }] },
    { others: [{ what: 'question' }, { what: 'handoff', task_id: id(4) }] },
  ]);
  expect(JSON.stringify(answer.data.queue)).not.toContain('Long words');
  expect(answer.show.link).toBe('https://app.superseo.example/today');
  expect(platform.calls.every((call) => call.tool === 'superseo_overview')).toBe(true);
});

test('a decision that was taken already does not wait for a person', async () => {
  const platform = createPlatform();
  const decisions = [
    { id: id(31), state: 'decided_by_default' },
    { id: id(32), state: 'waiting' },
  ];
  platform.answers({
    ...orientation,
    'decision.list': ({ input }) => ({
      items: decisions.filter(({ state }) => input.state === undefined || state === input.state),
    }),
  });
  const { use } = await connect(platform);
  const { answer } = await use('superseo_overview');
  expect(answer.data.waits_for_a_person.decisions.items).toEqual([decisions[1]]);
});

test('a part of the overview that fails leaves the rest whole', async () => {
  const platform = createPlatform();
  platform.answers({
    ...orientation,
    'run.list': () => {
      throw new Error('a fault');
    },
    'decision.list': () => {
      throw refuse.role('member');
    },
  });
  const { use } = await connect(platform);
  const { answer, isError } = await use('superseo_overview');
  expect(isError).toBe(false);
  expect(answer.data.organization).toEqual({ name: 'Codonic' });
  expect(answer.data.missing.running.text).toContain('could not be read');
  expect(answer.data.missing.decisions).toMatchObject({ reason: 'role', needs: 'member' });
  expect(platform.faults).toHaveLength(1);
});

test('the overview is refused whole while agents are switched off', async () => {
  const platform = createPlatform();
  const off = () => {
    throw refuse.paused('Agent access is paused.');
  };
  platform.answers(Object.fromEntries(Object.keys(orientation).map((name) => [name, off])));
  const { use } = await connect(platform);
  const { answer, isError } = await use('superseo_overview');
  expect(isError).toBe(true);
  expect(answer.refusal.reason).toBe('switch');
});

test('the queue brings each task with its draft and its place', async () => {
  const platform = createPlatform();
  platform.answers({
    'queue.get': queueOf({ id: id(1) }, { id: id(2) }, { id: id(3) }),
    'task.get': ({ input }) => ({ id: input.task_id, draft_id: id(8), venue_id: id(9) }),
    'draft.get': { id: id(8), body: 'A text' },
    'venue.get': { id: id(9), tier: 'brief_only' },
  });
  const { use } = await connect(platform);
  const { answer } = await use('superseo_queue', { limit: 2 });
  expect(answer.data).toMatchObject({ total: 3, next_skip: 2 });
  expect(answer.data.tasks[0]).toMatchObject({
    task: { id: id(1) },
    draft: { body: 'A text' },
    venue: { tier: 'brief_only' },
  });
  // What waits for the person and is no task is told too, each with the operation that settles it.
  expect(answer.data.others).toMatchObject([
    { what: 'approval', id: id(21), group: 'approve', optional: false },
    { what: 'question', title: 'Is it free for a team?' },
    { what: 'handoff', id: id(22) },
  ]);
  expect(answer.data.others_total).toEqual({ all: 3, approval: 1, question: 1, handoff: 1 });
  expect(answer.data.settled_by).toMatchObject({
    approval: { read: 'approval.get' },
    question: { operation: 'product.question_answer' },
    handoff: { read: 'browser.session_get' },
  });
  expect(answer.data.settled_by.gate).toBeUndefined();
  const rest = await use('superseo_queue', { limit: 2, skip: 2 });
  expect(rest.answer.data.tasks).toHaveLength(1);
  expect(rest.answer.data.next_skip).toBeUndefined();
});

test('one task that is not there is a refusal', async () => {
  const platform = createPlatform();
  platform.answers({
    'task.get': () => {
      throw refuse.notFound('task');
    },
  });
  const { use } = await connect(platform);
  expect((await use('superseo_queue', { task_id: id(1) })).isError).toBe(true);
});

test('a product is registered with its first link, and the others follow under keys of their own', async () => {
  const platform = createPlatform();
  platform.answers({
    'product.register': { status: 'ok', data: { product_id: id(1), run_id: id(2) }, event: 7 },
    'source.add': ({ input }) => {
      if (String(input.url).includes('bad')) throw refuse.invalid('url', 'It does not open.');
      return { source_id: id(3) };
    },
  });
  const { use } = await connect(platform);
  const { answer } = await use('superseo_product_register', {
    name: 'Pad',
    links: ['https://pad.example', 'https://github.com/pad', 'https://bad.example'],
    idempotency_key: 'register-pad',
  });
  expect(answer.event).toBe(7);
  expect(answer.data.product.run_id).toBe(id(2));
  expect(answer.data.links_added[1].refusal.field).toBe('url');
  expect(platform.calls.map((call) => call.idempotencyKey)).toEqual([
    'register-pad',
    'register-pad:source-0',
    'register-pad:source-1',
  ]);
  expect(platform.calls[0]?.input).toEqual({ name: 'Pad', links: ['https://pad.example'] });

  const noted = await use('superseo_product_register', {
    name: 'Pad',
    links: ['https://pad.example'],
    note: 'Desktop app for repair shops.',
    idempotency_key: 'register-pad-noted',
  });
  expect(noted.answer.status).toBe('ok');
  expect(platform.calls[3]?.input).toEqual({
    name: 'Pad',
    links: ['https://pad.example'],
    note: 'Desktop app for repair shops.',
  });
});

test('the guide holds the place, the facts, the never-say list and the allowed values', async () => {
  const platform = createPlatform();
  platform.answers({
    'venue.get': { tier: 'draft_ok' },
    'fact.list': { items: [{ statement: 'It is free' }] },
    'fact.never_say_list': { items: [{ value: 'best' }] },
    'knowledge.search': { items: [] },
    'mcp.operation_get': { name: 'draft.save' },
  });
  const { use } = await connect(platform);
  const { answer } = await use('superseo_guide', { product_id: id(1), venue_id: id(2) });
  expect(Object.keys(answer.data)).toEqual([
    'rules',
    'place',
    'facts',
    'never_say',
    'known',
    'allowed_values',
  ]);
  expect(answer.show.result).toEqual({ screen: 'VenueDetail', params: { venue: id(2) } });
  expect(answer.data.rules).toContain(
    'After a release that waits for a person, use superseo_wait. If your client cannot hold a call, look at superseo_overview later.',
  );
  expect(answer.data.rules).toContain(
    'When an item is released, tell the person what leaves, when, and under which standing approval, and that approval.cancel stops it until then.',
  );
});

test('the guide holds the whole of both lists, however long they are', async () => {
  const platform = createPlatform();
  const all = Array.from({ length: 230 }, (_, n) => ({ id: id(n), statement: `Fact ${n}` }));
  const paged = (input: Readonly<Record<string, unknown>>) => {
    const from = Number(input.cursor ?? 0);
    const to = from + Number(input.limit ?? 50);
    return { items: all.slice(from, to), next_cursor: to < all.length ? String(to) : null };
  };
  platform.answers({
    'fact.list': ({ input, part = 1 }) => {
      const { items, next_cursor } = paged(input);
      // Each page is longer than an answer may be, and comes in two parts.
      const half = items.length / 2;
      return {
        status: 'ok',
        data: { items: part === 1 ? items.slice(0, half) : items.slice(half), next_cursor },
        part: { n: part, of: 2, narrow: '' },
      };
    },
    'fact.never_say_list': ({ input }) => ({ ...paged(input), trademarks: [{ mark: 'Acme' }] }),
    'mcp.operation_get': { name: 'draft.save' },
  });
  const { use } = await connect(platform);
  const { answer } = await use('superseo_guide', { product_id: id(1) });
  for (const list of [answer.data.facts, answer.data.never_say]) {
    expect(list.items).toEqual(all);
    expect(list.next_cursor).toBeNull();
  }
  expect(answer.data.never_say.trademarks).toEqual([{ mark: 'Acme' }]);
  for (const { operation, input } of platform.calls) {
    if (operation.startsWith('fact.')) expect(input.states).toEqual(['confirmed']);
  }
});

test('a draft with problems is not saved, and one without is saved in the same call', async () => {
  const platform = createPlatform();
  let problems: object[] = [{ check: 'never_say', words: 'best' }];
  platform.answers({
    'draft.check': () => ({ problems }),
    'draft.save': ({ input }) => ({ draft_id: id(5), version: 1, body: input.body }),
  });
  const { use } = await connect(platform);
  const input = { product_id: id(1), venue_id: id(2), body: 'The best app' };
  const first = await use('superseo_draft_save', input);
  expect(first.answer.data).toMatchObject({ saved: false, problems: [{ words: 'best' }] });
  expect(platform.names()).toEqual(['draft.check']);
  problems = [];
  const dry = await use('superseo_draft_save', { ...input, dry_run: true });
  expect(dry.answer.data.saved).toBe(false);
  const saved = await use('superseo_draft_save', { ...input, body: 'A free app' });
  expect(saved.answer.data).toMatchObject({ saved: true, draft: { body: 'A free app' } });
  problems = [{ check: 'tone' }];
  const anyway = await use('superseo_draft_save', { ...input, save_with_problems: true });
  expect(anyway.answer.data).toMatchObject({ saved: true, problems: [{ check: 'tone' }] });
  expect((await use('superseo_draft_save', { body: 'x' })).answer.refusal.field).toBe('draft_id');
});

test.each([
  [
    'could not run',
    [
      { check: 'fact', state: 'pass' },
      { check: 'near_duplicate', state: 'not_run' },
    ],
  ],
  ['has a word that nobody knows', [{ check: 'near_duplicate', state: 'odd' }]],
  ['says nothing', [{ check: 'near_duplicate' }]],
])('a check that %s counts as open, and nothing is saved', async (_name, checks) => {
  const platform = createPlatform();
  platform.answers({ 'draft.check': { problems: [], checks }, 'draft.save': { draft_id: id(5) } });
  const { use } = await connect(platform);
  const input = { product_id: id(1), venue_id: id(2), body: 'A free app' };
  const { answer } = await use('superseo_draft_save', input);
  expect(answer.data).toMatchObject({
    saved: false,
    problems: [{ check: 'near_duplicate', reason: 'could not run' }],
  });
  expect(platform.names()).toEqual(['draft.check']);
  expect((await use('superseo_draft_save', { ...input, save_with_problems: true })).answer.data.saved).toBe(
    true,
  );
});

test('a check that warns or fails is a problem, and all that pass are none', async () => {
  const platform = createPlatform();
  let checks = [
    { check: 'fact', state: 'pass' },
    { check: 'tone', state: 'warn' },
    { check: 'disclosure', state: 'fail' },
  ];
  platform.answers({ 'draft.check': () => ({ checks }), 'draft.save': { draft_id: id(5) } });
  const { use } = await connect(platform);
  const input = { product_id: id(1), venue_id: id(2), body: 'A free app' };
  expect((await use('superseo_draft_save', input)).answer.data.problems).toEqual(checks.slice(1));
  checks = checks.slice(0, 1);
  expect((await use('superseo_draft_save', input)).answer.data).toMatchObject({ saved: true, problems: [] });
});

test('an answer of the check that says neither is a fault, and never clean', async () => {
  const platform = createPlatform();
  platform.answers({ 'draft.check': { ok: true }, 'draft.save': { draft_id: id(5) } });
  const { use } = await connect(platform);
  const told = await use('superseo_draft_save', { product_id: id(1), venue_id: id(2), body: 'x' });
  expect(told.isError).toBe(true);
  expect(platform.names()).toEqual(['draft.check']);
  expect(platform.faults).toHaveLength(1);
});

const pending = {
  status: 'pending_approval',
  approval: {
    id: id(6),
    state: 'pending',
    fingerprint: 'f',
    expires_at: '2027-01-19T09:00:00.000Z',
    link: 'https://app.superseo.example/approvals/6',
  },
};
const released = {
  status: 'released',
  released_under: {
    standing_approval_id: id(7),
    approval_id: id(6),
    fingerprint: 'f',
    leaves_at: '2027-01-12T09:30:00.000Z',
    link: 'https://app.superseo.example/standing/7',
  },
};

test('a release answers what the pipeline decided, and neither answer is an error', async () => {
  const platform = createPlatform();
  platform.answers({
    'approval.request': ({ input }) => (input.draft_version_id === id(1) ? pending : released),
  });
  const { use } = await connect(platform);
  const ask = (n: number) => use('superseo_release_request', { what: 'draft', draft_version_id: id(n) });
  const waits = await ask(1);
  expect([waits.isError, waits.answer.status, waits.answer.approval.id]).toEqual([
    false,
    'pending_approval',
    id(6),
  ]);
  const left = await ask(2);
  expect([left.isError, left.answer.status]).toEqual([false, 'released']);
  expect(left.answer.released_under.standing_approval_id).toBe(id(7));
});

test('a sequence is previewed first, and started with the fingerprint that was seen', async () => {
  const platform = createPlatform();
  platform.answers({
    'outreach.sequence_preview': { fingerprint: 'abc', people: [1, 2, 3], messages: [1, 2] },
    'outreach.sequence_start': pending,
  });
  const { use } = await connect(platform);
  const asked = await use('superseo_release_request', { what: 'sequence', sequence_id: id(1) });
  expect(asked.answer.status).toBe('pending_approval');
  expect(platform.names()).toEqual(['outreach.sequence_preview', 'outreach.sequence_start']);
  expect(platform.calls.at(-1)).toMatchObject({ input: { fingerprint: 'abc' } });
});

test('a note and a reply go through their own lines', async () => {
  const platform = createPlatform();
  platform.answers({ 'outreach.note_send': pending, 'thread.reply_send': pending });
  const { use } = await connect(platform);
  await use('superseo_release_request', { what: 'note', draft_version_id: id(1) });
  await use('superseo_release_request', {
    what: 'reply',
    draft_version_id: id(1),
    thread_id: id(2),
  });
  expect(platform.names()).toEqual(['outreach.note_send', 'thread.reply_send']);
  const missing = await use('superseo_release_request', { what: 'reply', draft_version_id: id(1) });
  expect(missing.answer.refusal.field).toBe('thread_id');
});

test('a post made by hand is recorded, with its link', async () => {
  const platform = createPlatform();
  platform.answers({
    'placement.record': { id: id(1), link_id: id(2) },
    'link.get': { id: id(2), code: 'abc' },
  });
  const { use } = await connect(platform);
  const { answer } = await use('superseo_placement_record', {
    task_id: id(3),
    url: 'https://news.example/1',
  });
  expect(answer.data).toEqual({ placement: { id: id(1), link_id: id(2) }, link: { id: id(2), code: 'abc' } });
});

test('a question returns the reply of the run it started', async () => {
  const platform = createPlatform();
  let state = 'queued';
  platform.answers({
    'chat.thread_open': { thread_id: id(1) },
    'chat.send': () => ({ run_id: id(2) }),
    'run.get': () => ({ id: id(2), state }),
    'chat.thread_get': {
      messages: [
        { author: 'person', body: 'What next?' },
        { author: 'agent', run_id: id(2), body: 'The listing.' },
      ],
    },
  });
  platform.later(5000, () => {
    state = 'done';
    platform.emit({ name: 'run.done', record: { kind: 'run', id: id(2) } });
  });
  const { use } = await connect(platform);
  const { answer } = await use('superseo_ask', { message: 'What next?', idempotency_key: 'ask-one-1' });
  expect(answer.data).toMatchObject({ settled: true, reply: [{ body: 'The listing.' }] });
  expect(platform.calls[0]).toMatchObject({
    input: { agent_type: 'orchestrator' },
    idempotencyKey: 'ask-one-1:open',
  });
  state = 'running';
  const later = await use('superseo_ask', { message: 'And then?', thread_id: id(1), seconds: 0 });
  expect(later.answer.data).toMatchObject({ settled: false, run_id: id(2) });
  expect(later.answer.data.text).toContain('superseo_wait');
  expect((await use('superseo_ask', { message: 'Hi', to: 'supervisor' })).answer.refusal.field).toBe(
    'product_id',
  );
});

test('the reply is found in the last part of a long thread', async () => {
  const platform = createPlatform();
  const reply = { author: 'agent', run_id: id(2), body: 'The listing.' };
  let of = 6;
  platform.answers({
    'chat.send': { run_id: id(2) },
    'run.get': { id: id(2), state: 'done' },
    'chat.thread_get': ({ part = 1 }) => ({
      status: 'ok',
      data: { messages: part === 6 ? [reply] : [{ author: 'person', body: 'An older one' }] },
      part: { n: part, of, narrow: '' },
    }),
  });
  const { use } = await connect(platform);
  const ask = async () => (await use('superseo_ask', { message: 'Next?', thread_id: id(1) })).answer.data;
  expect((await ask()).reply).toEqual([reply]);
  // Where it was not looked for, nobody says that there is none.
  of = 20;
  const lost = await ask();
  expect(lost.reply).toEqual([]);
  expect(lost.text).toContain('chat.thread_get');
});

test('a run that ended without a reply never gives the question back as one', async () => {
  const platform = createPlatform();
  platform.answers({
    'chat.send': { run_id: id(2) },
    'run.get': { id: id(2), state: 'failed', state_reason: 'The budget of the day is used up.' },
    'chat.thread_get': {
      messages: [
        { author: 'agent', run_id: id(9), body: 'An older reply' },
        { author: 'person', run_id: id(2), body: 'What next?' },
      ],
    },
  });
  const { use } = await connect(platform);
  const { isError, answer } = await use('superseo_ask', { message: 'What next?', thread_id: id(1) });
  expect(isError).toBe(false);
  expect(answer.data).toEqual({
    thread_id: id(1),
    run_id: id(2),
    settled: true,
    state: 'failed',
    reason: 'The budget of the day is used up.',
    reply: [],
    text: 'The run ended without a reply. superseo_trace shows why.',
  });
  expect(answer.show.result).toEqual({ screen: 'RunDetail', params: { run: id(2) } });
});

test('a trace is one line for each step, and one step whole', async () => {
  const platform = createPlatform();
  platform.answers({
    'run.get': {
      id: id(1),
      state: 'failed',
      steps: [
        {
          seq: 1,
          kind: 'model',
          state: 'done',
          content: 'Long',
          steps: [{ seq: 2, kind: 'tool', content: 'Long' }],
        },
      ],
    },
    'run.step_get': { seq: 2, content: 'Long' },
  });
  const { use } = await connect(platform);
  const { answer } = await use('superseo_trace', { run_id: id(1) });
  expect(answer.data.steps).toEqual([
    { seq: 1, kind: 'model', state: 'done', steps: [{ seq: 2, kind: 'tool' }] },
  ]);
  expect((await use('superseo_trace', { run_id: id(1), step: 2 })).answer.data.content).toBe('Long');
});

test('the admin overview reads the platform', async () => {
  const platform = createPlatform({ server: 'admin', level: 'read_only' });
  const names = [
    'mcp.whoami',
    'customer.list',
    'job.list',
    'kill.list',
    'abuse.list',
    'review.list',
    'approval.list',
  ];
  platform.answers(Object.fromEntries(names.map((name) => [name, { from: name }])));
  const { use } = await connect(platform);
  const { answer } = await use('superseoadmin_overview');
  expect(answer.data.kill_switches).toEqual({ from: 'kill.list' });
  expect(platform.names().sort()).toEqual([...names].sort());
});
