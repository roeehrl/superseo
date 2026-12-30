import type { DataOf } from '@superseo/screens/define';
import { type Answers, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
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
  paused_by: null,
  paused_at: null,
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

const { standing_approvals: _factStanding, ...baseFact } = fact;
const { stopped_28_days: _neverStopped, ...baseNeverSay } = neverSay;
const { window: _w, readings: _r, first_reading_on: _f, ...baseProduct } = hopseshDetail;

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
  'fact.never_say_add': ok({ entry: baseNeverSay, drafts_checked_again: 0 }),
  'fact.never_say_propose': ok(baseNeverSay),
  'fact.reject': ok({ ...baseFact, state: 'rejected', rejected: { by: null, at, reason: 'Not confirmed' } }),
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
          product: { ...baseProduct, state: 'planning', onboarding: 'plan' },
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

  it('renders note_for_learner, claim/answer_by, source attribution, translated surfaces, and needs_sign_in', async () => {
    await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers({
        'source.list': ok({
          items: [{ ...source, read_state: 'needs_sign_in', read_error: null }],
          next_cursor: null,
        }),
      }),
    });
    expect(page.getByTestId('note-for-learner').textContent).toContain('Lead with the CLI.');
    expect(page.getByTestId(`question-${questionId}`).textContent).toContain('Sends nothing to Codonic');
    expect(page.getByTestId(`question-${questionId}`).textContent).toContain('Answer by');
    expect(page.getByText(/README\.md:3/)).not.toBeNull();
    expect(page.getByTestId('type').textContent).toContain('Open source');
    expect(page.getByTestId('type').textContent).toContain('Communities');
    expect(page.getByText('Needs sign-in')).not.toBeNull();
    expect(page.getByRole('heading', { level: 2, name: 'Type' })).not.toBeNull();
    expect(page.getByRole('heading', { level: 2, name: 'Never say' })).not.toBeNull();
    expect(page.getByRole('heading', { level: 2, name: 'Others in the same space' })).not.toBeNull();
  });

  it('locks answered questions and disables confirm when profile is already confirmed', async () => {
    await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers({
        'product.profile_get': ok({
          ...profileData,
          profile: { ...profileObj, state: 'confirmed' },
          open_questions: [{ ...question, state: 'answered', answer: 'It sends nothing.' }],
        }),
      }),
    });
    expect(page.queryByTestId(`question-input-${questionId}`)).toBeNull();
    expect(page.queryByTestId(`question-submit-${questionId}`)).toBeNull();
    expect(page.getByTestId(`question-${questionId}`).textContent).toContain('It sends nothing.');
    expect(page.queryByTestId('profile-confirm')).toBeNull();
    expect(page.getByTestId('profile-continue-plan')).not.toBeNull();
  });

  it('does not double-subtract when an unticked fact is then rejected', async () => {
    const fact2: Fact = { ...fact, id: fixedId('fact', 'cli'), statement: 'Runs locally.' };
    let factList: Fact[] = [fact, fact2];
    const drawn = await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers({
        'product.profile_get': () =>
          ok({
            ...profileData,
            proposed: { ...profileData.proposed, facts: factList.length },
          }),
        'fact.list': () => ok({ items: factList, next_cursor: null, stopped_28_days: 0 }),
        'fact.reject': (input) => {
          factList = factList.filter((f) => f.id !== input.fact_id);
          return ok({ ...baseFact, state: 'rejected', rejected: { by: null, at, reason: input.reason } });
        },
      }),
    });
    expect(page.getByText(/Confirming confirms 2 facts/)).not.toBeNull();

    await drawn.user.click(page.getByRole('checkbox', { name: 'Keep Free and open source under MIT.' }));
    await drawn.settle();
    expect(page.getByText(/Confirming confirms 1 facts/)).not.toBeNull();

    await drawn.press('Reject Free and open source under MIT.');
    await drawn.settle();
    expect(page.getByText(/Confirming confirms 1 facts/)).not.toBeNull();
  });

  it('answers questions, saves profile, adds/proposes never-say, and completes confirmed profile_confirm', async () => {
    const drawn = await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers(),
    });
    await drawn.user.type(page.getByTestId(`question-input-${questionId}`), 'Nothing leaves the machine');
    await drawn.press('Answer');
    await drawn.settle();
    expect(drawn.api.callsOf('product.question_answer')[0]?.input).toEqual({
      product_id: productId,
      question_id: questionId,
      answer: 'Nothing leaves the machine',
    });

    await drawn.user.type(page.getByTestId('never-say-input'), 'number one');
    await drawn.press('Add');
    await drawn.settle();
    expect(drawn.api.callsOf('fact.never_say_add')[0]?.input).toMatchObject({
      product_id: productId,
      kind: 'phrase',
      value: 'number one',
    });

    await drawn.user.type(page.getByTestId('profile-one-line'), ' v2');
    await drawn.press('Save wording');
    await drawn.settle();
    expect(drawn.api.callsOf('product.profile_save')[0]?.input).toMatchObject({
      product_id: productId,
    });

    await drawn.press('Confirm the profile');
    await drawn.settle();
    await within(page.getByTestId('confirm')).getByTestId('confirm-yes').click();
    await drawn.settle();
    expect(drawn.api.callsOf('product.profile_confirm').some((c) => c.confirm === true)).toBe(true);
  });

  it('handles products refused state without claiming not found', async () => {
    await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers({ 'product.list': refused('role', 'Products blocked') }),
    });
    expect(page.getByText('Products blocked')).not.toBeNull();
    expect(page.queryByText('This product could not be found.')).toBeNull();
  });

  it('reconciles "What it did not read" against normalized read URLs and avoids learner run hydration flash', async () => {
    const readSite: Source = {
      ...source,
      id: fixedId('source', 'site-read'),
      kind: 'site',
      what: 'Site',
      name: 'https://www.hopsesh.dev/',
      url: 'HTTPS://www.hopsesh.dev/#top',
      repository: null,
      read_state: 'read',
      read_count: 4,
    };
    const pendingDup: Source = {
      ...readSite,
      id: fixedId('source', 'site-dup'),
      name: 'hopsesh.dev',
      url: 'https://hopsesh.dev',
      read_state: 'pending',
      read_count: 0,
      last_read_at: null,
    };
    await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers({
        'source.list': ok({ items: [source, readSite, pendingDup], next_cursor: null }),
        'product.profile_get': ok({
          ...profileData,
          profile: {
            ...profileObj,
            gaps: ['https://hopsesh.dev/ - Not read yet', 'Desktop app screens not read.'],
          },
        }),
        'run.get': stuck,
      }),
    });

    expect(page.queryByText('https://hopsesh.dev/ - Not read yet')).toBeNull();
    expect(page.queryByText('Not read yet')).toBeNull();
    expect(page.getByText('Desktop app screens not read.')).not.toBeNull();
    expect(page.queryByText('No learning run recorded yet.')).toBeNull();
    expect(page.getByRole('status', { name: 'Loading learning run…' })).not.toBeNull();
  });

  it('shows What it read, not_read items with reasons, and separates open facts', async () => {
    await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers({
        'product.profile_get': ok({
          ...profileData,
          profile: {
            ...profileObj,
            gaps: ['Whether a public release is live yet.', 'Exact contents of Package.swift skipped.'],
          },
        }),
        'run.get': ok({
          ...run,
          steps: [
            {
              seq: 5,
              attempt: 1,
              kind: 'tool_call',
              state: 'done',
              name: 'source.read',
              operation: 'source.read',
              task: null,
              provider: null,
              tier: null,
              input_tokens: 0,
              output_tokens: 0,
              cost_micros: 0,
              duration_ms: 120,
              started_at: at,
              finished_at: at,
              summary: 'https://github.com/codonic/hopsesh/blob/HEAD/README.md',
              failed_reason: null,
              waits_for: null,
              child_run_id: null,
              possible_injection: false,
              steps: [],
            },
          ],
          result: {
            not_read: [
              {
                source: 'codonic/hopsesh: Package.swift',
                why: 'Skipped after reading README.md.',
              },
            ],
          },
        }),
      }),
    });

    expect(page.getByText('What it read')).not.toBeNull();
    expect(page.getByRole('link', { name: 'codonic/hopsesh · README.md' })).not.toBeNull();
    expect(page.getByText('codonic/hopsesh: Package.swift')).not.toBeNull();
    expect(page.getByText('Skipped after reading README.md.')).not.toBeNull();
    expect(page.getByText('What the sources leave open')).not.toBeNull();
    expect(page.getByText('Whether a public release is live yet.')).not.toBeNull();
    expect(page.queryByText('Exact contents of Package.swift skipped.')).toBeNull();
  });

  it('sanitizes stray leading punctuation on choice options and adds context headers to terse facts', async () => {
    const shortFact: Fact = {
      ...fact,
      id: fixedId('fact', 'short-utm'),
      statement: 'UTM',
      source: { ...fact.source, place: '1, 5, 15' },
    };
    await renderScreen('Onboard3Profile', {
      params: { product: 'hopsesh' },
      answers: answers({
        'product.profile_get': ok({
          ...profileData,
          open_questions: [
            {
              ...question,
              choices: [',All four apps are now at 1.3.3', '; Keep it unchanged'],
            },
          ],
        }),
        'fact.list': ok({ items: [shortFact], next_cursor: null, stopped_28_days: 0 }),
      }),
    });

    expect(page.getByRole('button', { name: 'All four apps are now at 1.3.3' })).not.toBeNull();
    expect(page.getByRole('button', { name: 'Keep it unchanged' })).not.toBeNull();
    expect(page.queryByText(',All four apps are now at 1.3.3')).toBeNull();

    const factRow = page.getByTestId(`fact-row-${shortFact.id}`);
    expect(factRow.textContent).toContain('Detail from 1, 5, 15');
    expect(factRow.textContent).toContain('UTM');
    expect(factRow.textContent).toContain('codonic/hopsesh · 1, 5, 15');
  });
});
