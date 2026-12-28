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
const draftOnlyPromptId = fixedId('prompt', '2');
const sampleId = fixedId('sample', '1');
const sampleId2 = fixedId('sample', '2');
const failedSampleId = fixedId('sample', '3');
const setId = fixedId('prompt_set', '3');
const nextSetId = fixedId('prompt_set', '4');
const approvalId = fixedId('approval', 'set4');

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
});

const baseNextSet = {
  id: nextSetId,
  version: 4,
  state: 'draft' as const,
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
    default_action: 'release' as const,
    released_at: null,
    defaulted_at: null,
    can_undo: false,
    return_note: null,
  },
  round_cost_micros: 3_300_000,
  cost_is_whole: true,
  changes: {
    added: [{ id: draftOnlyPromptId, text: 'Best CAD checker?' }],
    retired: [{ id: fixedId('prompt', 'old'), text: 'Old blueprint tool?' }],
    engines_added: [],
    engines_removed: [],
    reading_changed: false,
    cost_change_micros: 200_000,
  },
};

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
      next: baseNextSet,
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
          origin: 'search_query',
          state: 'active',
          in_released: true,
          in_next: true,
        }),
        record(promptWithShareSchema, {
          id: draftOnlyPromptId,
          product_id: mrfix,
          text: 'Best CAD checker?',
          kind: 'best_of',
          origin: 'person',
          state: 'pilot',
          in_released: false,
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
          failed: 1,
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
              names: [{ named_product_id: fixedId('named', 'a'), name: 'MrFix', is_ours: true }],
              is_extra: false,
            },
            {
              sample_id: sampleId2,
              round_id: fixedId('round', '2'),
              run_no: 2,
              asked_at: '2027-01-12T08:30:00.000Z',
              state: 'ok',
              failed_reason: null,
              searched: 'yes',
              named: false,
              named_first: false,
              names: [{ named_product_id: fixedId('named', 'b'), name: 'Sheetwise', is_ours: false }],
              is_extra: true,
            },
            {
              sample_id: failedSampleId,
              round_id: fixedId('round', '1'),
              run_no: 3,
              asked_at: null,
              state: 'failed',
              failed_reason: 'rate_limited',
              searched: null,
              named: null,
              named_first: null,
              names: [],
              is_extra: false,
            },
          ],
        },
      ],
      rerun_cost_micros: 60_000,
    }),
  ),
  'sample.get': (input) => {
    const id = (input as { sample_id: string }).sample_id;
    return ok(
      sample('sample.get', {
        sample: record(sampleSchema, { id, product_id: mrfix, engine_name: 'ChatGPT' }),
        text: 'whole',
        mentions: [
          {
            id: fixedId('mention', id),
            named_product_id: fixedId('named', id === sampleId ? 'a' : 'b'),
            name: id === sampleId ? 'MrFix' : 'Sheetwise',
            is_ours: id === sampleId,
            is_competitor: id !== sampleId,
            order: 1,
            stance: 'recommended',
            described: 'accurate',
          },
        ],
        sources: [
          {
            id: fixedId('citation', id),
            position: 1,
            url: 'https://aec.example/review',
            host: 'aec.example',
            source_id: fixedId('cited_source', '1'),
            kind: 'review_directory',
            names_us: 'yes',
            is_ours: false,
          },
        ],
      }),
      {
        outside: [
          {
            from: 'ChatGPT',
            source: `sample:${id}`,
            read_at: '2027-01-12T08:00:00.000Z',
            text:
              id === sampleId
                ? 'MrFix handles plan checking well for small teams.'
                : 'Sheetwise is popular for plan checking.',
          },
        ],
      },
    );
  },
  'sample.source_list': ok(
    sample('sample.source_list', {
      items: [
        record(citedSourceSchema, {
          id: fixedId('cited_source', '1'),
          host: 'aec.example',
          kind: 'review_directory',
        }),
      ],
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

  it('shows draft diff wording, translated origins/states, failed_reason, extra badge, side-by-side differences, and undo', async () => {
    const drawn = await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix', prompt: promptId },
      answers: {
        ...answers,
        'decision.undo': ok(sample('decision.undo', { record_kind: 'prompt_set', record_id: setId })),
      },
    });
    expect(await page.findByTestId('draft-version')).toBeTruthy();
    expect(page.getByText('+ Best CAD checker?')).toBeTruthy();
    expect(page.getByText('− Old blueprint tool?')).toBeTruthy();
    expect(page.getByText('Joins next version')).toBeTruthy();
    expect(page.getByText('Search query')).toBeTruthy();
    expect(page.getByText('Added by a person')).toBeTruthy();
    expect(page.getByText('Review directory')).toBeTruthy();
    expect(page.getByText('rate_limited')).toBeTruthy();
    expect(page.getByText('Extra')).toBeTruthy();
    expect(page.getByText('Different products or order named.')).toBeTruthy();
    expect(page.getAllByText(/Accurate/).length).toBeGreaterThan(0);
    expect(page.getByText(/Decided without you/i)).toBeTruthy();
    fireEvent.click(page.getByTestId('undo-set-release'));
    await waitFor(() => {
      expect(drawn.api.callsOf('decision.undo')).toHaveLength(1);
    });
  });

  it('hides Release button when waiting_release and links to ApprovalDetail', async () => {
    await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.set_get': ok(
          sample('sample.set_get', {
            product_id: mrfix,
            current: null,
            next: {
              ...baseNextSet,
              state: 'waiting_release',
              release: { ...baseNextSet.release, approval_id: approvalId },
            },
            versions: [],
            counts: { needs: 10, by_kind: [], by_origin: [] },
          }),
        ),
      },
    });
    expect(await page.findByTestId('draft-version')).toBeTruthy();
    expect(page.queryByTestId('release-set')).toBeNull();
    const link = page.getByTestId('open-approval-detail');
    expect(link.getAttribute('href')).toContain(approvalId);
  });

  it('sends sample.set_release when next set is draft', async () => {
    const { changes: _changes, ...setWithoutChanges } = baseNextSet;
    const drawn = await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.set_release': ok(
          sample('sample.set_release', {
            set: { ...setWithoutChanges, state: 'waiting_release' },
            first_round_at: '2027-01-18T00:00:00.000Z',
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId('release-set'));
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.set_release')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('sample.set_release')[0]?.input).toEqual({
      product_id: mrfix,
      prompt_set_id: nextSetId,
    });
  });

  it('adds and retires prompts via sample.prompt_add and sample.prompt_retire', async () => {
    const drawn = await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.prompt_add': ok(
          sample('sample.prompt_add', {
            prompt: record(promptSchema, { id: fixedId('prompt', 'new'), text: 'New prompt wording?' }),
            next: {
              prompt_set_id: nextSetId,
              version: 4,
              prompt_count: 18,
              round_cost_micros: 3_500_000,
              cost_is_whole: true,
              changes: baseNextSet.changes,
              withdrew_request: false,
            },
          }),
        ),
        'sample.prompt_retire': ok(
          sample('sample.prompt_retire', {
            prompt: record(promptSchema, { id: promptId, state: 'retired' }),
            next: {
              prompt_set_id: nextSetId,
              version: 4,
              prompt_count: 16,
              round_cost_micros: 3_100_000,
              cost_is_whole: true,
              changes: baseNextSet.changes,
              withdrew_request: false,
            },
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId('add-prompt'));
    fireEvent.change(await page.findByTestId('prompt-text'), { target: { value: 'New prompt wording?' } });
    fireEvent.change(page.getByTestId('prompt-need'), { target: { value: 'Finding a checker' } });
    fireEvent.click(page.getByTestId('submit-add-prompt'));
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.prompt_add')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('sample.prompt_add')[0]?.input).toEqual({
      product_id: mrfix,
      text: 'New prompt wording?',
      need: 'Finding a checker',
      kind: 'best_of',
      origin: 'person',
    });
    fireEvent.click(await page.findByTestId(`retire-prompt-${promptId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.prompt_retire')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('sample.prompt_retire')[0]?.input).toEqual({ prompt_id: promptId });
  });

  it('asks confirmation before sample.run and retries with confirm: true after clicking confirm-yes', async () => {
    let calls = 0;
    const drawn = await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix', prompt: promptId },
      answers: {
        ...answers,
        'sample.run': () => {
          calls += 1;
          if (calls === 1) return needsConfirm('Run this prompt again', 60_000);
          return ok(sample('sample.run', {}));
        },
      },
    });
    fireEvent.click(await page.findByTestId('rerun-prompt'));
    await waitFor(() => {
      expect(page.getByTestId('confirm-yes')).toBeTruthy();
    });
    expect(drawn.api.callsOf('sample.run')[0]?.confirm).not.toBeTruthy();
    fireEvent.click(page.getByTestId('confirm-yes'));
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.run')).toHaveLength(2);
    });
    expect(drawn.api.callsOf('sample.run')[1]?.confirm).toBe(true);
  });

  it('handles loading state without fake zero counts', async () => {
    await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.prompt_list': stuck },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
    expect(page.queryByText('No prompts in the set yet.')).toBeNull();
  });

  it('handles part state', async () => {
    await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.prompt_list': ok(sample('sample.prompt_list', { items: [], next_cursor: null }), {
          part: { n: 1, of: 2, narrow: 'Search prompts.' },
        }),
      },
    });
    expect(await page.findByTestId('part')).toBeTruthy();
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

  it('handles broken state with fault UI', async () => {
    await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.prompt_list': broken },
    });
    expect(await page.findByTestId('fault')).toBeTruthy();
  });

  it('handles could not refresh keeping last reading', async () => {
    const drawn = await renderScreen('AnswerPrompt', { params: { product: 'mrfix' }, answers });
    expect(await page.findByText('Best drawing checker for small studios?')).toBeTruthy();
    drawn.api.answer({ 'sample.prompt_list': broken });
    await drawn.event('round.closed', { kind: 'sample_rounds', id: fixedId('round', '1') });
    expect(await page.findByTestId('not-refreshed')).toBeTruthy();
    expect(page.getByText('Best drawing checker for small studios?')).toBeTruthy();
  });

  it('handles offline state showing fault UI', async () => {
    await renderScreen('AnswerPrompt', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.prompt_list': away },
    });
    expect(await page.findByTestId('fault')).toBeTruthy();
  });

  it('refetches on round.* and decision.* events', async () => {
    const drawn = await renderScreen('AnswerPrompt', { params: { product: 'mrfix' }, answers });
    await page.findByTestId('draft-version');
    const beforeSet = drawn.api.callsOf('sample.set_get').length;
    await drawn.event('decision.defaulted', { kind: 'prompt_sets', id: setId });
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.set_get').length).toBeGreaterThan(beforeSet);
    });
  });
});
