import { insightSchema } from '@superseo/api-contract/ops/main/insight';
import { lessonSchema } from '@superseo/api-contract/ops/main/lesson';
import { mechanismCheckSchema } from '@superseo/api-contract/ops/main/metric';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { calendarDaySchema } from '@superseo/api-contract/ops/main/queue';
import { revisionSchema } from '@superseo/api-contract/ops/main/revision';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { fireEvent, screen as page, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfixId = fixedId('product', 'mrfix');
const campaignId = fixedId('campaign', 'small_studios');
const insightId = fixedId('insight', 'answers_up');
const disputedInsightId = fixedId('insight', 'disputed');
const revisionId = fixedId('revision', 'move_effort');
const lessonId = fixedId('lesson', 'weekdays');
const checkId = fixedId('check', 'indexed');
const threadId = fixedId('chat_thread', 'insight');
const taskId = fixedId('task', 'remind');

const mrfixRow = record(productRowSchema, {
  id: mrfixId,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
});

const insightRow = record(insightSchema, {
  id: insightId,
  product_id: mrfixId,
  campaign_id: campaignId,
  surface: 'answers',
  kind: 'answer_gap',
  sentence: 'How-to questions name MrFix. Best-of questions do not.',
  slots: [
    {
      slot: 'visits',
      lineage: 'site.sessions_ai?product=mrfix',
      value: 'now',
      number: 42,
      text: '42',
      was_revised: true,
    },
  ],
  evidence: ['answers.named?product=mrfix'],
  confidence: 'measured',
  confidence_reason: 'All four engines show the same gap.',
  rung: 'Holds',
  mechanism: 'Engines cite two review pages that omit MrFix.',
  state: 'new',
  revision_id: revisionId,
  created_at: '2027-01-12T05:40:00.000Z',
  updated_at: '2027-01-12T05:40:00.000Z',
});

const disputedRow = record(insightSchema, {
  id: disputedInsightId,
  product_id: mrfixId,
  surface: 'search',
  kind: 'change',
  sentence: 'The clash page brings visits that the checklist article does not.',
  confidence: 'possible',
  confidence_reason: 'Based on impressions alone.',
  rung: 'Counted',
  state: 'disputed',
  objection: 'Clash findings are still in beta.',
  created_at: '2027-01-06T05:40:00.000Z',
  updated_at: '2027-01-06T05:40:00.000Z',
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'insight.list': ok(sample('insight.list', { items: [insightRow, disputedRow], next_cursor: null })),
  'insight.get': ok(
    sample('insight.get', {
      ...insightRow,
      other_explanations: ['Seasonal traffic dip across the category.'],
      evidence_opened: [
        {
          reference: 'answers.named?product=mrfix',
          kind: 'value',
          value: null,
          check: null,
          experiment: null,
        },
      ],
      reading: {
        id: fixedId('reading', 'mrfix2'),
        block_start: '2026-12-15',
        block_end: '2027-01-11',
        state: 'read',
        missing_metrics: [],
      },
      run_id: null,
      disputed: null,
      dismissed: null,
      superseded_at: null,
    }),
  ),
  'revision.list': ok(
    sample('revision.list', {
      items: [
        {
          ...record(revisionSchema, {
            id: revisionId,
            product_id: mrfixId,
            campaign: { id: campaignId, name: 'Small studios', state: 'active' },
            subject: 'Move two articles to a listing and a comparison page',
            state: 'proposed',
            insight_ids: [insightId],
            answer_by: '2027-01-13T05:52:00.000Z',
            default_action: 'accept',
            discards_campaign: false,
          }),
          rests_on: [],
        },
      ],
      next_cursor: null,
    }),
  ),
  'lesson.list': ok(
    sample('lesson.list', {
      items: [
        record(lessonSchema, {
          id: lessonId,
          statement: 'Plan the weekly note for a weekday morning.',
          scope: 'product',
          product: { id: mrfixId, name: 'MrFix' },
          state: 'applied',
        }),
      ],
      counts: {
        proposed: 0,
        applied: 1,
        waiting_review: 0,
        rejected: 0,
        rolled_back: 0,
        expired: 0,
      },
      platform: { items: [] },
      next_cursor: null,
    }),
  ),
  'queue.calendar': ok(
    sample('queue.calendar', {
      from: '2027-01-12',
      to: '2027-01-20',
      today: '2027-01-12',
      time_zone: 'UTC',
      days: [
        record(calendarDaySchema, {
          date: '2027-01-15',
          readings: [
            {
              id: fixedId('reading', 'next1'),
              product_id: mrfixId,
              block_start: '2026-12-18',
              block_end: '2027-01-14',
              state: 'due',
            },
          ],
        }),
      ],
    }),
  ),
  'metric.check_list': ok(
    sample('metric.check_list', {
      items: [
        record(mechanismCheckSchema, {
          id: checkId,
          product_id: mrfixId,
          check: 'search.indexed',
          description: 'QA guide is indexed by Google.',
          due_by: '2027-01-20',
          result: 'fired',
        }),
      ],
      counts: { fired: 1, did_not_fire: 0, unknown: 0 },
      next_cursor: null,
    }),
  ),
};

describe('Insights', () => {
  conformsToList('Insights', {
    params: { insight: insightId },
    answers,
  });

  it('shows three-rung confidence ladder, revised slot warning, all 5 state filters, and linked revision', async () => {
    await renderScreen('Insights', { params: { insight: insightId }, answers });
    expect(await page.findByRole('heading', { level: 1, name: /2 insights shown/i })).toBeTruthy();
    expect(page.getAllByText('Counted').length).toBeGreaterThan(0);
    expect(page.getAllByText('Direction').length).toBeGreaterThan(0);
    expect(page.getAllByText('Holds').length).toBeGreaterThan(0);
    expect(page.getAllByText('Disputed').length).toBeGreaterThan(0);
    expect(page.getAllByText('Set aside').length).toBeGreaterThan(0);
    expect(page.getByText('Acted on')).toBeTruthy();
    expect(page.getByText('Superseded')).toBeTruthy();
    expect(page.getAllByText(/revised by its source after it was saved/i).length).toBeGreaterThan(0);
    expect(page.getAllByText('Move two articles to a listing and a comparison page').length).toBeGreaterThan(
      0,
    );
    expect(page.getByText('QA guide is indexed by Google.')).toBeTruthy();
  });

  it('disputes an insight with exact objection input', async () => {
    const drawn = await renderScreen('Insights', {
      params: {},
      answers: {
        ...answers,
        'insight.dispute': ok({ ...insightRow, state: 'disputed', objection: 'Too short a window' }),
      },
    });
    fireEvent.click(await page.findByTestId(`dispute-${insightId}`));
    fireEvent.change(await page.findByTestId('field-objection'), {
      target: { value: 'Too short a window' },
    });
    fireEvent.click(page.getByTestId('dispute-submit'));
    await waitFor(() => {
      expect(drawn.api.callsOf('insight.dispute')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('insight.dispute')[0]?.input).toEqual({
      insight_id: insightId,
      objection: 'Too short a window',
    });
  });

  it('dismisses an insight and opens discussion thread', async () => {
    const drawn = await renderScreen('Insights', {
      params: {},
      answers: {
        ...answers,
        'insight.dismiss': ok({ ...insightRow, state: 'dismissed' }),
        'chat.thread_open': ok(
          sample('chat.thread_open', {
            thread_id: threadId,
            title: 'Discuss insight',
          }),
        ),
        'task.create': ok(
          sample('task.create', {
            id: taskId,
            due_date: '2027-01-20',
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId(`dismiss-${insightId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('insight.dismiss')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('insight.dismiss')[0]?.input).toEqual({ insight_id: insightId });

    fireEvent.click(page.getByTestId(`discuss-${insightId}`));
    await waitFor(() => {
      expect(drawn.api.callsOf('chat.thread_open')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('chat.thread_open')[0]?.input).toMatchObject({
      anchor: { kind: 'insight', id: insightId },
      product_id: mrfixId,
    });
  });

  it('creates a reminder task via Tell me on that day', async () => {
    const drawn = await renderScreen('Insights', {
      params: {},
      answers: {
        ...answers,
        'task.create': ok(sample('task.create', { id: taskId, due_date: '2027-01-20' })),
      },
    });
    fireEvent.click(await page.findByTestId(`remind-${insightId}`));
    fireEvent.click(await page.findByTestId('remind-submit'));
    await waitFor(() => {
      expect(drawn.api.callsOf('task.create')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('task.create')[0]?.input).toMatchObject({
      product_id: mrfixId,
      record: { kind: 'insight', id: insightId },
    });
  });

  it('handles loading state', async () => {
    await renderScreen('Insights', {
      params: {},
      answers: { ...answers, 'insight.list': stuck },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles empty state', async () => {
    await renderScreen('Insights', {
      params: {},
      answers: { ...answers, 'insight.list': ok(sample('insight.list', { items: [], next_cursor: null })) },
    });
    expect(await page.findByText(/Nothing has been concluded yet/i)).toBeTruthy();
  });

  it('handles refused state', async () => {
    await renderScreen('Insights', {
      params: {},
      answers: {
        ...answers,
        'insight.list': refused('not_found', 'Insights could not be read.'),
      },
    });
    expect(await page.findByText('Insights could not be read.')).toBeTruthy();
  });

  it('handles broken state', async () => {
    await renderScreen('Insights', {
      params: {},
      answers: { ...answers, 'insight.list': broken },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles offline state', async () => {
    await renderScreen('Insights', {
      params: {},
      answers: { ...answers, 'insight.list': away },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('refetches on insight.saved event', async () => {
    const drawn = await renderScreen('Insights', { params: {}, answers });
    await page.findByRole('heading', { level: 1, name: /2 insights shown/i });
    const before = drawn.api.callsOf('insight.list').length;
    drawn.event('insight.saved', { kind: 'insights', id: insightId });
    await waitFor(() => {
      expect(drawn.api.callsOf('insight.list').length).toBeGreaterThan(before);
    });
  });
});
