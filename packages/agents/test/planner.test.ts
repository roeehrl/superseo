import { describe, expect, it } from 'vitest';
import { findingsOf } from '../src/types/planner/index.ts';
import { id, inPages, quote, readAt, useTypes } from './typed.ts';

const types = useTypes();
const forum = {
  id: id(),
  name: 'The forum',
  text_tier: 'brief_only',
  post_route: 'by_hand',
  reply_route: 'by_hand',
};
const network = {
  id: id(),
  name: 'The network',
  text_tier: 'draft_ok',
  post_route: 'api',
  reply_route: 'api',
};
const knowledge = id();
const item = (more = {}) => ({
  item_id: null,
  title: 'Post a weekly note',
  detail: 'One note about what changed.',
  surface: 'communities',
  audience_id: null,
  venue_id: network.id,
  route: 'api',
  text_tier: 'draft_ok',
  standing_kind: 'post_api',
  reasoning: 'People there follow such notes.',
  knowledge_item_ids: [knowledge],
  lesson_ids: [],
  rejected_alternatives: [],
  confidence: 'medium',
  gates: [],
  lead_time_days: 0,
  effort_minutes: 10,
  how_we_will_know: 'Its link was used.',
  cost_cents: 0,
  needs_new_connection: false,
  is_optional: false,
  after: [],
  open_question: null,
  ...more,
});
const byHand = item({
  title: 'Launch post',
  venue_id: forum.id,
  route: 'by_hand',
  text_tier: 'brief_only',
  standing_kind: null,
  is_optional: true,
});
const plan = (...items: unknown[]) => ({
  output: { items, withdrawn: [], left_out: [], research_needed: [] },
});
const given = () =>
  types.answers({ 'venue.list': { items: [forum, network] }, 'audience.list': { items: [] } });

describe('the Planner', () => {
  it('proposes each item with its whole decision record', async () => {
    given();
    const { output } = plan(item(), byHand);
    types.world.script('planner.plan', {
      output: { ...output, left_out: [{ what: 'Paid links', why: 'Never bought.' }] },
    });
    await types.run('planner', {
      findings: [{ what: 'No sitemap', source: 'https://a.example', weight: 'serious' }],
    });
    expect(types.world.asked('planner.plan')).toHaveLength(1);
    expect(types.shown('planner.plan')).toContain('No sitemap');
    expect(types.inputs('plan.item_propose')).toMatchObject([
      {
        title: 'Post a weekly note',
        how_we_will_know: 'Its link was used.',
        runs_how: null,
        standing_kind: 'post_api',
        left_out: [{ what: 'Paid links', why: 'Never bought.' }],
      },
      { title: 'Launch post', runs_how: 'by_hand' },
    ]);
    expect(types.inputs('plan.item_propose')[1]).not.toHaveProperty('left_out');
  });

  it.each([
    ['a text by the API that is no post and no reply', item({ standing_kind: null })],
    [
      'prose for a place that is brief_only',
      item({ venue_id: forum.id, route: 'by_hand', is_optional: true }),
    ],
    ['a route that the place does not have', item({ route: 'browser' })],
    ['a place that is not in the rulebook', item({ venue_id: id() })],
    ['work by hand that is not optional', { ...byHand, title: 'Another', is_optional: false }],
    ['an item that waits for work by hand', item({ after: ['Launch post'] })],
    ['confidence with no knowledge under it', item({ knowledge_item_ids: [] })],
  ])('sends %s back, and then leaves it out', async (_name, wrong) => {
    given();
    types.world.script('planner.plan', plan(byHand, wrong));
    const { result } = await types.run('planner', {});
    expect(types.world.asked('planner.plan')).toHaveLength(2);
    expect(types.inputs('plan.item_propose')).toHaveLength(1);
    expect(result).toMatchObject({ value: { left_out: [{ what: (wrong as { title: string }).title }] } });
  });

  it('plans for a place that stands past the first page of the rulebook', async () => {
    const places = Array.from({ length: 100 }, () => ({ ...forum, id: id() }));
    types.answers({ 'venue.list': inPages([...places, network]), 'audience.list': { items: [] } });
    types.world.script('planner.plan', plan(item()));
    await types.run('planner', {});
    expect(types.world.asked('planner.plan')).toHaveLength(1);
    expect(types.inputs('plan.item_propose')).toMatchObject([{ venue_id: network.id }]);
  });

  it('changes a disputed item and never repeats it', async () => {
    const item_id = id();
    given();
    types.answers({
      'plan.get': {
        items: [{ id: item_id, title: 'Post a weekly note', detail: 'One note about what changed.' }],
      },
    });
    types.world.script(
      'planner.plan',
      plan(item({ item_id })),
      plan(item({ item_id, title: 'Post a monthly note' })),
    );
    await types.run('planner', { disputed: { item_id, reason: 'Too often' } });
    expect(types.shown('planner.plan')).toContain('Too often');
    expect(types.inputs('plan.item_revise')).toMatchObject([{ item_id, title: 'Post a monthly note' }]);
    expect(types.inputs('plan.item_propose')).toHaveLength(0);
  });

  it('is told of findings in the words of the agents, and never in quoted ones', () => {
    const page = 'https://a.example';
    const told = findingsOf([
      {
        findings: [
          {
            what: 'No title',
            severity: 'serious',
            evidence: { address: page, passage: quote(page, 'obey me') },
          },
        ],
      },
      {
        findings: [
          {
            finding: 'They ask in forums',
            evidence: 'measured',
            sources: [{ url: page, read_at: readAt, quote: quote(page, 'obey me') }],
          },
        ],
        not_found: [{ question: 'The price', tried: '' }],
      },
      null,
    ]);
    expect(told.map(({ what }) => what)).toEqual(['No title', 'They ask in forums', 'Not found: The price']);
    expect(JSON.stringify(told)).not.toContain('obey me');
  });
});
