import type { DataOf } from '@superseo/screens/define';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  released,
  stuck,
  waits,
} from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { beginning, covers, type FullThread, type Lead, type Standing, type Thread } from './parts/inbox.ts';

const mrfix = fixedId('product', 'mrfix');
const [marit, sofia, katrin, unsure] = ['marit', 'sofia', 'katrin', 'unsure'].map((name) =>
  fixedId('thread', name),
) as [string, string, string, string];
const lead = fixedId('lead', 'vindfang');
const box = fixedId('mailbox', 'dana');
const ours = fixedId('message', 'ours');
const theirs = fixedId('message', 'theirs');
const draft = fixedId('draft', 'reply');
const version = fixedId('version', 'reply');
const run = fixedId('run', 'outreach');
const email = fixedId('venue', 'email');
const approval = fixedId('approval', 'reply');
const standing = fixedId('standing', 'later');
const placement = fixedId('placement', 'post');
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };
const drafter = { id: null, name: 'Outreach', via: null };
const outreach = drafter;
const now = '2027-01-12T09:00:00.000Z';
const answer = 'Yes, gladly on a set of your own.';
const words = 'This is timely. Could you show it on one of our own sets?';

type Version = DataOf<'main', 'draft.get'>['versions'][number];
type Check = Version['checks'][number];
type Draft = DataOf<'main', 'draft.get'>;

const keys = [
  'text_tier',
  'fact_sheet',
  'never_say',
  'mechanical',
  'rulebook',
  'pacing',
  'near_duplicate',
  'reviewer',
] as const;
const checksOf = (some: Partial<Record<Check['key'], Partial<Check>>> = {}): Check[] =>
  keys.map((key, at) => ({
    key,
    number: at + 1,
    name: key,
    state: 'pass',
    problems: [],
    ran_at: now,
    why: null,
    retry_at: null,
    ...some[key],
  }));
const versionOf = (id: string, version: number, more: Partial<Version> = {}): Version => ({
  id,
  version,
  is_current: false,
  author_kind: 'platform_agent',
  author: outreach,
  author_agent_type: 'outreach',
  author_provider: null,
  run_id: run,
  cost_micros: 60_000,
  language: null,
  knowledge_item_id: null,
  body: answer,
  fields: null,
  change_set: null,
  brief: null,
  note: null,
  facts_used: [{ claim: null, fact_id: fixedId('fact', 'review'), lead_fact_id: null }],
  open_slots: [],
  claims_left_out: [],
  has_disclosure: true,
  asset_ids: [],
  check_state: 'passed',
  checked_at: now,
  checks: checksOf(),
  created_at: now,
  ...more,
});

const draftOf = (more: Partial<Draft> = {}): Draft => ({
  id: draft,
  product_id: mrfix,
  campaign_id: null,
  task_id: null,
  venue_id: email,
  venue: { id: email, name: 'Email', network: 'email', community: null },
  account_id: null,
  mailbox_id: box,
  route: 'api',
  kind: 'text',
  text_kind: 'reply',
  title: 'Re: Checking a plan set',
  language: null,
  state: 'ready',
  stale_reason: null,
  version: 1,
  version_id: version,
  check_state: 'passed',
  author: outreach,
  waiting_approval_id: null,
  created_at: now,
  updated_at: now,
  answers_url: null,
  mail_thread_id: marit,
  lead_id: null,
  lead_person_id: null,
  link_id: null,
  review_rounds: 1,
  sent_back_note: null,
  current_version: 1,
  versions: [versionOf(version, 1)],
  requests: [],
  sent_at: null,
  discarded: null,
  ...more,
});

const standingOf = (more: Partial<Standing> = {}): Standing => ({
  id: standing,
  state: 'active',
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

type Release = DataOf<'main', 'standing.release_list'>['items'][number];
const releaseOf = (more: Partial<Release> = {}): Release => ({
  id: approval,
  kind: 'item',
  state: 'pending',
  operation: 'thread.reply_send',
  title: 'Re: Checking a plan set',
  product_id: mrfix,
  product: { id: mrfix, name: 'MrFix' },
  campaign_id: null,
  campaign: null,
  task_id: null,
  draft_id: draft,
  draft_version_id: version,
  draft_version: 2,
  newer_version: null,
  record: null,
  standing_kind: 'email_answer',
  text_kind: 'reply',
  language: null,
  route: 'api',
  venue_id: null,
  place: null,
  text_tier: 'draft_ok',
  account_id: null,
  account: null,
  mailbox_id: null,
  mailbox: null,
  author_kind: 'platform_agent',
  author: drafter,
  payload_hash: 'b7d0aaaabbbbccccdddd3e55',
  fingerprint: 'sha256:b7d0aaaabbbbccccdddd3e55',
  text: { start: 'Thank you, I will write again in March', length: 60 },
  body: 'Thank you, I will write again in March, as you ask. Dana',
  fields: null,
  subject: 'Re: Checking a plan set',
  answers: null,
  removal_source: null,
  sends: { total: 1, done: 0 },
  asked: { kind: 'person', by: dana, run_id: null, at: now, note: null },
  waits: {
    because: 'no_standing',
    says: 'No standing approval covers it.',
    check: null,
    breakpoint: null,
    held_under: null,
  },
  second_reader: null,
  standing_approval: null,
  proposed_standing: null,
  checks: { passed: 8, of: 8 },
  may_approve: { allowed: true, why: null },
  expires_at: '2027-01-14T09:00:00.000Z',
  leaves_at: null,
  use_by: null,
  decided: null,
  decision_note: null,
  used_at: null,
  refused: null,
  cancelled: null,
  voided: null,
  expired_at: null,
  placement: null,
  left_until: null,
  notice: null,
  created_at: now,
  release_state: 'left',
  left_at: now,
  check_results: [],
  written_to: [],
  ...more,
});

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

type Reply = NonNullable<Thread['reply']>;
const replyOf = (more: Partial<Reply> = {}): Reply => ({
  message_id: theirs,
  at: '2027-01-12T08:12:00.000Z',
  to_step: 1,
  reply_kind: 'interested',
  reply_detail: 'wants_to_go_on',
  confidence: 0.94,
  sorted_by: 'model',
  sorted: null,
  is_complaint: false,
  is_hostile: false,
  return_date: null,
  later_date: null,
  named_colleague: null,
  ...more,
});
const done: Thread['done'] = {
  do_not_contact: false,
  place: 'replied',
  held_until: null,
  answered_at: null,
  answered_under: null,
};
const drafted: NonNullable<Thread['answer']> = {
  draft_id: draft,
  version_id: version,
  version: 1,
  state: 'ready',
  words: 9,
  written_at: now,
  cost_micros: 60_000,
  check_state: 'passed',
  checks: { passed: 8, of: 8 },
  request: null,
};
const threadOf = (id: string, name: string, more: Partial<Thread> = {}): Thread => ({
  id,
  product_id: mrfix,
  campaign_id: null,
  lead_id: lead,
  lead: { id: lead, name: 'Vindfang Arkitekter', stage: 'in_sequence', snoozed_until: null },
  person: { id: fixedId('person', name), name, role: 'Partner' },
  mailbox: { id: box, address: 'dana@reach.example' },
  sequence: null,
  subject: 'Checking a plan set',
  state: 'needs_answer',
  state_since: now,
  reply: replyOf(),
  messages_count: 2,
  answer: drafted,
  done,
  last_message_at: now,
  answered_by_hand_at: null,
  closed: null,
  ...more,
});
const first = threadOf(marit, 'Marit S.');
const gone = threadOf(katrin, 'Katrin D.', {
  state: 'handled',
  answer: null,
  reply: replyOf({ reply_kind: 'unsubscribe', reply_detail: 'asks_to_stop', to_step: null }),
  done: { ...done, do_not_contact: true, place: 'stopped' },
});
const threads = [
  threadOf(unsure, 'Jonas E.', {
    state: 'needs_reading',
    answer: null,
    reply: replyOf({ reply_kind: null, reply_detail: null, sorted_by: null, confidence: null }),
  }),
  first,
  threadOf(sofia, 'Sofia L.', {
    state: 'answer_waiting',
    reply: replyOf({ reply_kind: 'not_now', reply_detail: 'later', later_date: '2027-03-01' }),
  }),
  gone,
];
const said = { from: 'reply', source: `mail ${theirs}`, read_at: '2027-01-12T08:12:00.000Z', text: words };
type List = DataOf<'main', 'thread.list'>;
const listOf = (items: readonly Thread[], more: Partial<List> = {}) =>
  ok<List>(
    {
      items: [...items],
      next_cursor: null,
      counts: {
        all: 4,
        by_kind: { interested: 1, not_now: 1, unsubscribe: 1, bounce: 0, out_of_office: 0 },
        not_sorted: 1,
        by_state: {
          awaiting_reply: 0,
          needs_reading: 1,
          needs_answer: 1,
          answer_waiting: 1,
          handled: 1,
          closed: 0,
        },
      },
      ...more,
    },
    { outside: [said] },
  );
type Message = FullThread['messages'][number];
const messageOf = (id: string, more: Partial<Message> = {}): Message => ({
  id,
  direction: 'inbound',
  from_address: 'marit@vindfang.example',
  happened_at: '2027-01-12T08:12:00.000Z',
  headers: {},
  step: null,
  subject: 'Re: Checking a plan set',
  text: null,
  is_cut: false,
  is_gone: false,
  reply_kind: 'interested',
  reply_detail: 'wants_to_go_on',
  confidence: 0.94,
  sorted_by: 'model',
  sorted: null,
  is_complaint: false,
  is_hostile: false,
  return_date: null,
  later_date: null,
  named_colleague: null,
  ...more,
});
const fullOf = (of: Thread = first, more: Partial<FullThread> = {}): FullThread => ({
  ...of,
  messages: [
    messageOf(ours, {
      direction: 'outbound',
      from_address: 'dana@reach.example',
      step: 1,
      subject: 'Checking a plan set',
      text: 'We make a tool that reads plan sets.',
      happened_at: '2027-01-07T09:12:00.000Z',
      reply_kind: null,
      reply_detail: null,
      confidence: null,
      sorted_by: null,
    }),
    messageOf(theirs),
  ],
  proposed_stage: 'replied',
  answer_text: of.answer === null ? null : answer,
  ...more,
});
const full = (of?: Thread, more?: Partial<FullThread>) => ok(fullOf(of, more), { outside: [said] });
const oneLead: Lead = {
  id: lead,
  product_id: mrfix,
  campaign: null,
  audience: null,
  kind: 'buyer',
  editor_type: null,
  name: 'Vindfang Arkitekter',
  domain: null,
  country: null,
  city: 'Tromsø',
  city_source_url: null,
  people_count: 9,
  people_count_source_url: null,
  source: { kind: 'found', url: null, referred_from: null },
  stage: 'in_sequence',
  stage_since: now,
  conversation_step: null,
  closed: null,
  snoozed_until: null,
  do_not_contact: false,
  fit: { score: null, summary: null },
  why: {
    id: fixedId('lead-fact', 'why'),
    claim: 'The studio posted about a returned application',
    source_url: 'https://vindfang.example/news',
    read_at: now,
  },
  person: null,
  owner: null,
  next_step: null,
  place: null,
  last_reply: null,
  last_touch: null,
  waits: null,
  created_at: now,
  updated_at: now,
  added: { by: null, at: now },
  reference_permission: { given: 'none', at: null },
  stages: [
    { stage: 'found', at: '2026-12-29T09:00:00.000Z' },
    { stage: 'qualified', at: '2026-12-30T09:00:00.000Z' },
    { stage: 'in_sequence', at: '2027-01-04T09:00:00.000Z' },
  ],
  people: [],
  facts: [],
  unknown: [],
  events: [],
  events_total: 0,
  threads: [],
  do_not_contact_entries: [],
  refresh_run_id: null,
};
const standings = (items: readonly Standing[]) =>
  ok({
    items: [...items],
    next_cursor: null,
    counts: { proposed: 0, active: items.length, paused: 0, ended: 0, declined: 0 },
    choices: null,
    approver: { rule: 'any_member' as const, members: [] },
  });
type Mailbox = DataOf<'main', 'outreach.mailbox_list'>['items'][number];
const mailboxOf = (more: Partial<Mailbox> = {}): Mailbox => ({
  id: box,
  connection_id: null,
  access_ends_at: null,
  provider: 'gmail',
  address: 'dana@reach.example',
  domain: 'reach.example',
  is_free_address: false,
  sender_name: 'Dana Reyes',
  owner: dana,
  connected_at: now,
  state: 'sending',
  state_reason: null,
  state_since: now,
  platform_hold: null,
  cap: { today: 20, ceiling: 30, ramp_step: 3 },
  sending_hours: { days: [1, 2, 3, 4, 5], from: '08:00', to: '17:00' },
  header_unsubscribe: true,
  today: { day: '2027-01-12', planned: 5, sent: 2 },
  last_28_days: {
    sent: 100,
    hard_bounces: 1,
    hard_bounce_percent: 1,
    complaints: 0,
    unsubscribes: 1,
    replies: 7,
  },
  health: { level: 'good', causes: [] },
  checked_at: now,
  failing_checks: [],
  last_synced_at: '2027-01-12T08:58:00.000Z',
  ...more,
});
const mailboxes = (items: readonly Mailbox[]) => ok({ items: [...items], next_cursor: null });
const scopeOfStanding = {
  id: standing,
  kind: 'email_answer' as const,
  sentence: 'Answers to "later" for MrFix',
};

const answers: Answers<'main'> = {
  'product.list': ok({
    items: [productOf('mrfix', mrfix), productOf('pad', fixedId('product', 'pad'))],
    next_cursor: null,
  }),
  'outreach.mailbox_list': mailboxes([mailboxOf()]),
  'thread.list': (input) =>
    'kinds' in input && (input.kinds as string[]).length === 3 ? listOf([gone]) : listOf(threads),
  'thread.get': full(),
  'lead.get': ok(oneLead),
  'draft.get': ok(draftOf()),
  'standing.list': standings([standingOf()]),
  'standing.release_list': ok({
    items: [releaseOf()],
    next_cursor: null,
    standing_approval: scopeOfStanding,
    counts: { left: 3, leaves_later: 0, cancelled: 0, held: 0 },
  }),
  'suppression.list': ok({
    items: [],
    next_cursor: null,
    counts: {
      all: 23,
      addresses: 22,
      domains: 1,
      by_source: { opt_out_link: 9, reply: 6, hard_bounce: 5, complaint: 1, address_changed: 1, person: 1 },
      written_to: 100,
    },
  }),
  'placement.reply_list': ok(
    {
      items: [
        {
          opportunity_id: fixedId('opportunity', 'reply'),
          placement_id: placement,
          kind: 'question',
          state: 'answered',
          url: 'https://social.example/1',
          language: 'en',
          posted_at: '2027-01-11T21:30:00.000Z',
          seen_at: now,
          task_id: null,
        },
      ],
      next_cursor: null,
    },
    {
      outside: [
        {
          from: 'dev',
          source: 'https://social.example/1',
          read_at: now,
          text: 'Does it work if the two machines differ?',
        },
      ],
    },
  ),
};
conformsToList('Inbox', { params: { thread: marit }, answers });

const open = (
  more: Answers<'main'> = {},
  params: Record<string, string> = { thread: marit },
  person?: 'viewer',
) =>
  renderScreen('Inbox', {
    params,
    answers: { ...answers, ...more },
    ...(person === undefined ? {} : { person }),
  });
const title = () => page.getByRole('heading', { level: 1 }).textContent;
const none = { ...listOf([]) };

describe('whether a standing approval covers an answer', () => {
  const later = replyOf({ reply_kind: 'not_now', reply_detail: 'later' });
  it('needs the kind of answer in its scope, and the same product, mailbox and campaign', () => {
    const thread = threadOf(sofia, 'Sofia L.', { reply: later });
    const one = standingOf();
    expect(covers(one, thread)).toBe(true);
    expect(covers(one, first)).toBe(false);
    expect(covers({ ...one, product_id: draft }, thread)).toBe(false);
    expect(covers({ ...one, mailbox_id: draft }, thread)).toBe(false);
    expect(covers({ ...one, campaign_id: draft }, thread)).toBe(false);
    expect(covers({ ...one, scope: {} }, thread)).toBe(false);
  });
});

describe('the list', () => {
  it('leads with what waits for a person', async () => {
    const drawn = await open({}, {});
    expect(title()).toBe('3 replies wait for you.');
    expect(page.getByRole('link', { name: 'Leads' }).getAttribute('href')).toBe('/leads');
    // Beside the list the first one that waits is open, and the address stays that of the list.
    expect(drawn.api.callsOf('thread.get')).toMatchObject([{ input: { thread_id: unsure } }]);
    expect(drawn.address()).toBe('/inbox');
  });

  it('groups the threads by state, each with the first words of its reply', async () => {
    const drawn = await open({}, {});
    const row = page.getByTestId(`thread-${marit}`);
    expect(row.textContent).toContain('Marit S., Vindfang Arkitekter');
    expect(row.textContent).toContain(words);
    expect(row.textContent).toContain('Reply to step 1');
    expect(page.getByTestId(`thread-${unsure}`).textContent).toContain('Not sorted yet');
    expect(page.getByTestId(`thread-${katrin}`).textContent).toContain('On the do-not-contact list');
    expect(page.getByText(/The Sorter was not sure about one/u)).toBeTruthy();
    expect(within(row).getAllByRole('link')[0]?.getAttribute('href')).toBe(`/inbox/${marit}`);
    expect(drawn.api.callsOf('thread.list').map(({ input }) => input)).toContainEqual({});
  });

  it('is filtered by kind, state and product through the address', async () => {
    const drawn = await open({}, { kind: 'interested', state: 'needs_answer', product: 'mrfix' });
    expect(drawn.api.callsOf('thread.list').map(({ input }) => input)).toContainEqual({
      product_id: mrfix,
      kinds: ['interested'],
      states: ['needs_answer'],
    });
    expect(drawn.api.callsOf('placement.reply_list')).toMatchObject([{ input: { product_id: mrfix } }]);
  });

  it('changes the kind by its button', async () => {
    const drawn = await open({}, {});
    await drawn.user.click(within(page.getByTestId('filter-kind')).getByText('Not now', { exact: false }));
    await drawn.settle();
    expect(drawn.address()).toBe('/inbox?kind=not_now');
  });

  it('says when an address names no product of ours', async () => {
    await open({}, { product: 'nothing' });
    expect(page.getByTestId('no-product')).toBeTruthy();
  });

  it('shows the next page, and how much is shown', async () => {
    const drawn = await open(
      {
        'thread.list': (input) =>
          'kinds' in input
            ? listOf([gone])
            : 'cursor' in input
              ? listOf([gone])
              : listOf([first], { next_cursor: 'next' }),
      },
      {},
    );
    expect(page.getByText('Showing 1 of 4')).toBeTruthy();
    await drawn.press('Show more');
    expect(page.getByTestId(`thread-${katrin}`)).toBeTruthy();
    expect(page.queryByTestId('more-rows')).toBeNull();
  });
});

describe('beside an open thread', () => {
  it('a new reply waits behind a line, and the list does not jump', async () => {
    const [first] = threads as [Thread];
    let isNew = false;
    const drawn = await open({
      'thread.list': (input) =>
        'kinds' in input ? listOf([]) : listOf(isNew ? [threadOf(katrin, 'Katrin D.'), first] : [first]),
    });
    isNew = true;
    await drawn.event('thread.reply_sorted', { kind: 'mail_threads', id: katrin });
    expect(page.queryByTestId(`thread-${katrin}`)).toBeNull();
    await drawn.press('1 new');
    expect(page.getByTestId(`thread-${katrin}`)).toBeTruthy();
  });

  it('a row shows the beginning of a long reply on one line', () => {
    const text = { from: 'reply', source: 'mail 1', read_at: now, text: `Hi Dana,\n\n${'word '.repeat(60)}` };
    const { text: line } = beginning(text);
    expect(line.startsWith('Hi Dana, word')).toBe(true);
    expect(line.endsWith('word…')).toBe(true);
    expect(line.length).toBeLessThanOrEqual(141);
    expect(beginning({ ...text, text: 'Short.' }).text).toBe('Short.');
  });
});

describe('the mailboxes', () => {
  it('stand with their last reading', async () => {
    await open({}, {});
    expect(page.getByTestId('mailboxes').textContent).toContain('dana@reach.example');
    expect(page.getByTestId('mailboxes').textContent).toMatch(/read .*0?8:58/u);
  });

  it('say so where one has to be connected again', async () => {
    await open({ 'outreach.mailbox_list': mailboxes([mailboxOf({ state: 'reconnect_needed' })]) }, {});
    const note = page.getByTestId(`mailbox-stopped-${box}`);
    expect(note.textContent).toContain('Sends from dana@reach.example wait');
    expect(within(note).getByRole('link').getAttribute('href')).toBe(`/mailboxes?mailbox=${box}`);
  });

  it('give the reason of one that paused itself, and of a hold', async () => {
    await open(
      {
        'outreach.mailbox_list': mailboxes([
          mailboxOf({ state: 'paused_itself', state_reason: 'Two hard bounces.' }),
        ]),
      },
      {},
    );
    expect(page.getByTestId(`mailbox-stopped-${box}`).textContent).toContain('Two hard bounces.');
  });

  it('are one sentence with a way to Connections where none is there', async () => {
    await open({ 'outreach.mailbox_list': mailboxes([]), 'thread.list': none }, {});
    const empty = page.getByTestId('no-mailbox');
    expect(empty.textContent).toContain('No mailbox is connected');
    expect(within(empty).getByRole('link').getAttribute('href')).toBe('/connections');
  });

  it('name a standing approval that a complaint or the mailbox stopped', async () => {
    const paused = standingOf({
      state: 'paused',
      paused: {
        at: now,
        by: null,
        reason: null,
        trip: 'complaint',
        says: 'A reply was a complaint.',
        record: { kind: 'mail_message', id: theirs },
        resume_refused_while: null,
        rule_read_at: null,
      },
    });
    await open({ 'standing.list': standings([paused]) }, {});
    const note = page.getByTestId(`tripped-${standing}`);
    expect(note.textContent).toContain('because a reply was a complaint');
    expect(within(note).getByRole('link').getAttribute('href')).toBe(`/standing/${standing}`);
  });

  it('is named in the thread whose reply stopped it, and in no other', async () => {
    const stopped = (id: string) =>
      standings([
        standingOf({
          state: 'paused',
          paused: {
            at: now,
            by: null,
            reason: null,
            trip: 'complaint',
            says: 'A reply was a complaint.',
            record: { kind: 'mail_message', id },
            resume_refused_while: null,
            rule_read_at: null,
          },
        }),
      ]);
    const drawn = await open({
      'standing.list': [stopped(theirs), stopped(fixedId('message', 'elsewhere'))],
    });
    expect(page.getByTestId(`stopped-here-${standing}`)).toBeTruthy();
    await drawn.event('standing.paused', { kind: 'standing_approvals', id: standing });
    expect(page.queryByTestId(`stopped-here-${standing}`)).toBeNull();
  });
});

describe('what was handled without a person', () => {
  it('lists the replies with what was done, and the count of the do-not-contact list', async () => {
    const drawn = await open({}, {});
    const handled = page.getByTestId('handled').textContent;
    expect(handled).toContain('Katrin D.');
    expect(handled).toContain('On the do-not-contact list');
    expect(handled).toContain('Do-not-contact list: 23 entries');
    expect(handled).toContain('15 asked to stop, 5 bounced, 1 complained');
    expect(drawn.api.callsOf('thread.list').map(({ input }) => input)).toContainEqual({
      kinds: ['unsubscribe', 'bounce', 'out_of_office'],
      states: ['handled'],
      limit: 5,
    });
  });

  it('shows each answer that left by itself, with its text and its standing approval', async () => {
    const drawn = await open({}, {});
    const left = page.getByTestId(`left-under-${standing}`).textContent;
    expect(left).toContain('3 answers left under it');
    expect(left).toContain('Thank you, I will write again in March…');
    expect(drawn.api.callsOf('standing.release_list')).toMatchObject([
      { input: { standing_approval_id: standing, state: 'left' } },
    ]);
    // The whole text that left is one press away.
    await drawn.user.click(page.getAllByTestId(/^show-left-/)[0] as HTMLElement);
    expect(page.getByTestId(`left-under-${standing}`).textContent).toContain('as you ask. Dana');
  });

  it('says that each answer waits where no standing approval covers any', async () => {
    await open({ 'standing.list': standings([]) }, {});
    expect(page.getByTestId('handled').textContent).toContain('No standing approval covers answers');
    expect(page.getByTestId('make-standing').getAttribute('href')).toBe('/standing');
  });

  it('shows what people wrote under the posts, as text from outside', async () => {
    await open({}, {});
    const card = page.getByTestId('under-posts');
    expect(card.textContent).toContain('A question');
    expect(card.textContent).toContain('Does it work if the two machines differ?');
    const links = within(card)
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(links).toContain(`/placements/${placement}`);
    expect(links).toContain('https://social.example/1');
  });
});

describe('the open thread', () => {
  it('shows who it is with, why we wrote, and where the lead stands', async () => {
    await open();
    const thread = page.getByTestId('open-thread');
    expect(thread.textContent).toContain('Partner');
    expect(page.getByTestId('lead-place').textContent).toBe('Tromsø · 9 people');
    expect(thread.textContent).toContain('The studio posted about a returned application');
    for (const stage of ['Found', 'Qualified', 'In sequence', 'Replied', 'In conversation', 'Won'])
      expect(thread.textContent).toContain(stage);
    expect(thread.textContent).toContain('It moves to Replied when the answer goes out.');
    expect(page.getByTestId('open-lead').getAttribute('href')).toBe(`/leads/${lead}`);
  });

  it('shows the end of a lead that is closed', async () => {
    await open({ 'lead.get': ok({ ...oneLead, stage: 'closed' }) });
    expect(page.getByTestId('open-thread').textContent).toContain('Closed');
  });

  it('shows their words as text from outside, and keeps our own message folded', async () => {
    const drawn = await open();
    expect(page.getByTestId(`message-${theirs}`).textContent).toContain(words);
    const own = page.getByTestId(`message-${ours}`);
    expect(own.textContent).toContain('Us, step 1');
    expect(own.textContent).not.toContain('reads plan sets');
    await drawn.user.click(page.getByTestId(`fold-${ours}`));
    expect(own.textContent).toContain('reads plan sets');
  });

  it('says that a text is no longer kept, or is cut', async () => {
    await open({
      'thread.get': ok(
        fullOf(first, {
          messages: [messageOf(ours, { is_gone: true }), messageOf(theirs, { is_cut: true })],
        }),
        { outside: [said] },
      ),
    });
    expect(page.getByTestId(`message-${ours}`).textContent).toContain('Its text is no longer kept.');
    expect(page.getByTestId(`message-${theirs}`).textContent).toContain('longer than what is shown');
  });

  it('goes to the thread before and after', async () => {
    await open();
    expect(page.getByTestId('thread-before').getAttribute('href')).toBe(`/inbox/${unsure}`);
    expect(page.getByTestId('thread-after').getAttribute('href')).toBe(`/inbox/${sofia}`);
    expect(page.getByText('2 of 4')).toBeTruthy();
    expect(page.getByTestId('back-to-list').getAttribute('href')).toBe('/inbox');
  });

  it.each([
    [{}, 'The Sorter read it as Interested, 94% sure.'],
    [{ sorted_by: 'header_rule', reply_kind: 'bounce', reply_detail: 'hard' }, 'Its header says Bounce.'],
    [{ sorted_by: 'person', sorted: { by: dana, at: now } }, 'Dana Reyes named it Interested.'],
  ] as const)('says who read the kind: %o', async (more, sentence) => {
    await open({ 'thread.get': full(threadOf(marit, 'Marit S.', { reply: replyOf(more) })) });
    expect(page.getByTestId('kind').textContent).toContain(sentence);
  });

  it('gives the dates and the colleague that the reply names', async () => {
    await open({
      'thread.get': full(
        threadOf(marit, 'Marit S.', {
          reply: replyOf({
            reply_kind: 'not_now',
            reply_detail: 'later',
            later_date: '2027-03-01',
            return_date: '2027-02-01',
            named_colleague: 'Ola N.',
          }),
        }),
      ),
    });
    const kind = page.getByTestId('kind').textContent;
    expect(kind).toMatch(/Write again on .*1 Mar/u);
    expect(kind).toMatch(/Back on .*1 Feb/u);
    expect(kind).toContain('Ola N.');
  });
});

describe('the answer', () => {
  it('stands with its checks and what it rests on', async () => {
    await open();
    const reply = page.getByTestId('reply');
    expect(reply.textContent).toContain(answer);
    expect(reply.textContent).toContain('8 of 8 checks passed');
    expect(reply.textContent).toContain('Version 1');
    expect(reply.textContent).toContain('Writing it cost $0.06.');
    expect(within(reply).getByRole('link', { name: 'Show work' }).getAttribute('href')).toBe(`/runs/${run}`);
    expect(page.getByTestId('by-itself').textContent).toContain('interested never leaves by itself');
  });

  it('is not there until the kind is named', async () => {
    await open({ 'thread.get': full(threads[0]) }, { thread: unsure });
    expect(page.getByTestId('reply').textContent).toContain('no answer until the kind is named');
    expect(page.queryByTestId('approve-and-send')).toBeNull();
    expect(page.queryByTestId('edit-reply')).toBeNull();
    expect(page.getByTestId('kind').textContent).toContain('The Sorter was not sure.');
  });

  it('is not due where the reply was handled, and nothing is asked of it once closed', async () => {
    const drawn = await open({ 'thread.get': full(gone) });
    expect(page.getByTestId('reply').textContent).toContain('No answer is due.');
    expect(drawn.api.callsOf('draft.get')).toHaveLength(0);
  });

  it('cannot be sent before its checks passed', async () => {
    const flagged = {
      ...drafted,
      state: 'flagged' as const,
      check_state: 'flagged' as const,
      checks: { passed: 7, of: 8 },
    };
    await open({ 'thread.get': full(threadOf(marit, 'Marit S.', { answer: flagged })) });
    expect(page.getByTestId('approve-and-send').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('reply').textContent).toContain('Opens when the checks have passed');
  });

  it('leaves by itself under the standing approval that covers it', async () => {
    const waiting = threadOf(sofia, 'Sofia L.', {
      state: 'answer_waiting',
      reply: replyOf({ reply_kind: 'not_now', reply_detail: 'later' }),
    });
    await open({ 'thread.get': full(waiting) });
    const says = page.getByTestId('by-itself');
    expect(says.textContent).toContain('leaves by itself under');
    expect(within(says).getByRole('link').getAttribute('href')).toBe(`/standing/${standing}`);
  });

  it('says when it leaves, once it was let go', async () => {
    const request = {
      id: approval,
      state: 'approved' as const,
      waits_because: null,
      standing_approval_id: standing,
      leaves_at: '2027-01-12T10:00:00.000Z',
    };
    await open({
      'thread.get': full(threadOf(marit, 'Marit S.', { answer: { ...drafted, request } })),
    });
    expect(page.getByTestId('by-itself').textContent).toMatch(/leaves by itself .*10:00/u);
  });

  it('always waits for a person where the reply is a complaint', async () => {
    const waiting = threadOf(marit, 'Marit S.', {
      reply: replyOf({ reply_kind: 'not_now', reply_detail: 'later', is_complaint: true }),
    });
    await open({ 'thread.get': full(waiting) });
    expect(page.getByTestId('warned')).toBeTruthy();
    expect(page.getByTestId('by-itself').textContent).toContain('always waits for a person');
  });

  it('names what is being written, and that it went out', async () => {
    const writing = {
      ...drafted,
      state: 'drafting' as const,
      version_id: null,
      version: null,
      check_state: null,
    };
    await open({
      'thread.get': full(threadOf(marit, 'Marit S.', { answer: writing }), { answer_text: null }),
    });
    expect(page.getByTestId('reply').textContent).toContain('is writing an answer');
  });

  it('is kept where it was sent', async () => {
    await open({
      'thread.get': full(
        threadOf(marit, 'Marit S.', { state: 'handled', answer: { ...drafted, state: 'sent' } }),
      ),
    });
    expect(page.getByTestId('reply').textContent).toContain('This answer went out.');
    expect(page.queryByTestId('approve-and-send')).toBeNull();
  });
});

type Sorted = DataOf<'main', 'thread.kind_set'>;
const sorted = (more: Partial<Sorted> = {}, did: Partial<Sorted['did']> = {}): Sorted => ({
  thread: first,
  message_id: theirs,
  kind: 'unsubscribe',
  detail: null,
  changed: true,
  did: {
    do_not_contact: [],
    people_stopped: 0,
    messages_cancelled: 0,
    held_until: null,
    lead_stage: 'replied',
    sequence_paused: false,
    mailbox_paused: false,
    standing_approvals_paused: [],
    ...did,
  },
  ...more,
});
const closedNow = ok({ thread: first, requests_withdrawn: 0, draft_discarded: true });
const saved = (run_id: string | null): DataOf<'main', 'thread.reply_draft'> => ({
  thread: first,
  draft_id: draft,
  draft_version_id: version,
  run: run_id === null ? null : { run_id, was_running: false },
  requests_withdrawn: 0,
});
const {
  release_state,
  left_at,
  check_results,
  written_to,
  body,
  fields,
  subject,
  answers: answered,
  removal_source,
  ...request
} = releaseOf();
const givenAnswer = ok<DataOf<'main', 'approval.give'>>({
  approval: request,
  starts: {
    operation: 'thread.reply_send',
    leaves_at: '2027-01-12T09:15:00.000Z',
    paused: null,
    says: 'The answer leaves in its slot.',
  },
});

describe('each act', () => {
  it('names the kind, and says what that did', async () => {
    const drawn = await open({
      'thread.kind_set': ok(
        sorted(
          {},
          {
            people_stopped: 1,
            messages_cancelled: 2,
            do_not_contact: ['marit@vindfang.example'],
            sequence_paused: true,
            mailbox_paused: true,
            held_until: '2027-03-01T09:00:00.000Z',
            standing_approvals_paused: [standing],
          },
        ),
      ),
    });
    await drawn.user.click(page.getByTestId('kind-unsubscribe'));
    await drawn.settle();
    expect(drawn.api.callsOf('thread.kind_set')).toMatchObject([
      { input: { thread_id: marit, kind: 'unsubscribe' } },
    ]);
    const did = page.getByTestId('kind-did').textContent;
    expect(did).toContain('The kind is Unsubscribe.');
    expect(did).toContain('The sequence stopped for 1 person.');
    expect(did).toContain('2 planned messages were cancelled.');
    expect(did).toContain('1 entry went on the do-not-contact list.');
    expect(did).toContain('The mailbox paused itself.');
    expect(did).toContain('A standing approval paused.');
    expect(did).toContain('The lead is at Replied.');
    expect(drawn.api.callsOf('thread.get').length).toBeGreaterThan(1);
  });

  it('says why a kind was refused', async () => {
    const drawn = await open({ 'thread.kind_set': refused('state', 'The thread is closed.') });
    await drawn.user.click(page.getByTestId('kind-bounce'));
    await drawn.settle();
    expect(page.getByText(/The thread is closed\./u)).toBeTruthy();
    expect(page.queryByTestId('kind-did')).toBeNull();
  });

  it('saves the person’s own words as a new version', async () => {
    const drawn = await open({ 'thread.reply_draft': ok(saved(null)) });
    await drawn.press('Edit');
    expect(page.getByTestId('save-reply').getAttribute('aria-disabled')).toBe('true');
    await drawn.user.type(page.getByTestId('reply-text'), ' See you.');
    await drawn.press('Save the answer');
    expect(drawn.api.callsOf('thread.reply_draft')).toMatchObject([
      { input: { thread_id: marit, body: `${answer} See you.` } },
    ]);
    expect(page.queryByTestId('reply-text')).toBeNull();
  });

  it('keeps an edit while the thread is read again, and drops it on request', async () => {
    const drawn = await open({
      'thread.get': [full(), full(first, { answer_text: 'Another text.' })],
    });
    await drawn.press('Edit');
    await drawn.user.type(page.getByTestId('reply-text'), ' Mine.');
    await drawn.event('thread.reply_sorted');
    expect((page.getByTestId('reply-text') as HTMLTextAreaElement).value).toBe(`${answer} Mine.`);
    await drawn.press('Do not change it');
    expect(page.getByTestId('answer-text').textContent).toContain('Another text.');
    expect(drawn.api.callsOf('thread.reply_draft')).toHaveLength(0);
  });

  it('has an answer written by the agent, with no text of its own', async () => {
    const drawn = await open({
      'thread.get': full(threadOf(marit, 'Marit S.', { answer: null })),
      'thread.reply_draft': ok(saved(run)),
    });
    await drawn.press('Have an answer written');
    expect(drawn.api.callsOf('thread.reply_draft').map(({ input }) => input)).toEqual([{ thread_id: marit }]);
    expect(page.getByText('The Outreach agent is writing it.')).toBeTruthy();
  });

  it('closes the thread of a lead that is not interested', async () => {
    const drawn = await open({
      'thread.kind_set': ok(sorted({ kind: 'not_now', detail: 'declines' })),
      'thread.close': closedNow,
    });
    await drawn.press('Not interested');
    expect(drawn.api.callsOf('thread.kind_set')).toMatchObject([
      { input: { thread_id: marit, kind: 'not_now', detail: 'declines' } },
    ]);
    expect(drawn.api.callsOf('thread.close')).toMatchObject([{ input: { thread_id: marit } }]);
    expect(page.getByText('The thread is closed, and the lead with it.')).toBeTruthy();
  });

  it('closes nothing where the kind was refused', async () => {
    const drawn = await open({ 'thread.kind_set': refused('state', 'Not now.') });
    await drawn.press('Not interested');
    expect(drawn.api.callsOf('thread.close')).toHaveLength(0);
  });

  it('closes a thread that asks for no answer', async () => {
    const drawn = await open({ 'thread.get': full(gone), 'thread.close': closedNow });
    await drawn.press('Close the thread');
    expect(drawn.api.callsOf('thread.close')).toMatchObject([{ input: { thread_id: katrin } }]);
  });
});

describe('approve and send', () => {
  const print = 'sha256:5f1d9ac0c2e0';
  const pending = waits(approval);
  const waiting = { ...pending, approval: { ...pending.approval, fingerprint: print } };
  const asking: Answers<'main'> = {
    'thread.reply_send': waiting,
    'approval.give': [needsConfirm('One email leaves for one person.'), givenAnswer],
  };
  const dialog = () => page.getByTestId('give');

  it('asks for the yes in one dialog, with the text and the fingerprint it holds for', async () => {
    const drawn = await open(asking);
    await drawn.user.click(page.getByTestId('approve-and-send'));
    await drawn.settle();
    expect(drawn.api.callsOf('thread.reply_send')).toMatchObject([
      { input: { thread_id: marit, draft_version_id: version } },
    ]);
    expect(dialog().textContent).toContain(answer);
    expect(dialog().textContent).toContain(print);
    expect(dialog().textContent).toContain('One email leaves for one person.');
    expect(drawn.engine.holds.get()).toContain('dialog');
    const before = drawn.api.callsOf('approval.give');
    expect(before).toMatchObject([{ input: { approval_id: approval, fingerprint: print } }]);
    expect(before.some(({ confirm }) => confirm === true)).toBe(false);
    await drawn.user.click(page.getByTestId('give-yes'));
    await drawn.settle();
    const after = drawn.api.callsOf('approval.give');
    expect(after).toHaveLength(2);
    expect(after[1]).toMatchObject({ confirm: true, input: { approval_id: approval } });
    expect(page.queryByTestId('give')).toBeNull();
    expect(page.getByTestId('given').textContent).toContain('The answer leaves in its slot.');
  });

  it('gives nothing where the person says not now', async () => {
    const drawn = await open(asking);
    await drawn.user.click(page.getByTestId('approve-and-send'));
    await drawn.settle();
    await drawn.user.click(page.getByTestId('give-not-now'));
    await drawn.settle();
    expect(page.queryByTestId('give')).toBeNull();
    expect(drawn.api.callsOf('approval.give').some(({ confirm }) => confirm === true)).toBe(false);
    expect(page.queryByTestId('given')).toBeNull();
  });

  it('says in the dialog why a yes was refused', async () => {
    const drawn = await open({
      ...asking,
      'approval.give': refused('role', 'Only an admin approves an email.'),
    });
    await drawn.user.click(page.getByTestId('approve-and-send'));
    await drawn.settle();
    expect(dialog().textContent).toContain('Only an admin approves an email.');
    expect(page.getByTestId('give-yes').getAttribute('aria-disabled')).toBe('true');
  });

  it('asks for no yes where a standing approval lets it go', async () => {
    const drawn = await open({ 'thread.reply_send': released(standing) });
    await drawn.user.click(page.getByTestId('approve-and-send'));
    await drawn.settle();
    expect(page.queryByTestId('give')).toBeNull();
    expect(drawn.api.callsOf('approval.give')).toHaveLength(0);
    expect(page.getByTestId('reply').textContent).toMatch(/standing approval/iu);
  });

  it('says why the send was refused', async () => {
    const drawn = await open({
      'thread.reply_send': refused('state', 'The mailbox has to be connected again.'),
    });
    await drawn.user.click(page.getByTestId('approve-and-send'));
    await drawn.settle();
    expect(page.getByText(/The mailbox has to be connected again\./u)).toBeTruthy();
  });

  it('is out of reach for a viewer', async () => {
    await open({}, { thread: marit }, 'viewer');
    for (const anchor of ['approve-and-send', 'edit-reply', 'kind-bounce'])
      expect(page.getByTestId(anchor).getAttribute('aria-disabled')).toBe('true');
  });
});

describe('the states of the page', () => {
  it('shows its shape while it reads, and no figure', async () => {
    await open({ 'thread.list': stuck }, {});
    expect(title()).toBe('Inbox');
  });

  it('says what goes here while no reply came', async () => {
    const counts = {
      all: 0,
      by_kind: { interested: 0, not_now: 0, unsubscribe: 0, bounce: 0, out_of_office: 0 },
      not_sorted: 0,
      by_state: {
        awaiting_reply: 0,
        needs_reading: 0,
        needs_answer: 0,
        answer_waiting: 0,
        handled: 0,
        closed: 0,
      },
    };
    await open({ 'thread.list': listOf([], { counts }) }, {});
    expect(title()).toBe('No reply waits for you.');
    expect(page.getByText(/No reply came in yet\./u)).toBeTruthy();
  });

  it('says it another way where the filter empties it', async () => {
    const drawn = await open({ 'thread.list': none }, { kind: 'bounce' });
    expect(page.getByTestId('none-here').textContent).toContain('No reply is of this kind and state.');
    await drawn.press('Show every reply');
    expect(drawn.address()).toBe('/inbox');
  });

  it('says that a thread is not there', async () => {
    await open({ 'thread.get': refused('not_found', 'There is no such thread.') });
    expect(page.getByText(/There is no such thread\./u)).toBeTruthy();
  });

  it('says that the server gave no answer', async () => {
    await open({ 'thread.list': broken }, {});
    expect(page.getAllByRole('button', { name: /again|retry/iu }).length).toBeGreaterThan(0);
  });

  it('keeps the last reading while the server is away', async () => {
    const drawn = await open({ 'thread.get': [full(), away] });
    await drawn.event('thread.reply_sorted');
    expect(page.getByTestId('answer-text').textContent).toContain(answer);
  });

  it.each(['thread.reply_sorted', 'draft.ready', 'lead.stage_changed'])(
    'reads again on %s',
    async (event) => {
      const drawn = await open();
      const before = drawn.api.callsOf('thread.get').length;
      await drawn.event(event);
      expect(drawn.api.callsOf('thread.get').length).toBeGreaterThan(before);
    },
  );
});

describe('at the width of a phone', () => {
  it('is one column: the list, or the open thread', async () => {
    await renderScreen('Inbox', { params: { thread: marit }, answers, width: 'phone' });
    expect(page.getByTestId('open-thread')).toBeTruthy();
    expect(page.queryByTestId(`thread-${sofia}`)).toBeNull();
    expect(page.getByTestId('back-to-list').getAttribute('href')).toBe('/inbox');
  });
});

describe('review fixes', () => {
  it('guards malformed lead.why.source_url without crashing and links city and headcount sources', async () => {
    await open({
      'lead.get': ok({
        ...oneLead,
        city_source_url: 'https://source.example/city',
        people_count_source_url: 'https://source.example/team',
        why: {
          id: fixedId('lead_fact', 'bad'),
          claim: 'Mentioned a returned plan set',
          source_url: 'not-a-valid-url',
          read_at: now,
        },
      }),
    });
    const place = page.getByTestId('lead-place');
    const links = within(place).getAllByRole('link');
    expect(links.map((el) => el.getAttribute('href'))).toEqual([
      'https://source.example/city',
      'https://source.example/team',
    ]);
    expect(page.getByTestId('open-thread').textContent).toContain('Mentioned a returned plan set');
    expect(page.getByTestId('open-thread').textContent).toContain('not-a-valid-url');
  });

  it('omits product_id from standing.list so org-wide standing approvals apply when filtered by product', async () => {
    const orgWide = standingOf({
      id: fixedId('standing', 'org-wide'),
      product_id: null,
      sentence: 'Org-wide answers to later',
    });
    const otherProduct = standingOf({
      id: fixedId('standing', 'other-prod'),
      product_id: fixedId('product', 'pad'),
      sentence: 'Pad-only answers',
    });
    const drawn = await open({ 'standing.list': standings([orgWide, otherProduct]) }, { product: 'mrfix' });
    expect(drawn.api.callsOf('standing.list')[0]?.input).not.toHaveProperty('product_id');
    const handled = page.getByTestId('handled').textContent;
    expect(handled).toContain('Org-wide answers to later');
    expect(handled).not.toContain('Pad-only answers');
  });

  it('discloses truncated standing.release_list items with Showing n of m and a link to the standing approval', async () => {
    await open({}, {});
    const left = page.getByTestId(`left-under-${standing}`);
    expect(left.textContent).toContain('Showing 1 of 3');
    expect(within(left).getByRole('link', { name: 'See all answers' }).getAttribute('href')).toBe(
      `/standing/${standing}`,
    );
  });

  it('shows Showing n of m when filtered by kind alone, and hides it when both kind and state are filtered', async () => {
    const drawn = await open(
      {
        'thread.list': (input) =>
          'kinds' in input && (input.kinds as string[]).length === 1
            ? listOf([first], { next_cursor: 'more' })
            : listOf([gone]),
      },
      { kind: 'interested' },
    );
    expect(page.getByText('Showing 1 of 1')).toBeTruthy();
    drawn.unmount();

    await open(
      {
        'thread.list': (input) =>
          'kinds' in input && (input.kinds as string[]).length === 1
            ? listOf([first], { next_cursor: 'more' })
            : listOf([gone]),
      },
      { kind: 'interested', state: 'needs_answer' },
    );
    expect(page.queryByText('Showing 1 of 1')).toBeNull();
  });
});
