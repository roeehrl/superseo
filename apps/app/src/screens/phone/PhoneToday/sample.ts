/** The records that the tests of Today and of Status on the phone share: one organization on Tuesday 12 January 2027. */
import { noticeSchema } from '@superseo/api-contract/ops/main/notification';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { queueTaskSchema, runwayStreamSchema } from '@superseo/api-contract/ops/main/queue';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
import { taskGateSchema } from '@superseo/api-contract/ops/main/task';
import type { DataOf } from '@superseo/screens/define';
import { fixedId } from '@superseo/screens/testing';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import type { Group, Notice, Other, Runway, Stream, Task } from './parts/today.ts';

export const mrfix = fixedId('product', 'mrfix');
export const pad = fixedId('product', 'pad');
export const weekly = fixedId('standing', 'weekly');
export const paused = fixedId('standing', 'paused');
export const wave = fixedId('approval', 'wave');
export const session = fixedId('session', 'console');
export const handoff = fixedId('handoff', 'console');
const search = fixedId('connection', 'search');
export const lin = { id: fixedId('membership', 'lin'), name: 'Lin Park', via: null };

export const products = {
  ...sample('product.list', {}),
  items: [
    record(productRowSchema, { id: mrfix, key: 'mrfix', name: 'MrFix' }),
    record(productRowSchema, { id: pad, key: 'pad', name: 'Pad' }),
  ],
  next_cursor: null,
};

const stop = {
  product_id: mrfix,
  stream: 'email',
  name: 'MrFix email outreach',
  why: 'approvals_run_out' as const,
  at: '2027-01-15T09:00:00.000Z',
  move: {
    words: 'Answer the request that waits.',
    operation: 'approval.give',
    record: { kind: 'approval', id: wave },
  },
};
const dates = { runs_alone_until: '2027-02-08T09:00:00.000Z', first_stop_at: stop.at, first_stop: stop };

export const runwayWith = (streams: Partial<Stream>[], change: Partial<Runway> = {}): Runway => {
  const whole = {
    ...sample('queue.runway_get', {}),
    time_zone: 'UTC',
    ...dates,
    ...change,
  };
  return {
    ...whole,
    products: [
      {
        product_id: mrfix,
        key: 'mrfix',
        name: 'MrFix',
        ...dates,
        streams: streams.map((stream) => ({ ...emptyStream, ...stream })),
      },
    ],
  };
};
const emptyStream = record(runwayStreamSchema, {
  key: 'email',
  name: 'MrFix email outreach',
  stopped: true,
  why: null,
});

export const lost: Partial<Stream> = {
  key: 'search',
  name: 'MrFix search numbers',
  why: 'connection_lost',
  waits_for: 'an Admin',
  held: [
    {
      why: 'connection_lost',
      waits_for: 'an Admin',
      move: { words: 'Connect it again.', operation: null, record: { kind: 'connection', id: search } },
    },
  ],
};

export const standingOne = record(standingApprovalSchema, {
  id: weekly,
  state: 'active',
  product_id: mrfix,
  sentence: 'Weekly notes on Bluesky.',
  ends_at: dates.runs_alone_until,
  went_out: { count: 11, last_at: '2027-01-11T14:00:00.000Z' },
  leaves_later: 1,
});
export const pausedOne = record(standingApprovalSchema, {
  id: paused,
  state: 'paused',
  product_id: pad,
  product: { id: pad, name: 'Pad' },
  sentence: 'Notes on Mastodon.',
  paused: {
    at: '2027-01-12T06:00:00.000Z',
    by: null,
    reason: null,
    trip: null,
    says: 'Two posts were removed there.',
    record: null,
    resume_refused_while: null,
    rule_read_at: null,
  },
  went_out: { count: 3, last_at: '2027-01-08T14:00:00.000Z' },
});

const task = (words: string, change: Partial<Task>): Task =>
  record(queueTaskSchema, {
    id: fixedId('task', words),
    product_id: pad,
    state: 'needs_person',
    title: words,
    reason: '',
    due_date: '2027-01-12',
    ...change,
  });
export const thread = fixedId('task', 'thread');
export const code = fixedId('task', 'code');
export const brief = fixedId('draft', 'brief');
const threadTask = task('thread', {
  title: 'Answer a question in r/ipad',
  reason: 'They ask what Pad does.',
  route: 'by_hand',
  text_tier: 'assisted_draft',
  minutes: 5,
  draft_id: brief,
  draft_kind: 'brief',
});
const codeTask = task('code', { title: 'Merge the pull request', reason: 'Its checks passed.', minutes: 3 });

export const waveRow: Extract<Other, { what: 'approval' }> = {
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
};
const handoffRow: Extract<Other, { what: 'handoff' }> = {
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
};
export const questionRow: Extract<Other, { what: 'question' }> = {
  what: 'question',
  id: 'price',
  title: 'Is the price per seat public?',
  product_id: mrfix,
  minutes: 1,
  claim: 'The price of a seat',
  choices: ['Yes', 'No'],
  answer_by: null,
  went_on: true,
  drafts: [{ id: fixedId('draft', 'went'), title: 'Comparison page' }],
};
export const gate = record(taskGateSchema, {
  id: fixedId('gate', 'rules'),
  key: 'person',
  says: 'You looked at the rules.',
  needs: 'Open the page and look.',
});
const gateRow: Extract<Other, { what: 'gate' }> = {
  what: 'gate',
  id: gate.id,
  title: 'Post in the weekly thread',
  product_id: pad,
  minutes: null,
  task_id: thread,
  gate,
};

export const groups: Group[] = [
  { key: 'approve', name: 'Approve', optional: false, tasks: [], others: [waveRow] },
  { key: 'post_by_hand', name: 'Post by hand', optional: true, tasks: [threadTask], others: [] },
  {
    key: 'unblock',
    name: 'Would move faster with you',
    optional: false,
    tasks: [codeTask],
    others: [handoffRow, questionRow, gateRow],
  },
];
export const noGroups: Group[] = groups.map((group) => ({ ...group, tasks: [], others: [] }));
export const queueOf = (of: Group[]): DataOf<'main', 'queue.get'> => ({
  ...sample('queue.get', {}),
  day: '2027-01-12',
  groups: of,
});

export const noticeOf = (words: string, change: Partial<Notice>): Notice => ({
  ...record(noticeSchema, {
    id: fixedId('notice', words),
    at: '2027-01-12T06:00:00.000Z',
    can_leave: true,
    ...change,
  }),
});
export const noticesOf = (items: Notice[]): DataOf<'main', 'notification.list'> => ({
  items,
  next_cursor: null,
  counts: { new: 0, open: { stop: items.length, needs_you: 0 } },
});
export const standingsOf = (
  items: DataOf<'main', 'standing.list'>['items'],
  counts: Partial<DataOf<'main', 'standing.list'>['counts']> = {},
): DataOf<'main', 'standing.list'> => ({
  items,
  next_cursor: null,
  counts: { proposed: 1, active: 1, paused: 1, ended: 0, declined: 0, ...counts },
  approver: { rule: 'any_member', members: [] },
  choices: null,
});
