import { randomUUID } from 'node:crypto';
import { codonic, createTestApp, staff, type TestApp } from '@superseo/api/testing';
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import type { AdminInput } from '@superseo/api-contract/ops';
import { buildDraft } from '@superseo/testing/builders/draft';
import {
  buildEvalRun,
  buildEvaluation,
  buildLearningProposal,
  buildRun,
} from '@superseo/testing/builders/knowledge_agents';
import { buildShadowCall } from '@superseo/testing/builders/mcp_events_platform';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { ReadContext } from '../../../src/context.ts';
import { layerOf, readWorsenedLayers, tasksReading } from '../../../src/domain/instructions/index.ts';
import { conforms } from '../../conforms.ts';
import { seedLayers } from '../main/instruction/world.ts';
import { stored } from '../main/run/world.ts';
import { asPlatform } from './evaluation/runs.ts';

type Saved = AdminInput<'instruction.draft_save'>;
type Key = Saved['layer'];

const note = 'What the last scan found';
let app: TestApp;
const suites = new Map<ModelTaskKey, string>();
beforeAll(async () => {
  app = await createTestApp();
  await seedLayers(app);
});
afterAll(() => app.close());

const save = (input: Omit<Saved, 'note'>) => app.staff.admin.ok('instruction.draft_save', { note, ...input });
const refusedSave = (input: Omit<Saved, 'note'>) =>
  app.staff.admin.refused('instruction.draft_save', { note, ...input });
const get = (layer: Key, more: { version?: number; compare?: number } = {}) =>
  app.staff.support.ok('instruction.get', { layer, ...more });
const add = (...texts: string[]): NonNullable<Saved['items']> =>
  texts.map((text) => ({ do: 'add' as const, text, source: 'Chapter 22' }));

/** A comparison of this version on the suite of a task, as the worker leaves it. */
async function comparedOn(
  task: ModelTaskKey,
  versionId: string,
  liveId: string | null,
  values: Record<string, unknown> = {},
) {
  const evaluation_id = suites.get(task) ?? (await buildEvaluation(app.build, { task })).id;
  suites.set(task, evaluation_id);
  app.clock.advance(1000);
  const run = await buildEvalRun(app.build, {
    evaluation_id,
    task,
    created_at: app.clock.now(),
    candidate: stored({ whole_suite: true, instruction_version_id: versionId }),
    baseline: liveId === null ? null : stored({ whole_suite: true, instruction_version_id: liveId }),
    ...values,
  });
  await asPlatform(app, (trx) =>
    trx
      .updateTable('instruction_versions')
      .set({ eval_run_id: run.id })
      .where('id', '=', versionId)
      .execute(),
  );
  return run;
}

/**
 * One of every task that reads the layer. The change brought a case of the last one, which alone it can win. Answers
 * the run of that one.
 */
async function compared(
  layer: Key,
  versionId: string,
  liveId: string | null,
  values: Record<string, unknown> = {},
) {
  const tasks = tasksReading(layerOf(layer));
  let last = null;
  for (const task of tasks) {
    const { won: isWon, ...rest } = values;
    const brought = task === tasks.at(-1) && isWon !== undefined ? { won: isWon } : {};
    last = await comparedOn(task, versionId, liveId, { ...rest, ...brought });
  }
  if (last === null) throw new Error(`No task reads ${layer}`);
  return last;
}
const good = () => ({ finished_at: app.clock.now(), passed: true });

/** A shadow run of a version that ended, with so many graded requests, of which it lost so many. */
async function shadowed(versionId: string, graded = 20, losses = 0): Promise<string> {
  const at = app.clock.now();
  const { id } = (await app.build.row('shadow_runs', {
    task: 'drafter.write',
    candidate_instruction_version_id: versionId,
    live_share: '0.2',
    cost_ceiling_micros: 1_000_000,
    started_at: at,
    ends_at: new Date(at.getTime() + 86_400_000),
    ended_at: at,
    how_ended: 'end_date',
  } as never)) as { id: string };
  for (let n = 0; n < graded; n += 1) {
    await buildShadowCall(app.build, {
      shadow_run_id: id,
      candidate_call_id: randomUUID(),
      candidate_call_at: at,
      candidate_was_first: false,
      grade: n < losses ? 'first' : 'same',
      graded_at: at,
    });
  }
  return id;
}

let made = 0;
/** A draft that went through all that its layer asks for. */
async function won(layer: Key, items = add(`One more rule, ${randomUUID()}`), by = app.staff.admin) {
  const live = await get(layer);
  const draft = await by.ok('instruction.draft_save', { layer, note, items });
  const run = await compared(layer, draft.id, live.id, { ...good(), won: true });
  if (layer.startsWith('base.')) await shadowed(draft.id);
  return { id: draft.id, version: draft.version, live, run };
}

conforms('admin', 'instruction', () => app, {
  'instruction.list': () => ({}),
  'instruction.get': () => ({ layer: 'safety.all' as const }),
  'instruction.draft_save': () => {
    made += 1;
    return { layer: 'base.sorter' as const, note, items: add(`Look at the first line, ${made}`) };
  },
  'instruction.promote': async () => {
    const { version } = await won('base.operator');
    return { layer: 'base.operator' as const, version };
  },
  'instruction.rollback': async () => {
    const { version } = await won('base.operator');
    await app.staff.admin.ok('instruction.promote', { layer: 'base.operator', version });
    return { layer: 'base.operator' as const, reason: 'Its plans were worse' };
  },
});

describe('instruction.list', () => {
  test('gives the order of the eleven layers and what the platform stores of it', async () => {
    const { order, layers } = await app.staff.support.ok('instruction.list', {});
    expect(order.map(({ number }) => number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(order.filter(({ is_platform }) => is_platform).map(({ number }) => number)).toEqual(
      expect.arrayContaining([1, 2, 3]),
    );
    expect(layers[0]).toMatchObject({
      layer: 'safety.all',
      number: 1,
      locked: true,
      agent_type: null,
      changed_by_role: 'owner',
      live_version: 1,
      versions: [
        { version: 1, state: 'current', saved_by: null, compared_with: null, changes: { retired: 0 } },
      ],
    });
    expect(layers.find(({ layer }) => layer === 'base.drafter')).toMatchObject({
      number: 2,
      locked: false,
      agent_type: 'drafter',
      changed_by_role: 'admin',
    });
  });

  test('takes the locked ones, or what one type reads', async () => {
    const { layers } = await app.staff.support.ok('instruction.list', { agent_type: 'planner' });
    expect(layers.map(({ layer }) => layer)).toEqual(['safety.all', 'safety.planner', 'base.planner']);
    const locked = await app.staff.support.ok('instruction.list', { locked: true });
    expect(locked.layers.every((layer) => layer.locked)).toBe(true);
    expect(locked.layers.length).toBeGreaterThan(1);
  });
});

describe('instruction.draft_save', () => {
  test('changes one rule at a time, and serves nobody', async () => {
    const layer = 'base.planner' as const;
    const live = await get(layer);
    const [first, second] = live.rules;
    const saved = await save({
      layer,
      items: [
        { do: 'rewrite', id: first?.id ?? '', text: 'Begin with what the reading showed.', source: 'A scan' },
        { do: 'retire', id: second?.id ?? '' },
        { do: 'add', text: 'Leave a day free each week.', source: 'Chapter 09', after: first?.id ?? '' },
      ],
    });
    expect(saved).toMatchObject({
      layer,
      version: 2,
      state: 'draft',
      note,
      compared_with: 1,
      changes: { added: 1, rewritten: 1, retired: 1, same: live.rules.length - 2 },
      saved_by: staff.admin.email,
      live_at: null,
      gate: { is_met: false, comparison: null },
    });
    const read = await get(layer, { version: 2 });
    expect(read.read_against).toBe(1);
    expect(read.rules.slice(0, 2)).toMatchObject([
      { id: first?.id, version: 2, change: 'rewritten', before: first?.text, source: 'A scan' },
      { id: `${layer}.${live.rules.length + 1}`, version: 1, change: 'added', before: null },
    ]);
    expect(read.retired).toMatchObject([{ id: second?.id, text: second?.text }]);
    expect((await get(layer)).version).toBe(1);
    // The other way round what was added is retired.
    expect((await get(layer, { version: 1, compare: 2 })).retired).toMatchObject([
      { id: `${layer}.${live.rules.length + 1}` },
    ]);
    const [audited] = (await app.audit('instruction.draft_save'))
      .filter(({ reason }) => reason === note)
      .slice(-1);
    expect(audited).toBeDefined();
  });

  test('a draft changes in place until it was compared, and no id is given twice', async () => {
    const layer = 'base.auditor' as const;
    const draft = await save({ layer, items: add('Read the page first.') });
    const id = (await get(layer, { version: draft.version })).rules.at(-1)?.id ?? '';
    const again = await save({
      layer,
      version: draft.version,
      items: [{ do: 'retire', id }, ...add('Read it twice.')],
    });
    expect(again).toMatchObject({ id: draft.id, version: draft.version });
    const numberOf = (rule: string) => Number(rule.split('.').at(-1));
    const last = (await get(layer, { version: draft.version })).rules.at(-1);
    expect(numberOf(last?.id ?? '')).toBe(numberOf(id) + 1);

    const live = await get(layer);
    await compared(layer, draft.id, live.id);
    const more = { layer, version: draft.version, items: add('One more.') };
    expect(await refusedSave(more)).toMatchObject({
      reason: 'state',
      next: { operation: 'evaluation.run_get' },
    });
    const at = app.clock.now();
    await compared(layer, draft.id, live.id, { finished_at: at, passed: true, won: true, score: '1' });
    await shadowed(draft.id);
    expect(await refusedSave(more)).toMatchObject({
      reason: 'state',
      next: { operation: 'instruction.draft_save' },
    });
    const read = await get(layer, { version: draft.version });
    expect(read.gate).toMatchObject({ is_met: true, comparison: { state: 'done' } });
    expect(read.comparisons).toHaveLength(2);
  });

  test('a locked layer needs the owner, and its closing rules', async () => {
    const input = { layer: 'safety.all' as const, items: add('Never name a competitor’s staff.') };
    expect(await refusedSave(input)).toMatchObject({ reason: 'role', needs: 'owner' });
    expect(await app.staff.owner.ok('instruction.draft_save', { note, ...input })).toMatchObject({
      version: 2,
    });
  });

  test('carries the proposal it comes from, and no other', async () => {
    const layer = 'base.listener' as const;
    const items = add('Leave old threads alone.');
    const proposal = await buildLearningProposal(app.build, { target: 'instruction', org_id: null });
    expect(await save({ layer, items, proposal_id: proposal.id })).toMatchObject({
      proposal_id: proposal.id,
    });
    const other = await buildLearningProposal(app.build, { target: 'knowledge', org_id: null });
    expect(await refusedSave({ layer, items, proposal_id: other.id })).toMatchObject({
      field: 'proposal_id',
    });
    expect(await refusedSave({ layer, items, proposal_id: randomUUID() })).toMatchObject({
      field: 'proposal_id',
    });
    const gone = await buildLearningProposal(app.build, {
      target: 'instruction',
      org_id: null,
      state: 'expired',
    });
    expect(await refusedSave({ layer, items, proposal_id: gone.id })).toMatchObject({ field: 'proposal_id' });
  });

  test('refuses a rewrite of the whole, a change of nothing and a live version', async () => {
    const layer = 'base.researcher' as const;
    const { rules } = await get(layer);
    const all = rules.map(({ id }) => ({ do: 'retire' as const, id }));
    expect(await refusedSave({ layer, items: all })).toMatchObject({ field: 'items' });
    expect(await refusedSave({ layer, items: [...all, ...add('All new.')] })).toMatchObject({
      field: 'items',
    });
    expect(await refusedSave({ layer })).toMatchObject({ field: 'items' });
    expect(await refusedSave({ layer, items: [{ do: 'retire', id: 'base.researcher.999' }] })).toMatchObject({
      field: 'items',
    });
    expect(await refusedSave({ layer, version: 1, items: add('More.') })).toMatchObject({ reason: 'state' });
    expect(await refusedSave({ layer, version: 77, items: add('More.') })).toMatchObject({
      reason: 'not_found',
    });
    expect(await app.staff.support.refused('instruction.get', { layer, compare: 1 })).toMatchObject({
      field: 'compare',
    });
  });
});

describe('instruction.promote', () => {
  const promote = (layer: Key, version: number, more: Record<string, unknown> = {}) =>
    app.staff.admin.ok('instruction.promote', { layer, version, ...more });
  const refusedPromote = (layer: Key, version: number, more: Record<string, unknown> = {}) =>
    app.staff.admin.refused('instruction.promote', { layer, version, ...more });
  const layer = 'base.drafter' as const;

  test('makes the version live that won, for every organization', async () => {
    const { id, version, live, run } = await won(layer);
    const would = await app.staff.admin.call('instruction.promote', { layer, version });
    if (would.status !== 'needs_confirm') throw new Error(JSON.stringify(would));
    expect(would.would.what).toContain(`Version ${version} of base.drafter would be live.`);
    expect(would.would.what).toContain('Rules added: 1, rewritten: 0, retired: 0.');

    const { version: shown, ...rest } = await promote(layer, version, { eval_run_id: run.id });
    expect(shown).toMatchObject({
      id,
      state: 'current',
      live_at: app.clock.now().toISOString(),
      compared_with: live.version,
      changes: { added: 1 },
      override_reason: null,
    });
    expect(rest).toEqual({
      replaced: live.version,
      ended_shadow_run_ids: [],
      rolled_back_proposal_ids: [],
      approved_proposal_ids: [],
    });
    expect(await app.find('instruction_versions', live.id)).toMatchObject({ state: 'superseded' });
    const { items } = await app.as.viewer.ok('instruction.list', { agent_type: 'drafter' });
    expect(items.find((item) => item.layer === 2)?.current).toMatchObject({ id, version });

    const events = (await app.events(null)).length;
    expect(await promote(layer, version)).toMatchObject({ replaced: null, version: { id } });
    expect(await app.events(null), 'it was live already').toHaveLength(events);
    expect(await refusedPromote(layer, live.version)).toMatchObject({
      reason: 'state',
      next: { operation: 'instruction.rollback' },
    });
  });

  test('refuses one without a won comparison', async () => {
    const live = await get(layer);
    const draft = await save({ layer, items: add('Say when the text was read.') });
    const never = await refusedPromote(layer, draft.version);
    expect(never).toMatchObject({ reason: 'state', next: { operation: 'evaluation.run' } });
    expect(never.next?.text).toContain('never compared');
    await compared(layer, draft.id, live.id);
    expect(await refusedPromote(layer, draft.version)).toMatchObject({
      next: { operation: 'evaluation.run_get' },
    });
    await compared(layer, draft.id, live.id, { ...good(), won: false });
    expect((await refusedPromote(layer, draft.version)).next?.text).toContain('did not win');
    await compared(layer, draft.id, live.id, good());
    expect((await refusedPromote(layer, draft.version)).next?.text).toContain('won none');
    await compared(layer, draft.id, randomUUID(), { ...good(), won: true });
    expect((await refusedPromote(layer, draft.version)).next?.text).toContain('Another version went live');
    expect(await refusedPromote(layer, draft.version, { eval_run_id: randomUUID() })).toMatchObject({
      field: 'eval_run_id',
    });
    expect((await get(layer)).version).toBe(live.version);
  });

  test('asks for the suite of every task that reads the layer, and for no other', async () => {
    const live = await get('base.supervisor');
    const draft = await save({ layer: 'base.supervisor', items: add('Name the next step.') });
    const { version } = draft;
    const reason = { override_reason: 'It cannot wait' };
    const asOwner = () =>
      app.staff.owner.refused('instruction.promote', { layer: 'base.supervisor', version, ...reason });
    const read = async () => (await get('base.supervisor', { version })).gate;
    // A win where no such agent ever works says nothing about it.
    await comparedOn('sorter.classify', draft.id, live.id, { ...good(), won: true });
    expect((await refusedPromote('base.supervisor', version)).next?.text).toContain('never compared');
    expect(await asOwner()).toMatchObject({ reason: 'state' });

    // It failed a case that must pass on one suite, and then won on another.
    const tasks = tasksReading(layerOf('base.supervisor'));
    const [first, ...others] = tasks;
    if (first === undefined) throw new Error('The supervisor has tasks');
    await comparedOn(first, draft.id, live.id, { ...good(), passed: false, must_pass_failures: 4 });
    for (const task of others) await comparedOn(task, draft.id, live.id, { ...good(), won: true });
    await shadowed(draft.id);
    const refusal = await refusedPromote('base.supervisor', version);
    expect(refusal.next?.text).toContain(
      `4 cases that must pass did not. No reason stands in for that (${first})`,
    );
    expect(await asOwner(), 'no reason stands in for it').toMatchObject({ reason: 'state' });
    const gate = await read();
    expect(gate).toMatchObject({ is_met: false, can_be_overridden: false, lacks_shadow_run: false });
    expect(gate.suites.map(({ task, is_met }) => [task, is_met])).toEqual(
      tasks.map((task) => [task, task !== first]),
    );

    await comparedOn(first, draft.id, live.id, good());
    expect(await read()).toMatchObject({ is_met: true, why: null });
    expect((await promote('base.supervisor', version)).version.state).toBe('current');
  });

  test('what every agent reads is asked of every suite', async () => {
    const locked = 'safety.all' as const;
    const live = await get(locked);
    const { id, version } = await app.staff.owner.ok('instruction.draft_save', {
      layer: locked,
      note,
      items: add('Say what was not read.'),
    });
    await comparedOn('drafter.write', id, live.id, { ...good(), won: true });
    const refusal = await app.staff.owner.refused('instruction.promote', { layer: locked, version });
    expect(refusal.next?.text).toContain('reviewer.check');
    expect(refusal.next?.text).not.toContain('drafter.write');
    await compared(locked, id, live.id, { ...good(), won: true });
    // 16 section 11.3 asks a shadow run of the base alone.
    expect(await app.staff.owner.ok('instruction.promote', { layer: locked, version })).toMatchObject({
      version: { state: 'current' },
    });
  });

  test('a base has to have run beside the live version, or the owner says why not', async () => {
    const base = 'base.listener' as const;
    const live = await get(base);
    const draft = await save({ layer: base, items: add('Read the whole thread.') });
    const { version } = draft;
    await compared(base, draft.id, live.id, { ...good(), won: true });
    const refusal = await refusedPromote(base, version);
    expect(refusal).toMatchObject({ reason: 'state' });
    expect(refusal.next?.text).toContain('never ran beside the live version on real requests');
    const { gate } = await get(base, { version });
    expect(gate).toMatchObject({ is_met: false, can_be_overridden: true, lacks_shadow_run: true });
    await shadowed(draft.id, 3);
    expect((await refusedPromote(base, version)).next?.text).toContain('3 graded requests, and it takes 20');
    await shadowed(draft.id, 20, 20);
    expect((await refusedPromote(base, version)).next?.text).toContain('lost its shadow run');

    const input = { layer: base, version, override_reason: 'The place changed its rules today' };
    const would = await app.staff.owner.call('instruction.promote', input);
    if (would.status !== 'needs_confirm') throw new Error(JSON.stringify(would));
    expect(would.would.what).toContain('although its gate is not open: It lost its shadow run.');
    const { version: shown } = await app.staff.owner.ok('instruction.promote', input);
    expect(shown).toMatchObject({ state: 'current', override_reason: input.override_reason });
    expect((await app.audit('instruction.promote')).at(-1)?.details).toMatchObject({ is_overridden: true });
  });

  test('asks no shadow run of an agent whose every call holds mail', async () => {
    const base = 'base.sorter' as const;
    const live = await get(base);
    const draft = await save({ layer: base, items: add('Read the subject first.') });
    await compared(base, draft.id, live.id, { ...good(), won: true });
    expect((await promote(base, draft.version)).version.state).toBe('current');
  });

  test('the owner’s typed reason stands in for a comparison that was not won, and for no other', async () => {
    const live = await get(layer);
    const draft = await save({ layer, items: add('Say who asked.') });
    const input = { layer, version: draft.version, override_reason: 'A rule of law changed' };
    expect(await app.staff.owner.refused('instruction.promote', input), 'never compared').toMatchObject({
      reason: 'state',
    });
    await compared(layer, draft.id, live.id, { ...good(), won: false });
    expect(await app.staff.admin.refused('instruction.promote', input)).toMatchObject({
      reason: 'role',
      needs: 'owner',
    });
    const { version } = await app.staff.owner.ok('instruction.promote', input);
    expect(version).toMatchObject({ state: 'current', override_reason: 'A rule of law changed' });
    expect((await app.audit('instruction.promote')).at(-1)).toMatchObject({
      reason: 'A rule of law changed',
      details: { is_overridden: true },
    });
  });

  test('a locked layer needs the owner', async () => {
    const locked = 'safety.sorter' as const;
    const { version } = await won(locked, add('Never open a link of a mail.'), app.staff.owner);
    const role = { reason: 'role', needs: 'owner' };
    expect(await refusedPromote(locked, version)).toMatchObject(role);
    const { version: shown } = await app.staff.owner.ok('instruction.promote', { layer: locked, version });
    expect(shown.state).toBe('current');
    const back = { layer: locked, reason: 'It read too much into it' };
    expect(await app.staff.admin.refused('instruction.rollback', back)).toMatchObject(role);
    expect(await app.staff.owner.ok('instruction.rollback', back)).toMatchObject({ replaced: version });
  });

  test('ends the shadow run of a version that was held against the one before', async () => {
    const tried = await save({ layer, items: add('Begin with the answer.') });
    const { version } = await won(layer);
    const at = app.clock.now();
    const shadow = await app.build.row('shadow_runs', {
      task: 'drafter.write',
      candidate_instruction_version_id: tried.id,
      live_share: '0.1',
      cost_ceiling_micros: 1_000_000,
      started_at: at,
      ends_at: new Date(at.getTime() + 86_400_000),
    } as never);
    expect((await promote(layer, version)).ended_shadow_run_ids).toEqual([(shadow as { id: string }).id]);
  });
});

describe('instruction.rollback', () => {
  const reason = 'Its texts were sent back more often';
  test('makes the version before live again, with the proposals behind the one that goes', async () => {
    const layer = 'base.outreach' as const;
    const live = await get(layer);
    const shared_ref = randomUUID();
    const proposal = await buildLearningProposal(app.build, {
      target: 'instruction',
      org_id: null,
      shared_ref,
    });
    const draft = await save({ layer, items: add('Name the reader.'), proposal_id: proposal.id });
    const { id, version } = draft;
    const run = await compared(layer, id, live.id, { ...good(), won: true });
    await shadowed(id);
    // As the comparison leaves it.
    await asPlatform(app, (trx) =>
      trx
        .updateTable('learning_proposals')
        .set({ state: 'compared', comparison_won: true, eval_run_id: run.id })
        .where('id', '=', proposal.id)
        .execute(),
    );
    const asked = await app.staff.admin.call('instruction.promote', { layer, version });
    if (asked.status !== 'needs_confirm') throw new Error(JSON.stringify(asked));
    expect(asked.would.what).toContain('The proposal behind it would be approved.');
    expect(await app.staff.admin.ok('instruction.promote', { layer, version })).toMatchObject({
      approved_proposal_ids: [proposal.id],
      rolled_back_proposal_ids: [],
    });
    expect(await app.find('learning_proposals', proposal.id)).toMatchObject({
      state: 'approved',
      instruction_version_id: id,
      decided_at: app.clock.now(),
    });
    expect((await app.events(null)).map(({ name }) => name)).toContain('proposal.approved');
    const payload = { learning_proposal_id: proposal.id };
    expect(app.fakes.jobs.of('knowledge.apply_change')).toMatchObject([{ payload }]);
    const would = await app.staff.admin.call('instruction.rollback', { layer, reason });
    if (would.status !== 'needs_confirm') throw new Error(JSON.stringify(would));
    expect(would.would.what).toContain(`Version ${live.version} of base.outreach would be live again.`);
    expect(would.would.what).toContain(`One proposal behind version ${version} would be rolled back.`);

    expect(await app.staff.admin.ok('instruction.rollback', { layer, reason })).toMatchObject({
      version: { id: live.id, state: 'current' },
      replaced: version,
      rolled_back_proposal_ids: [proposal.id],
    });
    expect((await app.find('learning_proposals', proposal.id))?.state).toBe('rolled_back');
    expect((await app.audit('instruction.rollback')).at(-1)).toMatchObject({ reason });
    // Nothing served before the first one.
    expect(await app.staff.admin.refused('instruction.rollback', { layer, reason })).toMatchObject({
      reason: 'state',
      next: { operation: 'instruction.draft_save' },
    });
  });

  test('goes back past nothing that was only a draft', async () => {
    const waits = await buildLearningProposal(app.build, { target: 'instruction', org_id: null });
    const layer = 'base.analyst' as const;
    await save({ layer, items: add('Say what is unknown.'), proposal_id: waits.id });
    const { version } = await won(layer);
    const { approved_proposal_ids } = await app.staff.admin.ok('instruction.promote', { layer, version });
    expect(approved_proposal_ids, 'it is behind another version').toEqual([]);
    expect((await app.find('learning_proposals', waits.id))?.state).toBe('proposed');
  });

  test('a layer without a live version has nothing to go back from', async () => {
    const layer = 'base.planner' as const;
    const live = await get(layer);
    const { instruction_id } = (await app.find('instruction_versions', live.id)) ?? {};
    await asPlatform(app, async (trx) => {
      const set = trx.updateTable('instructions').set({ current_version_id: null });
      await set.where('id', '=', instruction_id ?? '').execute();
      const row = trx.updateTable('instruction_versions').set({ state: 'draft', made_current_at: null });
      await row.where('id', '=', live.id).execute();
    });
    expect(await app.staff.admin.refused('instruction.rollback', { layer, reason })).toMatchObject({
      reason: 'state',
      next: { operation: 'instruction.promote' },
    });
  });
});

describe('the 28 days after a version went live', () => {
  const day = 86_400_000;
  const { id: org_id } = codonic;
  /** Drafts of runs that had this version in their prompt. */
  async function drafts(versionId: string, count: number, review_rounds: number, ago = 0) {
    const { id: product_id } = await buildProduct(app.build, { org_id });
    for (let n = 0; n < count; n += 1) {
      const run = await buildRun(app.build, {
        org_id,
        product_id,
        agent_type: 'drafter',
        instruction_version_ids: [versionId],
      });
      const { draft, version } = await buildDraft(app.build, { org_id, product_id });
      await app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
        await trx.updateTable('drafts').set({ review_rounds }).where('id', '=', draft.id).execute();
        await trx.deleteFrom('guardrail_checks').where('draft_version_id', '=', version.id).execute();
        await trx.deleteFrom('draft_versions').where('id', '=', version.id).execute();
      });
      await app.build.row('draft_versions', {
        org_id,
        draft_id: draft.id,
        version: 1,
        author_kind: 'platform_agent',
        author_agent_type: 'drafter',
        body: 'A note',
        run_id: run.id,
        created_at: new Date(app.clock.now().getTime() - ago),
      });
    }
  }

  test('are watched against the version before, and a worsening is found', async () => {
    const layer = 'base.drafter' as const;
    const old = await get(layer);
    await drafts(old.id, 20, 0, day);
    // Of another version, and of one too long ago: they say nothing here.
    await drafts(randomUUID(), 1, 1, day);
    await drafts(old.id, 1, 1, 29 * day);
    const { version, id } = await won(layer);
    const at = app.clock.now();
    const { version: live } = await app.staff.admin.ok('instruction.promote', { layer, version });
    expect(live.watched_until).toBe(new Date(at.getTime() + 28 * day).toISOString());
    expect((await get(layer)).watch).toMatchObject({
      before: { sent_back: { count: 0, of: 20 } },
      since: { sent_back: { count: 0, of: 0 } },
      has_worsened: false,
    });
    app.clock.advance(1000);
    await drafts(id, 10, 1);
    app.clock.advance(1000);
    const { watch } = await get(layer);
    expect(watch).toMatchObject({
      since: { sent_back: { count: 10, of: 10 }, rewritten: { count: 0, of: 10 } },
      risen: ['sent_back'],
      has_worsened: true,
    });
    const worsened = () =>
      asPlatform(app, (trx) => readWorsenedLayers({ trx, now: app.clock.now() } as ReadContext));
    expect(await worsened()).toMatchObject([
      { instruction_version_id: id, layer, version, risen: [{ signal: 'sent_back' }] },
    ]);
    // The one that is not live has no watch that goes on.
    expect(await get(layer, { version: old.version })).toMatchObject({ watched_until: null });
    await asPlatform(app, (trx) =>
      trx
        .updateTable('instruction_versions')
        .set({ made_current_at: new Date(at.getTime() - 29 * day) })
        .where('id', '=', id)
        .execute(),
    );
    expect((await get(layer)).watched_until).toBeNull();
    expect(await worsened()).toEqual([]);
  });

  test('are not watched where the agent writes no drafts', async () => {
    const layer = 'base.operator' as const;
    const { version } = await won(layer);
    await app.staff.admin.ok('instruction.promote', { layer, version });
    expect(await get(layer)).toMatchObject({ watch: null, watched_until: null });
  });
});
