import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, fixedId, needsConfirm, ok, refused } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

type ProductRow = DataOf<'main', 'product.list'>['items'][number];
type Source = DataOf<'main', 'source.list'>['items'][number];
type Fact = DataOf<'main', 'fact.list'>['items'][number];
type Run = DataOf<'main', 'run.get'>;

const productId = fixedId('product', 'hopsesh');
const sourceId = fixedId('source', 'repo');
const factId = fixedId('fact', 'mit');
const runId = fixedId('run', 'learn');
const at = '2027-01-12T09:00:00.000Z';

const hopsesh: ProductRow = {
  id: productId,
  key: 'hopsesh',
  name: 'hopsesh',
  type: 'open_source',
  one_line: null,
  state: 'learning',
  state_reason: null,
  state_changed_at: at,
  onboarding: 'learning',
  paused: false,
  paused_by: null,
  paused_at: null,
  waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 0, total: 0 },
  created_at: at,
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
  read_state: 'reading',
  read_error: null,
  last_read_at: at,
  read_count: 12,
  learned: { files: 12 },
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

const run: Run = {
  id: runId,
  agent_type: 'learner',
  agent_name: 'Learner',
  agent_id: null,
  product: { id: productId, name: 'hopsesh' },
  what: 'Read linked sources for hopsesh',
  is_private: false,
  state: 'running',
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
  now: { seq: 3, name: 'docs/how-it-works.md', provider: 'anthropic', tier: 'balanced', started_at: at },
  steps_used: 3,
  max_steps: 10,
  cost_micros: 270_000,
  cost_with_subagents_micros: 270_000,
  budget_micros: 1_000_000,
  partial: false,
  created_at: at,
  started_at: at,
  finished_at: null,
  active_ms: 252_000,
  content: 'kept',
  request: null,
  result: null,
  recorded: [],
  steps: [],
  steps_by_state: { running: 1, done: 2, failed: 0, waiting: 0 },
  usage: { model_calls: 4, input_tokens: 1000, cached_tokens: 0, output_tokens: 400, by_provider: [] },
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
  'product.list': ok({ items: [hopsesh], next_cursor: null }),
  'product.get': ok({
    ...hopsesh,
    traits: [],
    surfaces: ['oss'],
    languages: ['en'],
    weekly_minutes: 90,
    sample_day: 'tuesday',
    pause: null,
    profile_reminder_at: null,
    profile_go_on_at: null,
    sources: 1,
    supervisor: null,
    learner_run: null,
    created_by: null,
    window: { from: '2026-12-15', to: '2027-01-11' },
    readings: [],
    first_reading_on: null,
  }),
  'source.list': ok({ items: [source], next_cursor: null }),
  'fact.list': ok({ items: [fact], next_cursor: null, stopped_28_days: 0 }),
  'product.learn': ok({
    product_id: productId,
    run_id: runId,
    source_ids: [sourceId],
    state: 'learning',
    was_running: false,
  }),
  'run.get': ok(run),
  'run.stop': (input, { confirm }) =>
    confirm
      ? ok({ run_id: input.run_id, state: 'stopped', stopped_run_ids: [input.run_id] })
      : needsConfirm('Stop the learning run?'),
  ...more,
});

conformsToList('Onboard2Learning', {
  params: { product: 'hopsesh' },
  answers: answers(),
});

describe('Onboard2Learning', () => {
  it('renders sources, proposed facts, and live run after Read again', async () => {
    const drawn = await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers(),
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('hopsesh');
    expect(page.getByTestId(`source-row-${sourceId}`).textContent).toContain('codonic/hopsesh');
    expect(page.getByTestId(`fact-row-${factId}`).textContent).toContain('Free and open source under MIT.');

    await drawn.press('Read again');
    await drawn.settle();
    expect(drawn.api.callsOf('product.learn')[0]?.input).toEqual({ product_id: productId });
    expect(page.getByTestId('run-progress').textContent).toContain('docs/how-it-works.md');
  });

  it('asks for confirmation before stopping a running learning run', async () => {
    const drawn = await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers(),
    });
    await drawn.press('Read again');
    await drawn.settle();
    await drawn.press('Stop the run');
    await drawn.settle();

    expect(drawn.api.callsOf('run.stop')[0]?.confirm).not.toBe(true);
    expect(within(page.getByTestId('confirm')).getByText('Stop the learning run?')).not.toBeNull();
  });

  it('shows link to Accounts when a source needs sign-in', async () => {
    await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({
        'source.list': ok({
          items: [{ ...source, read_state: 'needs_sign_in', read_error: 'Sign in required' }],
          next_cursor: null,
        }),
      }),
    });
    expect(page.getByText('Needs sign-in')).not.toBeNull();
    expect(page.getByRole('link', { name: 'Accounts' })).not.toBeNull();
  });

  it('shows empty/refused/away states gracefully', async () => {
    await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({
        'source.list': ok({ items: [], next_cursor: null }),
        'fact.list': ok({ items: [], next_cursor: null, stopped_28_days: 0 }),
      }),
    });
    expect(page.getByText('No sources are attached to this product.')).not.toBeNull();
    expect(page.getByText('No facts proposed yet. They appear here as the Learner reads.')).not.toBeNull();

    await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({
        'source.list': refused('not_found', 'Sources missing'),
        'fact.list': away,
      }),
    });
    expect(page.getByTestId('refusal').textContent).toContain('Sources missing');
  });

  it('disables write actions for a viewer', async () => {
    await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      person: 'viewer',
      answers: answers(),
    });
    expect(page.getByTestId('read-again').getAttribute('aria-disabled')).toBe('true');
  });

  it('completes confirmed run.stop and shows stopped message', async () => {
    const drawn = await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers(),
    });
    await drawn.press('Read again');
    await drawn.settle();
    await drawn.press('Stop the run');
    await drawn.settle();
    await within(page.getByTestId('confirm')).getByTestId('confirm-yes').click();
    await drawn.settle();

    expect(drawn.api.callsOf('run.stop').some((c) => c.confirm === true)).toBe(true);
    expect(page.getByText('The run stopped. What was read is kept.')).not.toBeNull();
  });

  it('shows explicit reason when source.list fails/refuses instead of bare dash and handles products refusal', async () => {
    const drawn = await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({
        'source.list': refused('role', 'Sources withheld'),
      }),
    });
    await drawn.press('Read again');
    await drawn.settle();
    expect(page.getByTestId('run-progress').textContent).toContain('Source count withheld');

    await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({ 'product.list': refused('role', 'Products forbidden') }),
    });
    expect(page.getByText('Products forbidden')).not.toBeNull();
    expect(page.queryByText('This product could not be found.')).toBeNull();
  });

  it('fetches all pages of sources and facts via useEveryPage and uses h2 on aside cards', async () => {
    const source2: Source = { ...source, id: fixedId('source', 'site'), name: 'hopsesh.dev', read_count: 8 };
    const fact2: Fact = { ...fact, id: fixedId('fact', 'cli'), statement: 'Works with CLI.' };
    const drawn = await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({
        'source.list': (input) =>
          input.cursor === 's2'
            ? ok({ items: [source2], next_cursor: null })
            : ok({ items: [source], next_cursor: 's2' }),
        'fact.list': (input) =>
          input.cursor === 'f2'
            ? ok({ items: [fact2], next_cursor: null, stopped_28_days: 0 })
            : ok({ items: [fact], next_cursor: 'f2', stopped_28_days: 0 }),
      }),
    });
    await drawn.press('Read again');
    await drawn.settle();
    expect(page.getByTestId('run-progress').textContent).toContain('20');
    expect(page.getByRole('heading', { level: 2, name: 'Who is working' })).not.toBeNull();
    expect(page.getByRole('heading', { level: 2, name: 'The run' })).not.toBeNull();
    expect(page.getByRole('heading', { level: 2, name: 'You can leave' })).not.toBeNull();
  });

  it('renders fault note when fact.list is away', async () => {
    await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({ 'fact.list': away }),
    });
    expect(page.getByTestId('fault')).not.toBeNull();
  });

  it('loads learner_run from product.get on mount', async () => {
    await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({
        'product.get': ok({
          ...hopsesh,
          traits: [],
          surfaces: ['oss'],
          languages: ['en'],
          weekly_minutes: 90,
          sample_day: 'tuesday',
          pause: null,
          profile_reminder_at: null,
          profile_go_on_at: null,
          sources: 1,
          supervisor: null,
          learner_run: { id: runId, state: 'running', created_at: at, finished_at: null },
          created_by: null,
          window: { from: '2026-12-15', to: '2027-01-11' },
          readings: [],
          first_reading_on: null,
        }),
      }),
    });
    expect(page.getByTestId('run-progress').textContent).toContain('docs/how-it-works.md');
  });

  it('does not mark Issues or Write the profile as done while still at Open links', async () => {
    await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({
        'product.get': ok({
          ...hopsesh,
          traits: [],
          surfaces: ['oss'],
          languages: ['en'],
          weekly_minutes: 90,
          sample_day: 'tuesday',
          pause: null,
          profile_reminder_at: null,
          profile_go_on_at: null,
          sources: 1,
          supervisor: null,
          learner_run: { id: runId, state: 'running', created_at: at, finished_at: null },
          created_by: null,
          window: { from: '2026-12-15', to: '2027-01-11' },
          readings: [],
          first_reading_on: null,
        }),
        'run.get': ok({
          ...run,
          now: { seq: 2, name: 'Open links', provider: 'anthropic', tier: 'balanced', started_at: at },
          steps: [
            {
              seq: 1,
              attempt: 1,
              kind: 'tool_call',
              state: 'done',
              name: 'product.get',
              operation: 'product.get',
              task: null,
              provider: null,
              tier: null,
              input_tokens: 0,
              output_tokens: 0,
              cost_micros: 0,
              duration_ms: 10,
              started_at: at,
              finished_at: at,
              summary: null,
              failed_reason: null,
              waits_for: null,
              child_run_id: null,
              possible_injection: false,
              steps: [],
            },
            {
              seq: 2,
              attempt: 1,
              kind: 'tool_call',
              state: 'running',
              name: 'Open links',
              operation: 'source.list',
              task: null,
              provider: null,
              tier: null,
              input_tokens: 0,
              output_tokens: 0,
              cost_micros: 0,
              duration_ms: null,
              started_at: at,
              finished_at: null,
              summary: null,
              failed_reason: null,
              waits_for: null,
              child_run_id: null,
              possible_injection: false,
              steps: [],
            },
            {
              seq: 3,
              attempt: 1,
              kind: 'tool_call',
              state: 'done',
              name: 'prepare_profile_context',
              operation: 'product.profile_get',
              task: null,
              provider: null,
              tier: null,
              input_tokens: 0,
              output_tokens: 0,
              cost_micros: 0,
              duration_ms: 5,
              started_at: at,
              finished_at: at,
              summary: null,
              failed_reason: null,
              waits_for: null,
              child_run_id: null,
              possible_injection: false,
              steps: [],
            },
          ],
        }),
      }),
    });

    const stageList = page.getByRole('list', { name: 'Reading stages' });
    const stageItems = within(stageList).getAllByRole('listitem');
    expect(stageItems[0]?.getAttribute('aria-current')).toBe('step');
    expect(stageItems[4]?.textContent).toContain('Issues');
    expect(stageItems[4]?.textContent).toContain('Ahead');
    expect(stageItems[4]?.textContent).not.toContain('Done');
    expect(stageItems[5]?.textContent).toContain('Write the profile');
    expect(stageItems[5]?.textContent).toContain('Ahead');
    expect(stageItems[5]?.textContent).not.toContain('Done');
  });

  it('stays on Onboard2Learning when opened after learning already completed', async () => {
    const proposedProduct: ProductRow = { ...hopsesh, state: 'profile_proposed', onboarding: 'profile' };
    const drawn = await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({
        'product.list': ok({ items: [proposedProduct], next_cursor: null }),
        'product.get': ok({
          ...proposedProduct,
          traits: [],
          surfaces: ['oss'],
          languages: ['en'],
          weekly_minutes: 90,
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
        }),
        'run.get': ok({ ...run, state: 'done', finished_at: at, now: null }),
      }),
    });
    await drawn.settle();
    expect(drawn.address()).toContain('/setup/learn');
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('hopsesh');
    expect(page.getByRole('link', { name: 'Confirm the profile' })).not.toBeNull();
  });

  it('auto-advances to Onboard3Profile when active learning finishes', async () => {
    let productState: ProductRow['state'] = 'learning';
    let runState: Run['state'] = 'running';
    const drawn = await renderScreen('Onboard2Learning', {
      params: { product: 'hopsesh' },
      answers: answers({
        'product.list': () =>
          ok({
            items: [
              {
                ...hopsesh,
                state: productState,
                onboarding: productState === 'learning' ? 'learning' : 'profile',
              },
            ],
            next_cursor: null,
          }),
        'product.get': () =>
          ok({
            ...hopsesh,
            state: productState,
            onboarding: productState === 'learning' ? 'learning' : 'profile',
            traits: [],
            surfaces: ['oss'],
            languages: ['en'],
            weekly_minutes: 90,
            sample_day: 'tuesday',
            pause: null,
            profile_reminder_at: null,
            profile_go_on_at: null,
            sources: 1,
            supervisor: null,
            learner_run: {
              id: runId,
              state: runState,
              created_at: at,
              finished_at: runState === 'done' ? at : null,
            },
            created_by: null,
            window: { from: '2026-12-15', to: '2027-01-11' },
            readings: [],
            first_reading_on: null,
          }),
        'run.get': () =>
          ok({
            ...run,
            state: runState,
            finished_at: runState === 'done' ? at : null,
            now: runState === 'done' ? null : run.now,
          }),
      }),
    });
    await drawn.settle();
    expect(drawn.address()).toContain('/setup/learn');

    productState = 'profile_proposed';
    runState = 'done';
    await drawn.event('product.profile_proposed', { kind: 'product', id: productId });
    await drawn.settle();
    expect(drawn.address()).toContain('/setup/profile');
  });
});
