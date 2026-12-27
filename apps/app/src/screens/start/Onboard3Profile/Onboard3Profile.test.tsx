import type { DataOf } from '@superseo/screens/define';
import { type Answers, fixedId, needsConfirm, ok, refused } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

type ProductRow = DataOf<'main', 'product.list'>['items'][number];
type Product = DataOf<'main', 'product.get'>;
type ProfileData = DataOf<'main', 'product.profile_get'>;
type Audience = DataOf<'main', 'audience.list'>['items'][number];
type Source = DataOf<'main', 'source.list'>['items'][number];
type Fact = DataOf<'main', 'fact.list'>['items'][number];
type NeverSay = DataOf<'main', 'fact.never_say_list'>['items'][number];
type Run = DataOf<'main', 'run.get'>;

const productId = fixedId('product', 'hopsesh');
const sourceId = fixedId('source', 'repo');
const runId = fixedId('run', 'learn');
const profileId = fixedId('profile', 'one');
const factId = fixedId('fact', 'mit');
const neverSayId = fixedId('never_say', 'best');
const audienceId = fixedId('audience', 'devs');
const questionId = 'q-privacy';
const at = '2027-01-12T09:00:00.000Z';

const hopseshRow: ProductRow = {
  id: productId,
  key: 'hopsesh',
  name: 'hopsesh',
  type: 'open_source',
  one_line: 'Continue a coding-agent session on another machine.',
  state: 'profile_proposed',
  state_reason: null,
  state_changed_at: at,
  onboarding: 'profile',
  paused: false,
  waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 1, decisions: 1, total: 1 },
  created_at: at,
};

const hopseshDetail: Product = {
  ...hopseshRow,
  traits: ['MIT'],
  surfaces: ['oss'],
  languages: ['en'],
  weekly_minutes: 40,
  sample_day: 'tuesday',
  pause: null,
  profile_reminder_at: null,
  profile_go_on_at: null,
  sources: 1,
  supervisor: null,
  learner_run: { id: runId, state: 'done', created_at: at, finished_at: at },
  created_by: null,
  window: { from: '2026-12-15', to: '2027-01-11' },
  readings: [],
  first_reading_on: null,
};

const question: ProfileData['open_questions'][number] = {
  id: questionId,
  question: 'Does hopsesh send anything to Codonic?',
  claim: 'Sends nothing to Codonic',
  place: 'docs/privacy.md:4',
  choices: ['It sends nothing', 'It sends something', 'Never make this claim'],
  state: 'open',
  asked_at: at,
  answer_by: '2027-01-17T09:00:00.000Z',
  answer: null,
  answered: null,
};

const profileObj: NonNullable<ProfileData['profile']> = {
  id: profileId,
  version: 1,
  state: 'proposed',
  saved: { by: null, at },
  run_id: runId,
  confirmed: null,
  one_line: 'Continue a coding-agent session on another machine.',
  one_line_from: [{ source_id: sourceId, place: 'README.md:3' }],
  description: 'Lists sessions across machines and rewrites paths.',
  description_from: [{ source_id: sourceId, place: 'README.md:5' }],
  proposed_type: 'open_source',
  type_reasons: 'MIT repository with package taps.',
  name_is_ambiguous: false,
  pricing: '',
  surfaces: ['oss', 'communities'],
  traits: ['MIT'],
  claims: [{ n: 1, claim: 'MIT licensed', source_id: sourceId, place: 'LICENSE', has_quote: false }],
  gaps: ['Desktop app screens not read.'],
  alternatives: [
    { name: 'Terminal multiplexer', how_it_differs: 'Does not move agent context', named_in: 5 },
  ],
  confidence: 0.85,
  questions: [question],
};

const profileData: ProfileData = {
  product_id: productId,
  product_state: 'profile_proposed',
  note_for_learner: 'Lead with the CLI.',
  profile: profileObj,
  one_line: 'Continue a coding-agent session on another machine.',
  versions: [
    { id: profileId, version: 1, state: 'proposed', saved: { by: null, at }, run_id: runId, confirmed: null },
  ],
  open_questions: [question],
  proposed: { facts: 1, never_say: 1, audiences: 1, fingerprint: 'sha256:abc123' },
};

const audience: Audience = {
  id: audienceId,
  product_id: productId,
  name: 'Developers on multiple machines',
  description: 'Uses coding agents on laptop and desktop.',
  traits: ['multi-machine'],
  roles: ['developer'],
  disqualifiers: [],
  signals: [],
  written_from: [],
  state: 'proposed',
  answer_by: null,
  default_action: null,
  defaulted_at: null,
  proposed: { by: null, at },
  confirmed: null,
  campaigns: [],
  leads: 0,
  updated_at: at,
};

const source: Source = {
  id: sourceId,
  product_id: productId,
  kind: 'repository',
  what: 'Repository',
  name: 'codonic/hopsesh',
  url: 'https://github.com/codonic/hopsesh',
  repository: 'codonic/hopsesh',
  store: null,
  store_item_id: null,
  storefront: null,
  file: null,
  read_route: 'github_app',
  read_state: 'read',
  read_error: null,
  last_read_at: at,
  read_count: 10,
  learned: { files: 10 },
  facts: { confirmed: 0, proposed: 1, source_changed: 0 },
  connection_id: null,
  pull_requests: { paths: [], base_branch: null },
  is_demo: false,
  added: { by: null, at },
  removed: null,
};

const fact: Fact = {
  id: factId,
  product_id: productId,
  statement: 'Free and open source under MIT.',
  state: 'proposed',
  is_public: true,
  valid_until: null,
  source: {
    source_id: sourceId,
    url: 'https://github.com/codonic/hopsesh',
    place: 'LICENSE',
    from_outside: false,
    changed_at: null,
  },
  replaces_fact_id: null,
  proposed: { by: null, at },
  confirmed: null,
  rejected: null,
  retired: null,
  standing_approvals: [],
};

const neverSay: NeverSay = {
  id: neverSayId,
  product_id: productId,
  kind: 'phrase',
  value: 'the fastest',
  reason: 'Self-ranked claim.',
  state: 'proposed',
  from_outside: false,
  proposed: { by: null, at },
  confirmed: null,
  stopped_28_days: 0,
};

const run: Run = {
  id: runId,
  agent_type: 'learner',
  agent_name: 'Learner',
  agent_id: null,
  product: { id: productId, name: 'hopsesh' },
  what: 'Read linked sources',
  is_private: false,
  state: 'done',
  state_reason: null,
  queued_for: null,
  paused_by: null,
  trigger: 'event',
  started: { from: 'page', by: null },
  parent_run_id: null,
  source: null,
  subagents: [],
  wait: null,
  breakpoint_stop: null,
  now: null,
  steps_used: 12,
  max_steps: 20,
  cost_micros: 380_000,
  cost_with_subagents_micros: 380_000,
  budget_micros: 1_000_000,
  partial: false,
  created_at: at,
  started_at: at,
  finished_at: at,
  active_ms: 362_000,
  content: 'kept',
  request: null,
  result: null,
  recorded: [],
  steps: [],
  steps_by_state: { running: 0, done: 12, failed: 0, waiting: 0 },
  usage: { model_calls: 6, input_tokens: 1000, cached_tokens: 0, output_tokens: 500, by_provider: [] },
  deadline_at: null,
  waited_ms: 0,
  stopped_by: null,
  instruction_versions: [],
  knowledge_items: [],
  serves: [],
  parent: null,
  copies: [],
  approvals: [],
  audit_rows: 1,
  trace_id: 'trace-1',
};

const answers = (more: Answers<'main'> = {}): Answers<'main'> => ({
  'product.list': ok({ items: [hopseshRow], next_cursor: null }),
  'product.get': ok(hopseshDetail),
  'product.profile_get': ok(profileData),
  'audience.list': ok({ items: [audience], next_cursor: null }),
  'source.list': ok({ items: [source], next_cursor: null }),
  'fact.list': ok({ items: [fact], next_cursor: null, stopped_28_days: 0 }),
  'fact.never_say_list': ok({
    items: [neverSay],
    next_cursor: null,
    stopped_28_days: 0,
    names: { own_names: [], other_products: [] },
    trademarks: [],
  }),
  'run.get': ok(run),
  'product.question_answer': ok({
    product_id: productId,
    question: { ...question, state: 'answered', answer: 'It sends nothing' },
    fact: null,
    still_open: 0,
  }),
  'product.profile_save': ok({
    product_id: productId,
    product_state: 'profile_proposed',
    profile: { ...profileObj, version: 2 },
    proposed: { facts: 0, audiences: 0 },
    task_id: null,
  }),
  'product.update': ok(hopseshDetail),
  'fact.never_say_add': ok({ entry: neverSay, drafts_checked_again: 0 }),
  'fact.never_say_propose': ok(neverSay),
  'fact.reject': ok({ ...fact, state: 'rejected', rejected: { by: null, at, reason: 'Not confirmed' } }),
  'product.learn': ok({
    product_id: productId,
    run_id: runId,
    source_ids: [sourceId],
    state: 'learning',
    was_running: false,
  }),
  'product.profile_confirm': (input, { confirm }) =>
    confirm
      ? ok({
          product: { ...hopseshDetail, state: 'planning', onboarding: 'plan' },
          profile: {
            id: profileId,
            version: input.version,
            state: 'confirmed',
            saved: { by: null, at },
            run_id: runId,
            confirmed: { by: null, at },
          },
          confirmed: { facts: 1, never_say: 1, audiences: 1 },
          rejected: { facts: 0, never_say: 0 },
          open_questions: 1,
        })
      : needsConfirm('Confirm 1 fact, 1 never-say entry, and 1 audience?'),
  ...more,
});

conformsToList('Onboard3Profile', {
  params: { product: 'hopsesh' },
  answers: answers(),
});

describe('Onboard3Profile', () => {
  it('renders profile, open question, never-say, type, and facts', async () => {
    await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers(),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('One thing needs your word');
    expect(page.getByTestId(`question-${questionId}`).textContent).toContain(
      'Does hopsesh send anything to Codonic?',
    );
    expect(page.getByTestId(`fact-row-${factId}`).textContent).toContain('Free and open source under MIT.');
    expect(page.getByTestId(`never-say-${neverSayId}`).textContent).toContain('the fastest');
    expect(page.getByTestId('type').textContent).toContain('Open source or developer tool');
  });

  it('requires DANGER confirmation for product.profile_confirm and passes unticked exclusions', async () => {
    const drawn = await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers(),
    });

    await drawn.user.click(page.getByRole('checkbox', { name: 'Keep Free and open source under MIT.' }));
    await drawn.settle();
    await drawn.press('Confirm the profile');
    await drawn.settle();

    const first = drawn.api.callsOf('product.profile_confirm')[0];
    expect(first?.confirm).not.toBe(true);
    expect(first?.input).toMatchObject({
      product_id: productId,
      version: 1,
      fingerprint: 'sha256:abc123',
      without_fact_ids: [factId],
      without_never_say_ids: [],
    });
    expect(within(page.getByTestId('confirm')).getByText(/Confirm 1 fact/)).not.toBeNull();
  });

  it('shows stale version warning on state refusal', async () => {
    const drawn = await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers({
        'product.profile_confirm': refused('state', 'A newer profile version arrived.'),
      }),
    });
    await drawn.press('Confirm the profile');
    await drawn.settle();
    expect(page.getByText('A newer version arrived. Refresh to review it before confirming.')).not.toBeNull();
  });

  it('disables write actions for a viewer', async () => {
    await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      person: 'viewer',
      answers: answers(),
    });
    expect(page.getByTestId('profile-confirm').getAttribute('aria-disabled')).toBe('true');
  });
});
