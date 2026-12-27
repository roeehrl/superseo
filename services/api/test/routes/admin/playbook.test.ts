import { readFileSync } from 'node:fs';
import { codonic, createTestApp, staff, type TestApp } from '@superseo/api/testing';
import type { AdminInput } from '@superseo/api-contract/ops';
import { createEvaluationRunner, type EvaluationDeps } from '@superseo/llm';
import { buildDraft } from '@superseo/testing/builders/draft';
import {
  buildKnowledgeItem,
  buildKnowledgeVersion,
  buildLearningProposal,
} from '@superseo/testing/builders/knowledge_agents';
import { buildProduct } from '@superseo/testing/builders/product';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { hasRisen, playbookOfLayer, readWorsened } from '../../../src/domain/evaluations/playbooks.ts';
import { conforms } from '../../conforms.ts';
import { asPlatform, finish, result } from './evaluation/runs.ts';

type Type = AdminInput<'playbook.promote'>['product_type'];
type Saved = AdminInput<'playbook.draft_save'>;

const day = 86_400_000;
const note = 'What the last scan found';
const brought_case = 'brought';
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
  for (const provider of ['anthropic', 'gemini'] as const) {
    await app.staff.owner.ok('provider.key_set', { provider, key: `key-of-${provider}` });
  }
  await app.staff.owner.ok('evaluation.case_save', {
    task: 'planner.plan',
    case: {
      key: brought_case,
      input: { job: 'Plan this week.' },
      graders: [{ kind: 'code', check: 'equals', path: 'kind', value: 'write' }],
      came_from: 'by_hand',
    },
  });
});
afterAll(() => app.close());

const save = (input: Omit<Saved, 'note'>) => app.staff.admin.ok('playbook.draft_save', { note, ...input });
const refusedSave = (input: Omit<Saved, 'note'>) =>
  app.staff.admin.refused('playbook.draft_save', { note, ...input });
const add = (product_type: Type, ...texts: string[]) =>
  save({ product_type, items: texts.map((text) => ({ do: 'add' as const, text, source: 'Chapter 08' })) });
const get = (product_type: Type, more: { version?: number; compare?: number } = {}) =>
  app.staff.support.ok('playbook.get', { product_type, ...more });

/** Compares a version, and ends the run as it is asked to. */
async function compare(
  product_type: Type,
  version: number,
  ended: Parameters<typeof finish>[3] & { mustPass?: boolean } = {},
): Promise<string> {
  const { id } = await app.staff.admin.ok('evaluation.run', {
    playbook: { product_type, version },
    brought_case,
  });
  const isGood = ended.mustPass !== true;
  await finish(app, id, [result(brought_case, isGood, false, { mustPass: !isGood })], {
    won: true,
    passed: isGood,
    ...ended,
  });
  return id;
}
/** A version that won, with one more item than the live one. */
async function winner(product_type: Type): Promise<number> {
  const { version } = await add(product_type, `One more thing to do, in words of its own`);
  await compare(product_type, version);
  return version;
}
const promote = (product_type: Type, version: number) =>
  app.staff.admin.ok('playbook.promote', { product_type, version });
const tactic = (type: Type, key: string, version = 1) =>
  buildKnowledgeItem(app.build, { key, version, product_types: [type], state: 'live' });

describe('playbook.draft_save', () => {
  const type = 'appliance' as const;

  test('makes the first version, with items that have ids and rows that have versions', async () => {
    const row = await tactic(type, 'APP-01', 3);
    const saved = await save({
      product_type: type,
      items: [
        { do: 'add', text: 'Name the box and its version.', source: 'Chapter 08 section 1' },
        { do: 'add', text: 'Say what it needs to run.', source: 'Chapter 08 section 1' },
      ],
      rows: [{ do: 'set', knowledge_item_id: row.id }],
      summary: 'How an appliance is written about',
    });
    expect(saved).toMatchObject({
      product_type: type,
      version: 1,
      state: 'draft',
      note,
      summary: 'How an appliance is written about',
      items: 2,
      rows: 1,
      compared_with: null,
      changes: {
        items: { added: 2, rewritten: 0, retired: 0, same: 0 },
        rows: { added: 1, rewritten: 0, retired: 0, same: 0 },
      },
      saved_by: staff.admin.email,
      promoted_at: null,
      gate: { is_met: false, why: 'It was never compared as it is now', can_be_overridden: false },
    });
    const shown = await get(type);
    expect(shown.layer).toMatchObject([
      { id: `playbook.${type}.1`, version: 1, change: 'added', text: 'Name the box and its version.' },
      { id: `playbook.${type}.2`, version: 1 },
    ]);
    expect(shown.catalog).toMatchObject([
      { knowledge_item_id: row.id, key: 'APP-01', version: 3, current_version: 3, change: 'added' },
    ]);
    expect(shown.watch).toBeNull();
    expect((await app.events(null)).some((event) => event.name.startsWith('playbook.'))).toBe(true);
    expect((await app.audit('playbook.draft_save')).at(-1)).toMatchObject({ reason: note });
  });

  test('changes a draft in place while nothing was tried with it', async () => {
    const before = await app.find('playbook_versions', (await get(type)).id);
    const saved = await save({
      product_type: type,
      version: 1,
      items: [
        { do: 'add', text: 'Between the two.', source: 'A test', after: `playbook.${type}.1` },
        { do: 'rewrite', id: `playbook.${type}.2`, text: 'Say what it needs to run, in numbers.' },
      ],
    });
    expect(saved).toMatchObject({ version: 1, items: 3, state: 'draft' });
    expect((await get(type)).layer.map(({ id, version }) => [id, version])).toEqual([
      [`playbook.${type}.1`, 1],
      [`playbook.${type}.3`, 1],
      [`playbook.${type}.2`, 1],
    ]);
    const after = await app.find('playbook_versions', saved.id);
    expect(after?.instruction_version_id).toBe(before?.instruction_version_id);
    await save({ product_type: type, version: 1 });
    expect(await app.find('playbook_versions', saved.id)).toEqual(after);
  });

  test('begins a new version from the live one, and never gives an id twice', async () => {
    await compare(type, 1);
    await promote(type, 1);
    const live = await get(type);
    const second = await save({
      product_type: type,
      items: [
        { do: 'retire', id: `playbook.${type}.3` },
        { do: 'rewrite', id: `playbook.${type}.1`, text: 'Name the box, its version and its maker.' },
        { do: 'add', text: 'Show the ports.', source: 'A test' },
      ],
    });
    expect(second).toMatchObject({
      version: 2,
      compared_with: 1,
      items: 3,
      summary: live.summary,
      changes: { items: { added: 1, rewritten: 1, retired: 1, same: 1 }, rows: { same: 1 } },
    });
    const shown = await get(type, { version: 2 });
    expect(shown.layer).toMatchObject([
      { id: `playbook.${type}.1`, version: 2, change: 'rewritten', before: 'Name the box and its version.' },
      { id: `playbook.${type}.2`, version: 1, change: 'same', before: null },
      { id: `playbook.${type}.4`, version: 1, change: 'added' },
    ]);
    expect(shown.layer_retired).toMatchObject([{ id: `playbook.${type}.3` }]);
    // A second rewrite is still the version after the live one, and going back to its words is no change at all.
    const rewrite = (text: string) =>
      save({ product_type: type, version: 2, items: [{ do: 'rewrite', id: `playbook.${type}.1`, text }] });
    await rewrite('Name the box again.');
    expect((await get(type, { version: 2 })).layer[0]).toMatchObject({ version: 2 });
    await rewrite('Name the box and its version.');
    expect((await get(type, { version: 2 })).layer[0]).toMatchObject({ version: 1, change: 'same' });
    const row = await app.find(
      'instruction_versions',
      (await app.find('playbook_versions', second.id))?.instruction_version_id ?? '',
    );
    expect(row).toMatchObject({ state: 'draft', author_kind: 'platform_admin', diff: { from_version: 1 } });
  });

  test('changes rows, one at a time', async () => {
    const [held] = (await get(type)).catalog;
    const item = held?.knowledge_item_id ?? '';
    const other = await tactic(type, 'APP-02');
    await buildKnowledgeVersion(app.build, { item_id: item, version: 2 });
    const saved = await save({
      product_type: type,
      rows: [
        { do: 'set', knowledge_item_id: item, version: 2 },
        { do: 'set', knowledge_item_id: other.id },
      ],
    });
    expect(saved.changes.rows).toEqual({ added: 1, rewritten: 1, retired: 0, same: 0 });
    expect((await get(type, { version: saved.version })).catalog).toMatchObject([
      { change: 'rewritten', version: 2, before_version: 3, current_version: 3 },
      { change: 'added', before_version: null },
    ]);
    // The instruction layer says the same, and is still a version of its own: a comparison knows its sides by it.
    const [mine, live] = await Promise.all(
      [saved.id, (await get(type)).id].map((id) => app.find('playbook_versions', id)),
    );
    expect(mine?.instruction_version_id).not.toBe(live?.instruction_version_id);
    expect(saved.changes.items).toMatchObject({ added: 0, rewritten: 0, retired: 0 });
    const less = await save({
      product_type: type,
      version: saved.version,
      rows: [{ do: 'retire', knowledge_item_id: item }],
    });
    expect(less.changes.rows).toMatchObject({ added: 1, retired: 1 });
    expect((await get(type, { version: less.version })).catalog_retired).toMatchObject([{ key: 'APP-01' }]);

    const elsewhere = await tactic('open_source', 'OSS-01');
    const retired = await buildKnowledgeItem(app.build, {
      key: 'APP-09',
      product_types: [type],
      state: 'retired',
    });
    const rule = await buildKnowledgeItem(app.build, { kind: 'fact', key: 'F-1', product_types: [type] });
    const refusedRows: Saved['rows'] = [
      { do: 'set', knowledge_item_id: elsewhere.id },
      { do: 'set', knowledge_item_id: retired.id },
      { do: 'set', knowledge_item_id: rule.id },
      { do: 'set', knowledge_item_id: codonic.id },
      { do: 'set', knowledge_item_id: other.id, version: 40 },
      { do: 'retire', knowledge_item_id: other.id },
    ];
    for (const row of refusedRows) {
      expect(await refusedSave({ product_type: type, rows: [row] })).toMatchObject({ field: 'rows' });
    }
  });

  test('refuses a change of nothing, of an item that is not there, and of the whole layer', async () => {
    expect(await refusedSave({ product_type: type })).toMatchObject({ field: 'items' });
    const items: NonNullable<Saved['items']>[] = [
      [{ do: 'retire', id: 'playbook.appliance.99' }],
      [{ do: 'rewrite', id: 'playbook.appliance.99', text: 'Other words here.' }],
      [{ do: 'add', text: 'Other words here.', source: 'A test', after: 'playbook.appliance.99' }],
      (await get(type)).layer.map(({ id }) => ({ do: 'rewrite', id, text: `Other words for ${id}.` })),
    ];
    for (const one of items) {
      expect(await refusedSave({ product_type: type, items: one })).toMatchObject({ field: 'items' });
    }
    expect(await refusedSave({ product_type: type, version: 99 })).toMatchObject({ reason: 'not_found' });
    expect(await refusedSave({ product_type: type, version: 1 })).toMatchObject({ reason: 'state' });
  });

  test('is a draft again when it lost, and stays as it is when it won or still runs', async () => {
    const { version, id } = await add(type, 'One more port.');
    const items: Saved['items'] = [{ do: 'add', text: 'And another.', source: 'A test' }];
    const { id: runId } = await app.staff.admin.ok('evaluation.run', {
      playbook: { product_type: type, version },
      brought_case,
    });
    const tried = (await app.find('playbook_versions', id))?.instruction_version_id;
    expect(await refusedSave({ product_type: type, version, items })).toMatchObject({
      reason: 'state',
      next: { operation: 'evaluation.run_get' },
    });
    await finish(app, runId, [result(brought_case, false, false)], { won: false, passed: false });
    expect(await save({ product_type: type, version, items })).toMatchObject({ state: 'draft', version });
    const after = await app.find('playbook_versions', id);
    expect(after?.eval_run_id).toBeNull();
    // What was tried stays as it was, for the run that tells of it.
    expect(after?.instruction_version_id).not.toBe(tried);
    await compare(type, version);
    expect(await refusedSave({ product_type: type, version, items })).toMatchObject({ reason: 'state' });
  });

  test('keeps the proposal that the change comes from', async () => {
    const items: Saved['items'] = [{ do: 'add', text: 'What a scan found.', source: 'A scan' }];
    const proposal = await buildLearningProposal(app.build, { target: 'playbook' });
    const saved = await save({ product_type: type, items, proposal_id: proposal.id });
    const { instruction_version_id } = (await app.find('playbook_versions', saved.id)) ?? {};
    expect(await app.find('instruction_versions', instruction_version_id ?? '')).toMatchObject({
      proposal_id: proposal.id,
    });
    // Its comparison is what the proposal waits for.
    const run = await compare(type, saved.version);
    expect(await app.find('learning_proposals', proposal.id)).toMatchObject({
      state: 'comparing',
      eval_run_id: run,
    });

    const about = await buildLearningProposal(app.build, { target: 'knowledge' });
    const rejected = await buildLearningProposal(app.build, { target: 'playbook', state: 'rejected' });
    const theirs = await buildLearningProposal(app.build, { target: 'playbook', org_id: codonic.id });
    for (const { id } of [about, rejected, theirs]) {
      expect(await refusedSave({ product_type: type, items, proposal_id: id })).toMatchObject({
        field: 'proposal_id',
      });
    }
    expect(await refusedSave({ product_type: type, proposal_id: proposal.id })).toMatchObject({
      field: 'proposal_id',
    });
  });
});

describe('playbook.promote', () => {
  const type = 'browser_extension' as const;
  const refused = (
    input: Omit<AdminInput<'playbook.promote'>, 'product_type'>,
    who: 'owner' | 'admin' = 'admin',
  ) => app.staff[who].refused('playbook.promote', { product_type: type, ...input });
  const reason = 'The store changed its rules today';

  test('asks for a comparison that was won by this version', async () => {
    const { version } = await add(type, 'Name the browsers.', 'Name the permissions.');
    expect(await refused({ version })).toMatchObject({ next: { operation: 'evaluation.run' } });
    expect(await refused({ version, override_reason: reason }, 'owner')).toMatchObject({ reason: 'state' });
    await compare(type, version, { won: false });
    expect((await get(type)).gate).toMatchObject({ is_met: false, can_be_overridden: true });
    expect(await refused({ version, override_reason: reason })).toMatchObject({
      reason: 'role',
      needs: 'owner',
    });
    await compare(type, version, { mustPass: true, won: false });
    expect(await refused({ version, override_reason: reason }, 'owner')).toMatchObject({ reason: 'state' });

    const run = await compare(type, version);
    expect((await app.staff.support.ok('playbook.list', { product_type: type })).playbooks[0]).toMatchObject({
      waiting: [version],
      live_version: null,
    });
    expect(await refused({ version, eval_run_id: codonic.id })).toMatchObject({ field: 'eval_run_id' });
    const input = { product_type: type, version, eval_run_id: run };
    expect(await app.staff.admin.call('playbook.promote', input)).toMatchObject({ status: 'needs_confirm' });
    const done = await app.staff.admin.ok('playbook.promote', input);
    expect(done).toMatchObject({
      version: { state: 'live', promoted_by: staff.admin.email, override: null, rolls_back_to: null },
      replaced: null,
      ended_shadow_run_ids: [],
    });
    const row = await app.find('playbook_versions', done.version.id);
    expect(await app.find('instruction_versions', row?.instruction_version_id ?? '')).toMatchObject({
      state: 'current',
    });
    expect(await promote(type, version)).toMatchObject({ replaced: null });
  });

  test('retires the version before, whose layer runs no more', async () => {
    const before = await get(type);
    const version = await winner(type);
    const late = await winner(type);
    const done = await promote(type, version);
    expect(done).toMatchObject({
      version: { state: 'live', compared_with: before.version, rolls_back_to: before.version },
      replaced: { product_type: type, version: before.version },
    });
    expect(done.version.watched_until).not.toBeNull();
    expect(await app.find('playbook_versions', before.id)).toMatchObject({ state: 'retired' });
    const layers = await asPlatform(app, (trx) =>
      trx
        .selectFrom('instructions as i')
        .innerJoin('instruction_versions as v', 'v.instruction_id', 'i.id')
        .select(['v.id', 'v.state', 'i.current_version_id'])
        .where('i.product_type', '=', type)
        .where('v.state', '=', 'current')
        .execute(),
    );
    expect(layers).toHaveLength(1);
    expect(layers[0]?.id).toBe(layers[0]?.current_version_id);
    expect(await refused({ version: before.version })).toMatchObject({
      next: { operation: 'playbook.rollback' },
    });
    // The other one won against a version that is not live any more.
    expect((await get(type, { version: late })).gate).toMatchObject({
      is_met: false,
      can_be_overridden: true,
    });
    expect(await refused({ version: late })).toMatchObject({ reason: 'state' });
  });

  test("shows the owner's override as not evaluated until a run passes", async () => {
    const { version } = await add(type, 'Said at once.');
    await compare(type, version, { won: false, passed: false });
    const asked = await app.staff.owner.call('playbook.promote', {
      product_type: type,
      version,
      override_reason: reason,
    });
    expect(JSON.stringify(asked)).toContain('not evaluated');
    const done = await app.staff.owner.ok('playbook.promote', {
      product_type: type,
      version,
      override_reason: reason,
    });
    expect(done.version.override).toEqual({ reason, is_not_evaluated: true });
    expect((await app.audit('playbook.promote')).at(-1)).toMatchObject({ reason });
    app.clock.advance(1000);
    await compare(type, version);
    expect((await get(type)).override).toEqual({ reason, is_not_evaluated: false });
  });

  test('stops to trust a comparison after seven days', async () => {
    const { version } = await add(type, 'Said long ago.');
    await compare(type, version, { at: new Date(app.clock.now().getTime() - 7 * day - 1000) });
    expect((await get(type, { version })).gate.why).toBe('Its comparison is older than 7 days');
    expect(await refused({ version })).toMatchObject({ reason: 'state' });
  });
});

describe('a case that must pass and came after the comparison', () => {
  const type = 'browser_extension' as const;
  const key = 'found-after';
  const late = {
    key,
    input: { job: 'Plan this week.' },
    graders: [{ kind: 'code' as const, check: 'equals' as const, path: 'kind', value: 'write' }],
    tags: ['must_pass'],
    came_from: 'defect' as const,
  };
  const reason = 'The store changed its rules today';

  test('stops a version that won, and one that the owner would let through', async () => {
    const won = await winner(type);
    const { version: lost } = await add(type, 'What lost its comparison.');
    await compare(type, lost, { won: false });
    await app.staff.owner.ok('evaluation.case_save', { task: 'planner.plan', case: late });
    for (const version of [won, lost]) {
      expect((await get(type, { version })).gate).toMatchObject({
        is_met: false,
        can_be_overridden: false,
        why: expect.stringContaining(key),
      });
      const input = { product_type: type, version, override_reason: reason };
      expect(await app.staff.owner.refused('playbook.promote', input)).toMatchObject({ reason: 'state' });
    }
    expect(
      await app.staff.admin.refused('playbook.promote', { product_type: type, version: won }),
    ).toMatchObject({ next: { operation: 'evaluation.run' } });
    await app.staff.owner.ok('evaluation.case_remove', { task: 'planner.plan', key, reason });
    expect((await get(type, { version: won })).gate.is_met).toBe(true);
  });
});

describe('a comparison that the runner of packages/llm makes', () => {
  const type = 'browser_extension' as const;

  test('tells two versions apart that differ in a row alone', async () => {
    const live = await get(type);
    const row = await tactic(type, 'EXT-01');
    const saved = await save({ product_type: type, rows: [{ do: 'set', knowledge_item_id: row.id }] });
    const { id } = await app.staff.admin.ok('evaluation.run', {
      playbook: { product_type: type, version: saved.version },
      brought_case,
    });
    const asked = new Set<number>();
    /** Puts the rows of a side before the model, as the job does, and it plans well only by the new one. */
    const prepare: EvaluationDeps['prepare'] = async (_task, _one, { instruction_version_id }) => {
      const playbook = await asPlatform(app, (trx) => playbookOfLayer({ trx }, instruction_version_id ?? ''));
      if (playbook !== null) asked.add(playbook.version);
      const text = JSON.stringify(playbook?.rows ?? []);
      return { system: [], messages: [{ role: 'user', parts: [{ type: 'text', text }] }] };
    };
    const layer = {
      async call({ messages }: { messages: unknown }) {
        const kind = JSON.stringify(messages).includes(row.id) ? 'write' : 'wait';
        return { output: { kind }, text: kind, parts: [{ type: 'text', text: kind }], costMicros: 1, ms: 1 };
      },
    } as unknown as EvaluationDeps['layer'];
    const runner = createEvaluationRunner({
      layer,
      platform: app.database.admin,
      clock: app.clock,
      prepare,
      endState: null,
      checks: {},
    });
    expect(await runner.run(id)).toMatchObject({ won: true });
    expect([...asked].sort()).toEqual([live.version, saved.version].sort());
    expect((await get(type, { version: saved.version })).gate.is_met).toBe(true);
  });
});

describe('the versions of an item', () => {
  const type = 'browser_extension' as const;
  const reason = 'It made the texts worse';

  test('never name two texts, after a rollback or in two drafts', async () => {
    await promote(type, await winner(type));
    const { layer } = await get(type);
    const id = layer[0]?.id ?? '';
    const rewrite = (text: string, version?: number) =>
      save({
        product_type: type,
        ...(version === undefined ? {} : { version }),
        items: [{ do: 'rewrite', id, text }],
      });
    const numberIn = async (version: number) =>
      (await get(type, { version })).layer.find((item) => item.id === id)?.version;
    const first = await rewrite('The first text of it.');
    const second = await rewrite('The second text of it.');
    const served = layer[0]?.version ?? 0;
    expect(await numberIn(first.version)).toBe(served + 1);
    expect(await numberIn(second.version)).toBe(served + 2);
    // Its number stays its own while nothing was tried with it, and what was tried keeps its own.
    await rewrite('The second text of it, again.', second.version);
    expect(await numberIn(second.version)).toBe(served + 2);
    await compare(type, second.version, { won: false });
    await rewrite('The second text of it, at last.', second.version);
    expect(await numberIn(second.version)).toBe(served + 3);

    await compare(type, first.version);
    await promote(type, first.version);
    await app.staff.admin.ok('playbook.rollback', { product_type: type, reason });
    const third = await rewrite('The third text of it.');
    expect(await numberIn(third.version)).toBe(served + 4);
  });
});

describe('the proposals behind a version', () => {
  const type = 'browser_extension' as const;
  const reason = 'It made the texts worse';
  const items: Saved['items'] = [{ do: 'add', text: 'What a proposal asked for.', source: 'A scan' }];
  const proposed = async () =>
    (await buildLearningProposal(app.build, { target: 'playbook', state: 'proposed' })).id;
  const proposalOf = (id: string) => app.find('learning_proposals', id);
  /** What the job and `review.approve` leave. */
  const setState = (ids: string[], state: 'compared' | 'approved') =>
    asPlatform(app, (trx) =>
      trx
        .updateTable('learning_proposals')
        .set({
          state,
          comparison_won: true,
          ...(state === 'approved' ? { decided_at: app.clock.now() } : {}),
        })
        .where('id', 'in', ids)
        .execute(),
    );

  test('follow it to each new run, and are rolled back with it', async () => {
    const [first, second] = [await proposed(), await proposed()];
    const { version } = await save({ product_type: type, items, proposal_id: first });
    const failed = await app.staff.admin.ok('evaluation.run', {
      playbook: { product_type: type, version },
      brought_case,
      proposal_ids: [second],
    });
    await finish(app, failed.id, [], { failed: 'The provider is down' });

    // Nobody names them again: neither after a run that failed, nor after a win that is too old by now.
    const old = await compare(type, version, { at: new Date(app.clock.now().getTime() - 8 * day) });
    for (const id of [first, second]) {
      expect(await proposalOf(id)).toMatchObject({ state: 'comparing', eval_run_id: old });
    }
    await setState([first, second], 'compared');
    expect(await app.staff.admin.refused('playbook.promote', { product_type: type, version })).toMatchObject({
      reason: 'state',
    });
    const last = await compare(type, version);
    for (const id of [first, second]) {
      expect(await proposalOf(id)).toMatchObject({ state: 'compared', eval_run_id: last });
    }
    const other = await add(type, 'Another version.');
    expect(
      await app.staff.admin.refused('evaluation.run', {
        playbook: { product_type: type, version: other.version },
        brought_case,
        proposal_ids: [second],
      }),
    ).toMatchObject({ reason: 'state' });

    await setState([first, second], 'approved');
    await promote(type, version);
    // One more run, which an approved proposal does not follow.
    await compare(type, version);
    expect(await proposalOf(second)).toMatchObject({ state: 'approved', eval_run_id: last });
    await asPlatform(app, (trx) =>
      trx
        .updateTable('playbook_versions')
        .set({ eval_run_id: old })
        .where('product_type', '=', type)
        .where('version', '=', version)
        .execute(),
    );
    const done = await app.staff.admin.ok('playbook.rollback', { product_type: type, reason });
    expect([...done.rolled_back_proposal_ids].sort()).toEqual([first, second].sort());
    for (const id of [first, second]) expect(await proposalOf(id)).toMatchObject({ state: 'rolled_back' });
  });

  test('stay with a draft that is changed, one for each', async () => {
    const [first, second] = [await proposed(), await proposed()];
    const { version, id } = await save({ product_type: type, items, proposal_id: first });
    const other = { product_type: type, version, items, proposal_id: second };
    expect(await refusedSave(other)).toMatchObject({ field: 'proposal_id' });
    await compare(type, version, { failed: 'The provider is down' });
    await save({ product_type: type, version, items: [{ do: 'add', text: 'One more.', source: 'A test' }] });
    const { instruction_version_id } = (await app.find('playbook_versions', id)) ?? {};
    expect(await app.find('instruction_versions', instruction_version_id ?? '')).toMatchObject({
      proposal_id: first,
    });
    // One that was rejected leaves the place to another.
    await asPlatform(app, (trx) =>
      trx
        .updateTable('learning_proposals')
        .set({ state: 'rejected', decision_reason: 'Not true', decided_at: app.clock.now() })
        .where('id', '=', first)
        .execute(),
    );
    await save(other);
  });
});

describe('playbook.shadow_start and playbook.shadow_stop', () => {
  const type = 'desktop_plugin' as const;
  const start = { product_type: type, cost_ceiling_micros: 1_000_000 };
  const state = async (version: number) => (await get(type, { version })).state;

  test('runs a version that won beside the live one, until it is stopped', async () => {
    await promote(type, await winner(type));
    const { version } = await add(type, 'Name the host programs.');
    expect(await app.staff.admin.refused('playbook.shadow_start', { ...start, version })).toMatchObject({
      next: { operation: 'evaluation.run' },
    });
    await compare(type, version);
    const shadow = await app.staff.admin.ok('playbook.shadow_start', {
      ...start,
      version,
      live_share: 0.5,
      days: 3,
    });
    expect(await app.find('shadow_runs', shadow.id)).toMatchObject({
      task: 'planner.plan',
      candidate_playbook_version_id: (await get(type, { version })).id,
      cost_ceiling_micros: 1_000_000,
    });
    const shown = await get(type, { version });
    expect(shown).toMatchObject({ state: 'in_shadow', shadow_run_id: shadow.id });
    expect(new Date(shown.shadow_ends_at ?? 0).getTime()).toBe(app.clock.now().getTime() + 3 * day);
    expect(await app.staff.admin.refused('playbook.shadow_start', { ...start, version })).toMatchObject({
      next: { operation: 'playbook.shadow_stop' },
    });
    expect(
      await app.staff.admin.refused('evaluation.run', {
        playbook: { product_type: type, version },
        brought_case,
      }),
    ).toMatchObject({ reason: 'state' });

    // One candidate of the Planner is tried at a time, whichever playbook it is of.
    const elsewhere = { ...start, product_type: 'appliance' as const, version: await winner('appliance') };
    expect(await app.staff.admin.refused('playbook.shadow_start', elsewhere)).toMatchObject({
      next: {
        operation: 'playbook.shadow_stop',
        text: expect.stringContaining(`${type}, version ${version}`),
      },
    });

    const stopped = await app.staff.admin.ok('playbook.shadow_stop', { product_type: type, version });
    expect(stopped.id).toBe(shadow.id);
    expect((await app.find('shadow_runs', shadow.id))?.ended_at).not.toBeNull();
    expect(await state(version)).toBe('in_evaluation');
    expect(
      await app.staff.admin.refused('playbook.shadow_stop', { product_type: type, version }),
    ).toMatchObject({ reason: 'state' });
  });

  test('ends a run that reached its ceiling by itself, and any other when a version goes live', async () => {
    const candidate =
      (await app.staff.support.ok('playbook.list', { product_type: type })).playbooks[0]?.waiting[0] ?? 0;
    const first = await app.staff.admin.ok('playbook.shadow_start', { ...start, version: candidate });
    await asPlatform(app, (trx) =>
      trx
        .updateTable('shadow_runs')
        .set({ ended_at: app.clock.now(), how_ended: 'cost_ceiling' })
        .where('id', '=', first.id)
        .execute(),
    );
    await app.staff.admin.ok('playbook.shadow_stop', { product_type: type, version: candidate });
    expect(await state(candidate)).toBe('in_evaluation');

    const again = await app.staff.admin.ok('playbook.shadow_start', { ...start, version: candidate });
    const other = await winner(type);
    const done = await promote(type, other);
    expect(done.ended_shadow_run_ids).toEqual([again.id]);
    expect(await state(candidate)).toBe('in_evaluation');
  });

  test('lets a version go live out of its shadow run, which ends', async () => {
    const version = await winner(type);
    const shadow = await app.staff.admin.ok('playbook.shadow_start', { ...start, version });
    const asked = await app.staff.admin.call('playbook.promote', { product_type: type, version });
    expect(JSON.stringify(asked)).toContain('The shadow run of this playbook ends.');
    const done = await promote(type, version);
    expect(done).toMatchObject({ version: { state: 'live' }, ended_shadow_run_ids: [shadow.id] });
    expect(await app.find('shadow_runs', shadow.id)).toMatchObject({ how_ended: 'by_hand' });
  });

  test('has nothing to compare where the layer is the same, and takes no version that served', async () => {
    const row = await tactic(type, 'PLUG-01');
    const { version } = await save({ product_type: type, rows: [{ do: 'set', knowledge_item_id: row.id }] });
    await compare(type, version);
    expect(await app.staff.admin.refused('playbook.shadow_start', { ...start, version })).toMatchObject({
      next: { operation: 'playbook.promote' },
    });
    const live = await get(type);
    expect(
      await app.staff.admin.refused('playbook.shadow_start', { ...start, version: live.version }),
    ).toMatchObject({ reason: 'state' });
  });
});

const unbuilt = JSON.parse(
  readFileSync(new URL('../../../src/routes/unbuilt.generated.json', import.meta.url), 'utf8'),
) as { admin: string[] };
/** The rows of a catalog are undone by the group `review`. The test runs from the day that operation is there. */
const waits = unbuilt.admin.includes('review.rollback');

describe('playbook.rollback', () => {
  const type = 'business_platform' as const;
  const reason = 'People rewrote twice as much since';

  test('makes the version before live again, and rolls back what was behind the other', async () => {
    const refused = () => app.staff.admin.refused('playbook.rollback', { product_type: type, reason });
    expect(await refused()).toMatchObject({ next: { operation: 'playbook.promote' } });
    const first = await winner(type);
    await promote(type, first);
    expect(await refused()).toMatchObject({ reason: 'state' });

    const proposal = await buildLearningProposal(app.build, { target: 'playbook' });
    const { version: second } = await save({
      product_type: type,
      items: [{ do: 'add', text: 'What the scan found.', source: 'A scan' }],
      proposal_id: proposal.id,
    });
    await compare(type, second);
    await asPlatform(app, (trx) =>
      trx
        .updateTable('learning_proposals')
        .set({
          state: 'approved',
          decided_at: app.clock.now(),
          decided_by_identity_id: staff.owner.identityId,
        })
        .where('id', '=', proposal.id)
        .execute(),
    );
    await promote(type, second);
    const asked = await app.staff.admin.call('playbook.rollback', { product_type: type, reason });
    expect(JSON.stringify(asked)).toContain('One proposal behind');
    const done = await app.staff.admin.ok('playbook.rollback', { product_type: type, reason });
    expect(done).toMatchObject({
      version: { version: first, state: 'live', rolls_back_to: null },
      replaced: { version: second },
      rolled_back_proposal_ids: [proposal.id],
    });
    expect(await app.find('learning_proposals', proposal.id)).toMatchObject({ state: 'rolled_back' });
    expect((await app.events(null)).map((event) => event.name)).toContain('proposal.rolled_back');
    expect((await app.audit('playbook.rollback')).at(-1)).toMatchObject({ reason });
    // It served before, so it is read against what it served after.
    expect(await get(type, { version: second })).toMatchObject({ state: 'retired', compared_with: first });
  });

  test.skipIf(waits)('undoes a changed row of the catalog through the group that owns it', async () => {
    const item = await tactic(type, 'BIZ-01', 2);
    const proposal = await buildLearningProposal(app.build, {
      target: 'knowledge',
      kind: 'edit',
      knowledge_item_id: item.id,
      state: 'approved',
    });
    await buildKnowledgeVersion(app.build, { item_id: item.id, version: 1 });
    await buildKnowledgeVersion(app.build, { item_id: item.id, version: 2, proposal_id: proposal.id });
    const { version } = await save({ product_type: type, rows: [{ do: 'set', knowledge_item_id: item.id }] });
    await compare(type, version);
    await promote(type, version);
    const done = await app.staff.admin.ok('playbook.rollback', { product_type: type, reason });
    expect(done.rolled_back_proposal_ids).toEqual([proposal.id]);
    expect(await app.find('learning_proposals', proposal.id)).toMatchObject({ state: 'rolled_back' });
  });

  test('skips nothing once review.rollback is built', async () => {
    const { routes } = app.admin.api;
    const entry = routes.entry('review.rollback');
    if (entry === undefined) throw new Error('There is no operation review.rollback');
    const isBuilt = !('unbuilt' in (await routes.load(entry)).handler);
    expect(isBuilt && waits, 'run: pnpm --filter @superseo/api generate').toBe(false);
  });
});

describe('playbook.list and playbook.get', () => {
  test('list the six playbooks with the products that read them', async () => {
    const before = (await app.staff.support.ok('playbook.list', {})).playbooks;
    expect(before.map((one) => one.product_type)).toHaveLength(6);
    const count = (list: typeof before) =>
      list.find((one) => one.product_type === 'open_source')?.products ?? 0;
    await buildProduct(app.build, { org_id: codonic.id, type: 'open_source' });
    expect(count((await app.staff.support.ok('playbook.list', {})).playbooks)).toBe(count(before) + 1);
    const versions = before.find((one) => one.product_type === 'appliance')?.versions ?? [];
    expect(versions.map(({ version }) => version)).toEqual(versions.map((_, at) => versions.length - at));
  });

  test('put any two versions side by side', async () => {
    const shown = await get('appliance', { version: 1, compare: 2 });
    expect(shown.layer_retired.map(({ id }) => id)).toEqual(['playbook.appliance.4']);
    const refused = (input: AdminInput<'playbook.get'>) => app.staff.support.refused('playbook.get', input);
    expect(await refused({ product_type: 'appliance', version: 1, compare: 1 })).toMatchObject({
      field: 'compare',
    });
    expect(await refused({ product_type: 'appliance', version: 77 })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ product_type: 'open_source' })).toMatchObject({ reason: 'not_found' });
  });

  test('watch what became of the texts since a promotion', async () => {
    const type = 'open_source' as const;
    await promote(type, await winner(type));
    await promote(type, await winner(type));
    const org_id = codonic.id;
    const { id: product_id } = await buildProduct(app.build, { org_id, type });
    /** A text of the drafter, so many days after the promotion, and whether the Reviewer sent it back. */
    const wrote = async (days: number, isBad: boolean) => {
      const { draft, version } = await buildDraft(app.build, { org_id, product_id });
      const at = new Date(app.clock.now().getTime() + days * day);
      await asPlatform(app, async (trx) => {
        await trx
          .updateTable('draft_versions')
          .set({ created_at: at })
          .where('id', '=', version.id)
          .execute();
        if (!isBad) return;
        await trx.updateTable('drafts').set({ review_rounds: 1 }).where('id', '=', draft.id).execute();
        await sql`update guardrail_checks set flags = '[{"span":"a"}]' where id = (
          select id from guardrail_checks where draft_version_id = ${version.id} limit 1)`.execute(trx);
      });
      if (isBad) {
        await app.build.row('draft_versions', {
          org_id,
          draft_id: draft.id,
          version: 2,
          author_kind: 'person',
          body: 'In other words',
          created_at: at,
        });
      }
    };
    /** A text that the checks flagged, and that the Drafter then wrote again without a flag. */
    const wroteAgain = async (days: number) => {
      const { draft, version } = await buildDraft(app.build, { org_id, product_id });
      const at = new Date(app.clock.now().getTime() + days * day);
      const row = await app.find('draft_versions', version.id);
      await asPlatform(app, async (trx) => {
        await trx
          .updateTable('draft_versions')
          .set({ created_at: at })
          .where('id', '=', version.id)
          .execute();
        await sql`update guardrail_checks set flags = '[{"span":"a"}]' where id = (
          select id from guardrail_checks where draft_version_id = ${version.id} limit 1)`.execute(trx);
      });
      await app.build.row('draft_versions', {
        org_id,
        draft_id: draft.id,
        version: 2,
        author_kind: 'platform_agent',
        author_agent_type: 'drafter',
        author_provider: row?.author_provider ?? null,
        body: 'Without what was flagged',
        created_at: at,
      });
    };
    for (let i = 0; i < 3; i += 1) await wrote(-5, i === 0);
    await wroteAgain(-5);
    await wrote(-40, true);
    const before = await get(type);
    expect(before.watch).toMatchObject({
      before: {
        sent_back: { count: 1, of: 4 },
        rewritten: { count: 1, of: 4 },
        checks_flagged: { count: 2, of: 4 },
      },
      since: { sent_back: { count: 0, of: 0 } },
      has_worsened: false,
    });
    for (let i = 0; i < 9; i += 1) await wrote(0, true);
    expect((await get(type)).watch).toMatchObject({
      since: { sent_back: { count: 9, of: 9 }, checks_flagged: { count: 9, of: 9 } },
      has_worsened: false,
    });
    const worsened = () =>
      app.database.admin.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        readWorsened({ trx, now: app.clock.now() }),
      );
    expect(await worsened()).toEqual([]);
    for (let i = 0; i < 30; i += 1) await wrote(0, true);
    const shown = await get(type);
    expect(shown.watch?.has_worsened).toBe(true);
    // What the job that raises the alert reads.
    expect(await worsened()).toMatchObject([
      {
        playbook_version_id: shown.id,
        product_type: type,
        version: shown.version,
        risen: [
          { signal: 'sent_back', before: { count: 1, of: 4 }, since: { count: 39, of: 39 } },
          { signal: 'rewritten' },
        ],
      },
    ]);
  });

  test('call it worse only when the numbers are large enough to say so', () => {
    expect(hasRisen({ count: 1, of: 4 }, { count: 9, of: 9 })).toBe(false);
    expect(hasRisen({ count: 10, of: 100 }, { count: 15, of: 100 })).toBe(false);
    expect(hasRisen({ count: 10, of: 100 }, { count: 25, of: 100 })).toBe(true);
    expect(hasRisen({ count: 0, of: 0 }, { count: 25, of: 100 })).toBe(false);
    expect(hasRisen({ count: 25, of: 100 }, { count: 10, of: 100 })).toBe(false);
  });
});

const type = 'store_app' as const;
const reason = 'A test of the playbook';
const ready = async () => ({ product_type: type, version: await winner(type) });
/** Another version that was live before it, and one that won. */
const shadowed = async () => {
  for (const { version, state } of (await app.staff.support.ok('playbook.list', { product_type: type }))
    .playbooks[0]?.versions ?? []) {
    if (state === 'in_shadow')
      await app.staff.admin.ok('playbook.shadow_stop', { product_type: type, version });
  }
  return { ...(await ready()), cost_ceiling_micros: 1_000_000 };
};
conforms('admin', 'playbook', () => app, {
  'playbook.list': () => ({}),
  'playbook.get': async () => ({ product_type: type, version: (await add(type, 'A text to read.')).version }),
  'playbook.draft_save': () => ({
    product_type: type,
    items: [{ do: 'add', text: 'A text of its own.', source: 'A test' }],
    note,
  }),
  'playbook.shadow_start': shadowed,
  'playbook.shadow_stop': async () => {
    const { product_type, version, cost_ceiling_micros } = await shadowed();
    await app.staff.admin.ok('playbook.shadow_start', { product_type, version, cost_ceiling_micros });
    return { product_type, version };
  },
  'playbook.promote': ready,
  'playbook.rollback': async () => {
    await promote(type, (await ready()).version);
    await promote(type, (await ready()).version);
    return { product_type: type, reason };
  },
});

describe('a version that holds what was taken back since', () => {
  const type = 'open_source' as const;

  test('neither goes live nor beside the live one', async () => {
    const row = await tactic(type, 'BACK-01');
    const { version } = await save({
      product_type: type,
      items: [{ do: 'add', text: 'Say what it weighs before anything else', source: 'Chapter 08' }],
      rows: [{ do: 'set', knowledge_item_id: row.id }],
    });
    await compare(type, version);
    await asPlatform(app, (trx) =>
      trx
        .updateTable('knowledge_items')
        .set({ state: 'retired', retired_at: app.clock.now() })
        .where('id', '=', row.id)
        .execute(),
    );
    const held = { reason: 'state', next: { operation: 'playbook.draft_save' } };
    const input = { product_type: type, version };
    expect(await app.staff.admin.refused('playbook.promote', input)).toMatchObject(held);
    expect(
      await app.staff.admin.refused('playbook.shadow_start', { ...input, cost_ceiling_micros: 1_000_000 }),
    ).toMatchObject(held);
  });
});
