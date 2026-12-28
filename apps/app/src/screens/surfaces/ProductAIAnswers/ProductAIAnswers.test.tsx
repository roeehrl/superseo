import { annotationSchema } from '@superseo/api-contract/ops/main/metric';
import { planItemSchema } from '@superseo/api-contract/ops/main/plan';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import {
  citedSourceSchema,
  promptWithShareSchema,
  sampleRoundSchema,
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
const sourceId = fixedId('cited_source', '1');
const namedId = fixedId('named', 'sheetwise');
const roundId = fixedId('round', '1');
const setId = fixedId('prompt_set', '3');
const nextSetId = fixedId('prompt_set', '4');
const itemId = fixedId('plan_item', 'ans1');

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
});

const sharePooled = record(sampleShareSchema, {
  product_id: mrfix,
  engine: null,
  engine_name: null,
  name: 'MrFix',
  interface: 'consumer',
  count: 22,
  base: 100,
  needs: 12,
  value: 0.22,
  low: 0.15,
  high: 0.3,
  state: 'ok',
  source: 'sampled_answers',
  last_day: '2027-01-11',
  set_versions: [3],
  window: {
    from: '2026-12-15',
    to: '2027-01-11',
    round_ids: [roundId],
    source: 'sampled_answers',
    last_day: '2027-01-11',
    level: 0.9,
  },
});

const shareChatgpt = record(sampleShareSchema, {
  ...sharePooled,
  engine: 'chatgpt',
  engine_name: 'ChatGPT',
  count: 25,
  base: 100,
  value: 0.25,
  low: 0.16,
  high: 0.36,
});

const sharePerplexity = record(sampleShareSchema, {
  ...sharePooled,
  engine: 'perplexity',
  engine_name: 'Perplexity',
  count: 20,
  base: 100,
  value: 0.2,
  low: 0.11,
  high: 0.32,
});

const baseSchedule = sample('sample.schedule_get', {
  product_id: mrfix,
  day: 'monday',
  runs_per_round: 2,
  pacing: { conversations_per_account_per_hour: 5, hours_between_runs_of_a_prompt: 6 },
  window_cost_micros: 12_400_000,
  next_round: {
    opens_at: '2027-01-18T00:00:00.000Z',
    version: 3,
    answers: 128,
    cost_micros: 3_100_000,
    cost_is_whole: true,
    will_open: true,
    why_not: null,
  },
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'sample.share': (input) => {
    const req = input as { engine?: string; by?: string };
    if (req.by === 'window') {
      return ok(
        sample('sample.share', {
          items: [
            { ...sharePooled, set_versions: [3, 4], window: { ...sharePooled.window, to: '2027-01-11' } },
            { ...sharePooled, set_versions: [3], window: { ...sharePooled.window, to: '2026-12-14' } },
          ],
        }),
      );
    }
    if (req.engine === 'chatgpt') return ok(sample('sample.share', { items: [shareChatgpt] }));
    return ok(sample('sample.share', { items: [sharePooled, shareChatgpt, sharePerplexity] }));
  },
  'sample.estimate': ok(
    sample('sample.estimate', {
      product_id: mrfix,
      prompt_set_id: setId,
      version: 3,
      cost_micros: 3_100_000,
      prompts: 16,
      answers: 128,
    }),
  ),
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
          defaulted_at: null,
          can_undo: false,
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
          added: [{ id: promptId, text: 'Best CAD checker for small studios?' }],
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
  'sample.schedule_get': ok(baseSchedule),
  'sample.round_list': ok(
    sample('sample.round_list', {
      items: [
        record(sampleRoundSchema, {
          id: roundId,
          product_id: mrfix,
          prompt_set_id: setId,
          set_version: 3,
          state: 'closed',
          planned: 64,
          read: 64,
          cost_micros: 3_050_000,
          in_headline: true,
        }),
      ],
      next_cursor: null,
    }),
  ),
  'metric.annotation_list': ok(sample('metric.annotation_list', { items: [], next_cursor: null })),
  'sample.named_list': ok(
    sample('sample.named_list', {
      items: [
        {
          id: namedId,
          product_id: mrfix,
          name: 'Sheetwise',
          aliases: [],
          is_ours: false,
          is_competitor: false,
          confirmed_at: null,
          confirmed_by: null,
          first_seen_at: '2027-01-01T00:00:00.000Z',
          count: 45,
          base: 100,
          value: 0.45,
          low: 0.36,
          high: 0.54,
          state: 'ok',
          named_first: { count: 20, base: 100, value: 0.2, low: 0.13, high: 0.28, state: 'ok' },
          previous: null,
          previous_count: null,
          previous_base: null,
          difference: null,
          difference_low: null,
          difference_high: null,
          change: null,
          not_compared_because: null,
          stances: { recommended: 20, listed: 20, in_passing: 5, advised_against: 0 },
          cited_pages: 3,
        },
      ],
      next_cursor: null,
    }),
  ),
  'sample.prompt_list': ok(
    sample('sample.prompt_list', {
      items: [
        record(promptWithShareSchema, {
          id: promptId,
          product_id: mrfix,
          text: 'Best drawing checker for small studios?',
          others_only: 14,
          share: {
            answers: 20,
            named: 2,
            named_first: 0,
            failed: 0,
            not_read: 0,
            names_not_read: 0,
            value: 0.1,
            low: 0.03,
            high: 0.24,
            thin: false,
          },
          runs: [{ sample_id: sampleId, engine: 'chatgpt', interface: 'consumer', state: 'named' }],
        }),
      ],
      next_cursor: null,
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
          text: 'Teams often compare Sheetwise and MrFix for drawing checks.',
        },
      ],
    },
  ),
  'sample.source_list': ok(
    sample('sample.source_list', {
      items: [
        record(citedSourceSchema, {
          id: sourceId,
          product_id: mrfix,
          host: 'aec-reviews.example',
          kind: 'review_directory',
          names_us: 'no',
          value: 0.3,
          count: 30,
          base: 100,
        }),
      ],
      next_cursor: null,
    }),
  ),
  'plan.get': ok(
    sample('plan.get', {
      product_id: mrfix,
      counts: {
        by_state: { proposed: 1, accepted: 0, running: 0, done: 0, disputed: 0, withdrawn: 0 },
        by_surface: [],
      },
      items: [
        record(planItemSchema, {
          id: itemId,
          product_id: mrfix,
          title: 'Submit listing to AEC Reviews',
          reason: 'Cited in 30% of answers.',
          surface: 'answers',
          state: 'proposed',
          route: 'by_hand',
          text_tier: 'draft_ok',
        }),
      ],
    }),
  ),
};

describe('ProductAIAnswers', () => {
  conformsToList('ProductAIAnswers', {
    params: { product: 'mrfix' },
    answers,
  });

  it('shows headline share, translated kinds/states, named products, typical answer, and keeps all engines when filtered', async () => {
    await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix', engine: 'chatgpt' },
      answers,
    });
    expect(await page.findByRole('heading', { level: 1, name: /25%/i })).toBeTruthy();
    expect(page.getByText('Perplexity')).toBeTruthy();
    expect(page.getByText('Review directory')).toBeTruthy();
    expect(page.getByText('Closed')).toBeTruthy();
    expect(page.getByText('Sheetwise')).toBeTruthy();
    expect(page.getByText(/Teams often compare Sheetwise and MrFix/i)).toBeTruthy();
  });

  it('shows first-reading title and empty note when no round has closed yet', async () => {
    await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.share': ok(sample('sample.share', { items: [] })),
        'sample.round_list': ok(sample('sample.round_list', { items: [], next_cursor: null })),
      },
    });
    expect(await page.findByRole('heading', { level: 1, name: /First reading on/i })).toBeTruthy();
    expect(page.getAllByText(/First reading on/i).length).toBeGreaterThanOrEqual(2);
  });

  it('shows open, skipped, and stopped round banners', async () => {
    await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.round_list': ok(
          sample('sample.round_list', {
            items: [
              record(sampleRoundSchema, {
                id: roundId,
                state: 'stopped',
                state_reason: 'Budget limit reached',
              }),
              record(sampleRoundSchema, {
                id: fixedId('round', 'open'),
                state: 'open',
                read: 12,
                planned: 64,
              }),
            ],
            next_cursor: null,
          }),
        ),
      },
    });
    expect(await page.findByText(/Last round stopped: Budget limit reached/i)).toBeTruthy();
    expect(page.getByText(/Round in progress \(12 of 64 read\)/i)).toBeTruthy();
  });

  it('asks confirmation before sending sample.run and retries with confirm: true after clicking confirm-yes', async () => {
    let calls = 0;
    const drawn = await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.run': () => {
          calls += 1;
          if (calls === 1) return needsConfirm('Run an extra round of 16 prompts', 3_100_000);
          return ok(sample('sample.run', {}));
        },
      },
    });
    fireEvent.click(await page.findByTestId('sample-now'));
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

  it('updates schedule via sample.schedule_set, marks competitor, and accepts plan item', async () => {
    const drawn = await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.schedule_set': ok({ ...baseSchedule, runs_per_round: 3 }),
        'sample.named_update': ok(sample('sample.named_update', {})),
        'plan.item_accept': ok(
          sample('plan.item_accept', { id: itemId, product_id: mrfix, state: 'accepted' }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId(`named-confirm-${namedId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.named_update')).toHaveLength(1);
    });
    fireEvent.click(page.getByTestId(`plan-accept-${itemId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('plan.item_accept')).toHaveLength(1);
    });
    fireEvent.click(page.getByTestId('edit-schedule'));
    fireEvent.click(await page.findByTestId('save-schedule'));
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.schedule_set')).toHaveLength(1);
    });
  });

  it('handles loading state without fake zero share', async () => {
    await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.share': stuck },
    });
    expect(
      await page.findByRole('heading', { level: 1, name: /How AI engines answer about MrFix/i }),
    ).toBeTruthy();
    expect(page.queryByText(/named in 0%/i)).toBeNull();
  });

  it('handles part state', async () => {
    await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'sample.named_list': ok(sample('sample.named_list', { items: [], next_cursor: null }), {
          part: { n: 1, of: 2, narrow: 'Search named products.' },
        }),
      },
    });
    expect(await page.findByTestId('part')).toBeTruthy();
  });

  it('handles empty state', async () => {
    await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.share': ok(sample('sample.share', { items: [] })) },
    });
    expect(await page.findByText('No closed sampling round yet.')).toBeTruthy();
  });

  it('handles refused state', async () => {
    await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.share': refused('budget', 'Sampling budget spent.') },
    });
    expect((await page.findAllByText('Sampling budget spent.')).length).toBeGreaterThan(0);
  });

  it('handles broken state with fault UI', async () => {
    await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.share': broken },
    });
    expect((await page.findAllByTestId('fault')).length).toBeGreaterThan(0);
  });

  it('handles could not refresh keeping last reading', async () => {
    const drawn = await renderScreen('ProductAIAnswers', { params: { product: 'mrfix' }, answers });
    expect(await page.findByRole('heading', { level: 1, name: /22%/i })).toBeTruthy();
    drawn.api.answer({ 'sample.share': broken });
    await drawn.event('round.closed', { kind: 'sample_rounds', id: roundId });
    expect((await page.findAllByTestId('not-refreshed')).length).toBeGreaterThan(0);
    expect(page.getByRole('heading', { level: 1, name: /22%/i })).toBeTruthy();
  });

  it('handles offline state showing fault UI', async () => {
    await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: { ...answers, 'sample.share': away },
    });
    expect((await page.findAllByTestId('fault')).length).toBeGreaterThan(0);
  });

  it('refetches on round.*, decision.*, and plan_item.* events', async () => {
    const drawn = await renderScreen('ProductAIAnswers', { params: { product: 'mrfix' }, answers });
    await page.findByRole('heading', { level: 1, name: /22%/i });
    const sharesBefore = drawn.api.callsOf('sample.share').length;
    const setBefore = drawn.api.callsOf('sample.set_get').length;
    const planBefore = drawn.api.callsOf('plan.get').length;
    await drawn.event('round.closed', { kind: 'sample_rounds', id: roundId });
    await drawn.event('decision.defaulted', { kind: 'prompt_sets', id: setId });
    await drawn.event('plan_item.updated', { kind: 'plan_items', id: itemId });
    await waitFor(() => {
      expect(drawn.api.callsOf('sample.share').length).toBeGreaterThan(sharesBefore);
      expect(drawn.api.callsOf('sample.set_get').length).toBeGreaterThan(setBefore);
      expect(drawn.api.callsOf('plan.get').length).toBeGreaterThan(planBefore);
    });
  });

  it('overlays engine_release annotations on the trend chart', async () => {
    await renderScreen('ProductAIAnswers', {
      params: { product: 'mrfix' },
      answers: {
        ...answers,
        'metric.annotation_list': ok(
          sample('metric.annotation_list', {
            items: [
              record(annotationSchema, {
                id: fixedId('annotation', 'rel1'),
                product_id: null,
                kind: 'engine_release',
                starts_on: '2026-12-20',
                note: 'Model update',
              }),
            ],
            next_cursor: null,
          }),
        ),
      },
    });
    expect((await page.findAllByText(/Model update/)).length).toBeGreaterThan(0);
  });
});
