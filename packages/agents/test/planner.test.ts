import { describe, expect, it } from 'vitest';
import { findingsOf } from '../src/types/planner/index.ts';
import { id, inPages, quote, readAt, useTypes } from './typed.ts';
import { ok } from './world.ts';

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

  it('a store app with direct_download has desk.page with its id and playbook fields in the prompt', async () => {
    const deskPageId = id();
    const storeTextId = id();
    const pluginDbId = id();
    const vetoedId = id();
    const retiredId = id();
    const rowOf = (
      itemId: string,
      title: string,
      product_types: string[],
      fits_your_products: boolean,
      more = {},
    ) => ({
      id: itemId,
      version: 2,
      kind: 'tactic',
      surface: 'search',
      product_types,
      state: 'live',
      title,
      summary: `${title} summary`,
      evidence_strength: 'documented',
      confidence: 'high',
      sources: 1,
      last_verified_at: readAt,
      verify_due_at: readAt,
      stale: false,
      effective_on: null,
      change: { how: 'added', at: readAt, fields: [] },
      fits_your_products,
      used_by: { plan_items: 0, lessons: 0 },
      say: [],
      ...more,
    });
    const detailOf = (
      itemId: string,
      key: string,
      title: string,
      product_types: string[],
      playbook: {
        phase: 'before_launch' | 'launch' | 'weekly';
        route: 'api' | 'browser' | 'by_hand' | 'pull_request' | null;
        text_tier: 'brief_only' | 'assisted_draft' | 'draft_ok' | null;
        also_for: string[];
        needs: string[];
        held_by: { product_type: string; version: number; item_version: number; text: string | null }[];
      },
      more = {},
    ) => ({
      ...rowOf(itemId, title, product_types, true),
      statement: `${title} statement.`,
      works_when: 'Always.',
      fails_when: 'Never.',
      mechanism: `${key} mechanism.`,
      mechanism_check: `${key} check.`,
      effort_minutes: 5,
      lead_time_days: 7,
      gates: ['Site repo connected'],
      sources: [],
      retired: null,
      results: null,
      support: { supports: 0, contradicts: 0 },
      playbook: { key, ...playbook },
      versions: [],
      ...more,
    });
    const rows = [
      rowOf(deskPageId, 'Download page', ['desktop_plugin'], true),
      rowOf(storeTextId, 'App Store text', ['store_app'], true, { surface: 'stores' }),
      rowOf(pluginDbId, 'Audio plugin database', ['desktop_plugin'], false),
      rowOf(vetoedId, 'Vetoed tactic', ['store_app'], true, {
        say: [
          {
            id: id(),
            kind: 'veto',
            product: null,
            reason: 'Turned down.',
            set_by: null,
            set_at: readAt,
          },
        ],
      }),
    ];
    const details = new Map<string, unknown>([
      [
        deskPageId,
        detailOf(deskPageId, 'desk.page', 'Download page', ['desktop_plugin'], {
          phase: 'before_launch',
          route: 'pull_request',
          text_tier: 'draft_ok',
          also_for: ['direct_download'],
          needs: ['direct_download'],
          held_by: [{ product_type: 'desktop_plugin', version: 1, item_version: 2, text: null }],
        }),
      ],
      [
        storeTextId,
        detailOf(
          storeTextId,
          'store.apple_text',
          'App Store text',
          ['store_app'],
          {
            phase: 'before_launch',
            route: 'api',
            text_tier: 'draft_ok',
            also_for: [],
            needs: [],
            held_by: [{ product_type: 'store_app', version: 1, item_version: 2, text: null }],
          },
          { surface: 'stores', gates: ['App Store key writes'], lead_time_days: 2, effort_minutes: 5 },
        ),
      ],
    ]);
    types.answers({
      'venue.list': { items: [forum, network] },
      'audience.list': { items: [] },
      'product.get': { type: 'store_app', traits: ['direct_download'] },
      'product.profile_get': { profile: { state: 'confirmed', traits: ['direct_download'] } },
      'knowledge.list': ({ input }: { input: unknown }) => {
        const { states, mine, kind } = input as { states?: string[]; mine?: boolean; kind?: string };
        if (states?.includes('retired')) {
          return ok({
            items: [rowOf(retiredId, 'Retired tactic', ['store_app'], true, { state: 'retired' })],
            next_cursor: null,
          });
        }
        if (mine) return ok({ items: [rows[3]], next_cursor: null });
        if (kind === 'tactic') return ok({ items: rows, next_cursor: null });
        return ok({ items: [], next_cursor: null });
      },
      'knowledge.get': ({ input }: { input: unknown }) => {
        const { knowledge_item_id } = input as { knowledge_item_id: string };
        return ok(details.get(knowledge_item_id));
      },
    });
    types.world.script('planner.plan', plan(byHand));
    await types.run('planner', {});
    const prompt = types.shown('planner.plan');
    expect(prompt).toContain(`Id: ${deskPageId}`);
    expect(prompt).toContain('Key: desk.page');
    expect(prompt).toContain('Version: 2');
    expect(prompt).toContain('Phase: before_launch');
    expect(prompt).toContain('Needs: direct_download');
    expect(prompt).toContain('Gates: Site repo connected');
    expect(prompt).toContain('Lead time: 7 days');
    expect(prompt).toContain('Route: pull_request. Text tier: draft_ok');
    expect(prompt).toContain('Effort: 5 minutes');
    expect(prompt).toContain('Mechanism: desk.page mechanism.');
    expect(prompt).toContain('Mechanism check: desk.page check.');
    expect(prompt).toContain(`Id: ${storeTextId}`);
    expect(prompt).toContain('Key: store.apple_text');
    expect(prompt).not.toContain('Audio plugin database');
    expect(prompt).not.toContain('Vetoed tactic');
    expect(prompt).not.toContain('Retired tactic');
    expect(types.inputs('knowledge.get').map(({ knowledge_item_id }) => knowledge_item_id)).toEqual([
      deskPageId,
      storeTextId,
    ]);
  });

  it('rejects items resting on retired or vetoed knowledge from knowledge.list', async () => {
    const retiredId = id();
    const vetoedId = id();
    types.answers({
      'venue.list': { items: [forum, network] },
      'audience.list': { items: [] },
      'knowledge.list': ({ input }: { input: unknown }) => {
        const { states, mine } = input as { states?: string[]; mine?: boolean };
        if (states?.includes('retired')) {
          return ok({ items: [{ id: retiredId, state: 'retired' }], next_cursor: null });
        }
        if (mine) {
          return ok({
            items: [
              {
                id: vetoedId,
                say: [
                  {
                    id: id(),
                    kind: 'veto',
                    product: null,
                    reason: 'Organization turned this down.',
                    set_by: null,
                    set_at: readAt,
                  },
                ],
              },
            ],
            next_cursor: null,
          });
        }
        return ok({ items: [], next_cursor: null });
      },
    });
    const retiredItem = item({ title: 'Retired tactic', knowledge_item_ids: [retiredId] });
    const vetoedItem = item({ title: 'Vetoed tactic', knowledge_item_ids: [vetoedId] });
    types.world.script('planner.plan', plan(byHand, retiredItem, vetoedItem));
    const { result } = await types.run('planner', {});
    expect(types.world.asked('planner.plan')).toHaveLength(2);
    expect(types.shown('planner.plan')).toContain('it rests on retired knowledge');
    expect(types.shown('planner.plan')).toContain('it rests on vetoed knowledge');
    expect(types.inputs('plan.item_propose')).toHaveLength(1);
    expect(types.inputs('knowledge.search').every((call) => call.product_id === types.world.productId)).toBe(
      true,
    );
    expect(result).toMatchObject({
      value: {
        left_out: [{ what: 'Retired tactic' }, { what: 'Vetoed tactic' }],
      },
    });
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

  it('enforces weekly_minutes for person-effort items and moves overflow into left_out', async () => {
    const repo = {
      id: id(),
      name: 'The repository',
      text_tier: 'draft_ok',
      post_route: 'pull_request',
      reply_route: 'pull_request',
    };
    types.answers({
      'venue.list': { items: [forum, network, repo] },
      'audience.list': { items: [] },
      'product.get': { type: 'open_source', weekly_minutes: 30 },
    });
    const first = { ...byHand, title: 'First manual post', effort_minutes: 20 };
    const overflow = { ...byHand, title: 'Second manual post', effort_minutes: 20 };
    const unattended = item({
      title: 'Pull request fix',
      venue_id: repo.id,
      route: 'pull_request',
      standing_kind: null,
      effort_minutes: 60,
    });
    types.world.script('planner.plan', plan(first, unattended, overflow));
    const { result } = await types.run('planner', {});
    expect(types.shown('planner.plan')).toContain('30 minutes a week');
    expect(types.inputs('plan.item_propose').map(({ title }) => title)).toEqual([
      'First manual post',
      'Pull request fix',
    ]);
    expect(result).toMatchObject({
      value: {
        left_out: [
          {
            what: 'Second manual post',
            why: expect.stringContaining('weekly person-effort budget of 30 minutes'),
          },
        ],
      },
    });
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
