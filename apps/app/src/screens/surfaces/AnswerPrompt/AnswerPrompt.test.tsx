import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import {
  citedSourceSchema,
  promptSchema,
  promptWithShareSchema,
  sampleSchema,
  sampleShareSchema,
} from '@superseo/api-contract/ops/main/sample';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfix = fixedId('product', 'mrfix');
const promptId = fixedId('prompt', '1');
const sampleId = fixedId('sample', '1');
const setId = fixedId('prompt_set', '3');
const nextSetId = fixedId('prompt_set', '4');

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'sample.set_get': ok(
    sample('sample.set_get', {
      product_id: mrfix,
      current: {
        id: setId,
        version: 3,
        state: 'released',
        engines: ['chatgpt'],
        api_engines: [],
        runs_per_round: 2,
        prompt_runs: [],
        pacing: { conversations_per_account_per_hour: 5, hours_between_runs_of_a_prompt: 6 },
        prompt_count: 16,
        ends_on: '2027-06-01',
        created_by: null,
        created_at: '2027-01-01T09:00:00.000Z',
        release: {
          approval_id: null,
          requested_at: null,
          answer_by: null,
          default_action: 'release',
          released_at: '2027-01-01T09:00:00.000Z',
          defaulted_at: '2027-01-10T09:00:00.000Z',
          can_undo: true,
          return_note: null,
        },
        round_cost_micros: 3_100_000,
        cost_is_whole: true,
      },
      next: {
        id: nextSetId,
        version: 4,
        state: 'draft',
        engines: ['chatgpt'],
        api_engines: [],
        runs_per_round: 2,
        prompt_runs: [],
        pacing: { conversations_per_account_per_hour: 5, hours_between_runs_of_a_prompt: 6 },
        prompt_count: 17,
        ends_on: '2027-06-01',
        created_by: null,
        created_at: '2027-01-10T09:00:00.000Z',
        release: {
          approval_id: null,
          requested_at: null,
          answer_by: '2027-01-15T09:00:00.000Z',
          default_action: 'release',
          released_at: null,
          defaulted_at: null,
          can_undo: false,
          return_note: null,
        },
        round_cost_micros: 3_300_000,
        cost_is_whole: true,
        changes: {
          added: [{ id: promptId, text: 'Best CAD checker?' }],
          retired: [],
          engines_added: [],
          engines_removed: [],
          reading_changed: false,
          cost_change_micros: 200_000,
        },
      },
      versions: [],
      counts: { needs: 10, by_kind: [], by_origin: [] },
    }),
  ),
  'sample.prompt_list': ok(
    sample('sample.prompt_list', {
      items: [
        record(promptWithShareSchema, {
          id: promptId,
          product_id: mrfix,
          text: 'Best drawing checker for small studios?',
          kind: 'best_of',
          state: 'active',
          in_released: true,
          in_next: true,
        }),
      ],
      next_cursor: null,
    }),
  ),
  'sample.prompt_get': ok(
    sample('sample.prompt_get', {
      prompt: record(promptSchema, {
        id: promptId,
        product_id: mrfix,
        text: 'Best drawing checker for small studios?',
      }),
      engines: [
        {
          engine: 'chatgpt',
          name: 'ChatGPT',
          interface: 'consumer',
          pooled: true,
          searched: 2,
          new_model_since: null,
          answers: 2,
          named: 1,
          named_first: 0,
          failed: 0,
          not_read: 0,
          names_not_read: 0,
          value: 0.5,
          low: 0.2,
          high: 0.8,
          thin: false,
          runs: [
            {
              sample_id: sampleId,
              round_id: fixedId('round', '1'),
              run_no: 1,
              asked_at: '2027-01-12T08:00:00.000Z',
              state: 'ok',
              failed_reason: null,
              searched: 'yes',
              named: true,
              named_first: false,
              names: [],
              is_extra: false,
            },
          ],
        },
      ],
      rerun_cost_micros: 60_000,
    }),
  ),
  'sample.get': ok(
    sample('sample.get', {
      sample: record(sampleSchema, { id: sampleId, product_id: mrfix, engine_name: 'ChatGPT' }),
      text: 'whole',
    }),
    {
      outside: [
        {
          from: 'ChatGPT',
          source: `sample:${sampleId}`,
          read_at: '2027-01-12T08:00:00.000Z',
          text: 'MrFix handles plan checking well for small teams.',
        },
      ],
    },
  ),
  'sample.source_list': ok(
    sample('sample.source_list', {
      items: [record(citedSourceSchema, { id: fixedId('cited_source', '1'), host: 'aec.example' })],
      next_cursor: null,
    }),
  ),
  'sample.share': ok(
    sample('sample.share', { items: [record(sampleShareSchema, { product_id: mrfix, count: 1, base: 2 })] }),
  ),
};

describe('AnswerPrompt', () => {
  conformsToList('AnswerPrompt', {
    params: { product: 'mrfix', prompt: promptId },
    answers,
  });

  it('shows draft version status and undo for defaulted release (settled row 10)', async () => {
    const drawn = await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix', prompt: promptId },
      answers: {
        ...answers,
        'decision.undo': ok(sample('decision.undo', { record_kind: 'prompt_set', record_id: setId })),
      },
    });
    expect(await page.findByTestId('draft-version')).toBeTruthy();
    expect(page.getByText(/Decided without you/i)).toBeTruthy();
    fireEvent.click(page.getByTestId('undo-set-release'));
    await waitFor(() => {
      expect(drawn.api.callsOf('decision.undo')).toHaveLength(1);
    });
  });

  it('asks confirmation before sample.run for one prompt', async () => {
    const drawn = await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix', prompt: promptId },
      answers: {
        ...answers,
        'sample.run': needsConfirm('Run this prompt again', 60_000),
      },
    });
    fireEvent.click(await page.findByTestId('rerun-prompt'));
    await waitFor(() => {
      expect(page.getByTestId('confirm-yes')).toBeTruthy();
    });
    expect(drawn.api.callsOf('sample.run')[0]?.confirm).not.toBeTruthy();
  });

  it('handles loading state', async () => {
    await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.prompt_list': stuck },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles empty state', async () => {
    await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.prompt_list': ok(sample('sample.prompt_list', { items: [], next_cursor: null })),
      },
    });
    expect(await page.findByText('No prompts in the set yet.')).toBeTruthy();
  });

  it('handles refused state', async () => {
    await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.prompt_list': refused('invalid', 'Could not load prompts.') },
    });
    expect(await page.findByText('Could not load prompts.')).toBeTruthy();
  });

  it('handles broken state', async () => {
    await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.prompt_list': broken },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles offline state', async () => {
    await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.prompt_list': away },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });
});
