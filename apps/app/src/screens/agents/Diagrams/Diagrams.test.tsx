/** Tests for Diagrams: `/agents/diagrams`. Chapter 18b section 2.6. */
import type { DataOf } from '@superseo/screens/define';
import { type Answers, away, broken, fixedId, ok, refused, stuck } from '@superseo/screens/testing';
import { screen as page } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const productId = fixedId('product', 'mrfix');
const nodeA = fixedId('node', 'aud');
const nodeB = fixedId('node', 'dir');
const planItemId = fixedId('plan', 'item');
const dayStart = '2027-01-12T00:00:00.000Z';

const diagramData: DataOf<'main', 'product.diagram_get'> = {
  product_id: productId,
  diagram: 'strategy',
  has_plan: true,
  window: { from: '2026-12-16', to: '2027-01-12' },
  week: { from: '2027-01-11', to: '2027-01-17' },
  columns: [
    { id: 'audiences', name: 'Audiences', nodes: 1 },
    { id: 'places', name: 'Places', nodes: 1 },
  ],
  clusters: [{ id: 'qa', name: 'Plan QA' }],
  nodes: [
    {
      id: nodeA,
      title: 'Small studios',
      detail: '3 to 20 people',
      kind: 'platform',
      column: 'audiences',
      route: null,
      text_tier: null,
      state: 'planned',
      holds: null,
      too_small: false,
      not_connected: false,
      record: null,
      keyword: null,
      community: null,
    },
    {
      id: nodeB,
      title: 'Software review directory',
      detail: 'Browser form',
      kind: 'outside',
      column: 'places',
      route: 'browser',
      text_tier: 'draft_ok',
      state: 'waits_for_person',
      holds: null,
      too_small: false,
      not_connected: false,
      record: { kind: 'plan_item', id: planItemId },
      keyword: null,
      community: null,
    },
  ],
  links: [
    {
      id: 'l1',
      from: nodeA,
      to: nodeB,
      label: 'Discovered through',
      tone: 'plain',
      dashed: false,
    },
  ],
  missing: [{ part: 'Bing', why: 'Not connected yet' }],
  chosen: {
    node_id: nodeB,
    what: 'Category page cited in AI answers.',
    numbers: [
      {
        name: 'Citation share',
        value: 38,
        unit: '%',
        metric: null,
        source: 'Sample run',
        as_of: '2027-01-12',
        why: null,
      },
    ],
    plan_items: [{ id: planItemId, title: 'Ask for listing', state: 'accepted' }],
    sources: [
      { kind: 'site', id: fixedId('source', 's1'), name: 'Directory page', url: 'https://dir.example' },
    ],
  },
};

const answers: Answers<'main'> = {
  'product.list': ok({
    items: [
      {
        id: productId,
        key: 'mrfix',
        name: 'MrFix',
        type: 'business_platform',
        one_line: 'Reviews plan sets.',
        state: 'planned',
        state_reason: null,
        state_changed_at: dayStart,
        onboarding: null,
        paused: false,
        paused_by: null,
        paused_at: null,
        waits: { tasks: 0, approvals: 0, handoffs: 0, questions: 0, decisions: 0, total: 0 },
        created_at: dayStart,
      },
    ],
    next_cursor: null,
  }),
  'product.diagram_get': ok(diagramData),
  'insight.list': ok({
    items: [
      {
        id: fixedId('insight', 'i1'),
        product_id: productId,
        campaign_id: null,
        reading_id: null,
        surface: 'search',
        kind: 'change',
        sentence: 'Five queries are within reach of page one.',
        slots: [],
        evidence: [],
        confidence: 'measured',
        confidence_reason: 'Based on 28 days of clicks.',
        rung: 'Direction',
        mechanism: 'Comparison page targets two of them.',
        state: 'new',
        revision_id: null,
        superseded_by: null,
        objection: null,
        saved_by: null,
        created_at: dayStart,
        updated_at: dayStart,
      },
    ],
    next_cursor: null,
  }),
  'agent.map': ok({
    nodes: [
      {
        id: 'orch',
        title: 'Orchestrator',
        detail: 'Working',
        kind: 'agent',
        level: 'orchestrator',
        agent_id: fixedId('agent', 'orch'),
        agent_type: 'orchestrator',
        product_id: null,
        state: 'working',
        open_runs: 1,
      },
      {
        id: 'mrfix',
        title: 'MrFix supervisor',
        detail: 'Working',
        kind: 'agent',
        level: 'supervisor',
        agent_id: fixedId('agent', 'mrfix'),
        agent_type: 'supervisor',
        product_id: productId,
        state: 'working',
        open_runs: 2,
      },
    ],
    links: [
      {
        id: 'd1',
        from: 'orch',
        to: 'mrfix',
        kind: 'directive',
        label: 'Focus on Nordic studios',
        open: 1,
        today: 1,
      },
    ],
    day_started_at: dayStart,
  }),
  'mcp.operation_get': ok({
    name: 'product.diagram_get',
    group: 'product',
    sentence: 'Read a product plan diagram.',
    effect: 'READ',
    release: 'none',
    can_be_released: false,
    agents: 'yes',
    never: null,
    role: 'viewer',
    in_role: true,
    level: 'read_only',
    tool: 'read',
    screen: 'Diagrams',
    method: 'GET',
    path: '/v1/product/diagram_get',
    workflow_tools: ['superseo_read'],
    input_schema: { type: 'object' },
  }),
};

describe('Diagrams', () => {
  conformsToList('Diagrams', { params: { product: 'mrfix', diagram: 'strategy', node: nodeB }, answers });

  it('shows counts title, chosen node, links, reading insights, agent map and coding call', async () => {
    await renderScreen('Diagrams', {
      params: { product: 'mrfix', diagram: 'strategy', node: nodeB },
      answers,
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('2 nodes, 1 link.');
    expect(page.getByTestId('diagram-card')).not.toBeNull();
    expect(page.getByTestId('link-l1')).not.toBeNull();
    expect(page.getByTestId('reading')).not.toBeNull();
    expect(page.getByText('Five queries are within reach of page one.')).not.toBeNull();
    expect(page.getByTestId('agents-map-card')).not.toBeNull();
    expect(page.getByTestId('agent-call-card')).not.toBeNull();
  });

  it('saves SVG when Save SVG is pressed', async () => {
    const drawn = await renderScreen('Diagrams', {
      params: { product: 'mrfix', diagram: 'strategy' },
      answers,
    });
    await drawn.user.click(page.getByRole('button', { name: 'Save SVG' }));
    await drawn.settle();
    expect(page.getByText(/Saved mrfix-strategy\.svg/i)).not.toBeNull();
    expect(drawn.platform.seen.saved.length).toBeGreaterThan(0);
  });

  it('shows loading, empty, refused, fault and not-refreshed states', async () => {
    const loading = await renderScreen('Diagrams', {
      answers: { ...answers, 'product.diagram_get': stuck },
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toBe('Diagrams');
    loading.unmount();

    const empty = await renderScreen('Diagrams', {
      answers: {
        ...answers,
        'product.diagram_get': ok({
          ...diagramData,
          has_plan: false,
          nodes: [],
          links: [],
          missing: [],
          chosen: null,
        }),
      },
    });
    expect(page.getByText('No confirmed plan yet')).not.toBeNull();
    empty.unmount();

    const denied = await renderScreen('Diagrams', {
      answers: { ...answers, 'product.diagram_get': refused('role', 'Cannot read diagram.') },
    });
    expect(page.getByText('Cannot read diagram.')).not.toBeNull();
    denied.unmount();

    const failed = await renderScreen('Diagrams', {
      answers: { ...answers, 'product.diagram_get': broken },
    });
    expect(page.getByTestId('fault')).not.toBeNull();
    failed.unmount();

    const stale = await renderScreen('Diagrams', { answers });
    expect(page.getByTestId('diagram-card')).not.toBeNull();
    stale.api.answer({ 'product.diagram_get': away });
    await stale.event('plan_item.updated', { kind: 'product', id: productId });
    expect(page.getByTestId('not-refreshed')).not.toBeNull();
  });

  it('renders keywords, communities, relationships and flow diagrams with too_small, not_connected and outside text', async () => {
    const kw = await renderScreen('Diagrams', {
      params: { product: 'mrfix', diagram: 'keywords' },
      answers: {
        ...answers,
        'product.diagram_get': ok(
          {
            ...diagramData,
            diagram: 'keywords',
            nodes: [
              {
                id: nodeA,
                title: null,
                detail: null,
                kind: 'outside',
                column: null,
                route: null,
                text_tier: null,
                state: null,
                holds: null,
                too_small: true,
                not_connected: false,
                record: null,
                keyword: { cluster: 'qa', position: 12, impressions: 420, clicks: 3 },
                community: null,
              },
            ],
            links: [],
            chosen: null,
          },
          { outside: [{ from: 'search', source: nodeA, read_at: dayStart, text: 'plan review tool' }] },
        ),
      },
    });
    expect(page.getAllByText(/plan review tool/i).length).toBeGreaterThan(0);
    kw.unmount();

    const comm = await renderScreen('Diagrams', {
      params: { product: 'mrfix', diagram: 'communities' },
      answers: {
        ...answers,
        'product.diagram_get': ok({
          ...diagramData,
          diagram: 'communities',
          nodes: [
            {
              id: nodeA,
              title: 'BIM forum',
              detail: 'Open to makers',
              kind: 'outside',
              column: null,
              route: null,
              text_tier: null,
              state: null,
              holds: null,
              too_small: false,
              not_connected: false,
              record: null,
              keyword: null,
              community: { fit: 0.8, openness: 0.7, taking: 'part' },
            },
          ],
          links: [],
          chosen: null,
        }),
      },
    });
    expect(page.getAllByText('BIM forum').length).toBeGreaterThan(0);
    comm.unmount();

    const rel = await renderScreen('Diagrams', {
      params: { product: 'mrfix', diagram: 'relationships', node: nodeB },
      answers: {
        ...answers,
        'product.diagram_get': ok({ ...diagramData, diagram: 'relationships' }),
      },
    });
    expect(page.getByTestId('diagram-card')).not.toBeNull();
    rel.unmount();

    const flow = await renderScreen('Diagrams', {
      params: { product: 'mrfix', diagram: 'flow' },
      answers: {
        ...answers,
        'product.diagram_get': ok({
          ...diagramData,
          diagram: 'flow',
          nodes: [
            {
              ...(diagramData.nodes[0] as DataOf<'main', 'product.diagram_get'>['nodes'][number]),
              not_connected: true,
            },
          ],
          links: [],
          chosen: null,
        }),
      },
    });
    expect(page.getAllByText(/Not connected/i).length).toBeGreaterThan(0);
    flow.unmount();
  });

  it('discloses invalid product, supports zoom param, includes node in agent call, and handles empty products', async () => {
    const withParams = await renderScreen('Diagrams', {
      params: { product: 'missing-key', zoom: 1.5, node: nodeB },
      answers,
    });
    expect(page.getByTestId('invalid-product-note')).not.toBeNull();
    expect(page.queryByTestId('unsupported-zoom-note')).toBeNull();
    expect(page.getByTestId('agent-call-card').textContent).toContain(nodeB);
    withParams.unmount();

    await renderScreen('Diagrams', {
      answers: { ...answers, 'product.list': ok({ items: [], next_cursor: null }) },
    });
    expect(page.getByText('Register a product to view its plan diagrams.')).not.toBeNull();
  });
});
