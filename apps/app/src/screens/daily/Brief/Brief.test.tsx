import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import { sample } from '../ApprovalDetail/sample.ts';
import { type Draft, type Gate, pointsOf, type Task, type Version } from './parts/brief.ts';

const draft = fixedId('draft', 'show');
const task = fixedId('task', 'show');
const hopsesh = fixedId('product', 'hopsesh');
const hackerNews = fixedId('venue', 'hacker-news');
const run = fixedId('run', 'drafter');
const version = fixedId('version', 'one');
const knowledgeItem = fixedId('knowledge', 'show-hn');
const placement = fixedId('placement', 'show');
const thread = fixedId('chat', 'show');
const [demo, release, mayPost] = ['demo', 'release', 'may'].map((name) => fixedId('gate', name)) as [
  string,
  string,
  string,
];
const [moves, licence, secret] = ['moves', 'licence', 'secret'].map((name) => fixedId('fact', name)) as [
  string,
  string,
  string,
];
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };
const drafter = { id: null, name: 'Drafter', via: null };
const now = '2027-01-12T09:00:00.000Z';

const written: Version = {
  id: version,
  version: 1,
  is_current: true,
  author_kind: 'platform_agent',
  author: drafter,
  author_agent_type: 'drafter',
  author_provider: null,
  run_id: run,
  cost_micros: 40_000,
  language: null,
  body: null,
  fields: null,
  change_set: null,
  brief: {
    structure: ['Who you are, and that you made it', 'The problem, and where you ran into it'],
    timing: 'Thursday afternoon, when you can stay two hours.',
    do_not: ['Do not leave in the first two hours'],
    gates: ['The Windows install was tried'],
    why: 'Show HN takes no prepared text.',
  },
  knowledge_item_id: null,
  note: null,
  facts_used: [{ claim: null, fact_id: moves, lead_fact_id: null }],
  open_slots: [],
  claims_left_out: [],
  has_disclosure: null,
  asset_ids: [],
  check_state: 'passed',
  checked_at: now,
  checks: [],
  created_at: now,
};
const draftOf = (more: Partial<Draft> = {}): Draft => ({
  id: draft,
  product_id: hopsesh,
  campaign_id: null,
  task_id: task,
  venue_id: hackerNews,
  venue: { id: hackerNews, name: 'Hacker News', network: 'hacker_news', community: null },
  account_id: null,
  mailbox_id: null,
  route: 'by_hand',
  kind: 'brief',
  text_kind: 'launch_post',
  title: 'Show HN',
  language: null,
  state: 'ready',
  stale_reason: null,
  version: 1,
  version_id: version,
  check_state: 'passed',
  author: drafter,
  waiting_approval_id: null,
  created_at: now,
  updated_at: now,
  answers_url: null,
  mail_thread_id: null,
  lead_id: null,
  lead_person_id: null,
  link_id: null,
  review_rounds: 0,
  sent_back_note: null,
  current_version: 1,
  versions: [written],
  requests: [],
  sent_at: null,
  discarded: null,
  ...more,
});

const gateOf = (id: string, more: Partial<Gate> = {}): Gate => ({
  id,
  key: 'demo_recorded',
  says: 'The demo is recorded.',
  state: 'met',
  needs: '',
  opens_on: null,
  value: null,
  record: null,
  evidence: 'A recording sits at the top of the README.',
  checked_at: now,
  answered_by: null,
  ...more,
});
const gates = [
  gateOf(demo),
  gateOf(release, {
    key: 'release_tagged',
    says: 'The release is tagged.',
    state: 'unknown',
    evidence: 'Nobody named the tag of the release yet.',
    opens_on: '2027-01-14',
  }),
  gateOf(mayPost, {
    key: 'account_may_post',
    says: 'The account may post a Show HN.',
    state: 'not_met',
    needs: 'You look at the page the moderators point to.',
    evidence: null,
    checked_at: null,
  }),
];
const listed: DataOf<'main', 'queue.calendar'>['days'][number]['tasks'][number] = {
  id: task,
  product_id: hopsesh,
  campaign_id: null,
  plan_item_id: null,
  opportunity_id: null,
  after_task_id: null,
  kind: 'communities.launch_post',
  engine: 'communities',
  title: 'Show HN',
  reason: 'The 0.9 launch',
  state: 'needs_person',
  group: 'post_by_hand',
  route: 'by_hand',
  text_tier: 'brief_only',
  language: null,
  venue_id: hackerNews,
  venue: { id: hackerNews, name: 'Hacker News', network: 'hacker_news', community: null },
  account_id: null,
  url: null,
  record: null,
  draft_id: draft,
  minutes: 30,
  due_date: '2027-01-14',
  due_time: '15:00',
  window_ends_at: '2027-01-15T15:00:00.000Z',
  moved: null,
  owner: dana,
  owner_id: dana.id,
  needs_person_at: now,
  remind_at: null,
  held_reason: null,
  gates_unmet: 2,
  completed_at: null,
  created_at: now,
  updated_at: now,
  leaves: null,
};
const { leaves: _, ...shown } = listed;
const taskOf = (more: Partial<Task> = {}): Task => ({
  ...shown,
  note: null,
  gates,
  gates_checked_at: now,
  place: null,
  draft: null,
  opportunity: null,
  steps: [
    { says: 'Open Hacker News.', url: 'https://news.example/submit' },
    { says: 'Write it in your own words, from the points and the facts of the brief.', url: null },
  ],
  after: ['The Listener looks at the post after 10 minutes.', '"Reply to the thread" goes on.'],
  handoff_tries: 0,
  closed_reason: null,
  proof: null,
  created: { by: null, at: now },
  completed: null,
  history: [],
  ...more,
});
const changed: DataOf<'main', 'task.skip'> = {
  ...shown,
  note: null,
  gates,
  gates_checked_at: now,
};

type Venue = DataOf<'main', 'venue.get'>;
const venueOf = (more: Partial<Venue> = {}): Venue => ({
  id: hackerNews,
  name: 'Hacker News',
  network: 'hacker_news',
  community: null,
  url: 'https://news.example/submit',
  is_network: true,
  listen_route: 'none',
  post_route: 'by_hand',
  reply_route: 'by_hand',
  text_tier: 'brief_only',
  rulebook: { listen_route: 'none', post_route: 'by_hand', reply_route: 'by_hand', text_tier: 'brief_only' },
  self_promotion: 'case_by_case',
  rules: [{ text: 'Never ask for votes.', source_url: 'https://news.example/showhn' }],
  pacing: {
    account_per_day: 1,
    account_per_week: 2,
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
  account_gates: {},
  verification: {
    state: 'verified',
    last_verified_at: '2027-01-04T09:00:00.000Z',
    every_days: 90,
    next_at: null,
    due_at: null,
    provisional_since: null,
  },
  override: null,
  is_paused: false,
  pause_of: null,
  posts_as_you: null,
  posts_as: [],
  changes: [],
  waiting_for_reading: [],
  ties: [],
  tier_reason: 'Its rules ask for no generated text.',
  rules_source: 'own_page',
  works_there: 'A thing that people can try, said in plain words.',
  gets_removed: 'A post that asks for votes.',
  disclosure_maker: { required: true, how: 'Say that you made it.' },
  disclosure_ai: { required: false },
  fields: { body: { characters_most: 3000 } },
  browser_rule: {
    hosts: [],
    search_fields: [],
    may_write: false,
    reads_per_hour_most: null,
    code_sender: null,
  },
  tags: [],
  title_form: 'Begins with Show HN:',
  links_max: 1,
  language: null,
  stale_after_hours: 24,
  directory_kind: null,
  sign_in_required: null,
  hosts: [],
  automation_rule: null,
  automation_rule_read_on: null,
  account_risk: null,
  unexplained_removals: { count: 0, last_on: null },
  version: 1,
  last_check: null,
  pace_left: null,
  autopost: {
    what: 'Posts and replies on Hacker News',
    accounts: [],
    automation_rule: null,
    automation_rule_read_on: null,
    account_risk: 'The account can be banned.',
    pace: { account_per_day: 1, account_per_week: { posts: 1, days: 7 }, community: null },
  },
  reports: [],
  ...more,
});

const recorded: DataOf<'main', 'placement.record'> = {
  id: placement,
  product: { id: hopsesh, name: 'hopsesh' },
  campaign: null,
  task_id: task,
  task_kind: 'communities.launch_post',
  opportunity_id: null,
  title: 'Show HN',
  venue_id: hackerNews,
  place: { id: hackerNews, name: 'Hacker News', network: 'hacker_news', community: null },
  account: null,
  route: 'by_hand',
  url: 'https://news.example/item?id=1',
  is_shared_url: false,
  parent_placement_id: null,
  is_promotional: true,
  posted_at: now,
  posted_by: dana,
  released: { how: 'by_hand', approval_id: null, standing_approval: null },
  state: 'recorded',
  verified_by: null,
  live_verified_at: null,
  last_checked_at: null,
  next_check_at: null,
  differs_from_approved: null,
  removed: null,
  pull_request: null,
  link_id: null,
  link: null,
  clicks: { value: null, counted_by: null, why_none: 'no_link' },
  conversations: 0,
  over_pace: [],
  tasks_held: 0,
};
type Fact = DataOf<'main', 'fact.list'>['items'][number];
const factOf = (id: string, statement: string, more: Partial<Fact> = {}): Fact => ({
  id,
  product_id: hopsesh,
  statement,
  standing_approvals: [],
  state: 'confirmed',
  is_public: true,
  valid_until: null,
  source: { source_id: null, url: null, place: null, from_outside: false, changed_at: null },
  replaces_fact_id: null,
  proposed: { by: null, at: now },
  confirmed: { by: dana, at: '2026-12-02T09:00:00.000Z' },
  rejected: null,
  retired: null,
  ...more,
});
const facts = [
  factOf(licence, 'It is open source under the MIT licence.', { valid_until: '2027-06-30' }),
  factOf(moves, 'It moves a session to another machine.'),
  factOf(secret, 'It costs us two dollars a user.', { is_public: false }),
];
const calendar = (tasks: readonly (typeof listed)[]) =>
  ok<DataOf<'main', 'queue.calendar'>>({
    from: '2027-01-14',
    to: '2027-01-14',
    today: '2027-01-12',
    time_zone: 'UTC',
    days: [
      {
        date: '2027-01-14',
        tasks: [...tasks],
        leaving: [],
        gates: [],
        readings: [],
        moves: [],
        dated_changes: [],
      },
    ],
  });
const checked = (more: Partial<DataOf<'main', 'draft.check'>> = {}): DataOf<'main', 'draft.check'> => ({
  passes: false,
  problems: [
    {
      id: null,
      flag: 'claim_not_on_sheet',
      words: 'the fastest',
      rule: null,
      reason: 'No confirmed fact says this.',
      level: 'fail',
      can_override: false,
      accepted: null,
      check: 'fact_sheet',
    },
  ],
  checks: [
    { check: 'fact_sheet', number: 2, name: 'Fact sheet', state: 'fail', why: null, coverage: 'code_part' },
    { check: 'never_say', number: 3, name: 'Never say', state: 'pass', why: null, coverage: 'all' },
  ],
  ...more,
});

const answers: Answers<'main'> = {
  'product.list': ok({
    items: [
      {
        id: hopsesh,
        key: 'hopsesh',
        name: 'hopsesh',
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
      },
    ],
    next_cursor: null,
  }),
  'draft.get': ok(draftOf()),
  'task.get': ok(taskOf()),
  'venue.get': ok(venueOf()),
  'fact.list': ok({ items: facts, stopped_28_days: 0, next_cursor: null }),
  'queue.calendar': calendar([listed]),
};
const open = (more: Answers<'main'> = {}, options: object = {}) =>
  renderScreen('Brief', { params: { draft }, answers: { ...answers, ...more }, ...options });
const title = () => page.getByRole('heading', { level: 1 }).textContent;
type Drawn = Awaited<ReturnType<typeof open>>;
const write = (drawn: Drawn, anchor: string, text: string) => drawn.user.type(page.getByTestId(anchor), text);

conformsToList('Brief', { params: { draft }, answers });

describe('the brief', () => {
  it('reads the points as they were stored, and any of them may be left out', () => {
    expect(pointsOf({ ...written, brief: { structure: ['One', 2], timing: '' } })).toEqual({
      structure: ['One'],
      do_not: [],
      gates: [],
      timing: null,
      why: null,
    });
    expect(pointsOf(null).structure).toEqual([]);
  });
});

describe('the page', () => {
  it('leads with whose post it is, and that nothing waits for it', async () => {
    await open();
    expect(title()).toBe('Hacker News is yours to write. Here is everything you need.');
    expect(page.getByText('hopsesh · Hacker News · Due Thu 14 Jan, 15:00')).toBeTruthy();
    const optional = page.getByTestId('optional');
    expect(optional.textContent).toContain('your own and blocks nothing');
    expect(within(optional).getByRole('link').getAttribute('href')).toBe(`/rulebook/${hackerNews}`);
  });

  it('says the route and the tier beside the title, and what a title may be long', async () => {
    const drawn = await open({
      'venue.get': ok(venueOf({ fields: { title: { characters_most: 80 } } })),
    });
    const head = page.getByRole('heading', { level: 1 }).parentElement?.textContent;
    for (const word of ['By hand', 'Brief only', 'Optional']) expect(head).toContain(word);
    await drawn.user.type(page.getByTestId('your-title'), 'Show HN');
    expect(page.getByText(/7 of 80 characters/)).toBeTruthy();
  });

  it('says nothing of posting as the person where the place has no such switch', async () => {
    await open({ 'venue.get': ok(venueOf({ autopost: null })) });
    expect(within(page.getByTestId('optional')).queryByRole('link')).toBeNull();
  });

  it('shows each gate with its evidence, and what holds', async () => {
    await open();
    expect(page.getByText('1 of 3 met')).toBeTruthy();
    expect(page.getByTestId('gate-1').textContent).toContain('A recording sits at the top of the README.');
    expect(page.getByTestId('gate-2').textContent).toContain('Opens Thu 14 Jan');
    expect(page.getByTestId('gate-3').textContent).toContain('You look at the page the moderators point to.');
    expect(page.getByText('The Windows install was tried')).toBeTruthy();
  });

  it('shows the structure, the time, the rules and why there is no draft', async () => {
    const drawn = await open();
    expect(page.getByTestId('structure').textContent).toContain('Who you are, and that you made it');
    expect(page.getByTestId('structure').textContent).toContain('Begins with Show HN:');
    expect(page.queryByTestId('structure-knowledge')).toBeNull();
    expect(drawn.api.callsOf('knowledge.get')).toHaveLength(0);
    const when = page.getByTestId('window');
    expect(when.textContent).toContain('Thursday afternoon, when you can stay two hours.');
    expect(when.textContent).toContain('Thu 14 Jan, 15:00');
    expect(when.textContent).toContain('Held in the calendar');
    expect(when.textContent).toContain('Nothing else of this product is planned on that day.');
    expect(within(when).getByRole('link').getAttribute('href')).toContain('/calendar?from=2027-01-14');
    const rules = page.getByTestId('rules');
    expect(rules.textContent).toContain('Do not leave in the first two hours');
    expect(rules.textContent).toContain('Never ask for votes.');
    expect(rules.textContent).toContain('Say that you made it.');
    expect(rules.textContent).toContain('The place does not require it.');
    expect(page.getByText('Its rules ask for no generated text.')).toBeTruthy();
    expect(page.getByText('Show HN takes no prepared text.')).toBeTruthy();
    expect(page.getByRole('link', { name: 'Show work' }).getAttribute('href')).toBe(`/runs/${run}`);
    expect(page.getByTestId('after').textContent).toContain('The Listener looks at the post');
  });

  it('shows the backing knowledge source inside Structure when knowledge_item_id is set', async () => {
    const drawn = await open({
      'draft.get': ok(draftOf({ versions: [{ ...written, knowledge_item_id: knowledgeItem }] })),
      'knowledge.get': ok(
        sample('knowledge.get', {
          id: knowledgeItem,
          title: 'Show HN structure guidance',
          summary: 'Lead with what the tool does and stay available to answer comments.',
          sources: [
            {
              url: 'https://news.example/guidelines',
              publisher: 'HN Guidelines',
              source_kind: 'documented',
              source_date: '2026-11-01',
              read_on: '2027-01-04',
              opened: true,
              quoted_as: null,
            },
          ],
          last_verified_at: '2027-01-04T09:00:00.000Z',
        }),
      ),
    });
    expect(drawn.api.callsOf('knowledge.get')).toMatchObject([
      { input: { knowledge_item_id: knowledgeItem } },
    ]);
    const structure = page.getByTestId('structure');
    const source = within(structure).getByTestId('structure-knowledge');
    expect(source.textContent).toContain('Source guidance');
    expect(source.textContent).toContain('Show HN structure guidance');
    expect(source.textContent).toContain(
      'Lead with what the tool does and stay available to answer comments.',
    );
    expect(source.textContent).toContain('From HN Guidelines');
    expect(source.textContent).toContain('Verified 4 Jan 2027');
    expect(within(source).getByRole('link', { name: 'See in Knowledge' }).getAttribute('href')).toBe(
      `/knowledge/${knowledgeItem}`,
    );
    const before = drawn.api.callsOf('knowledge.get').length;
    await drawn.event('knowledge.changed', { kind: 'knowledge_items', id: knowledgeItem });
    expect(drawn.api.callsOf('knowledge.get').length).toBe(before + 1);
  });

  it('shows level placeholders for withheld knowledge fields inside Structure', async () => {
    await open({
      'draft.get': ok(draftOf({ versions: [{ ...written, knowledge_item_id: knowledgeItem }] })),
      'knowledge.get': ok(
        sample('knowledge.get', {
          id: knowledgeItem,
          title: { subject: 'shared_knowledge', level_needed: 'read' },
          summary: { subject: 'shared_knowledge', level_needed: 'read' },
          sources: { subject: 'shared_knowledge', level_needed: 'read' },
          last_verified_at: { subject: 'shared_knowledge', level_needed: 'read' },
        }),
      ),
    });
    const source = within(page.getByTestId('structure')).getByTestId('structure-knowledge');
    expect(within(source).getAllByTestId('hidden-shared_knowledge')).toHaveLength(4);
    expect(within(source).getByRole('link', { name: 'See in Knowledge' }).getAttribute('href')).toBe(
      `/knowledge/${knowledgeItem}`,
    );
  });

  it('shows the public facts, those of the brief first, each with its day', async () => {
    await open();
    const rows = [...document.querySelectorAll('[data-testid^="fact-"]')].map((row) =>
      row.getAttribute('data-testid'),
    );
    expect(rows).toEqual([`fact-${moves}`, `fact-${licence}`]);
    expect(page.getByTestId(`fact-${licence}`).textContent).toContain(
      'Confirmed 2 Dec 2026 · Good until 30 Jun 2027',
    );
    expect(page.getByRole('link', { name: 'Fact sheet' }).getAttribute('href')).toContain('/hopsesh');
  });

  it('reads more facts, and says when the sheet has none', async () => {
    const drawn = await open({
      'fact.list': [
        ok({ items: [factOf(moves, 'First.')], stopped_28_days: 0, next_cursor: 'next' }),
        ok({ items: [factOf(licence, 'Second.')], stopped_28_days: 0, next_cursor: null }),
      ],
    });
    await drawn.press('Show more');
    expect(page.getByText('Second.')).toBeTruthy();
    expect(drawn.api.callsOf('fact.list')[1]).toMatchObject({ input: { cursor: 'next' } });
  });

  it('says that the sheet has no fact for the public', async () => {
    await open({ 'fact.list': ok({ items: [], stopped_28_days: 0, next_cursor: null }) });
    expect(page.getByText('No confirmed fact is on the sheet that may be said in public.')).toBeTruthy();
  });

  it('counts what else is on the day, and says where the calendar does not hold it', async () => {
    await open({ 'queue.calendar': calendar([{ ...listed, id: fixedId('task', 'other') }]) });
    expect(page.getByTestId('window').textContent).toContain('Not in the calendar');
    expect(page.getByTestId('window').textContent).toContain('1 other task of this product is on that day.');
  });

  it('opens the draft where the task has a text', async () => {
    const drawn = await open({ 'draft.get': ok(draftOf({ kind: 'text' })) });
    expect(drawn.address()).toBe(`/drafts/${draft}`);
  });

  it('works without a task', async () => {
    await open({ 'draft.get': ok(draftOf({ task_id: null })) });
    expect(page.getByTestId('state-no-task')).toBeTruthy();
    expect(page.queryByText('Gates before you post')).toBeNull();
    expect(page.queryByTestId('skip')).toBeNull();
    expect(page.getByTestId('submit-page').getAttribute('href')).toBe('https://news.example/submit');
  });
});

describe('the state of the task', () => {
  it('says what holds it, and that posting is still the person’s act', async () => {
    await open({ 'task.get': ok(taskOf({ state: 'held', held_reason: 'The release is not out.' })) });
    expect(title()).toBe('Hacker News is yours to write, and it is not time to post yet.');
    const note = page.getByTestId('state-held').textContent;
    expect(note).toContain('The release is not out.');
    expect(note).toContain('2 gates are not met yet.');
    expect(page.getByTestId('posted')).toBeTruthy();
  });

  it.each([
    ['not_posted', 'Nobody posted this, and nothing waited for it.', 'It blocked nothing'],
    ['skipped', 'This was skipped.', 'No agent waits for you.'],
    ['cancelled', 'This is no longer planned.', 'No agent waits for you.'],
  ] as const)('says that it is %s, and asks for nothing', async (state, says, about) => {
    await open({ 'task.get': ok(taskOf({ state, closed_reason: 'Its window ended.' })) });
    expect(title()).toBe(says);
    expect(page.getByTestId('state-closed').textContent).toContain('Its window ended.');
    expect(page.getByTestId('state-closed').textContent).toContain(about);
    expect(page.queryByTestId('your-words')).toBeNull();
    expect(page.queryByTestId('posted')).toBeNull();
    expect(page.queryByTestId('check-gates')).toBeNull();
  });

  it('leads to the placement once it is posted', async () => {
    await open({ 'task.get': ok(taskOf({ state: 'done', completed: { by: dana, at: now } })) });
    expect(title()).toBe('You posted this.');
    const note = page.getByTestId('state-done');
    expect(note.textContent).toContain('Recorded by Dana Reyes, Tue 12 Jan, 09:00.');
    expect(within(note).getByRole('link').getAttribute('href')).toBe('/placements');
  });

  it('says that an agent prepares it, and that it was set aside', async () => {
    await open({ 'draft.get': ok(draftOf({ state: 'drafting', versions: [], current_version: null })) });
    expect(title()).toBe('An agent is preparing this brief.');
    expect(page.getByText('The brief names no structure for this one.')).toBeTruthy();
  });
});

describe('the states of the page', () => {
  it('shows its shape while it reads', async () => {
    await open({ 'draft.get': stuck });
    expect(title()).toBe('Brief');
    expect(page.queryByTestId('gate-1')).toBeNull();
  });

  it('says that the brief is not there', async () => {
    await open({ 'draft.get': refused('not_found', 'There is no such draft.') });
    expect(page.getByText('There is no such draft.')).toBeTruthy();
  });

  it('says that the task could not be read', async () => {
    await open({ 'task.get': broken });
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it('keeps the last reading when it cannot refresh', async () => {
    const drawn = await open({ 'task.get': [ok(taskOf()), away] });
    await drawn.event('task.held');
    expect(page.getByTestId('gate-1')).toBeTruthy();
    expect(page.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0);
  });

  it.each([
    ['task.held', 'task.get'],
    ['draft.saved', 'draft.get'],
    ['venue.changed', 'venue.get'],
  ] as const)('reads again at %s', async (event, operation) => {
    const drawn = await open();
    const before = drawn.api.callsOf(operation).length;
    await drawn.event(event);
    expect(drawn.api.callsOf(operation).length).toBe(before + 1);
  });
});

describe('the person’s own words', () => {
  it('checks what is written with the code alone, and saves nothing', async () => {
    const drawn = await open({ 'draft.check': ok(checked()) });
    expect(page.getByTestId('check-text').getAttribute('aria-disabled')).toBe('true');
    await write(drawn, 'your-title', 'Show HN');
    await write(drawn, 'your-words', 'It is the fastest');
    await drawn.press('Check my text');
    expect(drawn.api.callsOf('draft.check')).toMatchObject([
      { input: { draft_id: draft, title: 'Show HN', body: 'It is the fastest' } },
    ]);
    const answer = page.getByTestId('check-answer').textContent;
    expect(answer).toContain('One thing to look at');
    expect(answer).toContain('the fastest');
    expect(answer).toContain('No confirmed fact says this.');
    expect(answer).toContain('Check 2, Fact sheet');
    expect(answer).toContain('A model reads no text of yours');
    await write(drawn, 'your-words', '.');
    expect(page.getByTestId('check-answer').textContent).toContain('You changed the text after this check.');
    expect(drawn.api.callsOf('draft.check')).toHaveLength(1);
  });

  it('says that nothing was found, and what could not run', async () => {
    const drawn = await open({
      'draft.check': ok(
        checked({
          passes: true,
          problems: [],
          checks: [
            {
              check: 'pacing',
              number: 6,
              name: 'Pacing',
              state: 'not_run',
              why: 'No account is named.',
              coverage: 'all',
            },
          ],
        }),
      ),
    });
    await write(drawn, 'your-words', 'We made it');
    await drawn.press('Check my text');
    const answer = page.getByTestId('check-answer').textContent;
    expect(answer).toContain('No check of code found something that has to change.');
    expect(answer).toContain('Pacing could not run: No account is named.');
  });

  it('says why the check was refused', async () => {
    const drawn = await open({ 'draft.check': refused('limit', 'Too many checks in a minute.') });
    await write(drawn, 'your-words', 'We made it');
    await drawn.press('Check my text');
    expect(page.getByText('Too many checks in a minute.')).toBeTruthy();
  });

  it('holds the page, and is not touched by an event', async () => {
    const drawn = await open();
    await write(drawn, 'your-words', 'My own');
    expect(drawn.engine.holds.get()).toContain('dirty');
    await drawn.event('task.held');
    expect((page.getByTestId('your-words') as HTMLTextAreaElement).value).toBe('My own');
  });
});

describe('each act', () => {
  it('checks the gates again', async () => {
    const drawn = await open({ 'task.gate_check': ok(changed) });
    await drawn.press('Check the gates again');
    expect(drawn.api.callsOf('task.gate_check')).toMatchObject([{ input: { task_id: task } }]);
    expect(page.getByText('The gates were checked.')).toBeTruthy();
  });

  it('takes the answer of a person to a gate that only a person can see', async () => {
    const drawn = await open({ 'task.gate_check': ok(changed) });
    expect(page.queryByTestId('gate-met-1')).toBeNull();
    await drawn.press('It is met: The account may post a Show HN.');
    expect(drawn.api.callsOf('task.gate_check')).toMatchObject([
      { input: { task_id: task, answers: [{ gate_id: mayPost, met: true }] } },
    ]);
  });

  it('takes back what a person said of a gate', async () => {
    const drawn = await open({
      'task.get': ok(taskOf({ gates: [gateOf(mayPost, { key: 'person', says: 'You are free.' })] })),
      'task.gate_check': ok(changed),
    });
    await drawn.press('Not yet: You are free.');
    expect(drawn.api.callsOf('task.gate_check')).toMatchObject([
      { input: { answers: [{ gate_id: mayPost, met: false }] } },
    ]);
  });

  it('names the tag of a release that nobody named', async () => {
    const drawn = await open({ 'task.gate_check': refused('invalid', 'That is no tag.') });
    await write(drawn, `tag-${release}`, 'v0.9.0');
    await drawn.press('Look for this tag');
    expect(drawn.api.callsOf('task.gate_check')).toMatchObject([
      { input: { task_id: task, answers: [{ gate_id: release, tag: 'v0.9.0' }] } },
    ]);
    expect(page.getByText('That is no tag.')).toBeTruthy();
  });

  it('records where the post is, and opens the placement without asking about the words', async () => {
    const drawn = await open({
      'placement.record': ok(recorded),
    });
    await write(drawn, 'your-words', 'My own');
    await write(drawn, 'post-address', 'https://news.example/item?id=1');
    await drawn.press('I posted it');
    expect(drawn.api.callsOf('placement.record')).toMatchObject([
      { input: { url: 'https://news.example/item?id=1', draft_id: draft, task_id: task } },
    ]);
    await drawn.settle();
    expect(drawn.address()).toBe(`/placements/${placement}`);
  });

  it('says why the address was refused, and keeps it', async () => {
    const drawn = await open({
      'placement.record': refused('invalid', 'That address is of another place.'),
    });
    await write(drawn, 'post-address', 'https://other.example/1');
    await drawn.press('I posted it');
    expect(page.getByText('That address is of another place.')).toBeTruthy();
    expect((page.getByTestId('post-address') as HTMLInputElement).value).toBe('https://other.example/1');
  });

  it('skips it with a reason, and goes back to the queue', async () => {
    const drawn = await open({ 'task.skip': ok(changed) });
    await drawn.press('Skip this one');
    const dialog = page.getByRole('dialog');
    expect(within(dialog).getByTestId('skip-now').getAttribute('aria-disabled')).toBe('true');
    await write(drawn, 'skip-reason', 'We launch later');
    await drawn.user.click(within(dialog).getByTestId('skip-now'));
    await drawn.settle();
    expect(drawn.api.callsOf('task.skip')).toMatchObject([
      { input: { task_id: task, reason: 'We launch later' } },
    ]);
    expect(drawn.address()).toBe('/today');
  });

  it('shows why it cannot be skipped', async () => {
    const drawn = await open({ 'task.skip': refused('state', 'It is done already.') });
    await drawn.press('Skip this one');
    await write(drawn, 'skip-reason', 'We launch later');
    await drawn.user.click(page.getByTestId('skip-now'));
    await drawn.settle();
    expect(page.getAllByText('It is done already.').length).toBeGreaterThan(0);
  });

  it('opens a thread about the brief', async () => {
    const drawn = await open({
      'chat.thread_open': ok({
        thread_id: thread,
        title: 'Show HN',
        agent: { id: null, type: 'supervisor', name: 'hopsesh supervisor' },
        product_id: hopsesh,
        anchor: null,
        joined: false,
        message_id: null,
      }),
    });
    await drawn.user.click(page.getByTestId('discuss'));
    await drawn.settle();
    expect(drawn.api.callsOf('chat.thread_open')).toMatchObject([
      { input: { anchor: { kind: 'draft', id: draft } } },
    ]);
    expect(drawn.address()).toBe(`/chats/${thread}`);
  });

  it('lets a viewer read, and says what an act needs', async () => {
    await open({}, { person: 'viewer' });
    expect(page.getByTestId('gate-1')).toBeTruthy();
    expect(page.getByTestId('posted').getAttribute('aria-disabled')).toBe('true');
    expect(page.getAllByText('Needs a member').length).toBeGreaterThan(0);
  });
});
