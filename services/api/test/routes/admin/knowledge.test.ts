import { codonic, createTestApp, staff, type TestApp, tidewater } from '@superseo/api/testing';
import type { AdminInput } from '@superseo/api-contract/ops';
import { type JsonValue, json } from '@superseo/db';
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
import { buildCampaign, buildPlan, buildPlanItem } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';

let app: TestApp;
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

const list = (input: Partial<AdminInput<'knowledge.list'>> = {}) =>
  app.staff.support.ok('knowledge.list', { limit: 200, ...input });
const get = (knowledge_item_id: string) => app.staff.support.ok('knowledge.get', { knowledge_item_id });
const idsOf = ({ items }: { items: readonly { id: string }[] }) => items.map(({ id }) => id);
const anItem = async () => ({ knowledge_item_id: (await buildKnowledgeItem(app.build)).id });

/** Plan items of an organization that rest on an item, the first one in a campaign that runs. */
async function plansOn(org_id: string, itemId: string, states: readonly string[]) {
  const product = await buildProduct(app.build, { org_id });
  const { id: product_id } = product;
  const plan = await buildPlan(app.build, { org_id, product_id });
  const audience = await buildAudience(app.build, { org_id, product_id });
  const campaign = await buildCampaign(app.build, {
    org_id,
    product_id,
    audience_id: audience.id,
    state: 'active',
  });
  for (const [n, state] of states.entries()) {
    await buildPlanItem(app.build, {
      org_id,
      product_id,
      plan_id: plan.id,
      knowledge_item_ids: [itemId],
      state,
      ...(n === 0 ? { campaign_id: campaign.id } : {}),
    });
  }
}

type Changes = AdminInput<'knowledge.propose'>['changes'];
type Edit = Extract<Changes[number], { action: 'edit' }>;
const editing = (knowledge_item_id: string, values: Edit['values'], based_on_version = 1): Edit => ({
  action: 'edit',
  knowledge_item_id,
  based_on_version,
  values,
});
const retiring = (
  knowledge_item_id: string,
  replaced_by: string | null = null,
  reason: Extract<Changes[number], { action: 'retire' }>['reason'] = 'contradicted',
) => ({ action: 'retire' as const, knowledge_item_id, based_on_version: 1, reason, replaced_by });
const read = {
  url: 'https://docs.example/rules',
  publisher: 'The store',
  source_kind: 'documented' as const,
  source_date: null,
  read_on: '2027-01-11',
  opened: true,
  quote: 'Links may carry a token.',
};
const adding = (
  more: Partial<Extract<Changes[number], { action: 'add' }>['values']> = {},
): Extract<Changes[number], { action: 'add' }> => ({
  action: 'add',
  values: {
    key: null,
    kind: 'tactic',
    title: 'Tag every link',
    summary: 'Links say where they came from.',
    statement: 'Add the token of the store to each link.',
    works_when: '',
    fails_when: '',
    surface: 'stores',
    product_types: ['store_app'],
    also_for: [],
    needs: [],
    phase: null,
    route: null,
    text_tier: null,
    mechanism: '',
    mechanism_check: '',
    effort_minutes: null,
    lead_time_days: null,
    gates: [],
    evidence_strength: 'documented',
    confidence: 'high',
    verify_every_days: 90,
    effective_on: null,
    ...more,
  },
});

conforms('admin', 'knowledge', () => app, {
  'knowledge.list': () => ({}),
  'knowledge.get': anItem,
  'knowledge.history': anItem,
  'knowledge.propose': async () => {
    const { knowledge_item_id } = await anItem();
    return {
      changes: [editing(knowledge_item_id, { statement: 'Say it in one line' })],
      note: 'It is shorter',
    };
  },
  'knowledge.retire_now': async () => ({ ...(await anItem()), reason: 'The API was closed' }),
});

describe('knowledge.list', () => {
  test('answers sources, versions, and what organizations have on an item as counts', async () => {
    const item = await buildKnowledgeItem(app.build, {
      key: 'stores.links',
      title: 'Tag every store link',
      surface: 'stores',
      product_types: ['store_app'],
      version: 2,
      state: 'due',
      last_verified_at: ago(95),
      verify_due_at: ago(5),
    });
    const source = await buildKnowledgeSource(app.build, {
      item_id: item.id,
      publisher: 'The store',
      quote: 'Links may carry a token.',
    });
    for (const version of [1, 2]) {
      await buildKnowledgeVersion(app.build, { item_id: item.id, version, created_at: ago(9 - version) });
    }
    await buildKnowledgeSupport(app.build, { item_id: item.id });
    await buildOrgKnowledgePref(app.build, { org_id: codonic.id, item_id: item.id });
    await buildOrgKnowledgePref(app.build, { org_id: tidewater.id, item_id: item.id, kind: 'veto' });
    await plansOn(codonic.id, item.id, ['accepted', 'proposed', 'done', 'withdrawn']);
    await plansOn(tidewater.id, item.id, ['running']);
    await buildOrgLesson(app.build, { org_id: codonic.id, knowledge_item_id: item.id });
    await buildPlaybookVersion(app.build, {
      state: 'live',
      catalog_rows: stored([{ knowledge_item_id: item.id, version: 2 }]),
    });
    const waiting = await buildLearningProposal(app.build, { kind: 'edit', knowledge_item_id: item.id });
    await buildLearningProposal(app.build, {
      kind: 'edit',
      knowledge_item_id: item.id,
      state: 'rejected',
    });
    const answer = await app.staff.support.call('knowledge.list', { surface: 'stores' });
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        items: [
          {
            id: item.id,
            key: 'stores.links',
            version: 2,
            state: 'due',
            stale: true,
            change: { how: 'changed', at: ago(7).toISOString(), fields: [] },
            sources: [{ publisher: 'The store', quoted_as: `knowledge_source ${source.id}` }],
            versions: 2,
            support: { supports: 1, contradicts: 0 },
            say: { pinned: 1, vetoed: 1 },
            touches: { plan_items: 3, organizations: 2, campaigns: 2, lessons: 1, playbooks: 1 },
            waiting_proposal_ids: [waiting.id],
          },
        ],
      },
      outside: [{ from: 'The store', text: 'Links may carry a token.' }],
    });
    const text = JSON.stringify(answer);
    for (const { id, name } of [codonic, tidewater]) {
      expect(text).not.toContain(id);
      expect(text).not.toContain(name);
    }
    const scoped = await app.staff.scoped.ok('knowledge.list', { surface: 'stores' });
    expect(scoped.items).toMatchObject([
      {
        say: { pinned: 1, vetoed: 0 },
        touches: { plan_items: 2, organizations: 1, campaigns: 1, lessons: 1, playbooks: 1 },
      },
    ]);
  });

  test('filters, with the newest change first and in pages', async () => {
    const surface = 'outreach';
    const first = await buildKnowledgeItem(app.build, {
      surface,
      statement: 'Send 100% plain text',
      product_types: ['appliance'],
      created_at: ago(3),
    });
    const second = await buildKnowledgeItem(app.build, { surface, kind: 'fact', created_at: ago(2) });
    const stale = await buildKnowledgeItem(app.build, { surface, state: 'due', created_at: ago(40) });
    const retired = await buildKnowledgeItem(app.build, {
      surface,
      state: 'retired',
      product_types: ['appliance'],
    });
    const found = async (input: Partial<AdminInput<'knowledge.list'>>) =>
      idsOf(await list({ surface, ...input }));
    expect(await found({})).toEqual([second.id, first.id, stale.id]);
    expect(await found({ kind: 'fact' })).toEqual([second.id]);
    expect(await found({ product_type: 'open_source' })).toEqual([second.id, stale.id]);
    expect(await found({ stale: true })).toEqual([stale.id]);
    expect(await found({ states: ['retired'] })).toEqual([retired.id]);
    expect(await found({ changed_since: ago(30).toISOString() })).toEqual([second.id, first.id]);
    expect(await found({ q: '100% PLAIN' })).toEqual([first.id]);
    expect(await found({ q: '100_ plain' })).toEqual([]);
    const page = await list({ surface, limit: 2 });
    const rest = await list({ surface, limit: 2, cursor: page.next_cursor ?? '' });
    expect([idsOf(page), idsOf(rest), rest.next_cursor]).toEqual([[second.id, first.id], [stale.id], null]);
  });

  test('counts what is in use by surface and by product type', async () => {
    const { numbers: before } = await list();
    await buildKnowledgeItem(app.build, { surface: 'oss', product_types: ['open_source', 'store_app'] });
    await buildKnowledgeItem(app.build, { surface: 'oss', state: 'due' });
    await buildKnowledgeItem(app.build, { surface: 'oss', state: 'retired' });
    const { numbers } = await list();
    expect(numbers.total).toBe(before.total + 2);
    expect(numbers.stale).toBe(before.stale + 1);
    expect(numbers.by_surface).toEqual({ ...before.by_surface, oss: before.by_surface.oss + 2 });
    expect(numbers.by_product_type.open_source).toBe(before.by_product_type.open_source + 2);
    // One that names no type is for each of them.
    expect(numbers.by_product_type.appliance).toBe(before.by_product_type.appliance + 1);
  });
});

describe('knowledge.get', () => {
  test('answers the whole item, what replaced it and the playbooks that hold it', async () => {
    const next = await buildKnowledgeItem(app.build, { title: 'What came after' });
    const item = await buildKnowledgeItem(app.build, {
      statement: 'Do this.',
      works_when: 'Always',
      gates: stored(['A site']),
      needs: ['has_site'],
      phase: 'launch',
      state: 'retired',
      retired_at: ago(1),
      retired_reason: 'rule_changed',
      retired_note: 'The API ended',
      superseded_by: next.id,
    });
    await buildPlaybookVersion(app.build, {
      product_type: 'open_source',
      state: 'live',
      version: 7,
      catalog_rows: stored([{ knowledge_item_id: item.id, version: 1 }]),
    });
    expect(await get(item.id)).toMatchObject({
      statement: 'Do this.',
      works_when: 'Always',
      gates: ['A site'],
      needs: ['has_site'],
      phase: 'launch',
      retired: {
        at: ago(1).toISOString(),
        reason: 'rule_changed',
        note: 'The API ended',
        replaced_by: { id: next.id, title: 'What came after' },
      },
      change: { how: 'retired' },
      playbooks: [{ product_type: 'open_source', version: 7, item_version: 1 }],
    });
    expect(await get(next.id)).toMatchObject({ retired: null, playbooks: [], touches: { plan_items: 0 } });
    expect(await app.staff.support.refused('knowledge.get', { knowledge_item_id: missing })).toMatchObject({
      reason: 'not_found',
    });
  });
});

describe('knowledge.history', () => {
  test('answers each version with the proposal behind it, the newest first and in pages', async () => {
    const item = await buildKnowledgeItem(app.build, { title: 'Its title', version: 3 });
    const proposal = await buildLearningProposal(app.build, {
      kind: 'edit',
      origin: 'verify',
      knowledge_item_id: item.id,
      state: 'approved',
      decided_at: ago(2),
      decided_by_identity_id: staff.admin.identityId,
      decision_reason: 'The page says so',
    });
    const source = {
      url: 'https://a.example/page',
      publisher: 'A page',
      source_kind: 'documented',
      source_date: null,
      read_on: '2027-01-02',
      opened: true,
      quote: 'It says this.',
    };
    for (const version of [1, 2, 3]) {
      await buildKnowledgeVersion(app.build, {
        item_id: item.id,
        version,
        created_at: ago(9 - version),
        content: stored({ statement: `Version ${version}`, ...(version === 3 ? { sources: [source] } : {}) }),
        ...(version === 3
          ? {
              proposal_id: proposal.id,
              diff: stored({ statement: { before: 'Version 2', after: 'Version 3' } }),
            }
          : {}),
      });
    }
    const input = { knowledge_item_id: item.id, limit: 2 };
    const answer = await app.staff.support.call('knowledge.history', input);
    if (answer.status !== 'ok') throw new Error(answer.status);
    const [newest, before] = answer.data.items;
    expect(newest).toMatchObject({
      version: 3,
      at: ago(6).toISOString(),
      is_current: true,
      changes: [{ field: 'statement', before: 'Version 2', after: 'Version 3' }],
      content: { statement: 'Version 3' },
      sources: [{ url: source.url, quoted_as: `knowledge_version ${newest?.id}, source 1` }],
      proposal: {
        id: proposal.id,
        kind: 'edit',
        source: 'research',
        state: 'approved',
        title: 'Its title',
        decided_by: staff.admin.email,
        decided_at: ago(2).toISOString(),
        decision_reason: 'The page says so',
      },
    });
    expect(before).toMatchObject({ version: 2, is_current: false, changes: [], proposal: null });
    expect(answer.outside).toMatchObject([{ from: 'A page', text: 'It says this.' }]);
    const rest = await app.staff.support.ok('knowledge.history', {
      ...input,
      cursor: answer.data.next_cursor ?? '',
    });
    expect(rest).toMatchObject({ items: [{ version: 1 }], next_cursor: null });
    expect(
      await app.staff.support.refused('knowledge.history', { knowledge_item_id: missing }),
    ).toMatchObject({ reason: 'not_found' });
  });
});

describe('knowledge.propose', () => {
  const note = 'The page says so now';
  const propose = (changes: Changes, more: Partial<AdminInput<'knowledge.propose'>> = {}) =>
    app.staff.admin.ok('knowledge.propose', { changes, note, ...more });
  const refused = (changes: Changes, more: Partial<AdminInput<'knowledge.propose'>> = {}) =>
    app.staff.admin.refused('knowledge.propose', { changes, note, ...more });

  test('puts an edit in the queue of the review, and the item stays as it is', async () => {
    const item = await buildKnowledgeItem(app.build, { title: 'Its title', statement: 'As it is' });
    const shown = await propose([editing(item.id, { statement: 'As it should be' })], {
      weakened_by: 'One page alone',
      evidence: [read],
    });
    expect(shown).toMatchObject({
      kind: 'edit',
      target: 'knowledge',
      origin: 'admin',
      source: 'admin',
      state: 'proposed',
      title: 'Its title',
      item: { id: item.id, version: 1 },
      needs_comparison: true,
      expires_at: ago(-90).toISOString(),
      evidence: { sources: 1, newest_on: '2027-01-11' },
    });
    expect(await app.staff.support.ok('review.get', { proposal_id: shown.id })).toMatchObject({
      note,
      weakened_by: 'One page alone',
      changes: [
        { action: 'edit', fields: [{ field: 'statement', before: 'As it is', after: 'As it should be' }] },
      ],
      proposed_by: { by: 'staff', name: staff.admin.email },
    });
    expect(await get(item.id)).toMatchObject({
      version: 1,
      statement: 'As it is',
      waiting_proposal_ids: [shown.id],
    });
    expect((await app.events(null)).at(-1)).toMatchObject({ name: 'proposal.proposed', record_id: shown.id });
    // The same again is the one that waits.
    const again = await propose([editing(item.id, { statement: 'As it should be' })], {
      weakened_by: 'One page alone',
      evidence: [read],
    });
    expect(again.id).toBe(shown.id);
  });

  test('says what kind of a change it is', async () => {
    const [a, b, dated] = [
      await buildKnowledgeItem(app.build),
      await buildKnowledgeItem(app.build),
      await buildKnowledgeItem(app.build, { kind: 'dated_change', effective_on: '2027-03-01' }),
    ];
    const evidence = [read];
    const day = { kind: 'dated_change' as const, effective_on: '2027-06-30' };
    const kinds: [Changes, string, boolean][] = [
      [[adding()], 'add', true],
      [[adding({ title: 'In its place' }), retiring(a.id, 'added')], 'retire', true],
      [[retiring(a.id, b.id)], 'retire', true],
      [[editing(a.id, { statement: 'Both' }), retiring(b.id, a.id, 'merged')], 'merge', true],
      [[editing(dated.id, { effective_on: '2027-04-01' })], 'dated_change', false],
      [[adding(day)], 'dated_change', false],
      [[editing(a.id, { verify_every_days: 60 })], 'edit', false],
      // It would be a tactic from then on, which is what agents do.
      [[editing(dated.id, { kind: 'tactic', effective_on: null })], 'dated_change', true],
    ];
    for (const [changes, kind, needs_comparison] of kinds)
      expect(await propose(changes, { evidence })).toMatchObject({ kind, needs_comparison });
  });

  test('an item to add has a source that was opened, and enters at the strength of the best one', async () => {
    const invalid = (field: string) => ({ reason: 'invalid', field });
    expect(await refused([adding()])).toMatchObject(invalid('evidence'));
    expect(await refused([adding()], { evidence: [{ ...read, opened: false }] })).toMatchObject(
      invalid('evidence'),
    );
    expect(await refused([adding()], { evidence: [{ ...read, url: null }] })).toMatchObject(
      invalid('evidence'),
    );
    const weak = { ...read, source_kind: 'practitioner' as const };
    expect(await refused([adding()], { evidence: [weak] })).toMatchObject(invalid('changes'));
    // What was only seen in a search result counts as Practitioner, whoever published it.
    const seen = { ...read, url: 'https://other.example/', opened: false };
    expect(await refused([adding()], { evidence: [weak, seen] })).toMatchObject(invalid('changes'));
    expect(await propose([{ ...adding(), sources: [read] }])).toMatchObject({ kind: 'add', item: null });
    expect(await refused([adding({ kind: 'dated_change' })], { evidence: [read] })).toMatchObject(
      invalid('changes'),
    );
  });

  test('takes one change at a time, of items as they are now', async () => {
    const [a, b] = [await buildKnowledgeItem(app.build), await buildKnowledgeItem(app.build, { version: 2 })];
    const gone = await buildKnowledgeItem(app.build, { state: 'retired', retired_at: ago(1), title: 'Gone' });
    await buildKnowledgeItem(app.build, { key: 'a.key' });
    const shorter = { statement: 'Shorter' };
    const evidence = [read];
    const wrong: Changes[] = [
      [editing(a.id, shorter), editing(b.id, shorter, 2)],
      [adding(), editing(a.id, shorter)],
      [adding(), retiring(a.id)],
      [retiring(a.id, 'added')],
      [editing(a.id, shorter), retiring(b.id)],
      [retiring(a.id), retiring(gone.id)],
      [adding(), retiring(a.id, 'added'), retiring(a.id, 'added')],
      [retiring(a.id, a.id)],
      [retiring(a.id, missing)],
      [editing(missing, shorter)],
      [editing(a.id, {})],
      [editing(a.id, { kind: 'dated_change' })],
      [editing(a.id, { key: 'a.key' })],
      [adding({ key: 'a.key' })],
    ];
    for (const [n, changes] of wrong.entries())
      expect(await refused(changes, { evidence }), `${n}`).toMatchObject({
        reason: 'invalid',
        field: 'changes',
      });
    expect(await refused([editing(b.id, shorter)])).toMatchObject(isNow('outdated'));
    expect(await refused([editing(gone.id, shorter)])).toMatchObject(isNow('retired'));
    expect(await refused([retiring(a.id, gone.id)])).toMatchObject(isNow('retired'));
  });
});

describe('knowledge.retire_now', () => {
  test('retires it at once with the typed reason, and has the plans told', async () => {
    const next = await buildKnowledgeItem(app.build, { title: 'The newer API' });
    const item = await buildKnowledgeItem(app.build, {
      key: 'BIZ-07',
      product_types: ['business_platform'],
      state: 'due',
      last_verified_at: ago(95),
    });
    await plansOn(codonic.id, item.id, ['accepted', 'running']);
    const live = await buildPlaybookVersion(app.build, {
      product_type: 'business_platform',
      state: 'live',
      catalog_rows: stored([{ knowledge_item_id: item.id, version: 1 }]),
    });
    const input = {
      knowledge_item_id: item.id,
      because: 'dated_change_arrived' as const,
      reason: 'The old API closed today',
      replaced_by: next.id,
    };
    const would = await app.staff.admin.call('knowledge.retire_now', input);
    expect(would.status).toBe('needs_confirm');
    expect(JSON.stringify(would)).toContain('2 plan items rest on it, in 1 organization');
    expect(JSON.stringify(would)).not.toContain(codonic.name);
    const shown = await app.staff.admin.ok('knowledge.retire_now', input);
    expect(shown).toMatchObject({
      state: 'retired',
      version: 1,
      verify_due_at: null,
      retired: {
        at: app.clock.now().toISOString(),
        reason: 'dated_change_arrived',
        note: 'The old API closed today',
        replaced_by: { id: next.id, title: 'The newer API' },
      },
      playbook_drafts: [{ product_type: 'business_platform', version: live.version + 1 }],
    });
    expect((await app.events(null)).filter(({ record_id }) => record_id === item.id)).toMatchObject([
      { name: 'knowledge.retired', state_before: 'due', state_after: 'retired' },
    ]);
    expect((await app.audit('knowledge.retire_now')).at(-1)).toMatchObject({
      reason: 'The old API closed today',
    });
    expect(app.fakes.jobs.of('knowledge.apply_change').at(-1)).toMatchObject({
      payload: { knowledge_item_id: item.id },
    });
    expect(await app.staff.admin.refused('knowledge.retire_now', input)).toMatchObject(isNow('retired'));
  });

  test('is because of a rule where nothing else is said, and names only an item in use', async () => {
    const { knowledge_item_id } = await anItem();
    const gone = await buildKnowledgeItem(app.build, { state: 'retired', retired_at: ago(1) });
    const reason = 'The network forbids it now';
    for (const replaced_by of [knowledge_item_id, gone.id, missing]) {
      expect(
        await app.staff.admin.refused('knowledge.retire_now', { knowledge_item_id, reason, replaced_by }),
      ).toMatchObject({ reason: 'invalid', field: 'replaced_by' });
    }
    expect(await app.staff.admin.ok('knowledge.retire_now', { knowledge_item_id, reason })).toMatchObject({
      retired: { reason: 'rule_changed', replaced_by: null },
      playbook_drafts: [],
    });
    expect(
      await app.staff.admin.refused('knowledge.retire_now', { knowledge_item_id: missing, reason }),
    ).toMatchObject({ reason: 'not_found' });
  });
});
