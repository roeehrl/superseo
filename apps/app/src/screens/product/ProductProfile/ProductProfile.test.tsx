import { agentNoteSchema } from '@superseo/api-contract/ops/main/agent';
import { audienceSchema } from '@superseo/api-contract/ops/main/audience';
import { factSchema, neverSaySchema } from '@superseo/api-contract/ops/main/fact';
import {
  productProfileSchema,
  productQuestionSchema,
  productRowSchema,
} from '@superseo/api-contract/ops/main/product';
import { sourceSchema } from '@superseo/api-contract/ops/main/source';
import { type Answers, away, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const mrfix = fixedId('product', 'mrfix');
const factConfirmed = fixedId('fact', 'reviews');
const factProposed = fixedId('fact', 'price');
const neverId = fixedId('never', 'replaces');
const audienceId = fixedId('audience', 'studios');
const sourceId = fixedId('source', 'site');
const noteId = fixedId('note', 'tone');
const standingId = fixedId('standing', 'linkedin');
const questionId = 'price_model';

const mrfixRow = record(productRowSchema, {
  id: mrfix,
  key: 'mrfix',
  name: 'MrFix',
  type: 'business_platform',
  state: 'planned',
  paused: false,
  one_line: 'Second reader for plan sets.',
});

const confirmedFact = {
  ...record(factSchema, {
    id: factConfirmed,
    product_id: mrfix,
    statement: 'Reviews a plan set in about 12 minutes.',
    state: 'confirmed',
    source: {
      source_id: sourceId,
      url: 'https://mrfix.example/docs',
      place: 'docs/overview.md',
      from_outside: false,
      changed_at: '2027-01-10T09:00:00.000Z',
    },
    confirmed: {
      by: { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null },
      at: '2027-01-08T09:00:00.000Z',
    },
  }),
  standing_approvals: [{ id: standingId, sentence: 'Weekly LinkedIn posts.', state: 'active' as const }],
};

const proposedFact = {
  ...record(factSchema, {
    id: factProposed,
    product_id: mrfix,
    statement: 'Starts at $99 per studio.',
    state: 'proposed',
    source: {
      source_id: sourceId,
      url: null,
      place: 'pricing',
      from_outside: false,
      changed_at: null,
    },
  }),
  standing_approvals: [],
};

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [mrfixRow], next_cursor: null })),
  'product.profile_get': ok(
    sample('product.profile_get', {
      product_id: mrfix,
      profile: record(productProfileSchema, {
        id: fixedId('profile', 'v2'),
        version: 2,
        state: 'confirmed',
        one_line: 'Second reader for plan sets.',
        description: 'Checks PDF plan sets for clashes before municipal submission.',
        proposed_type: 'business_platform',
        pricing: 'Per studio',
        traits: ['PDF review'],
        surfaces: ['Web'],
        saved: { by: null, at: '2027-01-08T09:00:00.000Z' },
        confirmed: {
          by: { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null },
          at: '2027-01-08T09:30:00.000Z',
        },
      }),
      versions: [
        {
          id: fixedId('profile', 'v2'),
          version: 2,
          state: 'confirmed',
          run_id: null,
          saved: { by: null, at: '2027-01-08T09:00:00.000Z' },
          confirmed: {
            by: { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null },
            at: '2027-01-08T09:30:00.000Z',
          },
        },
      ],
      open_questions: [
        record(productQuestionSchema, {
          id: questionId,
          question: 'May drafts mention EU storage?',
          claim: 'EU storage',
          choices: ['Yes', 'No'],
          state: 'open',
          answer_by: '2027-01-19T09:00:00.000Z',
        }),
      ],
      proposed: { facts: 1, never_say: 0, audiences: 0, fingerprint: 'abc123' },
    }),
  ),
  'fact.list': ok(
    sample('fact.list', {
      items: [confirmedFact, proposedFact],
      next_cursor: null,
      stopped_28_days: 4,
    }),
  ),
  'fact.never_say_list': ok(
    sample('fact.never_say_list', {
      items: [
        {
          ...record(neverSaySchema, {
            id: neverId,
            product_id: mrfix,
            kind: 'phrase',
            value: 'replaces the architect',
            reason: 'A person decides every finding.',
            state: 'confirmed',
          }),
          stopped_28_days: 2,
        },
      ],
      next_cursor: null,
      stopped_28_days: 2,
      trademarks: [],
    }),
  ),
  'fact.names_get': ok(
    sample('fact.names_get', {
      own_names: [],
      other_products: [],
    }),
  ),
  'audience.list': ok(
    sample('audience.list', {
      items: [
        record(audienceSchema, {
          id: audienceId,
          product_id: mrfix,
          name: 'Small studios',
          description: 'Architecture studios of 3 to 20 people.',
          traits: ['3 to 20 people'],
          roles: ['Partner'],
          signals: ['Hiring QA'],
          disqualifiers: [],
          state: 'confirmed',
          leads: 14,
          campaigns: [],
        }),
      ],
      next_cursor: null,
    }),
  ),
  'campaign.list': ok(sample('campaign.list', { items: [], next_cursor: null })),
  'source.list': ok(
    sample('source.list', {
      items: [
        record(sourceSchema, {
          id: sourceId,
          product_id: mrfix,
          name: 'MrFix site',
          what: 'Site',
          kind: 'site',
          url: 'https://mrfix.example',
          read_state: 'read',
          read_count: 12,
          facts: { confirmed: 1, proposed: 1, source_changed: 1 },
        }),
      ],
      next_cursor: null,
    }),
  ),
  'agent.note_list': ok(
    sample('agent.note_list', {
      items: [
        record(agentNoteSchema, {
          note_id: noteId,
          body: 'Keep tone calm and direct.',
          source: 'person',
          agent: { id: fixedId('agent', 'mrfix'), kind: 'supervisor', name: 'Supervisor' },
          written_by: { id: fixedId('membership', 'dana'), name: 'Dana Reyes', via: null },
        }),
      ],
      next_cursor: null,
    }),
  ),
  'draft.list': ok(sample('draft.list', { items: [], next_cursor: null })),
  'standing.list': ok(sample('standing.list', { items: [], next_cursor: null })),
};

const draw = (
  change: Answers<'main'> = {},
  person: 'viewer' | 'member' | 'admin' = 'admin',
  params: { product: string; facts?: 'all' | 'confirmed' | 'proposed' | 'changed'; version?: string } = {
    product: 'mrfix',
  },
) => renderScreen('ProductProfile', { params, answers: { ...answers, ...change }, person });

conformsToList('ProductProfile', { params: { product: 'mrfix' }, answers });

describe('ProductProfile', () => {
  it('renders stopped_28_days on both lists and standing_approvals on facts', async () => {
    await draw();
    expect(page.getByRole('heading', { level: 1 }).textContent).toContain('1 fact is confirmed.');
    expect(page.getByTestId('two-lists').textContent).toContain('4');
    expect(page.getByTestId('two-lists').textContent).toContain('2');
    expect(page.getByTestId(`never-say-${neverId}`).textContent).toContain('2');
    expect(page.getByTestId(`fact-${factConfirmed}`).textContent).toContain('Weekly LinkedIn posts.');
    expect(page.getByTestId(`audience-${audienceId}`).textContent).toContain('Small studios');
    expect(page.getByTestId(`source-${sourceId}`).textContent).toContain('MrFix site');
    expect(page.getByTestId(`question-${questionId}`).textContent).toContain('EU storage');
  });

  it('filters facts via the address param', async () => {
    const drawn = await draw();
    await drawn.user.click(within(page.getByTestId('facts-filter')).getByText(/Confirmed/));
    await drawn.settle();
    expect(drawn.address()).toBe('/p/mrfix/profile?facts=confirmed');
    expect(page.queryByTestId(`fact-${factProposed}`)).toBeNull();
    expect(page.getByTestId(`fact-${factConfirmed}`)).not.toBeNull();
  });

  it('confirms a proposed fact only after DANGER confirmation', async () => {
    const drawn = await draw({
      'fact.confirm': needsConfirm('Adds the fact to the sheet and rechecks drafts.'),
    });
    await drawn.user.click(page.getByTestId(`confirm-${factProposed}`));
    await drawn.settle();
    expect(drawn.api.callsOf('fact.confirm').map(({ confirm }) => confirm)).toEqual([false]);
    drawn.api.answer({
      'fact.confirm': ok(
        sample('fact.confirm', {
          fact: record(factSchema, {
            id: factProposed,
            product_id: mrfix,
            statement: 'Starts at $99 per studio.',
            state: 'confirmed',
          }),
          drafts_checked_again: 3,
        }),
      ),
    });
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('fact.confirm').at(-1)).toMatchObject({
      input: { fact_id: factProposed },
      confirm: true,
    });
  });

  it('handles loading, refused and offline states', async () => {
    await draw({ 'fact.list': stuck });
    expect(page.getByTestId('fact-sheet')).not.toBeNull();

    await draw({ 'product.profile_get': refused('not_found', 'Not found.') });
    expect(document.body.textContent).toContain('Not found.');

    await draw({ 'fact.list': away });
    expect(document.body.textContent).toContain('Retry');
  });

  it('disables removing never-say entries for non-admins', async () => {
    await draw({}, 'member');
    expect(page.getByTestId(`remove-phrase-${neverId}`).hasAttribute('disabled')).toBe(true);
  });
});
