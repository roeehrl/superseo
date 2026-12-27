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
});
