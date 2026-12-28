import { lessonSchema } from '@superseo/api-contract/ops/main/lesson';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { runRowSchema } from '@superseo/api-contract/ops/main/run';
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

const mrfixId = fixedId('product', 'mrfix');
const lessonId = fixedId('lesson', 'weekdays');
const outsideLessonId = fixedId('lesson', 'mastodon');
const insightId = fixedId('insight', 'answers_up');

const mrfixRow = record(productRowSchema, {
  id: mrfixId,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
});

const appliedDefaultLesson = record(lessonSchema, {
  id: lessonId,
  statement: 'Plan the weekly note for a weekday morning, not a weekend.',
  scope: 'product',
  product: { id: mrfixId, name: 'MrFix' },
  state: 'applied',
  rests_on_outside_text: false,
  defaulted_at: '2027-01-10T20:15:00.000Z',
  evidence: [
    {
      kind: 'insight',
      id: insightId,
      text: '7 answers on weekday mornings vs 1 on weekends.',
      confidence: 'likely',
      is_from_outside: false,
      at: '2027-01-09T09:00:00.000Z',
    },
  ],
  change: {
    layer: 'product',
    product_id: mrfixId,
    campaign_id: null,
    agent_type: null,
    do: 'add',
    item_id: null,
    text: 'Plan the weekly note for a weekday morning.',
    before: null,
  },
  proposed: { by: null, at: '2027-01-09T20:15:00.000Z' },
});

const proposedOutsideLesson = record(lessonSchema, {
  id: outsideLessonId,
  statement: 'Avoid install lines in weekly Mastodon notes.',
  scope: 'product',
  product: { id: mrfixId, name: 'MrFix' },
  state: 'proposed',
  rests_on_outside_text: true,
  default_action: 'wait',
  answer_by: null,
  proposed: { by: null, at: '2027-01-10T09:00:00.000Z' },
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'lesson.list': ok(
    sample('lesson.list', {
      items: [appliedDefaultLesson, proposedOutsideLesson],
      counts: {
        proposed: 1,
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
  'lesson.get': ok(
    sample('lesson.get', {
      ...appliedDefaultLesson,
      insights: [],
      runs: { count: 0, items: [] },
      since: {
        readings: [],
        insights: [],
        drafts: { written: 2, rewritten: 0, sent_back: 0 },
      },
      task_id: null,
    }),
  ),
  'lesson.shared_get': ok(
    sample('lesson.shared_get', {
      lesson_id: lessonId,
      status: 'would_leave',
      why: 'Waits for one more confirming reading.',
      is_sharing_on: true,
      record: {
        claim: 'Weekday notes receive more replies.',
        surface: 'communities',
        product_type: 'business_platform',
        place: 'mastodon',
        mechanism: 'reply_count',
        direction: 'helped',
        evidence_class: 'likely',
        size: '10_to_99',
        held_for: 'one',
        relates_to: null,
      },
      is_exact: false,
      reference: null,
      left_at: null,
      platform_decision: null,
      platform_reason: null,
    }),
  ),
};

describe('Lessons', () => {
  conformsToList('Lessons', {
    params: { lesson: lessonId },
    answers,
  });

  it('shows ledger counts, Decided without you on defaulted lessons, sharing status, and outside-text wait notice (findings #2, #16)', async () => {
    await renderScreen('Lessons', { params: { lesson: lessonId }, answers });
    expect(await page.findByRole('heading', { level: 1, name: /2 lessons in the ledger/i })).toBeTruthy();
    expect(page.getAllByText(/never changes a rulebook override/i).length).toBeGreaterThan(0);
    expect(page.getAllByText(/Decided without you on/i).length).toBeGreaterThanOrEqual(2);
    expect(page.getByText(/Never applied by default: rests on text from outside/i)).toBeTruthy();
    expect(page.getByText('Cross-customer sharing is on.')).toBeTruthy();
    expect(page.getByText('Waits for one more confirming reading.')).toBeTruthy();
  });

  it('calls decision.undo on a lesson applied after wait (18a §14 row 39)', async () => {
    const drawn = await renderScreen('Lessons', {
      params: { lesson: lessonId },
      answers: {
        ...answers,
        'decision.undo': ok(
          sample('decision.undo', {
            record_kind: 'org_lesson',
            record_id: lessonId,
            record_state: 'proposed',
          }),
        ),
      },
    });
    fireEvent.click(await page.findByTestId('undo'));
    await waitFor(() => {
      expect(drawn.api.callsOf('decision.undo')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('decision.undo')[0]?.input).toEqual({
      record_kind: 'org_lesson',
      record_id: lessonId,
    });
  });

  it('requires confirm before sending lesson.rollback (DANGER) and sends confirm: true on yes', async () => {
    let rollbackCalls = 0;
    const drawn = await renderScreen('Lessons', {
      params: { lesson: lessonId },
      answers: {
        ...answers,
        'lesson.rollback': () => {
          rollbackCalls += 1;
          if (rollbackCalls === 1) return needsConfirm('Remove lesson rule from instructions', 0);
          return ok(
            sample('lesson.rollback', {
              ...appliedDefaultLesson,
              state: 'rolled_back',
              made_version: null,
            }),
          );
        },
      },
    });
    fireEvent.click(await page.findByTestId('rollback'));
    fireEvent.change(await page.findByTestId('field-rollback-reason'), {
      target: { value: 'No difference in next reading' },
    });
    fireEvent.click(page.getByTestId('rollback-submit'));
    const confirmYes = await page.findByTestId('confirm-yes');
    expect(drawn.api.callsOf('lesson.rollback')[0]?.confirm).not.toBeTruthy();
    fireEvent.click(confirmYes);
    await waitFor(() => {
      expect(drawn.api.callsOf('lesson.rollback')).toHaveLength(2);
    });
    expect(drawn.api.callsOf('lesson.rollback')[1]?.confirm).toBe(true);
  });

  it('accepts and rejects a proposed lesson', async () => {
    const drawn = await renderScreen('Lessons', {
      params: { lesson: outsideLessonId },
      answers: {
        ...answers,
        'lesson.get': ok(
          sample('lesson.get', {
            ...proposedOutsideLesson,
            insights: [],
            runs: { count: 0, items: [] },
            since: {
              readings: [],
              insights: [],
              drafts: { written: 0, rewritten: 0, sent_back: 0 },
            },
            task_id: null,
          }),
        ),
        'lesson.accept': ok({ ...proposedOutsideLesson, state: 'applied' }),
        'lesson.reject': ok({
          ...proposedOutsideLesson,
          state: 'rejected',
          rejected: { by: null, at: '2027-01-12T09:00:00.000Z', reason: 'Too narrow' },
        }),
      },
    });
    fireEvent.click(await page.findByTestId('accept'));
    await waitFor(() => {
      expect(drawn.api.callsOf('lesson.accept')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('lesson.accept')[0]?.input).toEqual({ id: outsideLessonId });

    fireEvent.click(page.getByTestId('reject'));
    fireEvent.change(await page.findByTestId('field-reject-reason'), {
      target: { value: 'Too narrow' },
    });
    fireEvent.click(page.getByTestId('reject-submit'));
    await waitFor(() => {
      expect(drawn.api.callsOf('lesson.reject')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('lesson.reject')[0]?.input).toEqual({
      id: outsideLessonId,
      reason: 'Too narrow',
    });
  });

  it('handles loading state', async () => {
    await renderScreen('Lessons', {
      params: {},
      answers: { ...answers, 'lesson.list': stuck },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles empty state', async () => {
    await renderScreen('Lessons', {
      params: {},
      answers: {
        ...answers,
        'lesson.list': ok(
          sample('lesson.list', {
            items: [],
            counts: {
              proposed: 0,
              applied: 0,
              waiting_review: 0,
              rejected: 0,
              rolled_back: 0,
              expired: 0,
            },
            platform: { items: [] },
            next_cursor: null,
          }),
        ),
      },
    });
    expect(await page.findByText(/No lessons have been proposed or applied yet/i)).toBeTruthy();
  });

  it('handles refused state', async () => {
    await renderScreen('Lessons', {
      params: {},
      answers: {
        ...answers,
        'lesson.list': refused('not_found', 'Lessons unavailable.'),
      },
    });
    expect(await page.findByText('Lessons unavailable.')).toBeTruthy();
  });

  it('handles broken state', async () => {
    await renderScreen('Lessons', {
      params: {},
      answers: { ...answers, 'lesson.list': broken },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('handles offline state', async () => {
    await renderScreen('Lessons', {
      params: {},
      answers: { ...answers, 'lesson.list': away },
    });
    expect(await page.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('refetches on lesson.applied event', async () => {
    const drawn = await renderScreen('Lessons', { params: {}, answers });
    await page.findByRole('heading', { level: 1 });
    const before = drawn.api.callsOf('lesson.list').length;
    await drawn.event('lesson.applied', { kind: 'org_lessons', id: lessonId });
    await waitFor(() => {
      expect(drawn.api.callsOf('lesson.list').length).toBeGreaterThan(before);
    });
  });

  it('deep-links Review in Instructions with numeric layer, product key, and version (finding #3)', async () => {
    await renderScreen('Lessons', {
      params: { lesson: lessonId },
      answers: {
        ...answers,
        'lesson.get': ok(
          sample('lesson.get', {
            ...appliedDefaultLesson,
            instruction_version: {
              id: fixedId('inst_ver', '3'),
              instruction_id: fixedId('instruction', 'prod_layer'),
              version: 3,
              from_version: 2,
            },
            insights: [],
            runs: { count: 0, items: [] },
            since: {
              readings: [],
              insights: [],
              drafts: { written: 2, rewritten: 0, sent_back: 0 },
            },
            task_id: null,
          }),
        ),
      },
    });
    const link = await page.findByRole('link', { name: 'Review in Instructions' });
    const href = link.getAttribute('href') ?? '';
    expect(href).toContain('layer=5');
    expect(href).toContain('product=mrfix');
    expect(href).toContain('version=3');
    expect(href).not.toContain(fixedId('instruction', 'prod_layer'));
  });

  it('renders outside text from lesson.get, localized run labels, and prediction failures (findings #6, #14, #24)', async () => {
    const reviewId = fixedId('store_review', 'r1');
    await renderScreen('Lessons', {
      params: { lesson: lessonId },
      answers: {
        ...answers,
        'lesson.get': ok(
          sample('lesson.get', {
            ...appliedDefaultLesson,
            prediction: {
              text: 'More weekday replies',
              reading: null,
              held: false,
              checked_at: '2027-01-12T00:00:00.000Z',
              failures: 2,
              is_up_for_rollback: true,
            },
            evidence: [
              {
                kind: 'store_review',
                id: reviewId,
                text: 'A review with 2 stars',
                confidence: 'fact',
                is_from_outside: true,
                at: '2027-01-08T00:00:00.000Z',
              },
            ],
            insights: [],
            runs: {
              count: 1,
              items: [
                record(runRowSchema, {
                  id: fixedId('run', '1'),
                  agent_type: 'analyst',
                  state: 'done',
                  created_at: '2027-01-11T09:00:00.000Z',
                }),
              ],
            },
            since: {
              readings: [],
              insights: [],
              drafts: { written: 2, rewritten: 0, sent_back: 0 },
            },
            task_id: null,
          }),
          {
            outside: [
              {
                from: 'a review in app store',
                source: `store review ${reviewId}`,
                read_at: '2027-01-08T09:00:00.000Z',
                text: 'Onboarding felt slow on mobile.',
              },
            ],
          },
        ),
        'lesson.shared_get': ok(
          sample('lesson.shared_get', {
            lesson_id: lessonId,
            status: 'left',
            why: 'Held twice and shared.',
            is_sharing_on: false,
            record: {
              claim: 'Weekday notes receive more replies.',
              surface: 'communities',
              product_type: 'business_platform',
              place: 'mastodon',
              mechanism: 'reply_count',
              direction: 'helped',
              evidence_class: 'likely',
              size: '10_to_99',
              held_for: 'two',
              relates_to: null,
            },
            is_exact: true,
            reference: fixedId('shared_ref', '1'),
            left_at: '2027-01-12T00:00:00.000Z',
            platform_decision: 'applied',
            platform_reason: 'Matches other orgs.',
          }),
        ),
      },
    });
    expect(await page.findByText('Onboarding felt slow on mobile.')).toBeTruthy();
    expect(page.getByText('Analyst')).toBeTruthy();
    expect(page.getAllByText('Done').length).toBeGreaterThan(0);
    expect(page.getByText(/2 failures/i)).toBeTruthy();
    expect(page.getByText('Cross-customer sharing is off.')).toBeTruthy();
    expect(page.getByText('Applied — Matches other orgs.')).toBeTruthy();
  });

  it('ProposeLessonModal holds dialog, uses Close/Cancel labels, supports 3 evidence refs, and clears dirty on cancel (findings #4, #5, #17, #24)', async () => {
    const f1 = fixedId('check', 'fact1');
    const f2 = fixedId('check', 'fact2');
    const f3 = fixedId('check', 'fact3');
    const drawn = await renderScreen('Lessons', {
      params: {},
      answers: {
        ...answers,
        'lesson.propose': ok(appliedDefaultLesson),
      },
    });
    fireEvent.click(await page.findByTestId('propose-lesson'));
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    expect(page.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(page.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    fireEvent.change(page.getByTestId('field-lesson-statement'), {
      target: { value: 'Temporary draft statement' },
    });
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    fireEvent.click(page.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(drawn.engine.holds.has('dialog')).toBe(false);
      expect(drawn.engine.holds.has('dirty')).toBe(false);
    });

    fireEvent.click(page.getByTestId('propose-lesson'));
    expect(((await page.findByTestId('field-lesson-statement')) as HTMLTextAreaElement).value).toBe('');
    fireEvent.change(page.getByTestId('field-lesson-statement'), {
      target: { value: 'Always verify schema before release.' },
    });
    fireEvent.change(page.getByTestId('field-lesson-change'), {
      target: { value: 'Check schema before publishing.' },
    });
    fireEvent.change(page.getByTestId('field-lesson-ev-id'), { target: { value: f1 } });
    fireEvent.click(page.getByTestId('lesson-ev-add'));
    fireEvent.change(page.getByTestId('field-lesson-ev-id-1'), { target: { value: f2 } });
    fireEvent.click(page.getByTestId('lesson-ev-add'));
    fireEvent.change(page.getByTestId('field-lesson-ev-id-2'), { target: { value: f3 } });
    fireEvent.click(page.getByTestId('propose-submit'));
    await waitFor(() => {
      expect(drawn.api.callsOf('lesson.propose')).toHaveLength(1);
    });
    expect(
      (drawn.api.callsOf('lesson.propose')[0]?.input as { evidence?: unknown[] } | undefined)?.evidence,
    ).toHaveLength(3);
  });
});
