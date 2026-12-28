import { insightSchema } from '@superseo/api-contract/ops/main/insight';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { revisionFullSchema } from '@superseo/api-contract/ops/main/revision';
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
const campaignId = fixedId('campaign', 'small_studios');
const revisionId = fixedId('revision', 'move_effort');
const insightId = fixedId('insight', 'answers_up');
const threadId = fixedId('chat_thread', 'rev');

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
  sentence: 'How-to questions name MrFix. Best-of questions do not.',
  confidence: 'measured',
  rung: 'Holds',
  state: 'new',
});

const baseRevision = record(revisionFullSchema, {
  id: revisionId,
  product_id: mrfixId,
  campaign: { id: campaignId, name: 'Small studios', state: 'active' },
  subject: 'Move two articles to a listing and a comparison page',
  state: 'proposed',
  origin: 'platform',
  answer_by: '2027-01-13T05:52:00.000Z',
  default_action: 'accept',
  defaulted_at: null,
  discards_campaign: false,
  reasoning: 'Move effort from strong how-to guides to weak best-of pages.',
  expected_effect: 'Best-of share rises from 4% toward 14%.',
  risk: 'The directory may take four weeks to review the listing.',
  changes: { added: 1, removed: 1, changed: 0 },
  insight_ids: [insightId],
  insights: [insightRow],
  diff: {
    added: [
      {
        what: 'Ask directory for a listing',
        from: null,
        to: 'Browser form',
        part: 'task',
        venue_id: null,
        task_id: null,
        fact_ids: [],
        route: 'browser',
        text_tier: null,
        due_date: '2027-01-14',
        minutes: 0,
      },
    ],
    removed: [
      {
        what: 'Checklist article',
        from: '26 Jan',
        to: null,
        part: 'task',
        venue_id: null,
        task_id: null,
        fact_ids: [],
        route: 'pull_request',
        text_tier: 'draft_ok',
        due_date: '2027-01-26',
        minutes: 8,
      },
    ],
    changed: [],
  },
  checks: [
    { check: 'rulebook', passed: true, missing: [], looked_at: 1 },
    {
      check: 'fact_sheet',
      passed: false,
      missing: [{ says: 'Three facts about Sheetwise are missing.', record: null }],
      looked_at: 3,
    },
  ],
  queue: {
    added: [
      {
        task_id: null,
        title: 'Ask directory for a listing',
        state: null,
        venue: null,
        route: 'browser',
        text_tier: null,
        due_date: '2027-01-14',
        due_date_now: null,
        minutes: 0,
      },
    ],
    removed: [],
    moved: [],
    made: [],
    minutes: 4,
  },
  thread_id: threadId,
  undone: null,
  replaced_by_id: null,
  not_applied_reason: null,
  rejected_reason: null,
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'revision.get': ok(baseRevision),
  'insight.get': ok(
    sample('insight.get', {
      ...insightRow,
      other_explanations: [],
      evidence_opened: [],
      reading: null,
      run_id: null,
      disputed: null,
      dismissed: null,
      superseded_at: null,
    }),
  ),
  'chat.thread_get': ok(
    sample('chat.thread_get', {
      id: threadId,
      messages: [
        {
          id: fixedId('msg', '1'),
          author: 'person',
          by: null,
          run_id: null,
          body: 'Can the checklist article stay?',
          refs: [],
          created_at: '2027-01-12T08:31:00.000Z',
        },
      ],
    }),
  ),
};

describe('Revision', () => {
  conformsToList('Revision', {
    params: { revision: revisionId },
    answers,
  });

  it('shows diff, checks, expected effect, risk, thread, and default accept notice', async () => {
    await renderScreen('Revision', { params: { revision: revisionId }, answers });
    expect(
      await page.findByRole('heading', {
        level: 1,
        name: /Move two articles to a listing and a comparison page/i,
      }),
    ).toBeTruthy();
    expect(page.getByText('Best-of share rises from 4% toward 14%.')).toBeTruthy();
    expect(page.getByText('Three facts about Sheetwise are missing.')).toBeTruthy();
    expect(page.getByText(/Can the checklist article stay/i)).toBeTruthy();
    expect(page.getAllByText(/If nobody answers/i).length).toBeGreaterThan(0);
  });

  it('accepts a normal revision and rejects with reason', async () => {
    const drawn = await renderScreen('Revision', {
      params: { revision: revisionId },
      answers: {
        ...answers,
        'revision.accept': ok({ ...baseRevision, state: 'accepted' }),
        'revision.reject': ok({ ...baseRevision, state: 'rejected', rejected_reason: 'Keep article' }),
      },
    });
    fireEvent.click(await page.findByTestId('accept'));
    await waitFor(() => {
      expect(drawn.api.callsOf('revision.accept')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('revision.accept')[0]?.input).toEqual({ revision_id: revisionId });

    fireEvent.change(page.getByTestId('field-reject-reason'), {
      target: { value: 'Keep article' },
    });
    fireEvent.click(page.getByTestId('reject'));
    await waitFor(() => {
      expect(drawn.api.callsOf('revision.reject')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('revision.reject')[0]?.input).toEqual({
      revision_id: revisionId,
      reason: 'Keep article',
    });
  });

  it('requires confirm before sending campaign.discard (DANGER) and sends confirm: true on yes', async () => {
    const discardRev = { ...baseRevision, discards_campaign: true, default_action: 'wait' as const };
    let discardCalls = 0;
    const drawn = await renderScreen('Revision', {
      params: { revision: revisionId },
      answers: {
        ...answers,
        'revision.get': ok(discardRev),
        'campaign.discard': () => {
          discardCalls += 1;
          if (discardCalls === 1) return needsConfirm('Discard Small studios campaign', 0);
          return ok(sample('campaign.discard', {}));
        },
      },
    });
    expect(await page.findByText(/Waits for you\. Never accepted by default\./i)).toBeTruthy();
    fireEvent.click(page.getByTestId('discard-campaign'));
    const confirmYes = await page.findByTestId('confirm-yes');
    expect(drawn.api.callsOf('campaign.discard')[0]?.confirm).not.toBeTruthy();
    fireEvent.click(confirmYes);
    await waitFor(() => {
      expect(drawn.api.callsOf('campaign.discard')).toHaveLength(2);
    });
    expect(drawn.api.callsOf('campaign.discard')[1]?.confirm).toBe(true);
  });

  it('shows Undo for a defaulted revision (18a §14 row 39)', async () => {
    const defaultedRev = {
      ...baseRevision,
      state: 'applied' as const,
      defaulted_at: '2027-01-13T05:52:00.000Z',
      undone: null,
    };
    const drawn = await renderScreen('Revision', {
      params: { revision: revisionId },
      answers: {
        ...answers,
        'revision.get': ok(defaultedRev),
        'decision.undo': ok(
          sample('decision.undo', {
            record_kind: 'revision',
            record_id: revisionId,
            record_state: 'proposed',
          }),
        ),
      },
    });
    expect(await page.findAllByText(/Decided without you/i)).toBeTruthy();
    expect(page.queryByText(/Waits for you\. Never accepted by default\./i)).toBeNull();
    fireEvent.click(page.getByTestId('undo'));
    await waitFor(() => {
      expect(drawn.api.callsOf('decision.undo')).toHaveLength(1);
    });
    expect(drawn.api.callsOf('decision.undo')[0]?.input).toEqual({
      record_kind: 'revision',
      record_id: revisionId,
    });
  });

  it('handles loading state', async () => {
    await renderScreen('Revision', {
      params: { revision: revisionId },
      answers: { ...answers, 'revision.get': stuck },
    });
    expect(page.queryByText(/Move two articles/i)).toBeNull();
  });

  it('handles not_found state with not-found heading (finding #10)', async () => {
    await renderScreen('Revision', {
      params: { revision: revisionId },
      answers: { ...answers, 'revision.get': refused('not_found', 'Missing') },
    });
    expect(await page.findByRole('heading', { level: 1, name: 'This revision was not found.' })).toBeTruthy();
  });

  it('handles broken state', async () => {
    await renderScreen('Revision', {
      params: { revision: revisionId },
      answers: { ...answers, 'revision.get': broken },
    });
    expect(await page.findByText(/Could not/i)).toBeTruthy();
  });

  it('handles offline state', async () => {
    await renderScreen('Revision', {
      params: { revision: revisionId },
      answers: { ...answers, 'revision.get': away },
    });
    expect(await page.findByText(/Could not/i)).toBeTruthy();
  });

  it('refetches on revision.applied event', async () => {
    const drawn = await renderScreen('Revision', { params: { revision: revisionId }, answers });
    await page.findByRole('heading', { level: 1 });
    const before = drawn.api.callsOf('revision.get').length;
    await drawn.event('revision.applied', { kind: 'revisions', id: revisionId });
    await waitFor(() => {
      expect(drawn.api.callsOf('revision.get').length).toBeGreaterThan(before);
    });
  });

  it('uses Close/Cancel labels, holds dialog, and resets dirty state in ProposeRevisionModal (findings #1, #4, #5)', async () => {
    const drawn = await renderScreen('Revision', { params: { revision: revisionId }, answers });
    fireEvent.click(await page.findByTestId('propose-alternative'));
    await page.findByTestId('propose-modal');
    expect(drawn.engine.holds.has('dialog')).toBe(true);
    expect(page.getByRole('button', { name: 'Close' })).toBeTruthy();
    expect(page.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    fireEvent.change(page.getByTestId('field-propose-reasoning'), {
      target: { value: 'Try a narrower change' },
    });
    expect(drawn.engine.holds.has('dirty')).toBe(true);
    fireEvent.click(page.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(drawn.engine.holds.has('dialog')).toBe(false);
      expect(drawn.engine.holds.has('dirty')).toBe(false);
    });
    fireEvent.click(page.getByTestId('propose-alternative'));
    expect(((await page.findByTestId('field-propose-reasoning')) as HTMLTextAreaElement).value).toBe('');
  });

  it('labels replaced_by_id link accurately, shows not_applied_reason, and deduplicates first insight (findings #9, #18)', async () => {
    const replacementId = fixedId('revision', 'replacement');
    await renderScreen('Revision', {
      params: { revision: revisionId },
      answers: {
        ...answers,
        'revision.get': ok({
          ...baseRevision,
          state: 'applied',
          replaced_by_id: replacementId,
          not_applied_reason: 'Campaign paused for budget check.',
          decided: {
            by: { id: fixedId('person', 'ravi'), name: 'Ravi', via: null },
            at: '2027-01-12T10:00:00.000Z',
          },
        }),
      },
    });
    expect(await page.findByText('Open newer revision')).toBeTruthy();
    expect(page.getByText('Campaign paused for budget check.')).toBeTruthy();
    expect(page.getAllByText('How-to questions name MrFix. Best-of questions do not.')).toHaveLength(1);
    expect(page.getByText('Ravi')).toBeTruthy();
    expect(page.getByText(/Jan 12|12 Jan/i)).toBeTruthy();
  });
});
