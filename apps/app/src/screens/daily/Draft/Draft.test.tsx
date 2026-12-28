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
import { type Check, compare, type Draft, piecesOf, type Version, without } from './parts/draft.ts';

const draft = fixedId('draft', 'post');
const mrfix = fixedId('product', 'mrfix');
const linkedin = fixedId('venue', 'linkedin');
const profile = fixedId('account', 'dana');
const link = fixedId('link', 'post');
const run = fixedId('run', 'drafter');
const approval = fixedId('approval', 'two');
const standing = fixedId('standing', 'posts');
const [one, two, three] = [1, 2, 3].map((n) => fixedId('version', String(n))) as [string, string, string];
const flag = fixedId('flag', 'half');
const dana = { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null };
const drafter = { id: null, name: 'Drafter', via: null };
const now = '2027-01-12T09:00:00.000Z';
const claim = 'cuts review time in half';
const oldText = 'I make MrFix: it reviews a plan set before submission.';
const newText = `I make MrFix. It reviews a plan set before submission, and it ${claim}.`;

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
const problem = {
  id: flag,
  flag: 'claim_not_on_sheet',
  words: claim,
  rule: null,
  reason: 'No confirmed fact says this.',
  level: 'fail',
  can_override: false,
  accepted: null,
} satisfies Check['problems'][number];

const versionOf = (id: string, version: number, more: Partial<Version> = {}): Version => ({
  id,
  version,
  is_current: false,
  author_kind: 'platform_agent',
  author: drafter,
  author_agent_type: 'drafter',
  author_provider: null,
  run_id: run,
  cost_micros: 110_000,
  language: null,
  knowledge_item_id: null,
  body: oldText,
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
const mine = versionOf(three, 3, {
  author_kind: 'person',
  author: dana,
  run_id: null,
  body: newText,
  note: 'One line of my own',
  check_state: 'flagged',
  checks: checksOf({
    fact_sheet: { state: 'fail', problems: [problem] },
    reviewer: { state: 'pending', ran_at: null },
  }),
});
const fine = { ...mine, check_state: 'passed', body: oldText, checks: checksOf() } as const;
const request: Draft['requests'][number] = {
  id: approval,
  draft_version_id: two,
  state: 'pending',
  waits_because: 'no_standing',
  waits_check: null,
  second_reader: null,
  second_reader_reason: null,
  standing_approval_id: null,
  leaves_at: null,
  decided: null,
  created_at: now,
};

const draftOf = (more: Partial<Draft> = {}): Draft => ({
  id: draft,
  product_id: mrfix,
  campaign_id: null,
  task_id: null,
  venue_id: linkedin,
  venue: { id: linkedin, name: 'LinkedIn', network: 'linkedin', community: null },
  account_id: profile,
  mailbox_id: null,
  route: 'api',
  kind: 'text',
  text_kind: 'post',
  title: 'The door tag',
  language: null,
  state: 'flagged',
  stale_reason: null,
  version: 3,
  version_id: three,
  check_state: 'flagged',
  author: dana,
  waiting_approval_id: approval,
  created_at: now,
  updated_at: now,
  answers_url: null,
  mail_thread_id: null,
  lead_id: null,
  lead_person_id: null,
  link_id: link,
  review_rounds: 1,
  sent_back_note: null,
  // While a request waits, the current version is the one that it asks for.
  current_version: 2,
  versions: [
    mine,
    versionOf(two, 2, { is_current: true, note: 'Opens with what goes wrong on site' }),
    versionOf(one, 1, { body: 'MrFix reviews plan sets.' }),
  ],
  requests: [request],
  sent_at: null,
  discarded: null,
  ...more,
});
/** The newest version passed, and nothing waits. */
const ready = draftOf({
  state: 'ready',
  check_state: 'passed',
  versions: [fine, versionOf(two, 2)],
  requests: [],
  waiting_approval_id: null,
});

type Approval = DataOf<'main', 'approval.list'>['items'][number];
const approvalOf = (more: Partial<Approval> = {}): Approval => ({
  id: approval,
  kind: 'item',
  state: 'pending',
  operation: 'approval.request',
  title: 'The door tag',
  product_id: mrfix,
  product: { id: mrfix, name: 'MrFix' },
  campaign_id: null,
  campaign: null,
  task_id: null,
  draft_id: draft,
  draft_version_id: two,
  draft_version: 2,
  newer_version: { id: three, version: 3 },
  record: null,
  standing_kind: 'post_api',
  text_kind: 'post',
  language: null,
  route: 'api',
  venue_id: linkedin,
  place: null,
  text_tier: 'draft_ok',
  account_id: profile,
  account: null,
  mailbox_id: null,
  mailbox: null,
  author_kind: 'platform_agent',
  author: drafter,
  payload_hash: 'b7d0aaaabbbbccccdddd3e55',
  fingerprint: 'sha256:b7d0aaaabbbbccccdddd3e55',
  text: null,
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
  ...more,
});
const approvals = (items: readonly Approval[]) =>
  ok({
    items,
    next_cursor: null,
    summary: null,
    approver: { rule: 'any_member', members: [dana, { id: null, name: 'Lin Osei', via: null }] },
  });

type Venue = DataOf<'main', 'venue.get'>;
const venue: Venue = {
  id: linkedin,
  name: 'LinkedIn',
  network: 'linkedin',
  community: null,
  url: 'https://www.linkedin.com',
  is_network: true,
  listen_route: 'none',
  post_route: 'api',
  reply_route: 'by_hand',
  text_tier: 'draft_ok',
  rulebook: { listen_route: 'none', post_route: 'api', reply_route: 'by_hand', text_tier: 'draft_ok' },
  self_promotion: 'case_by_case',
  rules: [{ text: 'No engagement bait.', source_url: 'https://www.linkedin.com/legal' }],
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
  tier_reason: 'Posting through the official permission is allowed.',
  rules_source: 'own_page',
  works_there: 'A post under a person’s own name.',
  gets_removed: 'Bait.',
  disclosure_maker: null,
  disclosure_ai: null,
  fields: { body: { characters_most: 3000 } },
  browser_rule: {
    hosts: [],
    search_fields: [],
    may_write: false,
    reads_per_hour_most: null,
    code_sender: null,
  },
  tags: [],
  title_form: null,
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
  autopost: null,
  reports: [],
};
const account: DataOf<'main', 'account.get'> = {
  id: profile,
  venue_id: linkedin,
  place: { id: linkedin, name: 'LinkedIn', network: 'linkedin', community: null },
  handle: 'dana-reyes',
  label: 'Dana on LinkedIn',
  note: '',
  owner: dana,
  owner_id: dana.id,
  is_brand_account: false,
  connection_id: null,
  created_on: null,
  age_days: null,
  karma: null,
  standing: 'good',
  standing_reason: null,
  standing_at: null,
  activity_read_at: null,
  promotional_share: 0.2,
  promotional_limit: { percent: 40, is_under: false, days: 90, is_over: false },
  pacing: {
    day: { used: 0, most: 1, left: 1 },
    week: { used: 1, most: 2, left: 1 },
    gap_minutes: 60,
    last_post_at: null,
    is_halved: false,
    young_until: null,
    next_free_at: null,
    held_by: [],
  },
  stopped: null,
  paused: null,
  over_pace_at: null,
  unchanged_suggestion_at: null,
  route: { post: 'api', reply: 'by_hand' },
  posts_as_you: [],
  runs_on: 'cloud_only',
  code_source: 'none',
  has_mailbox: false,
  has_code_sender: false,
  sign_ins: [],
  first_used_at: null,
  added: { by: dana, at: now },
  removed: null,
  code_source_set: null,
  codes_28_days: { from_authenticator: 0, from_mailbox: 0, handoffs: [] },
  sessions: [],
  placements: [],
  history: [],
};
const minted: DataOf<'main', 'link.get'> = {
  id: link,
  product: { id: mrfix, name: 'MrFix' },
  campaign: null,
  task: null,
  placement: null,
  form: 'tagged',
  tag: 'pl_7f3a',
  destination: 'https://mrfix.example/guides',
  parameters: { utm_source: 'linkedin', utm_content: 'pl_7f3a' },
  url: 'https://mrfix.example/guides?utm_source=linkedin&utm_content=pl_7f3a',
  short_host: null,
  store: null,
  channel: 'linkedin',
  minted: { by: null, at: now },
  retired: null,
};
type Standing = DataOf<'main', 'standing.list'>['items'][number];
const standingOf = (more: Partial<Standing> = {}): Standing => ({
  id: standing,
  state: 'active',
  kind: 'post_api',
  product_id: mrfix,
  product: { id: mrfix, name: 'MrFix' },
  venue_id: linkedin,
  place: null,
  text_tier: 'draft_ok',
  account_id: profile,
  account: null,
  mailbox_id: null,
  mailbox: null,
  route: 'api',
  campaign_id: null,
  campaign: null,
  text_kind: null,
  scope: { text_kinds: ['post'] },
  sentence: 'Posts of MrFix on LinkedIn, two a week',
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
const standings = (items: readonly Standing[]) =>
  ok({
    items,
    next_cursor: null,
    counts: { proposed: 0, active: items.length, paused: 0, ended: 0, declined: 0 },
    choices: null,
    approver: { rule: 'any_member', members: [] },
  });

const work: DataOf<'main', 'run.get'> = {
  id: run,
  agent_type: 'drafter',
  agent_name: 'Drafter',
  agent_id: null,
  product: { id: mrfix, name: 'MrFix' },
  what: 'The door tag',
  is_private: false,
  state: 'done',
  state_reason: null,
  queued_for: null,
  paused_by: null,
  trigger: 'schedule',
  started: { from: 'supervisor', by: null },
  parent_run_id: null,
  source: null,
  subagents: [],
  wait: null,
  breakpoint_stop: null,
  now: null,
  steps_used: 3,
  max_steps: 20,
  cost_micros: 60_000,
  cost_with_subagents_micros: 100_000,
  budget_micros: 500_000,
  partial: false,
  created_at: now,
  started_at: now,
  finished_at: now,
  active_ms: 240_000,
  content: 'kept',
  request: null,
  result: null,
  recorded: [],
  steps: [],
  steps_by_state: { running: 0, done: 3, failed: 0, waiting: 0 },
  usage: { model_calls: 1, input_tokens: 1, cached_tokens: 0, output_tokens: 1, by_provider: [] },
  deadline_at: null,
  waited_ms: 0,
  stopped_by: null,
  instruction_versions: [],
  knowledge_items: [],
  serves: [],
  parent: null,
  copies: [],
  approvals: [],
  audit_rows: 0,
  trace_id: 'trace',
};

const answers: Answers<'main'> = {
  'product.list': ok({
    items: [
      {
        id: mrfix,
        key: 'mrfix',
        name: 'MrFix',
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
  'approval.list': approvals([approvalOf()]),
  'venue.get': ok(venue),
  'account.get': ok(account),
  'link.get': ok(minted),
  'standing.list': standings([standingOf()]),
  'run.get': ok(work),
};
const open = (more: Answers<'main'> = {}, options: object = {}) =>
  renderScreen('Draft', { params: { draft }, answers: { ...answers, ...more }, ...options });
const textOf = () => page.getByTestId('text').textContent;

conformsToList('Draft', { params: { draft }, answers });

describe('the text of a draft', () => {
  it('compares two versions word by word', () => {
    expect(compare('one two three', 'one 2 three four')).toEqual([
      { change: 'same', text: 'one ' },
      { change: 'removed', text: 'two ' },
      { change: 'added', text: '2 ' },
      { change: 'same', text: 'three ' },
      { change: 'added', text: 'four' },
    ]);
    // A mark that moves with the words before it does not make those words new.
    expect(compare('or returns.\n\nThen', 'or returns, in half.\n\nThen')).toEqual([
      { change: 'same', text: 'or returns' },
      { change: 'added', text: ', in half' },
      { change: 'same', text: '.\n\nThen' },
    ]);
    expect(compare('', 'new')).toEqual([{ change: 'added', text: 'new' }]);
    expect(compare('same', 'same')).toEqual([{ change: 'same', text: 'same' }]);
  });

  it('takes a phrase out with the comma and the "and" before it', () => {
    expect(without(newText, claim)).toBe('I make MrFix. It reviews a plan set before submission, and it.');
    expect(without('It is fast, and cheap.', 'cheap')).toBe('It is fast.');
    expect(without('Best tool ever. We make it.', 'Best tool ever.')).toBe('We make it.');
    expect(without('First.\nBest ever. Second.', 'Best ever.')).toBe('First.\n Second.');
    expect(without('Nothing here', 'gone')).toBe('Nothing here');
  });

  it('marks a phrase once where two checks stopped on it', () => {
    const [check] = checksOf();
    const found = [problem, { ...problem, id: 'other', words: 'time in half' }].map((each) => ({
      check: check as Check,
      problem: each,
    }));
    expect(piecesOf(newText, found).filter((piece) => piece.found !== null)).toEqual([
      { text: claim, found: flag },
    ]);
  });
});

describe('the page', () => {
  it('says what stops it, and shows the text with the phrase marked', async () => {
    await open();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'One thing in the text has to be settled first.',
    );
    expect(textOf()).toBe(newText);
    expect(page.getByTestId(`flag-${flag}`).textContent).toBe(claim);
    // Beside the text with the ways on, and in the list of the checks.
    expect(page.getAllByText('No confirmed fact says this.')).toHaveLength(2);
    expect(
      page.getByText('This flag cannot be accepted. The text has to change, or the fact sheet.'),
    ).toBeTruthy();
    const ask = page.getByTestId('request-approval');
    expect(ask.getAttribute('aria-disabled') ?? ask.getAttribute('disabled')).not.toBeNull();
    expect(page.getByText('Stopped by check 2, Fact sheet')).toBeTruthy();
  });

  it('says which version waits, under which fingerprint', async () => {
    await open();
    const line = page.getByTestId('state-waiting');
    expect(line.textContent).toContain('Version 2 is waiting in Approvals');
    expect(line.textContent).toContain('b7d0…3e55');
    expect(line.textContent).toContain('Version 3 needs its own request');
    expect(within(line).getByRole('link').getAttribute('href')).toBe(`/approvals/${approval}`);
  });

  it('shows the checks, the place, the account, the link and what the agents cost', async () => {
    await open();
    expect(page.getByTestId('check-2').textContent).toContain('Failed');
    expect(page.getByTestId('check-1').textContent).toContain('Passed');
    expect(page.getByText('6 of 8 passed')).toBeTruthy();
    expect(page.getByText('Dana on LinkedIn · dana-reyes')).toBeTruthy();
    expect(page.getByText('1 of 2 used')).toBeTruthy();
    expect(page.getByText('20% now, at most 40%')).toBeTruthy();
    expect(page.getByTestId('link').textContent).toContain('utm_source=linkedin');
    expect(page.getAllByText('The run cost $0.10')).toHaveLength(2);
    expect(page.getByTestId('preview').textContent).toContain(`${newText.length} of 3,000 characters`);
    expect(page.getByRole('link', { name: 'Rulebook entry' }).getAttribute('href')).toBe(
      `/rulebook/${linkedin}`,
    );
  });

  it('opens an older version by its address, and only reads it', async () => {
    const drawn = await open({}, { params: { draft, version: '1' } });
    expect(textOf()).toBe('MrFix reviews plan sets.');
    expect(page.queryByTestId('edit')).toBeNull();
    await drawn.press('Open the newest');
    expect(drawn.address()).toBe(`/drafts/${draft}`);
    expect(textOf()).toBe(newText);
  });

  it('keeps the compared pair in the address, and restores the older one', async () => {
    const drawn = await open({ 'draft.save': ok(draftOf()) });
    expect(page.getByText('8 words added, 1 removed.')).toBeTruthy();
    await drawn.press('v1 to v2');
    expect(drawn.address()).toContain('compare=1-2');
    await drawn.press('Restore v1');
    expect(drawn.api.callsOf('draft.save')).toMatchObject([
      { input: { draft_id: draft, body: 'MrFix reviews plan sets.' } },
    ]);
    expect(page.getByText('Saved as a new version. The checks run on it.')).toBeTruthy();
  });

  it('opens the brief where the place wants no drafted text', async () => {
    const drawn = await open({ 'draft.get': ok(draftOf({ kind: 'brief' })) });
    expect(drawn.address()).toBe(`/briefs/${draft}`);
  });

  it('compares each field of a store page, and each file', async () => {
    const file = { path: 'README.md', before: 'old', after: 'new', url: null };
    const stored = ok(
      draftOf({
        versions: [
          versionOf(fixedId('version', 'store-1'), 1, {
            body: null,
            fields: { subtitle: 'Notes by pen', price: 'free' },
            change_set: [file],
          }),
          versionOf(fixedId('version', 'store-2'), 2, {
            body: null,
            fields: { subtitle: 'Drawings by pen', price: 'free' },
            change_set: [{ ...file, after: 'newer' }],
          }),
        ],
        waiting_approval_id: null,
        requests: [],
      }),
    );
    const drawn = await open({ 'draft.get': stored, 'draft.save': stored });
    const compared = page.getByTestId('compare').textContent ?? '';
    expect(compared).toContain('subtitle');
    expect(compared).toContain('Drawings');
    expect(compared).toContain('README.md');
    expect(compared).toContain('2 words added, 2 removed.');
    await drawn.user.click(page.getByTestId('restore-1'));
    await drawn.settle();
    expect(drawn.api.callsOf('draft.save')[0]?.input).toMatchObject({
      fields: { subtitle: 'Notes by pen', price: 'free' },
      change_set: [file],
    });
    // The files stay as they are. The words beside them can be changed.
    expect(page.getByTestId('edit')).toBeTruthy();
  });

  it('counts the fields of a store page, which has no text of its own', async () => {
    await open({
      'draft.get': ok(
        draftOf({
          versions: [versionOf(two, 1, { body: null, fields: { subtitle: 'Notes by pen' } })],
          waiting_approval_id: null,
          requests: [],
        }),
      ),
    });
    expect(page.getByText('12 characters')).toBeTruthy();
    expect(page.getByText('3 words')).toBeTruthy();
  });

  it('reads again when a check is done', async () => {
    const drawn = await open({ 'draft.get': [ok(draftOf()), ok(ready)] });
    await drawn.event('draft.check_done');
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'The text passed its checks. It needs a yes to go out.',
    );
  });
});

describe('each state of a draft', () => {
  const titled = async (given: Draft, more: Answers<'main'> = {}) => {
    await open({ 'draft.get': ok(given), ...more });
    return page.getByRole('heading', { level: 1 }).textContent;
  };

  it('an agent is writing: it is read and not changed', async () => {
    expect(await titled(draftOf({ state: 'drafting', waiting_approval_id: null }))).toBe(
      'An agent is writing this text.',
    );
    expect(page.getByTestId('state-drafting')).toBeTruthy();
    expect(page.queryByTestId('edit')).toBeNull();
    expect(page.queryByText('Remove the phrase')).toBeNull();
  });

  it('no version yet', async () => {
    await titled(
      draftOf({
        state: 'drafting',
        versions: [],
        requests: [],
        waiting_approval_id: null,
        current_version: null,
      }),
    );
    expect(page.getByText('No version is saved yet.')).toBeTruthy();
  });

  it('the checks run', async () => {
    const checking = { ...fine, check_state: 'checking' } as const;
    expect(
      await titled(draftOf({ state: 'drafting', versions: [checking], waiting_approval_id: null })),
    ).toBe('The eight checks are running on version 3.');
  });

  it('sent back, with the note', async () => {
    await titled(draftOf({ state: 'sent_back', sent_back_note: 'Say who you are first.' }));
    expect(page.getByTestId('state-sent-back').textContent).toContain('Say who you are first.');
    expect(page.getByText('Opens when a new version is saved')).toBeTruthy();
  });

  it('stale, with what changed', async () => {
    await titled(draftOf({ state: 'stale', stale_reason: 'The fact about review time was retired.' }));
    expect(page.getByTestId('state-stale').textContent).toContain('The fact about review time was retired.');
  });

  it('sent, under a standing approval, with its placement', async () => {
    const used = { ...request, state: 'used', standing_approval_id: standing } as const;
    const placement = {
      id: fixedId('placement', 'post'),
      state: 'live',
      url: 'https://www.linkedin.com/feed/1',
      posted_at: now,
      seen_live_at: now,
      last_checked_at: now,
      removed: null,
    };
    await titled(
      draftOf({ state: 'sent', versions: [fine], requests: [used], waiting_approval_id: null, sent_at: now }),
      { 'approval.list': approvals([approvalOf({ state: 'used', placement })]) },
    );
    const line = within(page.getByTestId('state-gone'));
    expect(line.getByRole('link', { name: 'See the placement' }).getAttribute('href')).toBe(
      `/placements/${placement.id}`,
    );
    expect(line.getByRole('link', { name: 'See the standing approval' }).getAttribute('href')).toBe(
      `/standing/${standing}`,
    );
    expect(page.queryByTestId('request-approval')).toBeNull();
    expect(page.queryByTestId('discard')).toBeNull();
  });

  it('approved, and when it leaves', async () => {
    const approved = { ...request, state: 'approved', leaves_at: '2027-01-13T08:30:00.000Z' } as const;
    await titled(
      draftOf({ state: 'approved', versions: [fine], requests: [approved], waiting_approval_id: null }),
      { 'approval.list': approvals([]) },
    );
    expect(page.getByText('It leaves Wed 13 Jan, 08:30.')).toBeTruthy();
  });

  it('discarded, and by whom', async () => {
    await titled(
      draftOf({ state: 'discarded', discarded: { by: dana, at: now }, waiting_approval_id: null }),
    );
    expect(page.getByTestId('state-discarded').textContent).toContain('Discarded by Dana Reyes');
  });

  it('written without a claim that a question would settle', async () => {
    const left = { claim: 'Works on Windows', why: 'Nobody said so', question_id: 'q1' };
    await titled(draftOf({ versions: [{ ...mine, claims_left_out: [left] }] }));
    expect(page.getByTestId('state-question').textContent).toContain('Works on Windows · Nobody said so');
  });

  it('a check that could not run says why, and when it is tried again', async () => {
    const checks = checksOf({
      near_duplicate: { state: 'not_run', why: 'No model answered.', retry_at: '2027-01-12T09:10:00.000Z' },
    });
    await titled(
      draftOf({ versions: [{ ...fine, check_state: 'not_run', checks }], waiting_approval_id: null }),
    );
    expect(page.getByTestId('check-7').textContent).toContain('No model answered. Tried again');
    expect(page.getByText('Opens when every check has run')).toBeTruthy();
  });

  it('the second reader, under the checks', async () => {
    const read = {
      ...request,
      draft_version_id: three,
      second_reader: 'disagreed',
      second_reader_reason: 'It reads like an advert.',
    } as const;
    await titled(draftOf({ requests: [read] }));
    expect(page.getByTestId('second-reader').textContent).toContain('It reads like an advert.');
  });
});

describe('whether it leaves without a yes', () => {
  const said = () => page.getByTestId('after').textContent;

  it('under the standing approval that covers it', async () => {
    await open({ 'draft.get': ok(ready) });
    expect(said()).toContain('It leaves by itself');
    expect(
      page.getByRole('link', { name: 'Posts of MrFix on LinkedIn, two a week' }).getAttribute('href'),
    ).toBe(`/standing/${standing}`);
  });

  it('not with an accepted flag, and not from a coding agent', async () => {
    const accepted = {
      ...problem,
      can_override: true,
      accepted: { by: dana, at: now, reason: 'It is ours' },
    };
    const checks = checksOf({ rulebook: { state: 'overridden', problems: [accepted] } });
    const drawn = await open({ 'draft.get': ok({ ...ready, versions: [{ ...fine, checks }] }) });
    expect(said()).toContain('an accepted flag always waits for a yes');
    expect(page.getByText(/^Accepted by Dana Reyes/)).toBeTruthy();
    drawn.api.answer({
      ...answers,
      'draft.get': ok({ ...ready, versions: [{ ...fine, author_kind: 'person_agent' }] }),
    });
    await drawn.event('draft.ready');
    expect(said()).toContain('a text from a coding agent always waits for a yes');
  });

  it('claims nothing of one whose scope names no kinds of text', async () => {
    await open({
      'draft.get': ok(ready),
      'standing.list': standings([standingOf({ kind: 'review_reply', scope: { review_kinds: ['praise'] } })]),
    });
    expect(said()).toContain('Whether it covers this text is decided when you ask');
    expect(said()).not.toContain('It leaves by itself');
  });

  it('not a post under one for replies', async () => {
    await open({
      'draft.get': ok(ready),
      'standing.list': standings([standingOf({ kind: 'reply_api' })]),
    });
    expect(page.getByTestId('after').textContent).toContain('No standing approval covers');
  });

  it('says why the version that waits did not leave, and guesses nothing', async () => {
    await open({
      'draft.get': ok(
        draftOf({
          versions: [{ ...fine, id: two, version: 2 }],
          state: 'waiting_approval',
        }),
      ),
    });
    expect(said()).toContain('does not leave by itself');
    expect(said()).toContain('No standing approval covers it.');
  });

  it('not where none covers it, or where it is paused', async () => {
    const drawn = await open({
      'standing.list': standings([standingOf({ scope: { text_kinds: ['reply'] } })]),
    });
    expect(said()).toContain('No standing approval covers this place');
    drawn.api.answer({ ...answers, 'standing.list': standings([standingOf({ state: 'paused' })]) });
    await drawn.event('standing.paused');
    expect(said()).toContain('is paused, so a yes is asked');
  });
});

describe('each act', () => {
  it('saves an edit as a new version, with its note', async () => {
    const drawn = await open({ 'draft.save': ok(ready) });
    await drawn.press('Edit the text');
    expect(page.getByText('Nothing is changed yet')).toBeTruthy();
    const editor = page.getByTestId('text');
    await drawn.user.clear(editor);
    await drawn.user.type(editor, 'Shorter.');
    await drawn.user.type(page.getByTestId('edit-note'), 'Shorter');
    expect(drawn.engine.holds.get()).toContain('dirty');
    await drawn.press('Save as a new version');
    expect(drawn.api.callsOf('draft.save')).toMatchObject([
      {
        input: { draft_id: draft, title: 'The door tag', body: 'Shorter.', note: 'Shorter' },
        confirm: false,
      },
    ]);
    expect(page.getByTestId('saved')).toBeTruthy();
    expect(page.queryByTestId('edit-note')).toBeNull();
  });

  it('keeps an edit when an agent saves another version meanwhile', async () => {
    const theirs = { ...fine, id: fixedId('version', '4'), version: 4, body: 'Theirs.' };
    const drawn = await open({
      'draft.get': [ok(draftOf()), ok(draftOf({ versions: [theirs], current_version: 4 }))],
    });
    await drawn.press('Edit the text');
    await drawn.user.type(page.getByTestId('text'), ' Mine.');
    await drawn.event('draft.version_saved');
    expect((page.getByTestId('text') as HTMLTextAreaElement).value).toBe(`${newText} Mine.`);
    expect(page.getByTestId('changed-while-editing')).toBeTruthy();
    await drawn.press('Leave it as it was');
    expect(textOf()).toBe('Theirs.');
  });

  it('removes the phrase', async () => {
    const drawn = await open({ 'draft.save': ok(ready) });
    await drawn.user.click(page.getByTestId(`remove-${flag}`));
    await drawn.settle();
    expect(drawn.api.callsOf('draft.save')).toMatchObject([
      { input: { draft_id: draft, body: without(newText, claim) } },
    ]);
  });

  it('adds the fact, and confirms it only after a yes', async () => {
    const fact = fixedId('fact', 'half');
    const stated = {
      id: fact,
      product_id: mrfix,
      statement: claim,
      state: 'proposed',
      is_public: false,
      valid_until: null,
      source: {
        source_id: null,
        url: 'https://mrfix.example/study',
        place: null,
        from_outside: false,
        changed_at: null,
      },
      replaces_fact_id: null,
      proposed: { by: dana, at: now },
      confirmed: null,
      rejected: null,
      retired: null,
    } as const;
    const drawn = await open({
      'fact.propose': ok(stated),
      'fact.confirm': [
        needsConfirm('The fact joins the sheet, and 2 drafts are checked again.'),
        ok({ fact: { ...stated, state: 'confirmed' }, drafts_checked_again: 2 }),
      ],
    });
    await drawn.press('Add the fact');
    expect(page.getByText('Name a page or a place')).toBeTruthy();
    await drawn.user.type(page.getByTestId('fact-url'), 'https://mrfix.example/study');
    await drawn.press('Propose the fact');
    expect(drawn.api.callsOf('fact.propose')).toMatchObject([
      { input: { product_id: mrfix, statement: claim, source: { url: 'https://mrfix.example/study' } } },
    ]);
    expect(page.getByTestId('confirm').textContent).toContain('2 drafts are checked again');
    expect(drawn.api.callsOf('fact.confirm')).toMatchObject([{ input: { fact_id: fact }, confirm: false }]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('fact.confirm')[1]).toMatchObject({ input: { fact_id: fact }, confirm: true });
    expect(page.getByText('The fact is on the sheet. The checks of 2 drafts run again.')).toBeTruthy();
  });

  it('accepts a flag that allows it, with a reason and a yes', async () => {
    const soft = { ...problem, can_override: true };
    const versions = [{ ...mine, checks: checksOf({ rulebook: { state: 'fail', problems: [soft] } }) }];
    const drawn = await open({
      'draft.get': ok(draftOf({ versions })),
      'draft.check_override': [needsConfirm('The text always waits for a yes then.'), ok(ready)],
    });
    await drawn.press('Accept the flag');
    await drawn.user.type(page.getByTestId('accept-reason'), 'Our own number');
    await drawn.user.click(page.getByTestId('accept-flag'));
    await drawn.settle();
    const input = { draft_version_id: three, check: 'rulebook', flag_id: flag, reason: 'Our own number' };
    expect(drawn.api.callsOf('draft.check_override')).toMatchObject([{ input, confirm: false }]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('draft.check_override')[1]).toMatchObject({ input, confirm: true });
  });

  it('runs the checks again', async () => {
    const drawn = await open({ 'draft.recheck': ok(draftOf()) });
    await drawn.press('Run again');
    expect(drawn.api.callsOf('draft.recheck')).toMatchObject([{ input: { draft_id: draft } }]);
    expect(page.getByText('The checks run again.')).toBeTruthy();
  });

  it('asks for a yes, and says that it waits', async () => {
    const drawn = await open({ 'draft.get': ok(ready), 'approval.request': waits() });
    await drawn.press('Request approval');
    expect(drawn.api.callsOf('approval.request')).toMatchObject([{ input: { draft_version_id: three } }]);
    expect(page.getByTestId('waits')).toBeTruthy();
  });

  it('asks for a yes, and it leaves by itself', async () => {
    const drawn = await open({ 'draft.get': ok(ready), 'approval.request': released(standing) });
    await drawn.press('Request approval');
    expect(page.getByTestId('released').textContent).toContain('10:00');
  });

  it('says why the server refused', async () => {
    const drawn = await open({
      'draft.get': ok(ready),
      'approval.request': refused('state', 'The Reviewer has not read this version yet.'),
    });
    await drawn.press('Request approval');
    expect(page.getByText('The Reviewer has not read this version yet.')).toBeTruthy();
  });

  it('opens a chat about the draft', async () => {
    const thread = fixedId('thread', 'new');
    const drawn = await open({
      'chat.thread_open': ok({
        thread_id: thread,
        title: 'The door tag',
        agent: { id: null, type: 'supervisor', name: 'MrFix supervisor' },
        product_id: mrfix,
        anchor: { kind: 'draft', id: draft, name: 'The door tag' },
        joined: false,
        message_id: null,
      }),
    });
    await drawn.press('Discuss this');
    expect(drawn.api.callsOf('chat.thread_open')).toMatchObject([
      { input: { anchor: { kind: 'draft', id: draft } } },
    ]);
    expect(drawn.address()).toBe(`/chats/${thread}`);
  });

  it('discards it, and goes back to the queue', async () => {
    const drawn = await open({ 'draft.discard': ok(draftOf({ state: 'discarded' })) });
    await drawn.press('Discard the draft');
    expect(drawn.api.callsOf('draft.discard')).toMatchObject([{ input: { draft_id: draft } }]);
    expect(drawn.address()).toBe('/today');
  });
});

describe('when nothing can be read', () => {
  it('while it loads', async () => {
    await open({ 'draft.get': stuck });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
    expect(page.queryByText(/characters/)).toBeNull();
  });
  it('refused: there is no such draft', async () => {
    await open({ 'draft.get': refused('not_found', 'There is no such draft.') });
    expect(page.getByText('There is no such draft.')).toBeTruthy();
  });
  it('failed, and read again', async () => {
    const drawn = await open({ 'draft.get': [broken, broken, broken, broken, ok(draftOf())] });
    expect(page.queryByTestId('text')).toBeNull();
    expect(drawn.api.callsOf('draft.get').length).toBeGreaterThan(0);
  });
  it('keeps the last reading when it cannot refresh', async () => {
    const drawn = await open();
    drawn.api.answer({ ...answers, 'draft.get': away });
    await drawn.event('draft.ready');
    await drawn.pass(60_000);
    expect(textOf()).toBe(newText);
    expect(page.getByTestId('not-refreshed')).toBeTruthy();
  });
});

describe('review fixes', () => {
  it('offers Accept the flag on an overridable warn flag', async () => {
    const warn = { ...problem, level: 'warn' as const, can_override: true };
    const versions = [{ ...mine, checks: checksOf({ rulebook: { state: 'warn', problems: [warn] } }) }];
    const drawn = await open({
      'draft.get': ok(draftOf({ state: 'ready', versions })),
      'draft.check_override': [needsConfirm('The text always waits for a yes then.'), ok(ready)],
    });
    await drawn.press('Accept the flag');
    await drawn.user.type(page.getByTestId('accept-reason'), 'Reviewed warning');
    await drawn.user.click(page.getByTestId('accept-flag'));
    await drawn.settle();
    const input = { draft_version_id: three, check: 'rulebook', flag_id: flag, reason: 'Reviewed warning' };
    expect(drawn.api.callsOf('draft.check_override')).toMatchObject([{ input, confirm: false }]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('draft.check_override')[1]).toMatchObject({ input, confirm: true });
  });

  it('shows loading and error states for approval.list and never guesses Alone for a waiting version', async () => {
    const waitingDraft = draftOf({
      versions: [{ ...fine, id: two, version: 2 }],
      state: 'waiting_approval',
    });
    await open({ 'draft.get': ok(waitingDraft), 'approval.list': stuck });
    expect(page.getByTestId('state-waiting').textContent).toContain('Loading request details');
    expect(page.getByTestId('after').textContent).not.toContain('It leaves by itself');
    expect(page.getByTestId('after').textContent).toContain('Loading request details');
  });

  it('shows approval.list failure in StateLine and WhenYouAsk instead of guessing Alone', async () => {
    const waitingDraft = draftOf({
      versions: [{ ...fine, id: two, version: 2 }],
      state: 'waiting_approval',
    });
    await open({ 'draft.get': ok(waitingDraft), 'approval.list': broken });
    expect(page.getByTestId('after').textContent).not.toContain('It leaves by itself');
    expect(page.getByTestId('after').textContent).toContain('Could not read the request details');
  });

  it('hides internal chapter citations for never_standing requests', async () => {
    const waitingDraft = draftOf({
      versions: [{ ...fine, id: two, version: 2 }],
      state: 'waiting_approval',
    });
    const req = approvalOf({
      waits: {
        because: 'never_standing',
        says: 'This kind of item is never covered by a standing approval',
        check: null,
        breakpoint: null,
        held_under: null,
      },
    });
    await open({ 'draft.get': ok(waitingDraft), 'approval.list': approvals([req]) });
    expect(page.getByTestId('state-waiting').textContent).toContain(
      'This kind always asks for a yes of its own.',
    );
    expect(page.getByTestId('state-waiting').textContent).not.toContain('28 §2.2');
    expect(page.getByTestId('after').textContent).toContain('This kind always asks for a yes of its own.');
    expect(page.getByTestId('after').textContent).not.toContain('28 §2.2');
  });

  it('omits product_id on standing.list so org-wide standing approvals are matched and loads all pages', async () => {
    const orgWide = standingOf({
      id: fixedId('standing', 'org-wide'),
      product_id: null,
      sentence: 'Org-wide LinkedIn posts',
    });
    const drawn = await open({
      'draft.get': ok(ready),
      'standing.list': (input) =>
        'cursor' in input
          ? ok({
              items: [orgWide],
              next_cursor: null,
              counts: { proposed: 0, active: 1, paused: 0, ended: 0, declined: 0 },
              choices: null,
              approver: { rule: 'any_member' as const, members: [] },
            })
          : ok({
              items: [],
              next_cursor: 'page-2',
              counts: { proposed: 0, active: 1, paused: 0, ended: 0, declined: 0 },
              choices: null,
              approver: { rule: 'any_member' as const, members: [] },
            }),
    });
    const call = drawn.api.callsOf('standing.list')[0];
    expect(call?.input).not.toHaveProperty('product_id');
    expect(page.getByTestId('after').textContent).toContain('It leaves by itself');
    expect(page.getByTestId('after').textContent).toContain('Org-wide LinkedIn posts');
  });

  it('uses version cost_micros when run.get is unavailable or pruned', async () => {
    const pruned = draftOf({
      versions: [{ ...mine, cost_micros: 230_000 }],
    });
    await open({ 'draft.get': ok(pruned), 'run.get': broken });
    expect(page.getByText('The run cost $0.23')).toBeTruthy();
  });

  it('keeps anchor="text" when editing a bodyless draft with fields', async () => {
    const bodyless = draftOf({
      versions: [
        versionOf(fixedId('version', 'fields-only'), 1, {
          body: null,
          fields: { subtitle: 'Short subtitle', notes: 'Extra notes' },
        }),
      ],
      current_version: 1,
    });
    const drawn = await open({ 'draft.get': ok(bodyless) });
    await drawn.press('Edit the text');
    const editor = page.getByTestId('text') as HTMLTextAreaElement;
    expect(editor.tagName).toBe('TEXTAREA');
    expect(editor.value).toBe('Short subtitle');
  });

  it('reports a failed check without problem rows as flagged and blocks Request approval', async () => {
    const bareFail = {
      ...mine,
      checks: checksOf({ rulebook: { state: 'fail', problems: [] } }),
    };
    await open({ 'draft.get': ok(draftOf({ state: 'flagged', versions: [bareFail] })) });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe(
      'One thing in the text has to be settled first.',
    );
    const ask = page.getByTestId('request-approval');
    expect(ask.getAttribute('aria-disabled') ?? ask.getAttribute('disabled')).not.toBeNull();
    expect(page.getByText('Stopped by check 5, Rulebook')).toBeTruthy();
  });
});
