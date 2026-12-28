import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, people, type TestApp, tidewater } from '@superseo/api/testing';
import type { ObservabilityLevel } from '@superseo/api-contract/manifest/guardrails';
import type { MainData } from '@superseo/api-contract/ops';
import { type JsonValue, json } from '@superseo/db';
import { buildApproval, buildDraft } from '@superseo/testing/builders/draft';
import {
  buildKnowledgeItem,
  buildKnowledgeSource,
  buildKnowledgeSupport,
  buildKnowledgeVersion,
  buildLearningProposal,
  buildOrgKnowledgePref,
  buildOrgLesson,
  buildPlaybookVersion,
} from '@superseo/testing/builders/knowledge_agents';
import { buildCampaign, buildPlan, buildPlanItem, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct, buildProductProfile } from '@superseo/testing/builders/product';
import { buildVenue } from '@superseo/testing/builders/venue';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { holdVetoed } from '../../../src/domain/knowledge/index.ts';
import { asJob } from '../../../src/domain/machines/call.ts';
import { deskFor, follow } from '../../../src/domain/release/desk.ts';
import { conforms } from '../../conforms.ts';

let app: TestApp;
const org_id = codonic.id;
const day = 86_400_000;
/** The refusal of what has another state: it names the state. */
const isNow = (state: string) => ({
  reason: 'state',
  next: { text: expect.stringContaining(`It is ${state}. `) },
});
const missing = '00000000-0000-4000-8000-000000000001';
const stored = (value: JsonValue) => json(value) as never;
const ago = (days: number) => new Date(app.clock.now().getTime() - days * day);

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const setLevel = (level_ceiling: ObservabilityLevel, overrides: Record<string, string> = {}) =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx
      .updateTable('org_settings')
      .set({ level_ceiling, level_ceiling_overrides: json(overrides) })
      .where('org_id', '=', org_id)
      .execute(),
  );
beforeEach(() => setLevel('full'));

/** A product with its plan, and items of it that rest on knowledge. */
async function withPlan(type = 'store_app') {
  const product = await buildProduct(app.build, { org_id, type });
  const plan = await buildPlan(app.build, { org_id, product_id: product.id });
  const uses = (id: string, more: Partial<Parameters<typeof buildPlanItem>[1]> = {}) =>
    buildPlanItem(app.build, {
      org_id,
      product_id: product.id,
      plan_id: plan.id,
      knowledge_item_ids: [id],
      ...more,
    });
  return { product, uses };
}
const idsOf = ({ items }: { items: readonly { id: string }[] }) => items.map(({ id }) => id);
const list = (input: Record<string, unknown> = {}) =>
  app.as.viewer.ok('knowledge.list', { limit: 200, ...input } as never) as Promise<
    MainData<'knowledge.list'>
  >;
const get = (knowledge_item_id: string) => app.as.viewer.ok('knowledge.get', { knowledge_item_id });
const hidden = (subject: string, level_needed: string) => ({ subject, level_needed });

const anItem = async () => ({ knowledge_item_id: (await buildKnowledgeItem(app.build)).id });
const forAProduct = async () => ({
  ...(await anItem()),
  product_id: (await buildProduct(app.build, { org_id })).id,
});
conforms(
  'main',
  'knowledge',
  () => app,
  {
    'knowledge.list': () => ({}),
    'knowledge.get': anItem,
    'knowledge.search': () => ({ words: 'store links' }),
    'knowledge.used_by': async (app) => {
      const { knowledge_item_id } = await anItem();
      const product = await buildProduct(app.build, { org_id });
      const plan = await buildPlan(app.build, { org_id, product_id: product.id });
      await buildPlanItem(app.build, {
        org_id,
        product_id: product.id,
        plan_id: plan.id,
        knowledge_item_ids: [knowledge_item_id],
      });
      return { knowledge_item_id };
    },
    'knowledge.pin': forAProduct,
    'knowledge.veto': async () => ({ ...(await forAProduct()), reason: 'It did not hold here' }),
    'knowledge.clear': async (app) => {
      const input = await forAProduct();
      await app.as.member.ok('knowledge.pin', input);
      return input;
    },
  },
  // An item of the shared knowledge is the platform's, and every organization can name it.
  { shared: ['knowledge.get', 'knowledge.used_by'] },
);

describe('knowledge.list', () => {
  test('answers an item with its evidence, its dates, its use and the own say', async () => {
    const { product, uses } = await withPlan('appliance');
    const item = await buildKnowledgeItem(app.build, {
      title: 'Tag every store link',
      summary: 'One token for each channel.',
      surface: 'stores',
      product_types: ['appliance'],
      confidence: 'medium',
      last_verified_at: ago(100),
      verify_due_at: ago(10),
      state: 'due',
    });
    await buildKnowledgeSource(app.build, { item_id: item.id });
    await buildKnowledgeSource(app.build, { item_id: item.id });
    await uses(item.id);
    await uses(item.id, { state: 'withdrawn' });
    await buildOrgLesson(app.build, { org_id, knowledge_item_id: item.id });
    await buildOrgKnowledgePref(app.build, {
      org_id,
      item_id: item.id,
      product_id: product.id,
      kind: 'veto',
      reason: 'Not before launch',
      set_by: people.dana.membershipId,
    });
    await buildOrgKnowledgePref(app.build, { org_id: tidewater.id, item_id: item.id });
    const { items } = await list({ surface: 'stores' });
    expect(items.filter(({ id }) => id === item.id)).toEqual([
      {
        id: item.id,
        version: 1,
        kind: 'tactic',
        surface: 'stores',
        product_types: ['appliance'],
        state: 'due',
        title: 'Tag every store link',
        summary: 'One token for each channel.',
        evidence_strength: 'documented',
        confidence: 'medium',
        sources: 2,
        last_verified_at: ago(100).toISOString(),
        verify_due_at: ago(10).toISOString(),
        stale: true,
        effective_on: null,
        change: { how: 'added', at: item.created_at.toISOString(), fields: [] },
        fits_your_products: true,
        used_by: { plan_items: 1, lessons: 1 },
        say: [
          {
            id: expect.any(String),
            kind: 'veto',
            product: { id: product.id, name: product.name },
            reason: 'Not before launch',
            set_by: { id: people.dana.membershipId, name: 'Dana Reyes', via: null },
            set_at: app.clock.now().toISOString(),
          },
        ],
      },
    ]);
  });

  test('filters by surface, type, kind and the own say, and leaves out what is retired', async () => {
    const wanted = await buildKnowledgeItem(app.build, {
      surface: 'outreach',
      product_types: ['desktop_plugin'],
      kind: 'warning',
    });
    const forAll = await buildKnowledgeItem(app.build, { surface: 'outreach' });
    const other = await buildKnowledgeItem(app.build, {
      surface: 'outreach',
      product_types: ['open_source'],
    });
    const retired = await buildKnowledgeItem(app.build, { surface: 'outreach', state: 'retired' });
    await buildOrgKnowledgePref(app.build, { org_id, item_id: other.id });
    const sorted = async (input: Record<string, unknown>) =>
      idsOf(await list({ surface: 'outreach', ...input })).sort();
    expect(await sorted({})).toEqual([wanted.id, forAll.id, other.id].sort());
    expect(await sorted({ product_type: 'desktop_plugin' })).toEqual([wanted.id, forAll.id].sort());
    expect(await sorted({ kind: 'warning' })).toEqual([wanted.id]);
    expect(await sorted({ mine: true })).toEqual([other.id]);
    // A veto of what was retired since still stands, and is counted, so it is listed.
    await buildOrgKnowledgePref(app.build, { org_id, item_id: retired.id, kind: 'veto' });
    expect(await sorted({ mine: true })).toEqual([other.id, retired.id].sort());
    expect(await sorted({ mine: true, states: ['live'] })).toEqual([other.id]);
    expect(await sorted({ states: ['retired'] })).toEqual([retired.id]);
  });

  test('has the strongest and most used first, in pages', async () => {
    const { uses } = await withPlan();
    const make = (evidence_strength: string) =>
      buildKnowledgeItem(app.build, { surface: 'measure', evidence_strength });
    const weak = await make('practitioner');
    const unused = await make('measured');
    const used = await make('measured');
    const strong = await make('documented');
    await uses(used.id);
    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ surface: 'measure', limit: 1, ...(cursor === undefined ? {} : { cursor }) });
      expect(page.items).toHaveLength(1);
      seen.push(...idsOf(page));
      cursor = page.next_cursor ?? undefined;
    } while (cursor !== undefined);
    expect(seen).toEqual([strong.id, used.id, unused.id, weak.id]);
    expect(await app.as.viewer.refused('knowledge.list', { cursor: 'nonsense' })).toMatchObject({
      reason: 'invalid',
      field: 'cursor',
    });
  });

  test('says what changed since a day, the retired ones too, the newest first and in pages', async () => {
    const surface = 'knowledge';
    const old = { surface, created_at: ago(60) };
    await buildKnowledgeItem(app.build, old);
    const added = await buildKnowledgeItem(app.build, { surface, created_at: ago(4) });
    const changed = await buildKnowledgeItem(app.build, { ...old, version: 2 });
    await buildKnowledgeVersion(app.build, {
      item_id: changed.id,
      version: 2,
      created_at: ago(3),
      diff: stored({
        statement: { before: 'One', after: 'Two' },
        confidence: { before: 'high', after: 'low' },
      }),
    });
    const verified = await buildKnowledgeItem(app.build, { ...old, last_verified_at: ago(2) });
    const retired = await buildKnowledgeItem(app.build, { ...old, state: 'retired', retired_at: ago(1) });
    const since = { surface, changed_since: ago(30).toISOString() };
    const { items } = await list(since);
    expect(items.map(({ id, change }) => [id, change])).toEqual([
      [retired.id, { how: 'retired', at: ago(1).toISOString(), fields: [] }],
      [verified.id, { how: 'verified', at: ago(2).toISOString(), fields: [] }],
      [changed.id, { how: 'changed', at: ago(3).toISOString(), fields: ['confidence', 'statement'] }],
      [added.id, { how: 'added', at: ago(4).toISOString(), fields: [] }],
    ]);
    const first = await list({ ...since, limit: 3 });
    const second = await list({ ...since, limit: 3, cursor: first.next_cursor });
    expect([...idsOf(first), ...idsOf(second)]).toEqual(idsOf({ items }));
    expect(second.next_cursor).toBeNull();
  });

  test('counts what is in use, whatever the filters', async () => {
    const { numbers: before } = await list({ surface: 'oss' });
    await buildProduct(app.build, { org_id, type: 'browser_extension' });
    const item = await buildKnowledgeItem(app.build, {
      product_types: ['browser_extension'],
      evidence_strength: 'vendor_published',
      last_verified_at: ago(5),
    });
    await buildKnowledgeItem(app.build, { state: 'due', last_verified_at: ago(120) });
    await buildKnowledgeItem(app.build, { state: 'retired' });
    await buildOrgKnowledgePref(app.build, { org_id, item_id: item.id });
    const { numbers } = await list({ surface: 'oss' });
    const evidence = (one: typeof numbers) => one.by_evidence as Record<string, number>;
    expect(numbers).toEqual({
      total: before.total + 2,
      for_your_products: before.for_your_products + 2,
      pinned: before.pinned + 1,
      vetoed: before.vetoed,
      by_evidence: {
        ...evidence(before),
        vendor_published: (evidence(before).vendor_published ?? 0) + 1,
        documented: (evidence(before).documented ?? 0) + 1,
      },
      verified_in_90_days: Number(before.verified_in_90_days) + 1,
      stale: Number(before.stale) + 1,
    });
  });

  test('reads the use and the say of one product, and no other product', async () => {
    const pad = await withPlan();
    const lamp = await withPlan();
    const item = await buildKnowledgeItem(app.build, { surface: 'answers' });
    await pad.uses(item.id);
    await lamp.uses(item.id);
    await lamp.uses(item.id);
    await buildOrgKnowledgePref(app.build, { org_id, item_id: item.id, product_id: lamp.product.id });
    const rowFor = async (call: Promise<MainData<'knowledge.list'>>) =>
      (await call).items.find(({ id }) => id === item.id);
    const ofPad = { used_by: { plan_items: 1 }, say: [] };
    expect(await rowFor(list({ product_id: pad.product.id }))).toMatchObject(ofPad);
    const agent = app.platformAgent('supervisor', { productId: pad.product.id });
    expect(await rowFor(agent.ok('knowledge.list', { limit: 200 }))).toMatchObject(ofPad);
    expect(await rowFor(list())).toMatchObject({ used_by: { plan_items: 3 }, say: [{ kind: 'pin' }] });
    expect(await app.as.viewer.refused('knowledge.list', { product_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('what the level shows', () => {
  const make = async () => {
    const { uses } = await withPlan('business_platform');
    const title = `T${randomUUID()}`;
    const one = (more: Parameters<typeof buildKnowledgeItem>[1] = {}) =>
      buildKnowledgeItem(app.build, { title, summary: 'In short.', statement: 'All of it.', ...more });
    const used = await one({ product_types: ['appliance'] });
    await uses(used.id);
    const pinned = await one({ product_types: ['desktop_plugin'] });
    await buildOrgKnowledgePref(app.build, { org_id, item_id: pinned.id });
    const fits = await one({ product_types: ['business_platform'] });
    await buildKnowledgeSource(app.build, { item_id: fits.id, quote: 'The page says so.' });
    return { used, pinned, fits };
  };
  const seen = async (made: Awaited<ReturnType<typeof make>>) => {
    const ids = new Set(idsOf(await list()));
    return Object.entries(made)
      .filter(([, { id }]) => ids.has(id))
      .map(([name]) => name);
  };

  test('Outcomes: the title and the summary of what the own plans use, and the own say', async () => {
    const made = await make();
    await setLevel('outcomes');
    expect(await seen(made)).toEqual(['used', 'pinned']);
    const search = await app.as.viewer.ok('knowledge.search', { words: made.used.title, limit: 50 });
    expect(idsOf(search)).toContain(made.used.id);
    expect(idsOf(search)).not.toContain(made.fits.id);
    const read = hidden('shared_knowledge', 'read');
    const answer = await app.as.viewer.call('knowledge.get', { knowledge_item_id: made.used.id });
    expect(answer).toMatchObject({
      status: 'ok',
      data: { title: made.used.title, summary: 'In short.', statement: read, sources: read },
      placeholder: expect.arrayContaining([
        read,
        hidden('shared_knowledge', 'full'),
        hidden('platform_learning', 'full'),
      ]),
    });
    expect(await get(made.pinned.id)).toMatchObject({
      title: hidden('shared_knowledge', 'summaries'),
      say: [{ kind: 'pin' }],
    });
  });

  test('Summaries: every item for the product types, with no source and no quote', async () => {
    const made = await make();
    await setLevel('summaries');
    expect(await seen(made)).toEqual(['used', 'pinned', 'fits']);
    const other = await buildKnowledgeItem(app.build, { product_types: ['desktop_plugin'] });
    expect(idsOf(await list())).not.toContain(other.id);
    const answer = await app.as.viewer.call('knowledge.get', { knowledge_item_id: made.fits.id });
    expect(answer).toMatchObject({
      data: { title: made.fits.title, sources: hidden('shared_knowledge', 'read') },
    });
    expect(JSON.stringify(answer)).not.toContain('The page says so.');
    const keyed = await buildKnowledgeItem(app.build, {
      product_types: ['business_platform'],
      title: `Keyed${randomUUID()}`,
      key: `business.key_${app.build.next()}`,
    });
    const { items } = await app.as.viewer.ok('knowledge.search', { words: made.fits.title, limit: 50 });
    expect(items.find(({ id }) => id === made.fits.id)).toMatchObject({
      title: made.fits.title,
      key: null,
      statement: hidden('shared_knowledge', 'read'),
    });
    const keyedSearch = await app.as.viewer.ok('knowledge.search', { words: keyed.title, limit: 50 });
    expect(keyedSearch.items.find(({ id }) => id === keyed.id)).toMatchObject({
      title: keyed.title,
      key: hidden('shared_knowledge', 'read'),
      statement: hidden('shared_knowledge', 'read'),
    });
    expect(JSON.stringify(keyedSearch)).not.toContain(keyed.key);
    expect(idsOf(await app.as.viewer.ok('knowledge.search', { limit: 50 }))).not.toContain(other.id);
  });

  test('an item for other products has no title before Read, whoever asks for it by its id', async () => {
    const other = await buildKnowledgeItem(app.build, {
      product_types: ['desktop_plugin'],
      needs: ['a_trait_of_nobody'],
      title: 'For somebody else',
      summary: 'Not theirs.',
    });
    for (const level of ['outcomes', 'summaries'] as const) {
      await setLevel(level);
      const answer = await app.as.viewer.call('knowledge.get', { knowledge_item_id: other.id });
      const read = hidden('shared_knowledge', 'read');
      expect(answer).toMatchObject({ data: { title: read, summary: read } });
      expect(JSON.stringify(answer)).not.toContain('For somebody else');
    }
    await setLevel('read');
    expect(await get(other.id)).toMatchObject({ title: 'For somebody else' });
  });

  test('below Read neither the order nor the cursor tells how strong the evidence is', async () => {
    const surface = 'measure';
    const { uses } = await withPlan();
    const strong = await buildKnowledgeItem(app.build, { surface, evidence_strength: 'documented' });
    const weak = await buildKnowledgeItem(app.build, { surface, evidence_strength: 'practitioner' });
    for (const _ of [1, 2, 3]) await uses(weak.id);
    for (const _ of [1, 2]) await uses(strong.id);
    await setLevel('outcomes');
    const first = await list({ surface, limit: 1 });
    expect(idsOf(first)).toEqual([weak.id]);
    const place = JSON.parse(Buffer.from(first.next_cursor ?? '', 'base64url').toString());
    expect(place).toEqual([0, 3, weak.id]);
    expect(idsOf(await list({ surface, limit: 1, cursor: first.next_cursor }))).toEqual([strong.id]);
    await setLevel('read');
    expect(idsOf(await list({ surface, limit: 1 }))).toEqual([strong.id]);
  });

  test('Read: the whole item with its sources. Full: its versions and the support', async () => {
    const { fits } = await make();
    await buildKnowledgeItem(app.build);
    await setLevel('read');
    const answer = await app.as.viewer.call('knowledge.get', { knowledge_item_id: fits.id });
    expect(answer).toMatchObject({
      data: {
        statement: 'All of it.',
        sources: [{ source_kind: 'documented' }],
        support: hidden('platform_learning', 'full'),
        versions: hidden('shared_knowledge', 'full'),
      },
      outside: [{ text: 'The page says so.' }],
    });
    await setLevel('full');
    expect(await get(fits.id)).toMatchObject({ support: { supports: 0, contradicts: 0 }, versions: [] });
  });

  test('the wording of the playbooks has a subject of its own', async () => {
    const item = await buildKnowledgeItem(app.build, { key: `row.${app.build.next()}` });
    await setLevel('full', { playbooks: 'summaries' });
    expect(await get(item.id)).toMatchObject({ statement: '', playbook: hidden('playbooks', 'read') });
  });
});

describe('knowledge.get', () => {
  test('answers the sources, the playbooks that hold it, its versions and what results say', async () => {
    const by = await buildKnowledgeItem(app.build, { title: 'What came after' });
    const item = await buildKnowledgeItem(app.build, {
      key: 'store.links',
      version: 2,
      statement: 'Now this.',
      works_when: 'There is a store.',
      fails_when: 'There is none.',
      gates: stored(['The listing is live']),
      phase: 'weekly',
      route: 'api',
      text_tier: 'draft_ok',
      effort_minutes: 20,
      state: 'retired',
      retired_at: ago(1),
      retired_reason: 'merged',
      retired_note: 'Said twice',
      superseded_by: by.id,
    });
    const quoted = await buildKnowledgeSource(app.build, {
      item_id: item.id,
      url: 'https://store.example/rules',
      publisher: 'The store',
      source_date: '2026-10-01',
      opened: true,
      quote: 'Links may carry a token.',
    });
    await buildKnowledgeSource(app.build, { item_id: item.id, read_on: '2026-12-01' });
    await buildKnowledgeVersion(app.build, {
      item_id: item.id,
      version: 1,
      created_at: ago(9),
      content: stored({ statement: 'First this.' }),
    });
    await buildKnowledgeVersion(app.build, {
      item_id: item.id,
      version: 2,
      created_at: ago(5),
      diff: stored({
        statement: { before: 'First this.', after: 'Now this.' },
        sources: {
          before: [],
          after: [{ url: 'https://store.example/rules', quote: 'Links may carry a token.' }],
        },
      }),
      content: stored({ statement: 'Now this.' }),
    });
    await buildPlaybookVersion(app.build, {
      state: 'live',
      version: 4,
      catalog_rows: stored([{ knowledge_item_id: item.id, version: 1 }]),
    });
    for (const direction of ['supports', 'supports', 'contradicts']) {
      await buildKnowledgeSupport(app.build, { item_id: item.id, direction });
    }
    const answer = await app.as.viewer.call('knowledge.get', { knowledge_item_id: item.id });
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        state: 'retired',
        statement: 'Now this.',
        works_when: 'There is a store.',
        fails_when: 'There is none.',
        gates: ['The listing is live'],
        effort_minutes: 20,
        sources: [
          {
            url: 'https://store.example/rules',
            publisher: 'The store',
            source_date: '2026-10-01',
            read_on: '2027-01-12',
            opened: true,
            quoted_as: `knowledge_source ${quoted.id}`,
          },
          { read_on: '2026-12-01', quoted_as: null },
        ],
        retired: {
          at: ago(1).toISOString(),
          reason: 'merged',
          note: 'Said twice',
          replaced_by: { id: by.id, title: 'What came after' },
        },
        results: 'early_results',
        support: { supports: 2, contradicts: 1 },
        playbook: {
          key: 'store.links',
          phase: 'weekly',
          route: 'api',
          text_tier: 'draft_ok',
          held_by: [{ product_type: 'store_app', version: 4, item_version: 1, text: 'First this.' }],
        },
        versions: [
          {
            version: 2,
            at: ago(5).toISOString(),
            came_from: 'start',
            changes: [
              { field: 'statement', before: 'First this.', after: 'Now this.' },
              { field: 'sources', before: [], after: ['https://store.example/rules'] },
            ],
            content: { statement: 'Now this.' },
          },
          { version: 1, changes: [], content: { statement: 'First this.' } },
        ],
      },
      outside: [
        { from: 'The store', source: `knowledge_source ${quoted.id}`, text: 'Links may carry a token.' },
      ],
      show: { result: { screen: 'Knowledge', params: { item: item.id } } },
    });
    expect(JSON.stringify(answer.status === 'ok' ? answer.data : null)).not.toContain('may carry a token');
    await buildKnowledgeSupport(app.build, { item_id: item.id });
    expect(await get(item.id)).toMatchObject({ results: 'several_organizations' });
  });

  test('says where each version came from, and nothing else of the proposal', async () => {
    const { id } = await buildKnowledgeItem(app.build, { version: 7 });
    const from = { state: 'approved', knowledge_item_id: id, kind: 'edit', decision_reason: 'Secret words' };
    const proposals = [];
    for (const more of [
      { origin: 'verify' },
      { origin: 'triggered' },
      { origin: 'admin' },
      { origin: 'admin', kind: 'dated_change' },
    ])
      proposals.push((await buildLearningProposal(app.build, { ...from, ...more })).id);
    // The third one was rolled back: it made a second version of the item.
    for (const [n, proposal_id] of [null, ...proposals, proposals[2]].entries())
      await buildKnowledgeVersion(app.build, { item_id: id, version: n + 1, proposal_id });
    const answer = await get(id);
    expect((answer.versions as { came_from: string }[]).map(({ came_from }) => came_from)).toEqual([
      'rollback',
      'dated',
      'admin',
      'results',
      'research',
      'start',
    ]);
    expect(JSON.stringify(answer)).not.toContain('Secret words');
    expect(JSON.stringify(answer)).not.toContain(proposals[0]);
  });

  test('is no row of a playbook without a key, and says nothing of results where there are none', async () => {
    const { id } = await buildKnowledgeItem(app.build);
    expect(await get(id)).toMatchObject({ playbook: null, results: null, retired: null, sources: [] });
    expect(await app.as.viewer.refused('knowledge.get', { knowledge_item_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('knowledge.search', () => {
  const search = (input: Record<string, unknown>) =>
    app.as.viewer.ok('knowledge.search', input as never) as Promise<MainData<'knowledge.search'>>;

  test('finds by words, with the pinned first, and never a vetoed or a retired one', async () => {
    const word = `zephyr${app.build.next()}`;
    const { product } = await withPlan();
    const make = (more: Parameters<typeof buildKnowledgeItem>[1] = {}) =>
      buildKnowledgeItem(app.build, { title: `${word} links`, statement: 'Do it.', ...more });
    const near = await make({ statement: `${word} ${word} links` });
    const pinned = await make({ surface: 'stores' });
    const vetoed = await make();
    await make({ state: 'retired' });
    await make({ product_types: ['appliance'] });
    await buildOrgKnowledgePref(app.build, { org_id, item_id: pinned.id, product_id: product.id });
    await buildOrgKnowledgePref(app.build, { org_id, item_id: vetoed.id, kind: 'veto' });
    const found = await search({ words: word, product_id: product.id });
    expect(found.items.map(({ id, pinned }) => [id, pinned])).toEqual([
      [pinned.id, true],
      [near.id, false],
    ]);
    expect(found.items[1]).toMatchObject({ version: 1, state: 'live', statement: `${word} ${word} links` });
    expect(idsOf(await search({ query: word, product_id: product.id }))).toEqual([pinned.id, near.id]);
    expect(idsOf(await search({ words: word, surface: 'stores' }))).toEqual([pinned.id]);
    expect(idsOf(await search({ words: word, product_type: 'store_app', limit: 1 }))).toHaveLength(1);
    expect(await app.other.ok('knowledge.search', { words: word, limit: 50 })).toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ id: vetoed.id, say: [] })]),
    });
  });

  test('takes a kind with no words, and a product alone', async () => {
    const dated = await buildKnowledgeItem(app.build, {
      kind: 'dated_change',
      effective_on: '2027-03-01',
      surface: 'communities',
    });
    const { items, searched_by } = await search({ kind: 'dated_change', words: '' });
    expect(searched_by).toBeNull();
    expect(items).toMatchObject([{ id: dated.id, kind: 'dated_change', effective_on: '2027-03-01' }]);
  });

  test('finds what is known about a place', async () => {
    const name = `Quill${app.build.next()}`;
    const venue = await buildVenue(app.build, { name, network: `net-${app.build.next()}` });
    const item = await buildKnowledgeItem(app.build, { title: `Answer first on ${name}` });
    expect(idsOf(await search({ venue_id: venue.id, words: '' }))).toContain(item.id);
    expect(await app.as.viewer.refused('knowledge.search', { venue_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });

  test('goes by meaning, and by the words where no model can make a vector now', async () => {
    const { gemini } = app.fakes.providers;
    const before = gemini.embedded.length;
    expect((await search({ words: 'anything at all' })).searched_by).toBe('meaning');
    expect(gemini.embedded.slice(before)).toEqual([['anything at all']]);
    const item = await buildKnowledgeItem(app.build, { title: 'A lighthouse keeper' });
    gemini.setKeyAccepted(false);
    const found = await search({ words: 'lighthouse' });
    gemini.setKeyAccepted(true);
    // What is pinned comes first, whatever was looked for.
    expect(found.searched_by).toBe('words');
    expect(found.items.filter(({ pinned }) => !pinned).map(({ id }) => id)).toEqual([item.id]);
  });

  test('goes by the words whatever keeps the model from a vector', async () => {
    const { gemini } = app.fakes.providers;
    const item = await buildKnowledgeItem(app.build, { title: 'A porcupine census' });
    const byWords = async () => {
      const { items, searched_by } = await search({ words: 'porcupine' });
      expect(searched_by).toBe('words');
      expect(items.filter(({ pinned }) => !pinned).map(({ id }) => id)).toEqual([item.id]);
    };
    for (const kind of ['bad_request', 'refused'] as const) {
      gemini.fail('embed.text', kind);
      await byWords();
    }
    await app.build.row('budgets', { org_id, subject: 'organization', period: 'month', amount_micros: 0 });
    await byWords();
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.deleteFrom('budgets').where('org_id', '=', org_id).execute(),
    );
  });

  test('applies by type or by a trait, and only where the product has every trait it needs', async () => {
    const word = `osprey${app.build.next()}`;
    const make = (more: Parameters<typeof buildKnowledgeItem>[1]) =>
      buildKnowledgeItem(app.build, { title: `${word} rows`, surface: 'stores', ...more });
    const type = await make({ product_types: ['store_app'] });
    const trait = await make({ product_types: ['desktop_plugin'], also_for: ['direct_download'] });
    const has = await make({ product_types: ['store_app'], needs: ['ios', 'freemium'] });
    const lacks = await make({ product_types: ['store_app'], needs: ['android'] });
    const forAll = await make({ product_types: [], needs: ['android'] });
    const both = await make({ product_types: ['desktop_plugin'], also_for: ['ios'], needs: ['android'] });
    // The name of a type is no trait.
    const named = await make({ product_types: ['appliance'], also_for: ['store_app'] });
    const all = [type, trait, has, lacks, forAll, both, named];
    const { product } = await withPlan('store_app');
    const confirm = (traits: string[], state = 'confirmed') =>
      buildProductProfile(app.build, { org_id, product_id: product.id, traits, state });
    const found = async (more: Record<string, unknown> = {}) =>
      idsOf(await search({ words: word, product_id: product.id, limit: 50, ...more })).sort();
    const fits = async () => {
      const { items } = await list({ surface: 'stores', product_id: product.id });
      const ids = new Set(all.map(({ id }) => id));
      return idsOf({ items: items.filter((one) => ids.has(one.id) && one.fits_your_products) }).sort();
    };
    // What its profile proposes is not known yet.
    await confirm(['android'], 'proposed');
    expect(await found()).toEqual([type.id]);
    expect(await fits()).toEqual([type.id]);
    await confirm(['ios', 'freemium', 'direct_download']);
    const wanted = [type.id, trait.id, has.id].sort();
    expect(await found()).toEqual(wanted);
    expect(await fits()).toEqual(wanted);
    // An item excluded by `not_for` drops out of both search and `fits_your_products`.
    const excluded = await make({ product_types: ['store_app'] });
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('knowledge_items')
        .set({ not_for: ['launched'] })
        .where('id', '=', excluded.id)
        .execute(),
    );
    await confirm(['ios', 'freemium', 'direct_download', 'launched']);
    expect(await found()).not.toContain(excluded.id);
    const listAfter = await list({ surface: 'stores', product_id: product.id });
    expect(listAfter.items.find(({ id }) => id === excluded.id)?.fits_your_products).toBe(false);
    // With a type alone there is no product whose traits could be asked for.
    const forType = idsOf(await search({ words: word, product_type: 'store_app', limit: 50 })).sort();
    expect(forType).toEqual([type.id, has.id, lacks.id, forAll.id, excluded.id].sort());
  });

  test('gives the agent of a product what fits it, with its playbook key', async () => {
    const { product } = await withPlan('desktop_plugin');
    const surface = 'communities';
    const key = `communities.key_${app.build.next()}`;
    const fits = await buildKnowledgeItem(app.build, { surface, product_types: ['desktop_plugin'], key });
    const withoutKey = await buildKnowledgeItem(app.build, {
      surface,
      product_types: ['desktop_plugin'],
      key: null,
    });
    const other = await buildKnowledgeItem(app.build, { surface, product_types: ['open_source'] });
    await setLevel('outcomes');
    const agent = app.platformAgent('planner', { productId: product.id });
    const found = await agent.ok('knowledge.search', { surface, limit: 50 });
    expect(idsOf(found)).toContain(fits.id);
    expect(idsOf(found)).not.toContain(other.id);
    expect(found.items.find(({ id }) => id === fits.id)).toMatchObject({
      key,
      statement: expect.any(String),
    });
    expect(found.items.find(({ id }) => id === withoutKey.id)).toMatchObject({ key: null });
  });
});

describe('knowledge.used_by', () => {
  test('lists the plan items and the lessons, the newest first and in pages', async () => {
    const { product, uses } = await withPlan();
    const { id } = await buildKnowledgeItem(app.build);
    const audience = await buildAudience(app.build, { org_id, product_id: product.id });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id: product.id,
      audience_id: audience.id,
    });
    const older = await uses(id, { created_at: ago(3), route: 'browser', campaign_id: campaign.id });
    const lesson = await buildOrgLesson(app.build, {
      org_id,
      knowledge_item_id: id,
      statement: 'It held here',
      created_at: ago(2),
    });
    const newer = await uses(id, { created_at: ago(1), state: 'done' });
    // What was withdrawn or disputed uses it no more, in the list as in the count.
    await uses(id, { state: 'withdrawn' });
    await uses(id, { state: 'disputed' });
    await buildOrgLesson(app.build, { org_id: tidewater.id, knowledge_item_id: id });
    const own = { id: product.id, name: product.name };
    const page = (more = {}) => app.as.viewer.ok('knowledge.used_by', { knowledge_item_id: id, ...more });
    const first = await page({ limit: 2 });
    expect(first.items).toEqual([
      {
        kind: 'plan_item',
        id: newer.id,
        title: newer.title,
        product: own,
        created_at: ago(1).toISOString(),
        state: 'done',
        route: null,
        campaign: null,
      },
      {
        kind: 'lesson',
        id: lesson.id,
        title: 'It held here',
        product: null,
        created_at: ago(2).toISOString(),
        state: 'proposed',
      },
    ]);
    const second = await page({ limit: 2, cursor: first.next_cursor });
    expect(second).toMatchObject({
      items: [{ id: older.id, route: 'browser', campaign: { id: campaign.id, name: campaign.name } }],
      next_cursor: null,
    });
    expect((await get(id)).used_by).toEqual({ plan_items: 2, lessons: 1 });
  });

  test('shows the agent of one product nothing of another, and refuses an item that is not there', async () => {
    const pad = await withPlan();
    const lamp = await withPlan();
    const { id } = await buildKnowledgeItem(app.build);
    const mine = await pad.uses(id);
    await lamp.uses(id);
    await buildOrgLesson(app.build, { org_id, product_id: lamp.product.id, knowledge_item_id: id });
    const agent = app.platformAgent('supervisor', { productId: pad.product.id });
    const input = { knowledge_item_id: id };
    expect(idsOf(await agent.ok('knowledge.used_by', input))).toEqual([mine.id]);
    const one = await app.as.viewer.ok('knowledge.used_by', { ...input, product_id: pad.product.id });
    expect(idsOf(one)).toEqual([mine.id]);
    expect(await app.as.viewer.refused('knowledge.used_by', { knowledge_item_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('knowledge.pin, knowledge.veto and knowledge.clear', () => {
  const said = async (item_id: string) =>
    app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('org_knowledge_prefs').selectAll().where('item_id', '=', item_id).execute(),
    );
  const found = async (words: string, product_id?: string) =>
    (await app.as.member.ok('knowledge.search', { words, ...(product_id ? { product_id } : {}) })).items;

  /** An item under the plan of a product, with a campaign that runs and tasks in several states. */
  async function inUse(title: string) {
    const item = await buildKnowledgeItem(app.build, { title });
    const { product, uses } = await withPlan();
    const product_id = product.id;
    const audience = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      state: 'active',
    });
    const planned = await uses(item.id, { state: 'running', campaign_id: campaign.id });
    await uses(item.id, { state: 'withdrawn' });
    const task = (state: string) =>
      buildTask(app.build, { org_id, product_id, plan_item_id: planned.id, state });
    const [scheduled, preparing, asked, waits] = [
      await task('scheduled'),
      await task('preparing'),
      await task('needs_person'),
      await task('held'),
    ];
    const states = async () => {
      const rows = [];
      for (const { id } of [scheduled, preparing, asked, waits])
        rows.push((await app.find('tasks', id))?.state);
      return rows;
    };
    const reviews = () =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .selectFrom('tasks')
          .select(['state', 'reason', 'campaign_id'])
          .where('kind', '=', 'knowledge.replan')
          .where('product_id', '=', product_id)
          .execute(),
      );
    return { item, product_id, uses, states, reviews, input: { knowledge_item_id: item.id, product_id } };
  }

  test('a pin puts an item first for its product, and needs no reason', async () => {
    const { product } = await withPlan();
    const { id } = await buildKnowledgeItem(app.build, { title: 'Pelican crossings' });
    const before = app.fakes.jobs.of('run.supervisor_turn').length;
    const input = { knowledge_item_id: id, product_id: product.id };
    const answer = await app.as.member.call('knowledge.pin', input);
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        knowledge_item_id: id,
        say: [
          { kind: 'pin', reason: null, product: { id: product.id }, set_at: app.clock.now().toISOString() },
        ],
        plan_items: 0,
        tasks_held: 0,
        tasks_released: 0,
      },
      show: { result: { screen: 'Knowledge', params: { item: id } } },
    });
    expect((await found('Something else', product.id)).at(0)).toMatchObject({ id, pinned: true });
    // Nothing changes until the next planning run.
    expect(app.fakes.jobs.of('run.supervisor_turn')).toHaveLength(before);
    expect((await app.events()).at(-1)).toMatchObject({ name: 'knowledge.pin', record_id: id });
    const [row] = await said(id);
    expect(row).toMatchObject({ org_id, product_id: product.id, set_by: people.lin.membershipId });
    // The same again changes nothing.
    await app.as.admin.ok('knowledge.pin', input);
    expect(await said(id)).toEqual([row]);
  });

  test('a veto holds what has not gone out, and the supervisor and a person look at the plan', async () => {
    const { item, product_id, states, reviews, input } = await inUse('Quokka postcards');
    const reason = 'Our users hate it';
    const did = await app.as.member.ok('knowledge.veto', { ...input, reason });
    expect(did).toMatchObject({
      say: [{ kind: 'veto', reason, product: { id: product_id } }],
      plan_items: 1,
      tasks_held: 3,
    });
    expect(await states()).toEqual(['held', 'held', 'held', 'held']);
    expect(app.fakes.jobs.of('run.supervisor_turn').at(-1)).toMatchObject({
      payload: { product_id },
      key: `run.supervisor_turn:${product_id}`,
      queue: `supervisor:${product_id}`,
    });
    expect(await reviews()).toMatchObject([
      { state: 'needs_person', reason: expect.stringContaining('“Quokka postcards” was vetoed') },
    ]);
    expect(await found('Quokka postcards', product_id)).not.toContainEqual(
      expect.objectContaining({ id: item.id }),
    );
    expect(await found('Quokka postcards')).toContainEqual(expect.objectContaining({ id: item.id }));
    expect((await app.events()).at(-1)).toMatchObject({ name: 'knowledge.veto', record_id: item.id });
    expect((await app.audit('knowledge.veto')).at(-1)).toMatchObject({ reason });

    // Only what waited for the veto goes on.
    const cleared = await app.as.member.ok('knowledge.clear', input);
    expect(cleared).toMatchObject({ say: [], tasks_released: 3 });
    expect(await states()).toEqual(['scheduled', 'scheduled', 'scheduled', 'held']);
    expect(await reviews()).toMatchObject([{ state: 'cancelled' }]);
    expect(await said(item.id)).toEqual([]);
    expect(await app.as.member.refused('knowledge.clear', input)).toMatchObject({ reason: 'not_found' });
  });

  test('one takes the place of the other, and another veto keeps the tasks held', async () => {
    const { item, states, input } = await inUse('Narwhal badges');
    const reason = 'Not for us';
    await app.as.admin.ok('knowledge.veto', { knowledge_item_id: item.id, reason });
    const both = await app.as.member.ok('knowledge.veto', { ...input, reason });
    expect(both.say.map(({ kind, product }) => [kind, product?.id ?? null])).toEqual([
      ['veto', null],
      ['veto', input.product_id],
    ]);
    const pinned = await app.as.member.ok('knowledge.pin', input);
    expect(pinned.say.map(({ kind }) => kind)).toEqual(['veto', 'pin']);
    expect(pinned.tasks_released).toBe(0);
    expect((await states())[0]).toBe('held');
    expect(await said(item.id)).toHaveLength(2);
    // Another reason is another veto of the same thing: who said it and why is kept, and nothing is held twice.
    const words = { knowledge_item_id: item.id, reason: 'Still not for us' };
    expect(await app.as.admin.ok('knowledge.veto', words)).toMatchObject({ plan_items: 0, tasks_held: 0 });
    const lifted = await app.as.admin.ok('knowledge.clear', { knowledge_item_id: item.id });
    expect(lifted).toMatchObject({ say: [{ kind: 'pin' }], tasks_released: 3 });
    expect((await states())[0]).toBe('scheduled');
  });

  test('withdraws the request for a yes, so that nobody can release it, and lets go on what was released', async () => {
    const { item, product_id, uses, input } = await inUse('Axolotl stickers');
    const planned = await uses(item.id, { state: 'running' });
    const asked = async (state: 'pending' | 'approved') => {
      const task = await buildTask(app.build, {
        org_id,
        product_id,
        plan_item_id: planned.id,
        state: 'needs_person',
        queue_group: 'approve',
      });
      const { draft, version } = await buildDraft(app.build, { org_id, product_id });
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx
          .updateTable('drafts')
          .set({ state: state === 'pending' ? 'waiting_approval' : 'approved', task_id: task.id })
          .where('id', '=', draft.id)
          .execute(),
      );
      const approval = await buildApproval(app.build, {
        org_id,
        product_id,
        task_id: task.id,
        draft_version_id: version.id,
        state,
        ...(state === 'approved'
          ? {
              decided_at: app.clock.now(),
              decided_by: people.lin.membershipId,
              decided_channel: 'app',
              decided_session_id: randomUUID(),
              use_by: ago(-7),
            }
          : {}),
      });
      return { task, draft, approval };
    };
    const [waits, released] = [await asked('pending'), await asked('approved')];
    await app.as.member.ok('knowledge.veto', { ...input, reason: 'Our users hate it' });
    const now = async ({ task, draft, approval }: typeof waits) => [
      (await app.find('tasks', task.id))?.state,
      (await app.find('drafts', draft.id))?.state,
      (await app.find('approvals', approval.id))?.state,
    ];
    expect(await now(waits)).toEqual(['held', 'ready', 'cancelled']);
    expect(await app.find('approvals', waits.approval.id)).toMatchObject({
      cancel_reason: 'It rests on knowledge that was vetoed.',
    });
    expect(await now(released)).toEqual(['needs_person', 'approved', 'approved']);
    await expect(app.approve(waits.approval.id)).rejects.toThrow(/cancelled/);
    await app.as.member.ok('knowledge.clear', input);
    expect((await now(waits))[0]).toBe('scheduled');
  });

  test('a task that something else lets go is held again while the veto stands', async () => {
    const { item, product_id, uses, input } = await inUse('Capybara mugs');
    const planned = await uses(item.id, { state: 'running' });
    const task = await buildTask(app.build, {
      org_id,
      product_id,
      plan_item_id: planned.id,
      state: 'held',
      held_reason: 'The product is paused.',
    });
    const { database, clock, ids, ports, config } = app.main.api;
    const letGo = () =>
      asJob(
        { database, clock, ids, jobs: ports.jobs },
        { server: 'main', orgId: org_id, jobKind: 'sweep.timers' },
        async (call) => {
          const desk = deskFor(call, ports.machines, config.hard);
          await follow(desk, 'tasks', task.id, { from: ['held'], to: 'scheduled', event: 'task.released' });
          return holdVetoed(desk, task.id);
        },
      );
    await app.as.member.ok('knowledge.veto', { ...input, reason: 'Our users hate it' });
    expect(await letGo()).toBe(true);
    expect(await app.find('tasks', task.id)).toMatchObject({
      state: 'held',
      held_reason: 'It rests on knowledge that was vetoed.',
    });
    // Now it waits for the veto alone, and goes on with it.
    await app.as.member.ok('knowledge.clear', input);
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'scheduled', held_reason: null });
    expect(await letGo()).toBe(false);
  });

  test('for the whole organization it needs an admin', async () => {
    const { knowledge_item_id } = await anItem();
    const input = { knowledge_item_id };
    const needs = { reason: 'role', needs: 'admin' };
    expect(await app.as.member.refused('knowledge.pin', input)).toMatchObject(needs);
    expect(await app.as.member.refused('knowledge.veto', { ...input, reason: 'Not for us' })).toMatchObject(
      needs,
    );
    expect(await app.as.member.refused('knowledge.clear', input)).toMatchObject(needs);
    expect(await app.as.admin.ok('knowledge.pin', { ...input, reason: 'It works for us' })).toMatchObject({
      say: [{ kind: 'pin', product: null, reason: 'It works for us' }],
    });
    // What another organization says is its own.
    expect(await app.other.ok('knowledge.veto', { ...input, reason: 'Not for us' })).toMatchObject({
      say: [{ kind: 'veto', product: null }],
    });
    expect((await get(knowledge_item_id)).say).toMatchObject([{ kind: 'pin' }]);
  });

  test('refuses a retired item, and an item or a product that is not there', async () => {
    const gone = await buildKnowledgeItem(app.build, { state: 'retired', retired_at: ago(1) });
    const { knowledge_item_id, product_id } = await forAProduct();
    const refused = (input: { knowledge_item_id: string; product_id: string }) =>
      app.as.member.refused('knowledge.pin', input);
    expect(await refused({ knowledge_item_id: gone.id, product_id })).toMatchObject(isNow('retired'));
    expect(await refused({ knowledge_item_id: missing, product_id })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ knowledge_item_id, product_id: missing })).toMatchObject({ reason: 'not_found' });
    const theirs = await buildProduct(app.build, { org_id: tidewater.id });
    expect(await refused({ knowledge_item_id, product_id: theirs.id })).toMatchObject({
      reason: 'not_found',
    });
    // What was said before the item was retired can still be taken back.
    await buildOrgKnowledgePref(app.build, { org_id, item_id: gone.id });
    expect(await app.as.admin.ok('knowledge.clear', { knowledge_item_id: gone.id })).toMatchObject({
      say: [],
    });
  });
});
