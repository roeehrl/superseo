import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, staff, type TestApp, tidewater } from '@superseo/api/testing';
import type { AdminInput } from '@superseo/api-contract/ops';
import type { ProposalDiff, ProposalEvidence } from '@superseo/api-contract/ops/admin/review';
import type { KnowledgeContent } from '@superseo/api-contract/ops/main/knowledge';
import { type JsonValue, json } from '@superseo/db';
import {
  buildEvalRun,
  buildEvaluation,
  buildKnowledgeItem,
  buildKnowledgeSource,
  buildKnowledgeVersion,
  buildLearningProposal,
  buildOrgLesson,
  buildPlaybookVersion,
} from '@superseo/testing/builders/knowledge_agents';
import { buildCampaign, buildPlan, buildPlanItem } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { carryKnowledge } from '../../../src/domain/knowledge/index.ts';
import { asJob } from '../../../src/domain/machines/call.ts';
import { deskFor } from '../../../src/domain/release/desk.ts';
import { conforms } from '../../conforms.ts';
import { finish, result } from './evaluation/runs.ts';

let app: TestApp;
const day = 86_400_000;
/** The refusal of what has another state: it names the state. */
const isNow = (state: string) => ({
  reason: 'state',
  next: { text: expect.stringContaining(`It is ${state}. `) },
});
const missing = '00000000-0000-4000-8000-000000000001';
const stored = (value: unknown) => json(value as JsonValue) as never;
const ago = (days: number) => new Date(app.clock.now().getTime() - days * day);

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const list = (input: Partial<AdminInput<'review.list'>> = {}) =>
  app.staff.support.ok('review.list', { limit: 200, ...input });
const get = (proposal_id: string) => app.staff.support.ok('review.get', { proposal_id });
const idsOf = ({ items }: { items: readonly { id: string }[] }) => items.map(({ id }) => id);

const content = (more: Partial<KnowledgeContent> = {}): KnowledgeContent => ({
  key: null,
  kind: 'tactic',
  title: 'Link the file from the documentation',
  summary: 'Coding agents read it there.',
  statement: 'Link it from the README.',
  works_when: '',
  fails_when: '',
  surface: 'answers',
  product_types: ['open_source'],
  also_for: [],
  needs: [],
  phase: null,
  route: 'pull_request',
  text_tier: null,
  mechanism: '',
  mechanism_check: '',
  effort_minutes: null,
  lead_time_days: null,
  gates: [],
  evidence_strength: 'vendor_published',
  confidence: 'medium',
  verify_every_days: 90,
  effective_on: null,
  ...more,
});
const page = (more: Partial<ProposalEvidence> = {}): ProposalEvidence => ({
  url: 'https://vendor.example/study',
  publisher: 'A vendor',
  source_kind: 'vendor_published',
  source_date: '2026-08-19',
  read_on: '2027-01-08',
  opened: true,
  quote: '97% of the files received no requests.',
  ...more,
});
type Given = Parameters<typeof buildLearningProposal>[1];
const propose = (diff: Partial<ProposalDiff>, more: Given = {}) =>
  buildLearningProposal(app.build, { diff: stored(diff), evidence: stored([page()]), ...more });
const adding = (more: Partial<KnowledgeContent> = {}) => ({
  changes: [{ action: 'add' as const, values: content(more) }],
});

type Change = ProposalDiff['changes'][number];
const editing = (id: string, values: Partial<KnowledgeContent>, based_on_version = 1): Change => ({
  action: 'edit',
  knowledge_item_id: id,
  based_on_version,
  values,
});
const retiring = (id: string, more: Partial<Extract<Change, { action: 'retire' }>> = {}): Change => ({
  action: 'retire',
  knowledge_item_id: id,
  based_on_version: 1,
  reason: 'contradicted',
  replaced_by: null,
  ...more,
});

/** A proposal that won its comparison, or with `won: false` one that lost it. */
async function compared(
  diff: Partial<ProposalDiff>,
  ended: { won?: boolean; at?: Date; mustPass?: boolean } = {},
  more: Given = {},
) {
  const task = 'planner.plan' as const;
  const { won = true, at = app.clock.now(), mustPass = false } = ended;
  const evaluation = await buildEvaluation(app.build);
  const side = { provider: 'gemini', model: 'a-model', settings: {}, whole_suite: true, brought_case: 'a' };
  const run = await buildEvalRun(app.build, {
    evaluation_id: evaluation.id,
    task,
    candidate: stored(side),
    baseline: stored({ ...side, brought_case: null }),
  });
  await finish(app, run.id, [result('a', !mustPass, false, { mustPass })], { won, at });
  return propose(diff, { state: 'compared', comparison_won: won, eval_run_id: run.id, ...more });
}
const decide = {
  approve: (proposal_id: string, more: Partial<AdminInput<'review.approve'>> = {}) =>
    app.staff.admin.ok('review.approve', { proposal_id, ...more }),
  reject: (proposal_id: string, reason = 'One vendor alone says so') =>
    app.staff.admin.ok('review.reject', { proposal_id, reason }),
  rollback: (proposal_id: string, reason = 'It made the drafts worse') =>
    app.staff.admin.ok('review.rollback', { proposal_id, reason }),
};
const refused = {
  approve: (proposal_id: string, more: Partial<AdminInput<'review.approve'>> = {}) =>
    app.staff.admin.refused('review.approve', { proposal_id, ...more }),
  reject: (proposal_id: string) =>
    app.staff.admin.refused('review.reject', { proposal_id, reason: 'Not so' }),
  rollback: (proposal_id: string) =>
    app.staff.admin.refused('review.rollback', { proposal_id, reason: 'Not so' }),
};
const itemNow = (knowledge_item_id: string) => app.staff.support.ok('knowledge.get', { knowledge_item_id });
const newVerifyDays = async () => {
  const item = await buildKnowledgeItem(app.build);
  return propose({ changes: [editing(item.id, { verify_every_days: 30 })] }, { knowledge_item_id: item.id });
};

conforms('admin', 'review', () => app, {
  'review.list': () => ({}),
  'review.get': async () => ({ proposal_id: (await propose(adding())).id }),
  'review.ask': async () => ({
    proposal_id: (await propose(adding())).id,
    question: 'Did anyone but the vendor count them?',
  }),
  'review.approve': async () => ({ proposal_id: (await newVerifyDays()).id }),
  'review.reject': async () => ({
    proposal_id: (await propose(adding())).id,
    reason: 'One vendor alone says so',
  }),
  'review.rollback': async () => {
    const { id } = await newVerifyDays();
    await decide.approve(id);
    return { proposal_id: id, reason: 'It made the drafts worse' };
  },
});

describe('review.list', () => {
  test('has what waits, the longest first, and says how long and what it is about', async () => {
    const item = await buildKnowledgeItem(app.build, {
      title: 'Post at nine',
      surface: 'communities',
      product_types: ['open_source'],
      version: 3,
    });
    const newer = await propose(adding(), { created_at: ago(1), expires_at: ago(-89) });
    const older = await propose(
      {
        changes: [
          {
            action: 'retire',
            knowledge_item_id: item.id,
            based_on_version: 3,
            reason: 'contradicted',
            replaced_by: null,
          },
        ],
      },
      {
        kind: 'retire',
        origin: 'verify',
        knowledge_item_id: item.id,
        created_at: ago(300),
        state: 'compared',
        comparison_won: false,
        evidence: stored([page(), page({ source_date: null, read_on: '2027-01-10' })]),
      },
    );
    await propose(adding(), { state: 'rejected' });
    await buildLearningProposal(app.build, { org_id: codonic.id });
    const answer = await list();
    expect(idsOf(answer)[0]).toBe(older.id);
    expect(answer.items.every(({ state }) => ['proposed', 'comparing', 'compared'].includes(state))).toBe(
      true,
    );
    expect(answer.items[0]).toMatchObject({
      kind: 'retire',
      source: 'research',
      title: 'Post at nine',
      item: { id: item.id, title: 'Post at nine', version: 3 },
      surface: 'communities',
      product_types: ['open_source'],
      waited_hours: 300 * 24,
      evidence: { sources: 2, newest_on: '2027-01-10' },
      needs_comparison: true,
      comparison_won: false,
      question: null,
    });
    expect(answer.items.find(({ id }) => id === newer.id)).toMatchObject({
      title: 'Link the file from the documentation',
      item: null,
      surface: 'answers',
      waited_hours: 24,
      expires_at: ago(-89).toISOString(),
      evidence: { sources: 1, newest_on: '2026-08-19' },
    });
    expect(JSON.stringify(answer)).not.toContain(codonic.id);
    const first = await list({ limit: 1 });
    const second = await list({ limit: 1, cursor: first.next_cursor ?? '' });
    expect([...idsOf(first), ...idsOf(second)]).toEqual(idsOf(answer).slice(0, 2));
  });

  test('tells research, results, dated changes and an own edit apart, and counts what waits of each', async () => {
    const { waiting: before } = await list();
    const made = {
      research: [await propose(adding(), { origin: 'scan' })],
      results: [
        await propose({}, { kind: 'lesson_record', origin: 'lesson' }),
        await propose(adding(), { origin: 'triggered' }),
      ],
      dated: [
        await propose(adding(), { origin: 'watch' }),
        await propose(adding({ kind: 'dated_change' }), { kind: 'dated_change', origin: 'scan' }),
      ],
      admin: [await propose(adding(), { origin: 'admin' })],
    };
    const { waiting } = await list();
    expect(waiting).toEqual({
      all: before.all + 6,
      research: before.research + 1,
      results: before.results + 2,
      dated: before.dated + 2,
      admin: before.admin + 1,
    });
    for (const source of ['research', 'results', 'dated', 'admin'] as const) {
      const { items } = await list({ source });
      expect(items).toHaveLength(waiting[source]);
      expect(items.every((item) => item.source === source)).toBe(true);
      expect(idsOf({ items })).toEqual(expect.arrayContaining(made[source].map(({ id }) => id)));
    }
  });

  test('has what was decided, the newest first, with who decided and the version it made', async () => {
    const item = await buildKnowledgeItem(app.build, { version: 5 });
    const by = staff.admin.identityId;
    const about = { knowledge_item_id: item.id, kind: 'edit' };
    const approved = await propose({}, { ...about, state: 'approved', decided_at: ago(3) });
    const version = await buildKnowledgeVersion(app.build, {
      item_id: item.id,
      version: 5,
      proposal_id: approved.id,
    });
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('learning_proposals')
        .set({ knowledge_version_id: version.id, decided_by_identity_id: by })
        .where('id', '=', approved.id)
        .execute(),
    );
    const rejected = await propose(
      {},
      { ...about, state: 'rejected', created_at: ago(4), decided_at: ago(2), decision_reason: 'One source' },
    );
    const undone = await propose(
      {},
      {
        ...about,
        state: 'rolled_back',
        decided_at: ago(20),
        rolled_back_at: ago(1),
        rolled_back_by_identity_id: by,
      },
    );
    const expired = await propose(
      {},
      { ...about, state: 'expired', created_at: ago(95), expires_at: ago(5) },
    );
    const inOther = await propose({
      changes: [{ action: 'edit', knowledge_item_id: item.id, based_on_version: 5, values: {} }],
    });
    const { items, decided } = await list({ view: 'decided', knowledge_item_id: item.id });
    expect(idsOf({ items })).toEqual([undone.id, rejected.id, approved.id, expired.id]);
    expect(items).toMatchObject([
      { rolled_back_by: staff.admin.email, rolled_back_at: ago(1).toISOString() },
      { decision_reason: 'One source', waited_hours: 48, made_version: null, expires_at: null },
      { decided_by: staff.admin.email, made_version: 5 },
      { waited_hours: 90 * 24 },
    ]);
    expect(decided.approved).toBeGreaterThanOrEqual(1);
    expect(decided.rolled_back).toBeGreaterThanOrEqual(1);
    expect(idsOf(await list({ knowledge_item_id: item.id }))).toEqual([inOther.id]);
    const half = await list({ view: 'decided', knowledge_item_id: item.id, limit: 3 });
    expect(
      idsOf(
        await list({
          view: 'decided',
          knowledge_item_id: item.id,
          limit: 3,
          cursor: half.next_cursor ?? '',
        }),
      ),
    ).toEqual([expired.id]);
  });

  test('says when the next research run is due', async () => {
    // The scan of every night at 01:45, and before it the first item whose sources are to be read again.
    const day13 = Date.UTC(2027, 0, 13) / day;
    const { next_research: scan } = await list();
    expect(scan).toMatchObject({ kind: 'scan', at: '2027-01-13T01:45:00.000Z', item: null });
    // Six types on six surfaces, each pair once in 28 days.
    const pairs = ['store_app', 'browser_extension', 'desktop_plugin', 'open_source', 'appliance']
      .concat('business_platform')
      .flatMap((product_type) =>
        ['search', 'answers', 'stores', 'oss', 'communities', 'outreach'].map((surface) => ({
          product_type,
          surface,
        })),
      );
    expect(scan?.scans).toEqual(pairs.filter((_pair, n) => (day13 + n) % 28 === 0));
    expect(scan?.scans.length).toBeGreaterThan(0);

    // A change is watched on Mondays, and every day once it is 30 days away: from midnight on, before the scan.
    const dated = (effective_on: string) =>
      buildKnowledgeItem(app.build, { kind: 'dated_change', effective_on, title: `On ${effective_on}` });
    await dated('2027-06-01');
    await dated('2027-01-12');
    expect((await list()).next_research).toMatchObject({ kind: 'scan' });
    const soon = await dated('2027-01-25');
    expect((await list()).next_research).toEqual({
      kind: 'watch',
      at: '2027-01-13T00:00:00.000Z',
      item: { id: soon.id, title: 'On 2027-01-25', version: 1 },
      scans: [],
    });

    const at = new Date(app.clock.now().getTime() + 3_600_000);
    // One without a day of its own is due by its last reading.
    const item = await buildKnowledgeItem(app.build, {
      title: 'Read again',
      last_verified_at: new Date(at.getTime() - 90 * day),
      verify_every_days: 90,
    });
    expect((await list()).next_research).toEqual({
      kind: 'verify',
      at: at.toISOString(),
      item: { id: item.id, title: 'Read again', version: 1 },
      scans: [],
    });
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('knowledge_items')
        .set({ verify_due_at: ago(1) })
        .where('id', '=', item.id)
        .execute(),
    );
    expect((await list()).next_research).toMatchObject({
      kind: 'verify',
      at: app.clock.now().toISOString(),
    });
    // An item already in `due` is included on its 14-day retry schedule.
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('knowledge_items')
        .set({ state: 'due', verify_due_at: ago(14) })
        .where('id', '=', item.id)
        .execute(),
    );
    expect((await list()).next_research).toMatchObject({
      kind: 'verify',
      item: { id: item.id },
      at: app.clock.now().toISOString(),
    });
  });
});

describe('review.get', () => {
  test('"retire and replace": the difference, the evidence and what it would touch as counts', async () => {
    const old = await buildKnowledgeItem(app.build, { title: 'Publish the file', version: 2 });
    const other = await buildKnowledgeItem(app.build, { title: 'The file again' });
    for (const org_id of [codonic.id, tidewater.id]) {
      const product_id = (await buildProduct(app.build, { org_id })).id;
      const plan_id = (await buildPlan(app.build, { org_id, product_id })).id;
      // Both items in one organization: it is counted once.
      const knowledge_item_ids = [old.id, other.id];
      await buildPlanItem(app.build, { org_id, product_id, plan_id, knowledge_item_ids });
    }
    await buildPlaybookVersion(app.build, {
      state: 'live',
      catalog_rows: stored([
        { knowledge_item_id: old.id, version: 2 },
        { knowledge_item_id: other.id, version: 1 },
      ]),
    });
    const retire = {
      action: 'retire' as const,
      reason: 'contradicted' as const,
      replaced_by: 'added' as const,
    };
    const runId = '10000000-0000-4000-8000-000000000001';
    const proposal = await propose(
      {
        changes: [
          { ...retire, knowledge_item_id: old.id, based_on_version: 1 },
          { ...retire, knowledge_item_id: other.id, based_on_version: 1, replaced_by: old.id },
          { action: 'add', values: content() },
        ],
        note: 'Nobody requests it.',
        weakened_by: 'The number comes from a vendor.',
      },
      { kind: 'retire', knowledge_item_id: old.id, origin_run_id: runId },
    );
    const answer = await app.staff.support.call('review.get', { proposal_id: proposal.id });
    expect(answer).toMatchObject({
      status: 'ok',
      data: {
        title: 'Publish the file',
        note: 'Nobody requests it.',
        weakened_by: 'The number comes from a vendor.',
        changes: [
          {
            action: 'retire',
            item: { id: old.id, version: 2 },
            is_outdated: true,
            fields: [],
            retired_reason: 'contradicted',
            replaced_by: { id: null, title: 'Link the file from the documentation' },
          },
          { is_outdated: false, replaced_by: { id: old.id, title: 'Publish the file' } },
          { action: 'add', item: null, sources: [{ url: 'https://vendor.example/study' }] },
        ],
        record: null,
        read_sources: [
          {
            source_kind: 'vendor_published',
            source_date: '2026-08-19',
            read_on: '2027-01-08',
            quoted_as: `proposal ${proposal.id}, source 1`,
          },
        ],
        touches: { plan_items: 2, organizations: 2, campaigns: 0, lessons: 0, playbooks: 1 },
        proposed_by: { by: 'research_run', name: null, run_id: runId },
        graded_by: [],
        gate: { is_met: false, why: 'It was never compared as it is now', comparison: null },
      },
      outside: [{ from: 'A vendor', text: '97% of the files received no requests.' }],
      show: { result: { screen: 'AdminKnowledge', params: { proposal: proposal.id } } },
    });
    if (answer.status !== 'ok') throw new Error(answer.status);
    const fields = answer.data.changes[2]?.fields.map(({ field, before }) => [field, before]);
    // What is empty is not a part of what an item adds.
    expect(fields).toContainEqual(['statement', null]);
    expect(fields).not.toContainEqual(['works_when', null]);
    const text = JSON.stringify(answer);
    for (const { id, name } of [codonic, tidewater]) {
      expect(text).not.toContain(id);
      expect(text).not.toContain(name);
    }
  });

  test('an edit shows each field before and after, also once the item has moved on', async () => {
    const item = await buildKnowledgeItem(app.build, { statement: 'Within a day', version: 2 });
    const source = page({ quote: 'Within two days.' }) as ProposalEvidence & { url: string };
    const proposal = await propose(
      {
        changes: [
          {
            action: 'edit',
            knowledge_item_id: item.id,
            based_on_version: 1,
            values: { statement: 'Within two days', confidence: 'high' },
            sources: [source],
          },
        ],
      },
      { kind: 'edit', origin: 'admin', proposed_by_identity_id: staff.owner.identityId },
    );
    await buildKnowledgeVersion(app.build, {
      item_id: item.id,
      version: 1,
      content: stored({ statement: 'Within a week', confidence: 'high' }),
    });
    const answer = await app.staff.support.call('review.get', { proposal_id: proposal.id });
    expect(answer).toMatchObject({
      data: {
        source: 'admin',
        changes: [
          {
            is_outdated: true,
            fields: [{ field: 'statement', before: 'Within a week', after: 'Within two days' }],
            sources: [{ quoted_as: `proposal ${proposal.id}, change 1, source 1` }],
          },
        ],
        proposed_by: { by: 'staff', name: staff.owner.email, run_id: null },
      },
      outside: [{}, { text: 'Within two days.' }],
    });
  });

  test('only a change of what agents do needs a comparison', async () => {
    const tactic = await buildKnowledgeItem(app.build);
    const dated = await buildKnowledgeItem(app.build, { kind: 'dated_change' });
    const edit = (knowledge_item_id: string, values: Partial<KnowledgeContent>) =>
      propose(
        { changes: [{ action: 'edit', knowledge_item_id, based_on_version: 1, values }] },
        { kind: 'edit' },
      );
    const needs = async (proposal: { id: string }) => {
      const { needs_comparison, gate } = await get(proposal.id);
      expect(gate === null).toBe(!needs_comparison);
      return needs_comparison;
    };
    expect(await needs(await edit(tactic.id, { statement: 'Another one' }))).toBe(true);
    expect(await needs(await edit(tactic.id, { verify_every_days: 60, confidence: 'low' }))).toBe(false);
    expect(await needs(await edit(tactic.id, {}))).toBe(false);
    expect(await needs(await edit(dated.id, { statement: 'It moved', effective_on: '2027-04-01' }))).toBe(
      false,
    );
    expect(await needs(await propose(adding()))).toBe(true);
    expect(await needs(await propose(adding({ kind: 'dated_change' })))).toBe(false);
  });

  test('a record from a lesson names nobody', async () => {
    const related = await buildKnowledgeItem(app.build);
    const record = {
      claim: 'Fourteen days read a listing better than seven',
      surface: 'stores',
      product_type: 'store_app',
      place: null,
      mechanism: 'listing_test',
      direction: 'helped',
      evidence_class: 'measured',
      size: '100_to_999',
      held_for: 'two_readings',
      relates_to: related.id,
    } as const;
    const proposal = await propose(
      { record },
      { kind: 'lesson_record', origin: 'lesson', evidence: stored([]) },
    );
    expect(await get(proposal.id)).toMatchObject({
      title: record.claim,
      surface: 'stores',
      product_types: ['store_app'],
      evidence: { sources: 0, newest_on: null },
      record,
      proposed_by: { by: 'lesson', name: null, run_id: null },
      needs_comparison: false,
    });
  });

  test('has the comparison, how it was graded, and whether it opens the gate', async () => {
    const task = 'listener.score' as const;
    await app.staff.owner.ok('evaluation.case_save', {
      task,
      case: {
        key: 'a',
        input: { job: 'Score this.' },
        expected: { score: 8 },
        graders: [{ kind: 'code', check: 'equals', path: 'score', value: 8 }],
        came_from: 'by_hand',
      },
    });
    const { id: evaluation_id } = await app.staff.support.ok('evaluation.get', { task });
    const side = { provider: 'gemini', model: 'a-model', settings: {}, whole_suite: true, brought_case: 'a' };
    const run = await buildEvalRun(app.build, {
      evaluation_id: evaluation_id ?? '',
      task,
      candidate: stored(side),
      baseline: stored({ ...side, brought_case: null }),
    });
    await finish(app, run.id, [result('a', true, false)], { won: true });
    const proposal = await propose(adding(), {
      state: 'compared',
      comparison_won: true,
      eval_run_id: run.id,
    });
    expect(await get(proposal.id)).toMatchObject({
      comparison_won: true,
      graded_by: ['code'],
      gate: {
        is_met: true,
        why: null,
        holds_until: ago(-7).toISOString(),
        comparison: { id: run.id, won: true, cases: 1 },
      },
    });
  });

  test('an own proposal of an organization is not there, and one about a layer changes no item', async () => {
    const own = await buildLearningProposal(app.build, { org_id: codonic.id });
    for (const proposal_id of [own.id, missing]) {
      expect(await app.staff.owner.refused('review.get', { proposal_id })).toMatchObject({
        reason: 'not_found',
      });
    }
    const layer = await buildLearningProposal(app.build, {
      kind: 'edit',
      target: 'playbook',
      diff: stored({ items: [] }),
    });
    expect(await get(layer.id)).toMatchObject({ target: 'playbook', title: 'An edit', changes: [] });
  });
});

describe('review.ask', () => {
  const ask = (proposal_id: string, question: string) =>
    app.staff.admin.ok('review.ask', { proposal_id, question });

  test('keeps the question, leaves the proposal open and queues a Verify run', async () => {
    const item = await buildKnowledgeItem(app.build, { title: 'Post at nine' });
    const proposal = await propose({
      changes: [
        { action: 'edit', knowledge_item_id: item.id, based_on_version: 1, values: { statement: 'At ten' } },
      ],
    });
    const question = 'Is there a second source?';
    expect(await ask(proposal.id, question)).toMatchObject({
      state: 'proposed',
      question,
      asked_at: app.clock.now().toISOString(),
    });
    expect(app.fakes.jobs.of('research.verify').at(-1)).toMatchObject({
      payload: { learning_proposal_id: proposal.id, knowledge_item_id: item.id },
      key: `research.verify:${proposal.id}`,
    });
    expect((await app.events(null)).at(-1)).toMatchObject({ name: 'proposal.asked', record_id: proposal.id });
    expect((await app.audit('review.ask')).at(-1)).toMatchObject({ reason: question });
    expect(await ask(proposal.id, 'And what of weekends?')).toMatchObject({
      question: 'And what of weekends?',
    });
  });

  test('one to add has no item yet, so the run is told of the proposal alone', async () => {
    const proposal = await propose(adding());
    await ask(proposal.id, 'Who else says so?');
    expect(app.fakes.jobs.of('research.verify').at(-1)?.payload).toEqual({
      learning_proposal_id: proposal.id,
    });
  });

  test('refuses one that is compared or decided, one about a layer, and one that is not there', async () => {
    const question = 'Who else says so?';
    const refused = (proposal_id: string) => app.staff.admin.refused('review.ask', { proposal_id, question });
    const before = app.fakes.jobs.of('research.verify').length;
    for (const state of ['comparing', 'compared', 'approved', 'rejected', 'rolled_back', 'expired']) {
      expect(await refused((await propose(adding(), { state })).id), state).toMatchObject({
        reason: 'state',
      });
    }
    const layer = await buildLearningProposal(app.build, { target: 'instruction' });
    expect(await refused(layer.id)).toMatchObject({ reason: 'invalid', field: 'proposal_id' });
    expect(await refused(missing)).toMatchObject({ reason: 'not_found' });
    expect(app.fakes.jobs.of('research.verify')).toHaveLength(before);
  });
});

describe('review.approve', () => {
  test('adds an item with its sources, verified today, and its first version', async () => {
    const proposal = await compared(
      adding({ key: 'answers.linked-file', gates: ['A README'] }),
      {},
      { kind: 'add' },
    );
    const shown = await decide.approve(proposal.id, { reason: 'Two of us read it' });
    expect(shown).toMatchObject({
      state: 'approved',
      decided_by: staff.admin.email,
      decided_at: app.clock.now().toISOString(),
      decision_reason: 'Two of us read it',
      made_version: 1,
      playbook_drafts: [],
    });
    const { items: found } = await app.staff.support.ok('knowledge.list', { q: 'answers.linked-file' });
    const item = await itemNow(found[0]?.id ?? '');
    expect(item).toMatchObject({
      version: 1,
      state: 'live',
      statement: 'Link it from the README.',
      gates: ['A README'],
      last_verified_at: app.clock.now().toISOString(),
      verify_due_at: ago(-90).toISOString(),
      change: { how: 'added' },
      sources: [{ url: 'https://vendor.example/study', publisher: 'A vendor' }],
      versions: 1,
    });
    const history = await app.staff.support.ok('knowledge.history', { knowledge_item_id: item.id });
    expect(history.items).toMatchObject([
      {
        version: 1,
        is_current: true,
        content: { key: 'answers.linked-file' },
        sources: [{ publisher: 'A vendor' }],
        proposal: { id: proposal.id },
      },
    ]);
    const events = (await app.events(null)).slice(-2);
    expect(events).toMatchObject([
      { name: 'proposal.approved', record_id: proposal.id },
      { name: 'knowledge.changed', record_id: item.id, state_after: 'live' },
    ]);
    expect(app.fakes.jobs.of('knowledge.embed').at(-1)).toMatchObject({
      payload: { knowledge_item_id: item.id },
      key: `knowledge.embed:${item.id}`,
    });
    expect((await app.audit('review.approve')).at(-1)).toMatchObject({ reason: 'Two of us read it' });
  });

  test('gives an item that was due another version, and keeps what the proposal does not name', async () => {
    const item = await buildKnowledgeItem(app.build, {
      statement: 'Post at nine',
      works_when: 'On weekdays',
      state: 'due',
      last_verified_at: ago(95),
      verify_due_at: ago(5),
    });
    const kept = await buildKnowledgeSource(app.build, { item_id: item.id, url: 'https://kept.example/' });
    await buildKnowledgeSource(app.build, { item_id: item.id, url: 'https://gone.example/' });
    const { url: _, ...of } = page();
    const proposal = await compared({
      changes: [
        {
          ...(editing(item.id, {
            statement: 'Post at ten',
            evidence_strength: 'vendor_published',
          }) as Extract<Change, { action: 'edit' }>),
          sources: [
            { ...of, url: 'https://kept.example/' },
            { ...of, url: 'https://new.example/' },
          ],
        },
      ],
    });
    expect(await decide.approve(proposal.id)).toMatchObject({ made_version: 2 });
    const after = await itemNow(item.id);
    expect(after).toMatchObject({
      version: 2,
      state: 'live',
      stale: false,
      statement: 'Post at ten',
      works_when: 'On weekdays',
      last_verified_at: app.clock.now().toISOString(),
      change: { how: 'changed', fields: ['evidence_strength', 'sources', 'statement'] },
    });
    expect(after.sources.map(({ url }) => url).sort()).toEqual([
      'https://kept.example/',
      'https://new.example/',
    ]);
    // A page that stays is the same row, under the same name.
    expect(await app.find('knowledge_sources', kept.id)).toMatchObject({ publisher: 'A vendor' });
    expect(app.fakes.jobs.of('knowledge.apply_change').at(-1)).toMatchObject({
      payload: { knowledge_item_id: item.id },
      key: `knowledge.apply_change:${item.id}`,
    });
    // One event for the item, with the state that it has now.
    const events = (await app.events(null)).filter(({ record_id }) => record_id === item.id);
    expect(events).toMatchObject([{ name: 'knowledge.changed', state_after: 'live' }]);
  });

  test('retires an item into the one that it adds, and opens a draft of the playbook that holds it', async () => {
    const type = 'desktop_plugin' as const;
    const old = await buildKnowledgeItem(app.build, { key: 'PLG-01', product_types: [type] });
    const beside = await buildKnowledgeItem(app.build, { key: 'PLG-02', product_types: [type] });
    const live = await buildPlaybookVersion(app.build, {
      product_type: type,
      state: 'live',
      catalog_rows: stored([
        { knowledge_item_id: old.id, version: 1 },
        { knowledge_item_id: beside.id, version: 1 },
      ]),
    });
    const proposal = await compared(
      {
        changes: [
          ...adding({ key: 'PLG-03', title: 'The newer way', product_types: [type] }).changes,
          retiring(old.id, { replaced_by: 'added' }),
        ],
      },
      {},
      { kind: 'retire', knowledge_item_id: old.id },
    );
    const would = await app.staff.admin.call('review.approve', { proposal_id: proposal.id });
    expect(would).toMatchObject({ status: 'needs_confirm' });
    expect(JSON.stringify(would)).toContain('would be retired');
    expect(JSON.stringify(would)).toContain('A draft is opened of 1 playbook');
    expect((await itemNow(old.id)).state).toBe('live');

    const { playbook_drafts } = await decide.approve(proposal.id);
    expect(playbook_drafts).toEqual([{ product_type: type, version: live.version + 1 }]);
    const after = await itemNow(old.id);
    expect(after).toMatchObject({
      state: 'retired',
      version: 1,
      retired: { reason: 'contradicted', note: null, replaced_by: { title: 'The newer way' } },
    });
    const draft = await app.staff.support.ok('playbook.get', {
      product_type: type,
      version: live.version + 1,
    });
    expect(draft.state).toBe('draft');
    expect(draft.catalog.map(({ key }) => key).sort()).toEqual(['PLG-02', 'PLG-03']);
    expect(await app.find('playbook_versions', live.id)).toMatchObject({ state: 'live' });
    expect((await app.events(null)).filter(({ record_id }) => record_id === old.id)).toMatchObject([
      { name: 'knowledge.retired', state_after: 'retired' },
    ]);
  });

  const live = (product_type: string, ...held: { id: string }[]) =>
    buildPlaybookVersion(app.build, {
      product_type,
      state: 'live',
      catalog_rows: stored(held.map(({ id }) => ({ knowledge_item_id: id, version: 1 }))),
    });
  const rowsOf = async (id: string) =>
    ((await app.find('playbook_versions', id))?.catalog_rows ?? []) as unknown as {
      knowledge_item_id: string;
      version: number;
    }[];
  const versionId = async (product_type: 'appliance' | 'open_source' | 'store_app', version: number) =>
    (await app.staff.support.ok('playbook.get', { product_type, version })).id;

  test('gathers what is decided one after the other in one draft, and a row that is added too', async () => {
    const type = 'appliance' as const;
    const [a, b] = [
      await buildKnowledgeItem(app.build, { key: 'APL-01', product_types: [type] }),
      await buildKnowledgeItem(app.build, { key: 'APL-02', product_types: [type] }),
    ];
    const serves = await live(type, a, b);
    const next = [{ product_type: type, version: serves.version + 1 }];
    const first = await compared({ changes: [editing(a.id, { statement: 'A, better' })] });
    expect((await decide.approve(first.id)).playbook_drafts).toEqual(next);
    const second = await compared({ changes: [editing(b.id, { statement: 'B, better' })] });
    expect((await decide.approve(second.id)).playbook_drafts).toEqual(next);
    const more = await compared(adding({ key: 'APL-03', product_types: [type] }), {}, { kind: 'add' });
    const would = await app.staff.admin.call('review.approve', { proposal_id: more.id });
    expect(JSON.stringify(would)).toContain('a row in a draft of 1 playbook');
    expect((await decide.approve(more.id)).playbook_drafts).toEqual(next);
    const draft = await app.staff.support.ok('playbook.get', {
      product_type: type,
      version: serves.version + 1,
    });
    expect(draft.catalog.map(({ key, version }) => [key, version])).toEqual([
      ['APL-01', 2],
      ['APL-02', 2],
      ['APL-03', 1],
    ]);
    expect(draft.note.split('\n')).toHaveLength(3);
    // One that is being compared is what the comparison is about, so the next decision has a draft of its own.
    const running = await buildEvalRun(app.build, {
      evaluation_id: (await buildEvaluation(app.build)).id,
      task: 'planner.plan',
    });
    await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .updateTable('playbook_versions')
        .set({ state: 'in_evaluation', eval_run_id: running.id })
        .where('id', '=', draft.id)
        .execute(),
    );
    const third = await compared({ changes: [editing(a.id, { statement: 'A, once more' }, 2)] });
    expect((await decide.approve(third.id)).playbook_drafts).toEqual([
      { product_type: type, version: serves.version + 2 },
    ]);
    // A tactic for a playbook that does not serve yet, and a fact, are no rows of one.
    const fact = await compared(adding({ kind: 'fact', key: 'APL-04', product_types: [type] }));
    expect((await decide.approve(fact.id)).playbook_drafts).toEqual([]);
  });

  test('a rollback takes its version out of every draft that has it, a draft of a person too', async () => {
    const type = 'open_source' as const;
    const [item, other] = [
      await buildKnowledgeItem(app.build, { key: 'OSS-01', product_types: [type], statement: 'First' }),
      await buildKnowledgeItem(app.build, { key: 'OSS-02', product_types: [type] }),
    ];
    const serves = await live(type, item, other);
    const proposal = await compared({ changes: [editing(item.id, { statement: 'Second' })] });
    const { playbook_drafts } = await decide.approve(proposal.id);
    const own = await app.staff.admin.ok('playbook.draft_save', {
      product_type: type,
      items: [],
      rows: [
        { do: 'set', knowledge_item_id: item.id },
        { do: 'retire', knowledge_item_id: other.id },
      ],
      note: 'My own idea',
    });
    expect((await decide.rollback(proposal.id)).playbook_drafts).toEqual([
      { product_type: type, version: serves.version + 1 },
      { product_type: type, version: own.version },
    ]);
    const kept = { knowledge_item_id: item.id, version: 3 };
    expect(await rowsOf(await versionId(type, playbook_drafts[0]?.version ?? 0))).toEqual([
      kept,
      { knowledge_item_id: other.id, version: 1 },
    ]);
    // What else the person changed is theirs.
    expect(await rowsOf(own.id)).toEqual([kept]);
  });

  test('an edit has the strength of its best source, keeps one that was opened, and is checked here too', async () => {
    const item = await buildKnowledgeItem(app.build, { evidence_strength: 'practitioner' });
    await buildKnowledgeSource(app.build, {
      item_id: item.id,
      url: 'https://one.example/',
      source_kind: 'practitioner',
      opened: true,
    });
    const { url: _, ...read } = page();
    const source = (more: Partial<Omit<ProposalEvidence, 'url'>> = {}) => ({
      ...read,
      url: 'https://a.example/',
      ...more,
    });
    const edit = (values: Partial<KnowledgeContent>, sources?: ReturnType<typeof source>[]): Change => ({
      ...(editing(item.id, values) as Extract<Change, { action: 'edit' }>),
      ...(sources === undefined ? {} : { sources }),
    });
    const no = { reason: 'invalid', field: 'changes' };
    const wrong: Change[] = [
      edit({ evidence_strength: 'documented' }),
      edit({}, []),
      edit({}, [source({ opened: false })]),
      // The strength has to follow the sources.
      edit({}, [source()]),
      edit({ evidence_strength: 'documented' }, [source()]),
    ];
    for (const [n, change] of wrong.entries()) {
      const { id } = await propose({ changes: [change] });
      expect(await refused.approve(id), `${n}`).toMatchObject(no);
      const input = { changes: [change], note: 'It says so' };
      expect(await app.staff.admin.refused('knowledge.propose', input), `${n}`).toMatchObject(no);
    }
    const bad = await compared(adding({ evidence_strength: 'documented' }));
    expect(await refused.approve(bad.id)).toMatchObject(no);
    const right = await propose({
      changes: [edit({ evidence_strength: 'vendor_published' }, [source()])],
    });
    await decide.approve(right.id);
    expect(await itemNow(item.id)).toMatchObject({ evidence_strength: 'vendor_published', version: 2 });
  });

  test('counts as verified only where a page was read for it, and a rollback gives the day back', async () => {
    const make = () =>
      buildKnowledgeItem(app.build, {
        state: 'due',
        last_verified_at: ago(95),
        verify_due_at: ago(5),
        verify_every_days: 90,
      });
    const item = await make();
    const unread = await compared(
      { changes: [editing(item.id, { statement: 'In other words' })] },
      {},
      { evidence: stored([]) },
    );
    await decide.approve(unread.id);
    const before = {
      last_verified_at: ago(95).toISOString(),
      verify_due_at: ago(5).toISOString(),
      stale: true,
    };
    expect(await itemNow(item.id)).toMatchObject({ ...before, state: 'due', version: 2 });
    const longer = await propose(
      { changes: [editing(item.id, { verify_every_days: 120 }, 2)] },
      { evidence: stored([]) },
    );
    await decide.approve(longer.id);
    expect(await itemNow(item.id)).toMatchObject({
      last_verified_at: ago(95).toISOString(),
      verify_due_at: ago(-25).toISOString(),
    });

    // Two that were read, on two days, and taken back in either order.
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const { id } = await make();
      const ids: string[] = [];
      for (const [n, statement] of ['One', 'Two'].entries()) {
        const proposal = await compared({ changes: [editing(id, { statement }, n + 1)] });
        await decide.approve(proposal.id);
        ids.push(proposal.id);
        await app.clock.advance(60_000);
      }
      const today = (await itemNow(id)).last_verified_at;
      expect(await itemNow(id)).toMatchObject({ state: 'live', stale: false });
      await decide.rollback(ids[order[0] ?? 0] ?? '');
      if (order[0] === 0) expect((await itemNow(id)).last_verified_at).toBe(today);
      await decide.rollback(ids[order[1] ?? 0] ?? '');
      const after = await itemNow(id);
      expect(after.stale).toBe(true);
      expect(new Date(after.verify_due_at ?? 0).getTime()).toBe(
        new Date(after.last_verified_at ?? 0).getTime() + 90 * day,
      );
      expect(new Date(after.last_verified_at ?? 0).getTime()).toBeLessThan(ago(94).getTime());
    }
  });

  test('merges items into the one that stays', async () => {
    const stays = await buildKnowledgeItem(app.build);
    const goes = await buildKnowledgeItem(app.build);
    const proposal = await compared({
      changes: [
        editing(stays.id, { statement: 'Both of them' }),
        retiring(goes.id, { reason: 'merged', replaced_by: stays.id }),
      ],
    });
    await decide.approve(proposal.id);
    expect(await itemNow(stays.id)).toMatchObject({ version: 2, statement: 'Both of them' });
    expect((await itemNow(goes.id)).retired).toMatchObject({
      reason: 'merged',
      replaced_by: { id: stays.id },
    });
  });

  test('asks for a won comparison where it changes what agents do', async () => {
    const no = 'not through its comparison';
    const never = await propose(adding());
    expect(await refused.approve(never.id)).toMatchObject(isNow(no));
    const lost = await compared(adding(), { won: false });
    const old = await compared(adding(), { at: ago(8) });
    const unsafe = await compared(adding(), { won: false, mustPass: true });
    for (const { id } of [lost, old, unsafe]) {
      expect(await refused.approve(id)).toMatchObject(isNow(no));
      // Only the owner may say why it goes on without one.
      expect(await refused.approve(id, { override_reason: 'The API is gone' })).toMatchObject({
        reason: 'role',
      });
    }
    const override = (proposal_id: string) => ({ proposal_id, override_reason: 'The API is gone' });
    // Nobody can for a case that must pass, nor for a comparison that was never made.
    for (const { id } of [unsafe, never])
      expect(await app.staff.owner.refused('review.approve', override(id))).toMatchObject(isNow(no));
    expect(await app.staff.owner.ok('review.approve', override(lost.id))).toMatchObject({
      state: 'approved',
      decision_reason: 'The API is gone',
    });
    expect((await app.audit('review.approve')).at(-1)).toMatchObject({
      reason: 'The API is gone',
      details: { is_overridden: true },
    });
    const won = await compared(adding());
    expect(await refused.approve(won.id, { eval_run_id: lost.eval_run_id ?? '' })).toMatchObject({
      reason: 'invalid',
      field: 'eval_run_id',
    });
    expect(await decide.approve(won.id, { eval_run_id: won.eval_run_id ?? '' })).toMatchObject({
      state: 'approved',
    });
  });

  test('refuses what was written for an item as it no longer is', async () => {
    const item = await buildKnowledgeItem(app.build, { version: 3 });
    const gone = await buildKnowledgeItem(app.build, { state: 'retired', retired_at: ago(1) });
    await buildKnowledgeItem(app.build, { key: 'taken.key', title: 'Who has it' });
    const days = { verify_every_days: 30 };
    const change = async (...changes: Change[]) => refused.approve((await propose({ changes })).id);
    expect(await change(editing(item.id, days, 2))).toMatchObject(isNow('outdated'));
    expect(await change(editing(gone.id, days))).toMatchObject(isNow('retired'));
    const taken = await compared(adding({ key: 'taken.key' }));
    expect(await refused.approve(taken.id)).toMatchObject({ reason: 'invalid', field: 'changes' });
    const dated = await buildKnowledgeItem(app.build, { kind: 'dated_change', effective_on: '2027-03-01' });
    expect(await change(retiring(dated.id, { replaced_by: gone.id }))).toMatchObject(isNow('retired'));
    expect((await itemNow(item.id)).version).toBe(3);
  });

  test('refuses one that is decided or being compared, one about a layer, and one that is not there', async () => {
    for (const state of ['comparing', 'approved', 'rejected', 'rolled_back', 'expired']) {
      expect(await refused.approve((await propose(adding(), { state })).id), state).toMatchObject(
        isNow(state.replace('_', ' ')),
      );
    }
    const layer = await buildLearningProposal(app.build, { target: 'playbook' });
    expect(await refused.approve(layer.id)).toMatchObject({ reason: 'invalid', field: 'proposal_id' });
    expect(await refused.approve(missing)).toMatchObject({ reason: 'not_found' });
  });

  test('accepts the record of a lesson for the item that it speaks for, and has its organization told', async () => {
    const item = await buildKnowledgeItem(app.build);
    const record = (relates_to: string | null): ProposalDiff['record'] => ({
      claim: 'A tagged link brings more visits',
      surface: 'stores',
      product_type: 'store_app',
      place: null,
      mechanism: 'link_clicks',
      direction: 'helped',
      evidence_class: 'measured',
      size: '100_to_999',
      held_for: 'two_readings',
      relates_to,
    });
    const lesson = { kind: 'lesson_record', origin: 'lesson' };
    const proposal = await propose(
      { record: record(item.id) },
      { ...lesson, shared_ref: randomUUID(), knowledge_item_id: item.id },
    );
    expect(await decide.approve(proposal.id)).toMatchObject({ state: 'approved', made_version: null });
    expect((await itemNow(item.id)).version).toBe(1);
    expect(app.fakes.jobs.of('knowledge.apply_change').at(-1)?.payload).toEqual({
      learning_proposal_id: proposal.id,
    });
    const alone = await propose({ record: record(null) }, lesson);
    expect(await refused.approve(alone.id)).toMatchObject(isNow('without a change'));
  });
});

describe('review.reject', () => {
  test('closes it with the reason and changes no item', async () => {
    const item = await buildKnowledgeItem(app.build, { statement: 'As it was' });
    const proposal = await compared(
      { changes: [editing(item.id, { statement: 'Another' })] },
      { won: false },
    );
    expect(await decide.reject(proposal.id, 'It lost')).toMatchObject({
      state: 'rejected',
      decision_reason: 'It lost',
      decided_by: staff.admin.email,
    });
    expect(await itemNow(item.id)).toMatchObject({ version: 1, statement: 'As it was' });
    expect((await app.events(null)).at(-1)).toMatchObject({
      name: 'proposal.rejected',
      record_id: proposal.id,
    });
    expect((await app.audit('review.reject')).at(-1)).toMatchObject({ reason: 'It lost' });
    expect(await refused.reject(proposal.id)).toMatchObject(isNow('rejected'));
  });

  test('closes one about a layer too, and has the organization of a lesson told', async () => {
    const layer = await buildLearningProposal(app.build, { target: 'instruction' });
    expect(await decide.reject(layer.id)).toMatchObject({ state: 'rejected', target: 'instruction' });
    const lesson = await propose(adding(), { origin: 'lesson', shared_ref: randomUUID() });
    await decide.reject(lesson.id);
    expect(app.fakes.jobs.of('knowledge.apply_change').at(-1)?.payload).toEqual({
      learning_proposal_id: lesson.id,
    });
    const running = await propose(adding(), { state: 'comparing' });
    expect(await refused.reject(running.id)).toMatchObject(isNow('comparing'));
    expect(await refused.reject(missing)).toMatchObject({ reason: 'not_found' });
    const own = await buildLearningProposal(app.build, { org_id: codonic.id });
    expect(await refused.reject(own.id)).toMatchObject({ reason: 'not_found' });
  });
});

describe('review.rollback', () => {
  const approved = async (...changes: Change[]) => {
    const proposal = await compared({ changes });
    await decide.approve(proposal.id);
    return proposal.id;
  };

  test('puts the item back as it was, sources too, as a version of its own', async () => {
    const item = await buildKnowledgeItem(app.build, { statement: 'First', summary: 'Kept' });
    await buildKnowledgeSource(app.build, { item_id: item.id, url: 'https://first.example/' });
    const { url: _, ...of } = page();
    const id = await approved({
      ...(editing(item.id, {
        statement: 'Second',
        evidence_strength: 'vendor_published',
      }) as Extract<Change, { action: 'edit' }>),
      sources: [{ ...of, url: 'https://second.example/' }],
    });
    const shown = await decide.rollback(id);
    expect(shown).toMatchObject({
      state: 'rolled_back',
      rolled_back_by: staff.admin.email,
      rolled_back_at: app.clock.now().toISOString(),
      rollback_reason: 'It made the drafts worse',
    });
    expect(await get(id)).toMatchObject({ rollback_reason: 'It made the drafts worse' });
    expect(await itemNow(item.id)).toMatchObject({
      version: 3,
      state: 'live',
      statement: 'First',
      summary: 'Kept',
      evidence_strength: 'documented',
      sources: [{ url: 'https://first.example/' }],
    });
    const history = await app.staff.support.ok('knowledge.history', { knowledge_item_id: item.id });
    expect(history.items.map(({ version }) => version)).toEqual([3, 2]);
    expect(history.items[0]).toMatchObject({ content: { statement: 'First' }, proposal: { id } });
    expect((await app.events(null)).slice(-2)).toMatchObject([
      { name: 'proposal.rolled_back', record_id: id },
      { name: 'knowledge.changed', record_id: item.id },
    ]);
    expect(app.fakes.jobs.of('knowledge.embed').at(-1)?.payload).toEqual({ knowledge_item_id: item.id });
    expect((await app.audit('review.rollback')).at(-1)).toMatchObject({ reason: 'It made the drafts worse' });
  });

  test('leaves what others changed since, and ends the same in any order', async () => {
    for (const order of [
      [0, 1],
      [1, 0],
    ]) {
      const item = await buildKnowledgeItem(app.build, { statement: 'A', works_when: 'a' });
      const ids = [
        await approved(editing(item.id, { statement: 'B', works_when: 'b' })),
        await approved(editing(item.id, { statement: 'C' }, 2)),
      ];
      const later = await approved(editing(item.id, { title: 'A later title' }, 3));
      const [first = 0, second = 1] = order;
      await decide.rollback(ids[first] ?? '');
      expect(await itemNow(item.id)).toMatchObject(
        first === 0 ? { statement: 'C', works_when: 'a' } : { statement: 'B', works_when: 'b' },
      );
      await decide.rollback(ids[second] ?? '');
      expect(await itemNow(item.id)).toMatchObject({
        statement: 'A',
        works_when: 'a',
        title: 'A later title',
      });
      await decide.rollback(later);
      expect((await itemNow(item.id)).title).toBe(item.title);
    }
  });

  test('takes out what it added, and brings back what that replaced with the day it was verified', async () => {
    const old = await buildKnowledgeItem(app.build, { last_verified_at: ago(20), verify_every_days: 90 });
    const id = await approved(
      { action: 'add', values: content({ title: 'Only for a while' }) },
      retiring(old.id, { replaced_by: 'added' }),
    );
    const next = (await itemNow(old.id)).retired?.replaced_by?.id ?? '';
    const would = await app.staff.admin.call('review.rollback', { proposal_id: id, reason: 'It was wrong' });
    expect(JSON.stringify(would)).toContain('would be in use again');
    await decide.rollback(id, 'It was wrong');
    expect(await itemNow(old.id)).toMatchObject({
      state: 'live',
      retired: null,
      last_verified_at: ago(20).toISOString(),
      verify_due_at: ago(-70).toISOString(),
    });
    expect(await itemNow(next)).toMatchObject({
      state: 'retired',
      retired: { reason: null, note: 'It was wrong', replaced_by: null },
    });
  });

  test('refuses a key that another item has now', async () => {
    const item = await buildKnowledgeItem(app.build, { key: 'mine.first' });
    const id = await approved(editing(item.id, { key: 'mine.second' }));
    await buildKnowledgeItem(app.build, { key: 'mine.first' });
    expect(await refused.rollback(id)).toMatchObject(isNow('in the way'));
    // It is said before the person is asked to confirm.
    const asked = await app.staff.admin.call('review.rollback', { proposal_id: id, reason: 'It was wrong' });
    expect(asked).toMatchObject({ status: 'refused', refusal: { reason: 'state' } });
    expect(await itemNow(item.id)).toMatchObject({ key: 'mine.second', version: 2 });
  });

  test('an item that was retired since says what it said, and stays out of use with nobody told', async () => {
    const item = await buildKnowledgeItem(app.build, { statement: 'First' });
    const id = await approved(editing(item.id, { statement: 'Second' }));
    await app.staff.admin.ok('knowledge.retire_now', {
      knowledge_item_id: item.id,
      reason: 'The API closed',
    });
    const queued = () =>
      ['knowledge.embed', 'knowledge.apply_change'].map(
        (kind) => app.fakes.jobs.of(kind as 'knowledge.embed').length,
      );
    const before = queued();
    const would = await app.staff.admin.call('review.rollback', { proposal_id: id, reason: 'It was wrong' });
    expect(JSON.stringify(would)).toContain('It was retired since then, and stays out of use.');
    await decide.rollback(id);
    expect(await itemNow(item.id)).toMatchObject({ state: 'retired', statement: 'First', version: 3 });
    expect(queued()).toEqual(before);
    expect((await app.events(null)).at(-1)).toMatchObject({ name: 'proposal.rolled_back', record_id: id });
  });

  test('opens a draft of a playbook that holds the version it takes back', async () => {
    const type = 'browser_extension' as const;
    const item = await buildKnowledgeItem(app.build, {
      key: 'EXT-01',
      product_types: [type],
      statement: 'A',
    });
    const id = await approved(editing(item.id, { statement: 'B' }));
    const live = await buildPlaybookVersion(app.build, {
      product_type: type,
      state: 'live',
      catalog_rows: stored([{ knowledge_item_id: item.id, version: 2 }]),
    });
    expect((await decide.rollback(id)).playbook_drafts).toEqual([
      { product_type: type, version: live.version + 1 },
    ]);
  });

  test('refuses what is not approved, one about a layer, and one that is not there', async () => {
    for (const state of ['proposed', 'comparing', 'compared', 'rejected', 'rolled_back', 'expired']) {
      expect(await refused.rollback((await propose(adding(), { state })).id), state).toMatchObject({
        reason: 'state',
      });
    }
    const layer = await buildLearningProposal(app.build, { target: 'playbook', state: 'approved' });
    expect(await refused.rollback(layer.id)).toMatchObject({ reason: 'invalid', field: 'proposal_id' });
    expect(await refused.rollback(missing)).toMatchObject({ reason: 'not_found' });
  });
});

describe('what a decision means in an organization', () => {
  const carry = (about: Parameters<typeof carryKnowledge>[1], orgId = codonic.id) => {
    const { database, clock, ids, ports, config } = app.main.api;
    return asJob(
      { database, clock, ids, jobs: ports.jobs },
      { server: 'main', orgId, jobKind: 'knowledge.apply_change' },
      (call) => carryKnowledge(deskFor(call, ports.machines, config.hard), about),
    );
  };

  test('a retired item has the touched plans looked at, and a person where a campaign runs', async () => {
    const item = await buildKnowledgeItem(app.build, { title: 'Post at nine' });
    const org_id = codonic.id;
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const plan = await buildPlan(app.build, { org_id, product_id });
    const audience = await buildAudience(app.build, { org_id, product_id });
    const campaign = await buildCampaign(app.build, {
      org_id,
      product_id,
      audience_id: audience.id,
      state: 'active',
    });
    const on = { org_id, product_id, plan_id: plan.id, knowledge_item_ids: [item.id] };
    await buildPlanItem(app.build, { ...on, state: 'running', campaign_id: campaign.id });
    await buildPlanItem(app.build, { ...on, state: 'proposed' });
    await buildPlanItem(app.build, { ...on, state: 'done' });
    await app.staff.admin.ok('knowledge.retire_now', {
      knowledge_item_id: item.id,
      reason: 'The API closed',
    });

    expect(await carry({ knowledge_item_id: item.id })).toMatchObject({ plan_items: 2, reviews_asked: 1 });
    const turn = app.fakes.jobs.of('run.supervisor_turn').at(-1);
    expect(turn).toMatchObject({ payload: { product_id }, key: `run.supervisor_turn:${product_id}` });
    const tasks = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx.selectFrom('tasks').selectAll().where('campaign_id', '=', campaign.id).execute(),
    );
    expect(tasks).toMatchObject([
      { kind: 'knowledge.replan', state: 'needs_person', queue_group: 'unblock', minutes: 5 },
    ]);
    // A job may run twice, and an organization with no such plan has nothing to do.
    expect(await carry({ knowledge_item_id: item.id })).toMatchObject({ reviews_asked: 0 });
    expect(await carry({ knowledge_item_id: item.id }, tidewater.id)).toMatchObject({ plan_items: 0 });
  });

  test('a lesson whose record was decided is applied again, and its own change is not touched', async () => {
    const shared_ref = randomUUID();
    const lesson = await buildOrgLesson(app.build, {
      org_id: codonic.id,
      state: 'waiting_review',
      shared_ref,
      applied_at: ago(30),
    });
    const waits = await buildOrgLesson(app.build, {
      org_id: codonic.id,
      state: 'waiting_review',
      shared_ref: randomUUID(),
    });
    const proposal = await propose(adding(), { origin: 'lesson', shared_ref });
    await decide.reject(proposal.id);
    const about = { learning_proposal_id: proposal.id };
    expect(await carry(about)).toMatchObject({ lessons_told: 1 });
    expect(await app.find('org_lessons', lesson.id)).toMatchObject({ state: 'applied', applied_at: ago(30) });
    expect(await app.find('org_lessons', waits.id)).toMatchObject({ state: 'waiting_review' });
    expect((await app.events()).at(-1)).toMatchObject({ name: 'lesson.review_done', record_id: lesson.id });
    expect(await carry(about)).toMatchObject({ lessons_told: 0 });
    // Why goes back to its organization, and to no other.
    const reasons = (orgId: string) =>
      app.main.api.database.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
        sql`select * from app.reasons_on_shared_lessons()`.execute(trx),
      );
    expect((await reasons(codonic.id)).rows).toContainEqual({
      lesson_id: lesson.id,
      reason: 'One vendor alone says so',
    });
    expect((await reasons(tidewater.id)).rows).toEqual([]);
  });

  test('syncs platform_decision to rolled_back on an already-applied lesson', async () => {
    const shared_ref = randomUUID();
    const lesson = await buildOrgLesson(app.build, {
      org_id: codonic.id,
      state: 'applied',
      shared_ref,
      applied_at: ago(30),
    });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('org_lessons')
        .set({ platform_decision: 'applied' })
        .where('id', '=', lesson.id)
        .execute(),
    );
    const proposal = await propose(adding(), {
      origin: 'lesson',
      shared_ref,
      state: 'rolled_back',
    });
    const about = { learning_proposal_id: proposal.id };
    expect(await carry(about)).toMatchObject({ lessons_told: 1 });
    expect(await app.find('org_lessons', lesson.id)).toMatchObject({
      state: 'applied',
      platform_decision: 'rolled_back',
    });
    expect(await carry(about)).toMatchObject({ lessons_told: 0 });
  });
});
