import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';
import type { AiProvider, ModelEntry, PriceRow, PriceUsage, ProviderDetail } from './parts/ai.ts';

const anthropicId = fixedId('provider', 'anthropic');
const geminiId = fixedId('provider', 'gemini');
const priceId = fixedId('price', 'one');
const modelId = fixedId('model', 'sonnet');

const makeProvider = (
  id: string,
  provider: string,
  name: string,
  more: Partial<AiProvider> = {},
): AiProvider => ({
  id,
  provider,
  name,
  state: 'answering',
  is_enabled: true,
  switched_off: null,
  key: {
    set_at: '2026-12-01T09:00:00.000Z',
    set_by: 'Ada Berg',
    last_used_at: '2027-01-12T08:55:00.000Z',
    replace_by: '2027-03-01T09:00:00.000Z',
    is_due: false,
  },
  check: { at: '2027-01-12T08:55:00.000Z', ok: true, ms: 96 },
  budget: {
    day: { budget_micros: 4_000_000, spent_micros: 1_240_000, left_micros: 2_760_000 },
    month: { budget_micros: 120_000_000, spent_micros: 16_210_000, left_micros: 103_790_000 },
    allowance_micros: null,
    left_micros: 2_760_000,
  },
  today: {
    calls: 109,
    requests: { allowed: 50, peak: 9, peak_at: '2027-01-12T08:10:00.000Z' },
    input_tokens: { allowed: 400_000, peak: 61_000, peak_at: '2027-01-12T08:10:00.000Z' },
    output_tokens: { allowed: 80_000, peak: 12_000, peak_at: '2027-01-12T08:10:00.000Z' },
  },
  tiers: ['most_capable', 'balanced', 'fast'],
  routes: { first: 5, later: 4, alone: 0, own: 0, own_alone: 0 },
  added_at: '2026-12-01T09:00:00.000Z',
  ...more,
});

const baseKey = {
  set_at: '2026-12-01T09:00:00.000Z',
  set_by: 'Ada Berg',
  last_used_at: '2027-01-12T08:55:00.000Z',
  replace_by: '2027-03-01T09:00:00.000Z',
  is_due: false,
};

const anthropic = makeProvider(anthropicId, 'anthropic', 'Anthropic', { key: baseKey });
const gemini = makeProvider(geminiId, 'gemini', 'Google Gemini', {
  key: { ...baseKey, is_due: true, replace_by: '2027-01-05T09:00:00.000Z' },
});

const model: ModelEntry = {
  id: modelId,
  provider: 'anthropic',
  provider_name: 'Anthropic',
  model: 'claude-sonnet-4',
  tier: 'balanced',
  capabilities: {
    tools: true,
    strict_tools: true,
    structured_output: true,
    images: true,
    prompt_cache: true,
    context_tokens: 200_000,
    max_output_tokens: 8_192,
    effort_levels: ['low', 'medium', 'high'],
    embeddings: false,
    batch: true,
  },
  prices: [
    {
      token_kind: 'input',
      is_batch: false,
      from_input_tokens: 0,
      price_per_million_micros: 3_000_000,
      starts_on: '2026-12-01',
    },
  ],
  has_price: true,
  used_by: [{ task: 'drafter.write', place: 0, missing: [] }],
  added_at: '2026-12-01T09:00:00.000Z',
  changed_at: '2026-12-01T09:00:00.000Z',
};

const detail: ProviderDetail = {
  ...anthropic,
  models: [model],
  tasks: [{ task: 'drafter.write', place: 0, is_alone: false }],
  models_down: [],
};

const priceRow: PriceRow = {
  id: priceId,
  provider: 'anthropic',
  model: 'claude-sonnet-4',
  tier: 'balanced',
  token_kind: 'input',
  is_batch: false,
  from_input_tokens: 0,
  price_per_million_micros: 3_000_000,
  starts_on: '2026-12-01',
  ends_on: null,
  state: 'current',
  set_by: 'Ada Berg',
  set_at: '2026-12-01T09:00:00.000Z',
  replaced_at: null,
};

const usage: PriceUsage = {
  from: '2026-12-15T09:00:00.000Z',
  until: '2027-01-12T09:00:00.000Z',
  step: 'day',
  total: {
    calls: 242,
    cost_micros: 1_840_000,
    shadow: { calls: 0, cost_micros: 0 },
    batch: { calls: 0, cost_micros: 0 },
  },
  over_time: [{ at: '2027-01-12T00:00:00.000Z', provider: 'anthropic', calls: 109, cost_micros: 1_240_000 }],
  by_organization: [
    { org_id: fixedId('organization', 'codonic'), org_name: 'Codonic', calls: 242, cost_micros: 1_840_000 },
  ],
  by_task: [
    {
      task: 'drafter.write',
      calls: 100,
      cost_micros: 1_000_000,
      providers: [{ provider: 'anthropic', calls: 100, cost_micros: 1_000_000 }],
    },
  ],
  by_provider: [
    {
      provider: 'anthropic',
      name: 'Anthropic',
      calls: 109,
      cost_micros: 1_240_000,
      tiers: [{ tier: 'balanced', calls: 109, cost_micros: 1_240_000 }],
    },
  ],
  choices: [],
};

const answers: Answers<'admin'> = {
  'provider.list': ok({ providers: [anthropic, gemini], second_reader_can_run: true }),
  'provider.get': ok(detail),
  'model.list': ok({ models: [model] }),
  'price.list': ok({ items: [priceRow], next_cursor: null }),
  'price.usage': ok(usage),
  'audit.list': ok({ items: [], next_cursor: null, counts: { total: 0, writes: 0, dangers: 0, named: 0 } }),
};

const draw = (
  more: Answers<'admin'> = {},
  options: Omit<NonNullable<Parameters<typeof renderScreen<'AdminAI'>>[1]>, 'answers'> = {},
) => renderScreen('AdminAI', { ...options, answers: { ...answers, ...more } });

conformsToList('AdminAI', { params: { provider: anthropicId, range: '28d' }, answers });

describe('AdminAI', () => {
  it('shows providers, spend, prices, and 90-day key rotation flag', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('All 2 model providers answer.');
    expect(page.getByTestId(`provider-${anthropicId}`)).not.toBeNull();
    expect(page.getByTestId(`price-${priceId}`)).not.toBeNull();
    expect(page.getByTestId('spend')).not.toBeNull();
    expect(page.getByText('Replace now (90 days)')).not.toBeNull();
  });

  it('warns when second reader cannot run', async () => {
    await draw({ 'provider.list': ok({ providers: [anthropic], second_reader_can_run: false }) });
    expect(page.getByTestId('second-reader-warning')).not.toBeNull();
    expect(page.getByText(/standing approvals are held across all organizations/i)).not.toBeNull();
  });

  it('forgets secret key after saving and never puts it in DOM or call metadata', async () => {
    const secretValue = 'sk-test-secret-never-shown-9876';
    const drawn = await draw(
      { 'provider.key_set': ok({ ...anthropic, state: 'not_checked' }) },
      { params: { provider: anthropicId } },
    );
    await drawn.user.type(page.getByTestId('provider-key-input'), secretValue);
    const saveAnchor = drawn.anchors.all().find(({ call }) => call?.operation === 'provider.key_set');
    expect(JSON.stringify(saveAnchor?.call)).not.toContain(secretValue);
    await drawn.press('Save key and check');
    expect(drawn.api.callsOf('provider.key_set')).toMatchObject([
      { input: { provider: 'anthropic', key: secretValue } },
    ]);
    expect((page.getByTestId('provider-key-input') as HTMLInputElement).value).toBe('');
    expect(document.body.innerHTML).not.toContain(secretValue);
  });

  it('requires DANGER confirm before changing budget or disabling provider', async () => {
    const drawn = await draw(
      {
        'provider.budget_set': [needsConfirm('Change budget for Anthropic.'), ok(anthropic)],
        'provider.disable': [
          needsConfirm('Disable Anthropic.'),
          ok({ ...anthropic, is_enabled: false, state: 'off' }),
        ],
      },
      { params: { provider: anthropicId } },
    );
    await drawn.press('Save budget');
    expect(drawn.api.callsOf('provider.budget_set').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('provider.budget_set').map((c) => c.confirm)).toEqual([false, true]);

    await drawn.user.type(page.getByTestId('provider-switch-reason'), 'Outage');
    await drawn.press('Turn off');
    expect(drawn.api.callsOf('provider.disable').map((c) => c.confirm)).toEqual([false]);
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('provider.disable').map((c) => c.confirm)).toEqual([false, true]);
  });

  it('handles loading, empty, refused, broken, and role guards', async () => {
    const loading = await draw({ 'provider.list': stuck });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Providers and models');
    loading.unmount();

    const empty = await draw({ 'provider.list': ok({ providers: [], second_reader_can_run: false }) });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('No model provider is added yet.');
    empty.unmount();

    const ref = await draw({ 'provider.list': refused('scope', 'Not allowed.') });
    expect(page.getByText('Not allowed.')).not.toBeNull();
    ref.unmount();

    const fail = await draw({ 'provider.list': broken });
    expect(page.getByRole('button', { name: 'Retry' })).not.toBeNull();
    fail.unmount();

    await draw({}, { params: { provider: anthropicId }, person: 'support' });
    expect(page.getByTestId('provider-key-save').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('budget-save').getAttribute('aria-disabled')).toBe('true');
    expect(page.getByTestId('model-save').getAttribute('aria-disabled')).toBe('true');
  });

  it('renders all outside entries in fenced <Outside> and shows catalog models', async () => {
    await draw(
      {
        'provider.get': ok(
          {
            ...detail,
            models_down: ['claude-haiku-3'],
            switched_off: {
              at: '2027-01-12T08:00:00.000Z',
              by: 'Ada Berg',
              reason: 'Planned maintenance window.',
            },
            is_enabled: false,
            state: 'off',
          },
          {
            outside: [
              {
                from: 'anthropic',
                source: 'live_check',
                read_at: '2027-01-12T08:50:00.000Z',
                text: 'First outside failure message',
              },
              {
                from: 'anthropic',
                source: 'live_check',
                read_at: '2027-01-12T08:51:00.000Z',
                text: 'Second outside failure message',
              },
            ],
          },
        ),
      },
      { params: { provider: anthropicId } },
    );
    expect(page.getByTestId('models-catalog')).not.toBeNull();
    expect(page.getByTestId(`catalog-model-${modelId}`)).not.toBeNull();
    expect(page.getByTestId('provider-outside')).not.toBeNull();
    expect(page.getByText('First outside failure message')).not.toBeNull();
    expect(page.getByText('Second outside failure message')).not.toBeNull();
    expect(page.getByTestId('models-down-note')).not.toBeNull();
    expect(page.getByText(/Planned maintenance window/)).not.toBeNull();
    expect(page.getByText(/9 \/ 50/)).not.toBeNull();
  });

  it('shows loading state instead of gone while provider.list is loading', async () => {
    await draw({ 'provider.list': stuck }, { params: { provider: anthropicId } });
    expect(page.getByTestId('one-provider-loading')).not.toBeNull();
    expect(page.queryByText('No provider has that id.')).toBeNull();
  });

  it('edits existing model preserving strict_tools and effort_levels, and validates price input', async () => {
    const drawn = await draw(
      {
        'model.save': ok(model),
        'price.set': ok({
          price: priceRow,
          replaced_id: null,
          recomputes: null,
        }),
      },
      { params: { provider: anthropicId } },
    );
    await drawn.user.click(page.getByTestId(`edit-model-${modelId}`));
    await drawn.settle();
    await drawn.press('Save model');
    expect(drawn.api.callsOf('model.save')).toMatchObject([
      {
        input: {
          provider: 'anthropic',
          model: 'claude-sonnet-4',
          tier: 'balanced',
          capabilities: {
            strict_tools: true,
            effort_levels: ['low', 'medium', 'high'],
          },
        },
      },
    ]);

    await drawn.press('Add price row');
    await drawn.user.type(page.getByTestId('price-model'), 'claude-sonnet-4');
    await drawn.user.type(page.getByTestId('price-micros'), '-5');
    expect(page.getByTestId('price-submit').getAttribute('aria-disabled')).toBe('true');
    await drawn.user.clear(page.getByTestId('price-micros'));
    await drawn.user.type(page.getByTestId('price-micros'), '3000000');
    await drawn.user.click(page.getByTestId('price-batch'));
    await drawn.press('Save price');
    expect(drawn.api.callsOf('price.set')).toMatchObject([
      {
        input: {
          provider: 'anthropic',
          model: 'claude-sonnet-4',
          is_batch: true,
          price_per_million_micros: 3_000_000,
        },
      },
    ]);
  });

  it('warns when disabling alone provider, sends token limits, expands spend rows, and adds/checks provider', async () => {
    const manyTasks = Array.from({ length: 12 }, (_, i) => ({
      task: `task.${i}`,
      calls: 10,
      cost_micros: 100_000,
      providers: [{ provider: 'anthropic', calls: 10, cost_micros: 100_000 }],
    }));
    const drawn = await draw(
      {
        'provider.get': ok({ ...detail, routes: { first: 1, later: 0, alone: 2, own: 0, own_alone: 0 } }),
        'provider.budget_set': [needsConfirm('Budget'), ok(anthropic)],
        'provider.add': ok(gemini),
        'provider.check': ok(anthropic),
        'price.usage': ok({ ...usage, by_task: manyTasks }),
      },
      { params: { provider: anthropicId } },
    );
    expect(page.getByTestId('provider-switch-alone-warning')).not.toBeNull();
    await drawn.user.type(page.getByTestId('provider-switch-reason'), 'No');
    expect(page.getByTestId('provider-switch-submit').getAttribute('aria-disabled')).toBe('true');

    await drawn.user.clear(page.getByTestId('budget-itpm'));
    await drawn.user.type(page.getByTestId('budget-itpm'), '500000');
    await drawn.press('Save budget');
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('provider.budget_set')).toMatchObject([
      { confirm: false },
      { confirm: true, input: { input_tokens_per_minute: 500_000 } },
    ]);

    expect(page.queryByText(/task\.11/)).toBeNull();
    await drawn.user.click(page.getByTestId('spend-tasks-toggle'));
    expect(page.getByText(/task\.11/)).not.toBeNull();

    await drawn.user.click(page.getByTestId(`check-${anthropicId}`));
    await drawn.settle();
    expect(drawn.api.callsOf('provider.check')).toMatchObject([{ input: { provider: 'anthropic' } }]);

    await drawn.press('Add a provider');
    await drawn.press('Add provider');
    expect(drawn.api.callsOf('provider.add')).toHaveLength(1);
  });
});
