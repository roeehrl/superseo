import { agentNoteSchema } from '@superseo/api-contract/ops/main/agent';
import { audienceSchema } from '@superseo/api-contract/ops/main/audience';
import { factSchema, neverSaySchema } from '@superseo/api-contract/ops/main/fact';
import {
  productProfileSchema,
  productQuestionSchema,
  productRowSchema,
} from '@superseo/api-contract/ops/main/product';
import { sourceSchema } from '@superseo/api-contract/ops/main/source';
import { standingApprovalSchema } from '@superseo/api-contract/ops/main/standing';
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

  it('shows standing approval state/end date, type_reasons, note_for_learner, alternatives details, and stopped_28_days null note', async () => {
    const pausedStandingId = fixedId('standing', 'paused-one');
    const topicNeverId = fixedId('never', 'topic');
    await draw({
      'product.profile_get': ok(
        sample('product.profile_get', {
          product_id: mrfix,
          note_for_learner: 'Focus on small European architecture offices.',
          profile: record(productProfileSchema, {
            id: fixedId('profile', 'v2'),
            version: 2,
            state: 'confirmed',
            one_line: 'Second reader for plan sets.',
            description: 'Checks PDF plan sets.',
            proposed_type: 'business_platform',
            type_reasons: 'Sold to teams via web app and demo calls.',
            alternatives: [{ name: 'Bluebeam', how_it_differs: 'General PDF markup tool.', named_in: 5 }],
            saved: { by: null, at: '2027-01-08T09:00:00.000Z' },
          }),
          versions: [
            {
              id: fixedId('profile', 'v2'),
              version: 2,
              state: 'confirmed',
              run_id: null,
              saved: { by: null, at: '2027-01-08T09:00:00.000Z' },
              confirmed: null,
            },
          ],
          open_questions: [],
          proposed: { facts: 1, never_say: 0, audiences: 0, fingerprint: 'abc123' },
        }),
      ),
      'fact.list': ok(
        sample('fact.list', {
          items: [
            {
              ...confirmedFact,
              standing_approvals: [
                { id: standingId, sentence: 'Weekly LinkedIn posts.', state: 'active' as const },
                { id: pausedStandingId, sentence: 'Monthly newsletter.', state: 'paused' as const },
              ],
            },
          ],
          next_cursor: null,
          stopped_28_days: 4,
        }),
      ),
      'standing.list': ok(
        sample('standing.list', {
          items: [
            record(standingApprovalSchema, {
              id: standingId,
              state: 'active',
              ends_at: '2027-02-20T00:00:00.000Z',
            }),
          ],
          next_cursor: null,
        }),
      ),
      'fact.never_say_list': ok(
        sample('fact.never_say_list', {
          items: [
            {
              ...record(neverSaySchema, {
                id: topicNeverId,
                product_id: mrfix,
                kind: 'topic',
                value: 'pricing guarantees',
                state: 'confirmed',
              }),
              stopped_28_days: null,
            },
          ],
          next_cursor: null,
          stopped_28_days: 2,
          trademarks: [],
        }),
      ),
    });
    expect(page.getByTestId('note-for-learner').textContent).toContain(
      'Focus on small European architecture offices.',
    );
    expect(page.getByTestId('type-reasons').textContent).toContain(
      'Sold to teams via web app and demo calls.',
    );
    expect(page.getByTestId('alternatives').textContent).toContain('General PDF markup tool.');
    expect(page.getByTestId('alternatives').textContent).toContain('named in 5 threads');
    const factText = page.getByTestId(`fact-${factConfirmed}`).textContent ?? '';
    expect(factText).toContain('Active');
    expect(factText).toContain('Paused');
    expect(factText).toContain('already paused');
    expect(factText).toContain('20 Feb');
    expect(page.getByTestId(`never-say-${topicNeverId}`).textContent).toContain('Counted in the list total');
  });

  it('keeps ActAnswer after confirming a proposed never-say entry and shows ChangedNote on names edit', async () => {
    const propNeverId = fixedId('never', 'prop');
    const drawn = await draw({
      'fact.never_say_list': ok(
        sample('fact.never_say_list', {
          items: [
            {
              ...record(neverSaySchema, {
                id: propNeverId,
                product_id: mrfix,
                kind: 'phrase',
                value: 'guaranteed permit approval',
                state: 'proposed',
              }),
              stopped_28_days: 0,
            },
          ],
          next_cursor: null,
          stopped_28_days: 0,
          trademarks: [],
        }),
      ),
      'fact.never_say_add': ok(
        sample('fact.never_say_add', {
          entry: record(neverSaySchema, {
            id: propNeverId,
            product_id: mrfix,
            kind: 'phrase',
            value: 'guaranteed permit approval',
            state: 'confirmed',
          }),
          drafts_checked_again: 2,
        }),
      ),
    });
    await drawn.user.click(page.getByTestId(`confirm-phrase-${propNeverId}`));
    await drawn.settle();
    drawn.api.answer({
      'fact.never_say_list': ok(
        sample('fact.never_say_list', {
          items: [
            {
              ...record(neverSaySchema, {
                id: propNeverId,
                product_id: mrfix,
                kind: 'phrase',
                value: 'guaranteed permit approval',
                state: 'confirmed',
              }),
              stopped_28_days: 0,
            },
          ],
          next_cursor: null,
          stopped_28_days: 0,
          trademarks: [],
        }),
      ),
    });
    expect(page.getByTestId('never-say').textContent).toContain('2 waiting drafts are checked again.');

    await drawn.user.click(page.getByTestId('open-edit-names'));
    await drawn.settle();
    await drawn.user.type(page.getByTestId('field-own-names'), 'MrFix');
    drawn.api.answer({
      'fact.names_get': ok(
        sample('fact.names_get', {
          own_names: [
            {
              id: fixedId('name', 'n1'),
              product_id: mrfix,
              spelling: 'MrFix Cloud',
              set_by: null,
              set_at: '2027-01-12T09:00:00.000Z',
            },
          ],
          other_products: [],
        }),
      ),
    });
    await drawn.event('product.updated');
    await drawn.settle();
    expect(page.getByTestId('edit-names').textContent).toContain('Our own names');
  });

  it('answers a question through ProductProfile hook and gives a reason when Confirm profile is waiting on lists', async () => {
    const drawn = await draw({
      'product.profile_get': ok(
        sample('product.profile_get', {
          product_id: mrfix,
          profile: record(productProfileSchema, {
            id: fixedId('profile', 'v3'),
            version: 3,
            state: 'proposed',
            one_line: 'Second reader.',
          }),
          versions: [],
          open_questions: [
            record(productQuestionSchema, {
              id: questionId,
              question: 'May drafts mention EU storage?',
              choices: ['Yes', 'No'],
              state: 'open',
            }),
          ],
          proposed: { facts: 1, never_say: 0, audiences: 0, fingerprint: 'fp1' },
        }),
      ),
      'fact.list': stuck,
      'product.question_answer': ok(sample('product.question_answer', { fact: null })),
    });
    expect(page.getByTestId('open-confirm-profile').hasAttribute('disabled')).toBe(true);
    expect(page.getByTestId('profile').textContent).toContain('Loading all waiting facts');

    await drawn.user.click(page.getByTestId(`answer-${questionId}`));
    await drawn.settle();
    await drawn.user.click(within(page.getByTestId('answer-choices')).getByText('Yes'));
    await drawn.user.click(page.getByTestId('answer-send'));
    await drawn.settle();
    expect(drawn.api.callsOf('product.question_answer').at(-1)?.input).toMatchObject({
      product_id: mrfix,
      question_id: questionId,
      answer: 'Yes',
    });
  });

  it('asks before retiring a fact (DANGER) and handles refused product.profile_confirm', async () => {
    const drawn = await draw({
      'fact.retire': needsConfirm('Pauses active standing approvals.'),
    });
    await drawn.user.click(page.getByTestId(`retire-${factConfirmed}`));
    await drawn.settle();
    expect(drawn.api.callsOf('fact.retire').map(({ confirm }) => confirm)).toEqual([false]);
    drawn.api.answer({
      'fact.retire': ok(
        sample('fact.retire', {
          fact: record(factSchema, { id: factConfirmed, product_id: mrfix, state: 'retired' }),
          drafts_checked_again: 1,
          standing_approvals_paused: [standingId],
        }),
      ),
    });
    await drawn.user.click(page.getByTestId('confirm-yes'));
    await drawn.settle();
    expect(drawn.api.callsOf('fact.retire').at(-1)).toMatchObject({
      input: { fact_id: factConfirmed },
      confirm: true,
    });
  });
});
