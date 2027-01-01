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
    expect(types.world.asked('planner.plan')[0]?.tools ?? []).toHaveLength(0);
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
    expect(prompt).toContain('communities.directory_submission=browser');
    expect(prompt).toContain('oss.list_submission=pull_request');
    expect(prompt).toContain('answers.agent_directory_submission=browser');
    expect(prompt).toContain('Do not group different venue requirements');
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

  it('allows standing_kind null for assisted_draft and excluded store tactics, and names outreach in the prompt', async () => {
    const storeTestId = id();
    const storeVenue = {
      id: id(),
      name: 'App Store',
      text_tier: 'draft_ok',
      post_route: 'api',
      reply_route: 'api',
    };
    const outreachVenue = {
      id: id(),
      name: 'Editors',
      text_tier: 'assisted_draft',
      post_route: 'api',
      reply_route: 'api',
    };
    const tacticRow = {
      id: storeTestId,
      version: 1,
      kind: 'tactic',
      surface: 'stores',
      product_types: ['store_app'],
      state: 'live',
      title: 'Run one listing test',
      summary: 'Test one element.',
      evidence_strength: 'documented',
      confidence: 'medium',
      sources: 1,
      last_verified_at: readAt,
      stale: true,
    };
    const tacticDetail = {
      ...tacticRow,
      sources: [
        {
          url: 'https://developer.apple.com/test',
          publisher: 'Apple',
          source_kind: 'documented',
          source_date: '2026-06-01',
          read_on: '2026-12-25',
          opened: true,
          quoted_as: null,
        },
      ],
      gates: ['2026-12-01', '30 days of age'],
      lead_time_days: 14,
      effort_minutes: 10,
      playbook: {
        key: 'store.test',
        phase: 'weekly',
        route: 'api',
        text_tier: 'draft_ok',
        also_for: [],
        needs: [],
        held_by: [],
      },
    };
    types.answers({
      'venue.list': { items: [forum, network, storeVenue, outreachVenue] },
      'audience.list': { items: [] },
      'product.get': { type: 'store_app', created_at: '2026-12-18T00:00:00.000Z' },
      'product.profile_get': { profile: { state: 'confirmed', traits: [] } },
      'knowledge.list': ({ input }: { input: unknown }) =>
        (input as { kind?: string }).kind === 'tactic'
          ? ok({ items: [tacticRow], next_cursor: null })
          : ok({ items: [], next_cursor: null }),
      'knowledge.get': () => ok(tacticDetail),
    });
    const editorPitch = item({
      title: 'Pitch one editor',
      surface: 'outreach',
      venue_id: outreachVenue.id,
      route: 'api',
      text_tier: 'assisted_draft',
      standing_kind: null,
    });
    const storeTest = item({
      title: 'Test screenshots',
      surface: 'stores',
      venue_id: storeVenue.id,
      route: 'api',
      text_tier: 'draft_ok',
      standing_kind: null,
      knowledge_item_ids: [storeTestId],
    });
    types.world.script('planner.plan', plan(editorPitch, storeTest));
    await types.run('planner', { today: '2026-12-28' });
    expect(types.world.asked('planner.plan')).toHaveLength(1);
    const prompt = types.shown('planner.plan');
    expect(prompt).toContain('email_first');
    expect(prompt).toContain('Evidence strength: documented');
    expect(prompt).toContain(`Last verified: ${readAt}`);
    expect(prompt).toContain('Source dates: 2026-06-01');
    expect(prompt).toContain('Gate evaluation: date gate 2026-12-01 open; blocked by age (10 < 30 days)');
    expect(types.inputs('plan.item_propose')).toMatchObject([
      { title: 'Pitch one editor', runs_how: 'yes_each' },
      { title: 'Test screenshots', runs_how: 'yes_each', is_weekly: true },
    ]);
  });

  it('skips already-passed tactics via Auditor mapping, allows b2b.security_package without standing_kind, and keeps base.* when profile and type are null', async () => {
    const { passedChecksOf } = await import('../src/types/planner/index.ts');
    const passed = passedChecksOf([
      {
        findings: [
          { check: 'release_cadence', result: 'pass' },
          { check: 'robots', template: 'robots:googlebot', result: 'pass' },
          { check: 'robots', template: 'robots:oai-searchbot', result: 'fail' },
        ],
      },
    ]);
    expect(passed).toContain('release_cadence');
    expect(passed).toContain('robots:googlebot');
    expect(passed).not.toContain('robots');
    expect(passed).not.toContain('robots:oai-searchbot');

    const releaseTacticId = id();
    const securityTacticId = id();
    const baseSiteId = id();
    const storeSpecificId = id();
    const outreachVenue = {
      id: id(),
      name: 'Email outreach',
      text_tier: 'draft_ok',
      post_route: 'api',
      reply_route: 'api',
    };
    const makeRow = (
      itemId: string,
      product_types: string[],
      fits_your_products: boolean,
      surface = 'oss',
    ) => ({
      id: itemId,
      version: 1,
      kind: 'tactic',
      surface,
      product_types,
      state: 'live',
      title: itemId,
      summary: itemId,
      evidence_strength: 'documented',
      confidence: 'high',
      sources: 0,
      last_verified_at: readAt,
      stale: false,
      fits_your_products,
      say: [],
    });
    const details = new Map<string, Record<string, unknown>>([
      [
        releaseTacticId,
        {
          ...makeRow(releaseTacticId, ['open_source'], true),
          title: 'Release cadence tactic',
          sources: [],
          gates: [],
          lead_time_days: 0,
          effort_minutes: 5,
          playbook: {
            key: 'oss.releases',
            phase: 'weekly',
            route: 'by_hand',
            text_tier: null,
            also_for: [],
            needs: [],
            held_by: [],
          },
        },
      ],
      [
        securityTacticId,
        {
          ...makeRow(securityTacticId, ['open_source', 'appliance'], true, 'outreach'),
          title: 'Security package',
          sources: [],
          gates: [],
          lead_time_days: 0,
          effort_minutes: 5,
          playbook: {
            key: 'b2b.security_package',
            phase: 'weekly',
            route: 'api',
            text_tier: 'draft_ok',
            also_for: [],
            needs: [],
            held_by: [],
          },
        },
      ],
      [
        baseSiteId,
        {
          ...makeRow(baseSiteId, [], false, 'search'),
          title: 'Baseline site',
          sources: [],
          gates: [],
          lead_time_days: 0,
          effort_minutes: 10,
          playbook: {
            key: 'base.site',
            phase: 'before_launch',
            route: 'pull_request',
            text_tier: 'draft_ok',
            also_for: [],
            needs: [],
            held_by: [],
          },
        },
      ],
      [
        storeSpecificId,
        {
          ...makeRow(storeSpecificId, ['store_app'], false, 'stores'),
          title: 'Store specific',
          sources: [],
          gates: [],
          lead_time_days: 0,
          effort_minutes: 10,
          playbook: {
            key: 'store.apple_text',
            phase: 'before_launch',
            route: 'api',
            text_tier: 'draft_ok',
            also_for: [],
            needs: [],
            held_by: [],
          },
        },
      ],
    ]);
    types.answers({
      'venue.list': { items: [forum, network, outreachVenue] },
      'audience.list': { items: [] },
      'product.get': { type: 'open_source', created_at: '2026-12-01T00:00:00.000Z' },
      'product.profile_get': { profile: { state: 'confirmed', traits: [] } },
      'knowledge.list': ({ input }: { input: unknown }) =>
        (input as { kind?: string }).kind === 'tactic'
          ? ok({
              items: [
                makeRow(releaseTacticId, ['open_source'], true),
                makeRow(securityTacticId, ['open_source'], true, 'outreach'),
              ],
              next_cursor: null,
            })
          : ok({ items: [], next_cursor: null }),
      'knowledge.get': ({ input }: { input: unknown }) =>
        ok(details.get((input as { knowledge_item_id: string }).knowledge_item_id)),
    });
    const secItem = item({
      title: 'Send security package',
      surface: 'outreach',
      venue_id: outreachVenue.id,
      route: 'api',
      text_tier: 'draft_ok',
      standing_kind: null,
      knowledge_item_ids: [securityTacticId],
    });
    types.world.script('planner.plan', plan(secItem));
    const res = await types.run('planner', { passed_checks: passed, today: '2026-12-28' });
    expect(types.shown('planner.plan')).toContain('Done in audit: oss.releases');
    expect(types.shown('planner.plan')).not.toContain(`Id: ${releaseTacticId}`);
    expect(types.inputs('plan.item_propose')).toMatchObject([
      { title: 'Send security package', runs_how: 'yes_each' },
    ]);
    expect(res.result).toMatchObject({
      value: { left_out: [{ what: 'Release cadence tactic', why: expect.stringContaining('oss.releases') }] },
    });

    // When profile is null and product.type is null, treat as unconfirmed and keep base.* tactics.
    types.answers({
      'venue.list': { items: [forum, network] },
      'audience.list': { items: [] },
      'product.get': { type: null, traits: ['has_site'] },
      'product.profile_get': { profile: null },
      'knowledge.list': ({ input }: { input: unknown }) =>
        (input as { kind?: string }).kind === 'tactic'
          ? ok({
              items: [
                makeRow(baseSiteId, [], false, 'search'),
                makeRow(storeSpecificId, ['store_app'], false, 'stores'),
              ],
              next_cursor: null,
            })
          : ok({ items: [], next_cursor: null }),
      'knowledge.get': ({ input }: { input: unknown }) =>
        ok(details.get((input as { knowledge_item_id: string }).knowledge_item_id)),
    });
    types.world.script('planner.plan', plan(byHand));
    await types.run('planner', { today: '2026-12-28' });
    expect(types.shown('planner.plan')).toContain(`Id: ${baseSiteId}`);
    expect(types.shown('planner.plan')).not.toContain(`Id: ${storeSpecificId}`);
  });

  it('excludes store.pricing via playbook not_for and exempts launch effort from weekly_minutes while dropping weekly overflow bottom-up', async () => {
    const pricingId = id();
    const launchId = id();
    const docWeeklyId = id();
    const practiceWeeklyId = id();
    const bottomWeeklyId = id();
    const makeTactic = (
      itemId: string,
      key: string,
      phase: 'before_launch' | 'launch' | 'weekly',
      surface: string,
      evidence_strength: string,
      more = {},
    ) => ({
      id: itemId,
      version: 1,
      kind: 'tactic',
      surface,
      product_types: ['open_source'],
      state: 'live',
      title: key,
      summary: key,
      evidence_strength,
      confidence: 'medium',
      sources: [],
      last_verified_at: readAt,
      stale: false,
      gates: [],
      lead_time_days: 0,
      effort_minutes: 15,
      playbook: {
        key,
        phase,
        route: 'by_hand',
        text_tier: 'brief_only',
        also_for: [],
        needs: [],
        held_by: [],
      },
      ...more,
    });
    const details = new Map<string, ReturnType<typeof makeTactic>>([
      [
        pricingId,
        makeTactic(pricingId, 'store.pricing', 'before_launch', 'stores', 'documented', {
          product_types: ['store_app'],
          playbook: {
            key: 'store.pricing',
            phase: 'before_launch',
            route: 'by_hand',
            text_tier: null,
            also_for: [],
            needs: [],
            not_for: ['launched'],
            held_by: [],
          },
        }),
      ],
      [
        launchId,
        makeTactic(launchId, 'oss.show_hn', 'launch', 'communities', 'documented', { effort_minutes: 60 }),
      ],
      [
        docWeeklyId,
        makeTactic(docWeeklyId, 'oss.doc_weekly', 'weekly', 'communities', 'documented', {
          effort_minutes: 20,
        }),
      ],
      [
        practiceWeeklyId,
        makeTactic(practiceWeeklyId, 'oss.practice_weekly', 'weekly', 'communities', 'practitioner', {
          effort_minutes: 20,
        }),
      ],
      [
        bottomWeeklyId,
        makeTactic(bottomWeeklyId, 'oss.bottom_weekly', 'weekly', 'outreach', 'documented', {
          effort_minutes: 20,
        }),
      ],
    ]);
    types.answers({
      'venue.list': { items: [forum, network] },
      'audience.list': { items: [] },
      'product.get': { type: 'open_source', weekly_minutes: 25, traits: ['launched'] },
      'product.profile_get': { profile: { state: 'confirmed', traits: ['launched'] } },
      'knowledge.list': ({ input }: { input: unknown }) =>
        (input as { kind?: string }).kind === 'tactic'
          ? ok({
              items: [...details.values()].map(
                ({ gates: _g, lead_time_days: _l, effort_minutes: _e, playbook: _p, ...row }) => ({
                  ...row,
                  sources: 0,
                }),
              ),
              next_cursor: null,
            })
          : ok({ items: [], next_cursor: null }),
      'knowledge.get': ({ input }: { input: unknown }) =>
        ok(details.get((input as { knowledge_item_id: string }).knowledge_item_id)),
    });
    const launchItem = {
      ...byHand,
      title: 'Show HN launch',
      knowledge_item_ids: [launchId],
      effort_minutes: 60,
    };
    const docWeekly = {
      ...byHand,
      title: 'Doc weekly',
      knowledge_item_ids: [docWeeklyId],
      effort_minutes: 20,
    };
    const practiceWeekly = {
      ...byHand,
      title: 'Practice weekly',
      knowledge_item_ids: [practiceWeeklyId],
      effort_minutes: 20,
    };
    const bottomWeekly = {
      ...byHand,
      title: 'Bottom weekly',
      surface: 'outreach',
      knowledge_item_ids: [bottomWeeklyId],
      effort_minutes: 20,
    };
    types.world.script('planner.plan', plan(launchItem, docWeekly, practiceWeekly, bottomWeekly));
    const { result } = await types.run('planner', { today: '2026-12-28' });
    expect(types.shown('planner.plan')).not.toContain('store.pricing');
    expect(types.inputs('plan.item_propose').map(({ title }) => title)).toEqual([
      'Show HN launch',
      'Doc weekly',
    ]);
    expect(result).toMatchObject({
      value: {
        left_out: expect.arrayContaining([
          expect.objectContaining({ what: 'Bottom weekly' }),
          expect.objectContaining({ what: 'Practice weekly' }),
        ]),
      },
    });
  });

  it('counts passed ISO gate dates toward the 15-item active cap and exempts strictly future dates', async () => {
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
    });
    const active = Array.from({ length: 15 }, (_, index) =>
      item({
        title: `Active ${index + 1}`,
        venue_id: repo.id,
        route: 'pull_request',
        standing_kind: null,
        effort_minutes: 0,
      }),
    );
    const pastGated = item({
      title: 'Past gate item',
      venue_id: repo.id,
      route: 'pull_request',
      standing_kind: null,
      effort_minutes: 0,
      gates: [{ gate: 'Date passed', opens: '2026-12-01' }],
    });
    const futureGated = item({
      title: 'Future gate item',
      venue_id: repo.id,
      route: 'pull_request',
      standing_kind: null,
      effort_minutes: 0,
      gates: [{ gate: 'Future date', opens: '2027-02-01' }],
    });
    types.world.script('planner.plan', plan(...active, pastGated, futureGated));
    const { result } = await types.run('planner', { today: '2026-12-28' });
    const titles = types.inputs('plan.item_propose').map(({ title }) => title);
    expect(titles).toHaveLength(16);
    expect(titles).toContain('Future gate item');
    expect(titles).not.toContain('Past gate item');
    expect(result).toMatchObject({
      value: { left_out: [{ what: 'Past gate item', why: expect.stringContaining('15-item cap') }] },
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

  it('auto-satisfies base.collect when Search Console, Analytics, and Bing Webmaster are healthy', async () => {
    const collectId = id();
    const collectRow = {
      id: collectId,
      version: 1,
      kind: 'tactic',
      surface: 'measure',
      product_types: ['open_source'],
      state: 'live',
      title: 'Connect Search Console, Bing Webmaster Tools and Analytics',
      summary: 'Connect collectors.',
      evidence_strength: 'documented',
      confidence: 'high',
      sources: 0,
      last_verified_at: readAt,
      stale: false,
      fits_your_products: true,
      say: [],
    };
    const collectDetail = {
      ...collectRow,
      sources: [],
      gates: [],
      lead_time_days: 28,
      effort_minutes: 15,
      playbook: {
        key: 'base.collect',
        phase: 'before_launch',
        route: null,
        text_tier: null,
        also_for: [],
        needs: [],
        held_by: [],
      },
    };
    types.answers({
      'venue.list': { items: [forum, network] },
      'audience.list': { items: [] },
      'product.get': { type: 'open_source', created_at: '2026-12-01T00:00:00.000Z' },
      'product.profile_get': { profile: { state: 'confirmed', traits: [] } },
      'connection.list': {
        items: [
          {
            provider: 'google_search_console',
            state: 'healthy',
            label: '',
            access: { credential: 'oauth', can_write: false, scopes: [], set_at: readAt },
          },
          {
            provider: 'google_analytics',
            state: 'healthy',
            label: '',
            access: { credential: 'oauth', can_write: false, scopes: [], set_at: readAt },
          },
          {
            provider: 'bing_webmaster',
            state: 'healthy',
            label: 'Bing',
            access: { credential: 'api_key', can_write: false, scopes: [], set_at: readAt },
          },
        ],
      },
      'knowledge.list': ({ input }: { input: unknown }) =>
        (input as { kind?: string }).kind === 'tactic'
          ? ok({ items: [collectRow], next_cursor: null })
          : ok({ items: [], next_cursor: null }),
      'knowledge.get': () => ok(collectDetail),
    });
    types.world.script('planner.plan', plan(byHand));
    const res = await types.run('planner', { today: '2026-12-28' });
    const prompt = types.shown('planner.plan');
    expect(prompt).toContain('Connected integrations and permissions');
    expect(prompt).toContain('google_search_console');
    expect(prompt).toContain('Done in audit: base.collect');
    expect(prompt).not.toContain(`Id: ${collectId}`);
    expect(res.result).toMatchObject({
      value: {
        left_out: expect.arrayContaining([
          expect.objectContaining({
            what: 'Connect Search Console, Bing Webmaster Tools and Analytics',
            why: expect.stringContaining('base.collect'),
          }),
        ]),
      },
    });
  });

  it('accepts browser route with draft_ok text_tier when venue has posts_as_you enabled', async () => {
    const autopostVenue = {
      id: id(),
      name: 'r/macapps',
      text_tier: 'assisted_draft',
      post_route: 'by_hand',
      reply_route: 'by_hand',
      posts_as_you: true,
    };
    types.answers({ 'venue.list': { items: [autopostVenue] }, 'audience.list': { items: [] } });
    const autoItem = item({
      title: 'Introduce app on r/macapps',
      venue_id: autopostVenue.id,
      route: 'browser',
      text_tier: 'draft_ok',
      standing_kind: 'browser_post',
      is_optional: false,
    });
    types.world.script('planner.plan', plan(autoItem));
    await types.run('planner', {});
    expect(types.world.asked('planner.plan')).toHaveLength(1);
    expect(types.inputs('plan.item_propose')).toMatchObject([
      {
        title: 'Introduce app on r/macapps',
        route: 'browser',
        text_tier: 'draft_ok',
        standing_kind: 'browser_post',
      },
    ]);
  });

  it('continues recording remaining items and attaches left_out to the first accepted proposal when one refuses', async () => {
    given();
    const first = item({ title: 'Refused item', venue_id: network.id });
    const second = item({ title: 'Kept item', venue_id: network.id });
    let seen = 0;
    types.answers({
      'plan.item_propose': () => {
        seen += 1;
        if (seen === 1) {
          return { status: 'refused', refusal: { reason: 'invalid', next: { text: 'Bad field.' } } };
        }
        return ok({ id: id() });
      },
    });
    types.world.script('planner.plan', {
      output: {
        items: [first, second],
        withdrawn: [],
        left_out: [{ what: 'Skipped tactic', why: 'Not eligible.' }],
        research_needed: [],
      },
    });
    const run = await types.run('planner', {});
    expect(run.run.state).toBe('done');
    expect(types.inputs('plan.item_propose')).toMatchObject([
      { title: 'Refused item', left_out: [{ what: 'Skipped tactic', why: 'Not eligible.' }] },
      { title: 'Kept item', left_out: [{ what: 'Skipped tactic', why: 'Not eligible.' }] },
    ]);
  });
});
