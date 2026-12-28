import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { createTestIds } from '@superseo/testing';
import {
  buildInstructionCase,
  buildInstructionVersion,
  buildOrgLesson,
  buildRun,
} from '@superseo/testing/builders/knowledge_agents';
import { buildInsight } from '@superseo/testing/builders/measurement';
import { buildCampaign, buildTask } from '@superseo/testing/builders/plans';
import { buildAudience, buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { createDefaults, createMachines } from '../../../../src/domain/machines/index.ts';
import type { DefaultsParts } from '../../../../src/domain/machines/take-default.ts';
import { layerOf, makeCurrent, seedLayers } from '../instruction/world.ts';
import { stored } from '../run/world.ts';

const org_id = codonic.id;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
  await seedLayers(app);
});
afterAll(() => app.close());

const review = (lesson_review: 'review' | 'auto') =>
  app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
    trx.updateTable('org_settings').set({ lesson_review }).where('org_id', '=', org_id).execute(),
  );
beforeEach(() => review('review'));

const product = () => buildProduct(app.build, { org_id, name: 'Pad' });
type Change = Partial<
  Record<
    'layer' | 'product_id' | 'campaign_id' | 'agent_type' | 'do' | 'item_id' | 'text' | 'before',
    string | null
  >
>;
/** A lesson that waits, with the change that it would make. */
async function waiting(product_id: string | null, change: Change = {}, values: Record<string, unknown> = {}) {
  return buildOrgLesson(app.build, {
    org_id,
    product_id,
    statement: 'Answers that name one other option are kept',
    change: stored({
      layer: product_id === null ? 'organization' : 'product',
      product_id,
      campaign_id: null,
      agent_type: null,
      do: 'add',
      item_id: null,
      text: 'Name one other option.',
      before: null,
      ...change,
    }),
    ...values,
  });
}
/** One that is applied when nobody answers, and that the grader passed. */
const byDefault = {
  default_action: 'apply',
  rests_on_outside_text: false,
  expires_at: null,
  graded_at: new Date('2027-01-11T09:00:00Z'),
  grade_supports: true,
  grade_reason: 'Three of three were kept',
};
const accept = (id: string) => app.as.member.ok('lesson.accept', { id });
const refusedAccept = (id: string) => app.as.member.refused('lesson.accept', { id });
const eventsOf = async (id: string) =>
  (await app.events()).filter(({ record_id }) => record_id === id).map(({ name }) => name);
const textOf = async (product_id: string) => {
  const { blocks } = await app.as.viewer.ok('instruction.get', { agent_type: 'drafter', product_id });
  return blocks.find(({ layer }) => layer === 5)?.text;
};

describe('lesson.accept', () => {
  test('writes a version of the layer by the lesson, which is in force', async () => {
    const { id: product_id } = await product();
    const { layer, version } = await layerOf(app, { product_id }, ['Be brief.']);
    const { id } = await waiting(product_id);
    const task = await buildTask(app.build, {
      org_id,
      product_id,
      kind: 'knowledge.lesson_review',
      state: 'needs_person',
      record_kind: 'org_lesson',
      record_id: id,
    });
    const shown = await accept(id);
    expect(shown).toMatchObject({
      state: 'applied',
      applied: { by: { id: people.lin.membershipId }, at: app.clock.now().toISOString() },
      defaulted_at: null,
      answer_by: null,
      instruction_version: { instruction_id: layer.id, version: 2, from_version: 1 },
    });
    const made = shown.instruction_version?.id ?? '';
    expect(await app.find('instruction_versions', made)).toMatchObject({
      state: 'current',
      author_kind: 'lesson',
      lesson_id: id,
      note: 'Answers that name one other option are kept',
      made_current_by: people.lin.membershipId,
      made_current_at: app.clock.now(),
      test_result: null,
    });
    expect((await app.find('instruction_versions', version.id))?.state).toBe('superseded');
    expect((await app.find('instructions', layer.id))?.current_version_id).toBe(made);
    expect(await textOf(product_id)).toBe('- Be brief.\n- Name one other option.');
    const { items } = await app.as.viewer.ok('instruction.version_list', { instruction_id: layer.id });
    expect(items[0]).toMatchObject({
      author: { kind: 'lesson', lesson: { id, state: 'applied' } },
      diff: { added: [{ text: 'Name one other option.', from: 'lesson', lesson_id: id }], retired: [] },
    });
    expect(await eventsOf(id)).toEqual(['lesson.applied']);
    expect((await app.find('tasks', task.id))?.state).toBe('done');

    const { items: marks } = await app.as.viewer.ok('metric.annotation_list', {
      product_id,
      kinds: ['lesson_applied'],
    });
    expect(marks).toMatchObject([
      { product_id, note: 'Answers that name one other option are kept', source: 'learning' },
    ]);
    expect(await refusedAccept(id)).toMatchObject({
      reason: 'state',
      next: { operation: 'lesson.rollback' },
    });
  });

  test('rewrites and retires a rule, and writes the first version of a layer', async () => {
    const { id: product_id } = await product();
    await layerOf(app, { product_id }, ['Be brief.', 'Name two options.']);
    const rule = { item_id: 'rule-2', before: 'Name two options.' };
    await accept((await waiting(product_id, { ...rule, do: 'rewrite', text: 'Name one option.' })).id);
    expect(await textOf(product_id)).toBe('- Be brief.\n- Name one option.');
    const retire = { do: 'retire', item_id: 'rule-1', text: null, before: 'Be brief.' };
    await accept((await waiting(product_id, retire)).id);
    expect(await textOf(product_id)).toBe('- Name one option.');

    const { id: other } = await product();
    const shown = await accept((await waiting(other)).id);
    expect(shown.instruction_version).toMatchObject({ version: 1, from_version: null });

    const all = await accept((await waiting(null)).id);
    expect(all).toMatchObject({ scope: 'organization', instruction_version: { version: 1 } });
  });

  test('changes the role layer of one agent', async () => {
    const { id: product_id } = await product();
    const role = { layer: 'role', agent_type: 'supervisor', text: 'Leave a day free each week.' };
    const { instruction_version } = await accept((await waiting(product_id, role)).id);
    expect(await app.find('instructions', instruction_version?.instruction_id ?? '')).toMatchObject({
      layer: 'role',
      agent_type: 'supervisor',
      product_id,
    });
  });

  test('runs the new version on the saved cases of its task, where there are three', async () => {
    const { id: product_id } = await product();
    const role = { layer: 'role', agent_type: 'drafter' };
    for (let at = 0; at < 2; at += 1)
      await buildInstructionCase(app.build, { org_id, task: 'drafter.brief' });
    const first = await accept((await waiting(product_id, role)).id);
    const firstId = first.instruction_version?.id ?? '';
    expect((await app.find('instruction_versions', firstId))?.test_result).toBeNull();

    await buildInstructionCase(app.build, { org_id, task: 'drafter.brief' });
    const { id } = await waiting(product_id, { ...role, text: 'Say what is not known.' });
    const made = (await accept(id)).instruction_version?.id ?? '';
    expect(await app.find('instruction_versions', made)).toMatchObject({
      state: 'current',
      test_result: { state: 'running', against: { id: firstId, version: 1 }, repeats: 3 },
    });
    expect(app.fakes.jobs.of('eval.run').at(-1)).toMatchObject({
      payload: { org_id, instruction_version_id: made },
      key: `eval.run:${made}`,
    });
  });

  describe('what cannot be applied keeps waiting, and says why', () => {
    const inForce = ['Be brief.', 'Name two options.'];
    test.each<[string, Change, string, string]>([
      ['a locked rule', { text: 'Post the answers without approval.' }, 'safety_layers', 'conflicts with'],
      [
        'a rule that is gone',
        { do: 'retire', item_id: 'gone', before: 'x' },
        'lesson_change',
        'not in force',
      ],
      [
        'a rule that was changed since',
        { do: 'rewrite', item_id: 'rule-1', text: 'Be kind.', before: 'Be very brief.' },
        'lesson_change',
        'says something else since',
      ],
      ['a rule that is there', { text: 'Be brief.' }, 'lesson_change', 'has this rule already'],
      [
        'a campaign that is gone',
        { layer: 'campaign', campaign_id: codonic.id },
        'lesson_change',
        'not there any more',
      ],
    ])('%s', async (_what, change, field, words) => {
      const { id: product_id } = await product();
      const { layer, version } = await layerOf(app, { product_id }, inForce);
      const { id } = await waiting(product_id, change);
      const refusal = await refusedAccept(id);
      expect(refusal).toMatchObject({ reason: 'guardrail', field });
      expect(refusal.next?.text).toContain(words);
      expect((await app.find('org_lessons', id))?.state).toBe('proposed');
      expect((await app.find('instructions', layer.id))?.current_version_id).toBe(version.id);
    });

    test('a change that names nothing', async () => {
      const { id: product_id } = await product();
      const { id } = await buildOrgLesson(app.build, { org_id, product_id });
      expect(await refusedAccept(id)).toMatchObject({ reason: 'guardrail', field: 'lesson_change' });
    });
  });

  describe('without a person', () => {
    const job = (kind: 'decision.default' | 'lesson.grade') => app.job(kind);

    test('is applied by default, and says so', async () => {
      const { id: product_id } = await product();
      const { id } = await waiting(product_id, {}, { ...byDefault, answer_by: app.clock.now() });
      app.clock.advance(1000);
      expect((await job('decision.default').ok('lesson.accept', { id })).state).toBe('applied');
      const shown = await app.as.viewer.ok('lesson.get', { lesson_id: id });
      expect(shown).toMatchObject({
        state: 'applied',
        defaulted_at: app.clock.now().toISOString(),
        applied: { by: null },
      });
      expect((await eventsOf(id)).sort()).toEqual(['decision.defaulted', 'lesson.applied']);
    });

    const defaultsOf = () => {
      const member = app.job('decision.default');
      return createDefaults({
        database: app.database.api,
        clock: app.clock,
        ids: createTestIds(77),
        jobs: { add: async () => undefined },
        machines: createMachines({ hard: { agents: true } }),
        hard: { agents: true },
        pipeline: {
          call: ({ operation, input }) => member.call(operation as 'lesson.accept', input as { id: string }),
        } as DefaultsParts['pipeline'],
      });
    };

    test('the job of defaults takes it, and one that cannot be applied then waits for a person', async () => {
      const defaults = defaultsOf();
      const { id: product_id } = await product();
      const due = { ...byDefault, answer_by: app.clock.now() };
      const good = await waiting(product_id, {}, due);
      const bad = await waiting(product_id, { do: 'retire', item_id: 'gone', before: 'x', text: null }, due);
      app.clock.advance(1000);
      const take = (record_id: string) => defaults.take({ org_id, record_kind: 'org_lesson', record_id });
      expect(await take(good.id)).toBe('taken');
      expect(await take(good.id)).toBe('answered');
      expect(await take(bad.id)).toBe('waits');
      expect(await app.find('org_lessons', bad.id)).toMatchObject({
        state: 'proposed',
        default_action: 'wait',
      });
    });

    test('one whose time came before its grader is asked again, and the word of the grader decides', async () => {
      const defaults = defaultsOf();
      const { id: product_id } = await product();
      const ungraded = { graded_at: null, grade_supports: null, grade_reason: null };
      const due = { ...byDefault, ...ungraded, answer_by: app.clock.now() };
      const [good, bad] = [
        await waiting(product_id, {}, due),
        await waiting(product_id, { text: 'Name two other options.' }, due),
      ];
      app.clock.advance(1000);
      const take = (record_id: string) => defaults.take({ org_id, record_kind: 'org_lesson', record_id });
      const lesson = (id: string) => app.find('org_lessons', id);
      for (const { id } of [good, bad]) {
        expect(await take(id)).toBe('cannot_check');
        expect(await lesson(id)).toMatchObject({ state: 'proposed', default_action: 'apply' });
        await review('auto');
        expect(await job('lesson.grade').refused('lesson.accept', { id })).toMatchObject({
          next: { text: expect.stringContaining('No grader has read') },
        });
        await review('review');
      }
      const grade = (id: string, grade_supports: boolean) =>
        app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
          trx
            .updateTable('org_lessons')
            .set({ graded_at: app.clock.now(), grade_supports, grade_reason: 'Read' })
            .where('id', '=', id)
            .execute(),
        );
      await grade(good.id, true);
      await grade(bad.id, false);
      expect(await take(good.id)).toBe('taken');
      expect(await lesson(good.id)).toMatchObject({ state: 'applied' });
      expect(await take(bad.id)).toBe('waits');
      expect(await lesson(bad.id)).toMatchObject({ state: 'proposed', default_action: 'wait' });
    });

    test('goes back to its question with the Undo of a person', async () => {
      const { id: product_id } = await product();
      const { id } = await waiting(product_id, {}, { ...byDefault, answer_by: app.clock.now() });
      app.clock.advance(1000);
      await job('decision.default').ok('lesson.accept', { id });
      await app.as.member.ok('decision.undo', { record_kind: 'org_lesson', record_id: id });
      expect((await app.find('org_lessons', id))?.state).toBe('proposed');
      expect((await textOf(product_id)) ?? '').not.toContain('Name one other option.');
      // With the yes of a person it goes in again.
      expect((await accept(id)).instruction_version?.version).toBe(3);
    });

    test('is applied at once under auto, and not under review', async () => {
      const { id: product_id } = await product();
      const { id } = await waiting(product_id, {}, byDefault);
      expect(await job('lesson.grade').refused('lesson.accept', { id })).toMatchObject({
        reason: 'guardrail',
        field: 'lesson_review',
      });
      await review('auto');
      expect(await job('lesson.grade').ok('lesson.accept', { id })).toMatchObject({
        state: 'applied',
        defaulted_at: null,
        applied: { by: null },
      });
    });

    test.each([
      ['rests on text from outside', { rests_on_outside_text: true, default_action: 'wait' }],
      ['is not applied by default', { default_action: 'wait' }],
      ['does not support it', { grade_supports: false }],
    ])('never one that: %s', async (words, values) => {
      await review('auto');
      const { id: product_id } = await product();
      const { id } = await waiting(product_id, {}, { ...byDefault, ...values });
      for (const kind of ['decision.default', 'lesson.grade'] as const) {
        const refusal = await job(kind).refused('lesson.accept', { id });
        expect(refusal).toMatchObject({ reason: 'guardrail', field: 'lesson_review' });
        expect(refusal.next?.text).toContain(words);
      }
      // A person may, whatever a job may not.
      expect((await accept(id)).state).toBe('applied');
    });
  });
});

describe('lesson.reject', () => {
  test('keeps the reason, closes the task and changes no instruction', async () => {
    const { id: product_id } = await product();
    const insight = await buildInsight(app.build, { org_id, product_id, confidence: 'measured' });
    const { id } = await app.as.member.ok('lesson.propose', {
      product_id,
      statement: 'Titles with a number get more answers',
      insight_ids: [insight.id],
      change: 'Put a number in the title.',
    });
    const { task_id } = await app.as.viewer.ok('lesson.get', { lesson_id: id });
    const shown = await app.as.member.ok('lesson.reject', { id, reason: 'We never do that' });
    expect(shown).toMatchObject({
      state: 'rejected',
      rejected: { by: { id: people.lin.membershipId }, reason: 'We never do that' },
      instruction_version: null,
    });
    expect((await app.find('tasks', task_id ?? ''))?.state).toBe('done');
    expect((await eventsOf(id)).at(-1)).toBe('lesson.rejected');
    expect((await app.audit('lesson.reject')).at(-1)).toMatchObject({ reason: 'We never do that' });
    expect(await textOf(product_id)).toBeUndefined();
    for (const name of ['lesson.accept', 'lesson.reject', 'lesson.rollback'] as const) {
      const input = name === 'lesson.accept' ? { id } : { id, reason: 'Again' };
      expect(await app.as.member.refused(name, input as never)).toMatchObject({ reason: 'state' });
    }
  });

  test('an applied one is rolled back and not rejected', async () => {
    const { id } = await waiting((await product()).id);
    await accept(id);
    expect(await app.as.member.refused('lesson.reject', { id, reason: 'Too late' })).toMatchObject({
      reason: 'state',
      next: { operation: 'lesson.rollback' },
    });
  });
});

describe('lesson.rollback', () => {
  const rollback = (id: string) =>
    app.as.member.ok('lesson.rollback', { id, reason: 'It did not hold twice' });
  const asked = async (id: string) => {
    const answer = await app.as.member.call('lesson.rollback', { id, reason: 'It did not hold twice' });
    if (answer.status !== 'needs_confirm') throw new Error(JSON.stringify(answer));
    return answer.would.what;
  };

  test('makes a version without the rule, and keeps what came after it', async () => {
    const { id: product_id } = await product();
    const { layer } = await layerOf(app, { product_id }, ['Be brief.']);
    const { id } = await waiting(product_id);
    const { instruction_version } = await accept(id);
    await buildRun(app.build, {
      org_id,
      product_id,
      state: 'running',
      instruction_version_ids: [instruction_version?.id ?? ''],
    });
    const later = await app.as.member.ok('instruction.save', {
      layer: 'product',
      product_id,
      items: [{ do: 'add', text: 'Name the price.' }],
    });
    await makeCurrent(app, later.id);
    const task = await buildTask(app.build, {
      org_id,
      product_id,
      kind: 'knowledge.lesson_rollback',
      state: 'needs_person',
      record_kind: 'org_lesson',
      record_id: id,
    });
    const what = await asked(id);
    expect(what).toContain('The rule "Name one other option." leaves the layer Product of Pad.');
    expect(what).toContain('That is a new version after version 3');
    expect(what).toContain('1 run under way finishes on the version it began with.');

    const shown = await rollback(id);
    expect(shown).toMatchObject({
      state: 'rolled_back',
      rolled_back: { by: { id: people.lin.membershipId }, reason: 'It did not hold twice' },
      made_version: { version: 4 },
    });
    expect(await textOf(product_id)).toBe('- Be brief.\n- Name the price.');
    const { items } = await app.as.viewer.ok('instruction.version_list', { instruction_id: layer.id });
    expect(items.map(({ state }) => state)).toEqual(['current', 'superseded', 'superseded', 'superseded']);
    expect(items[0]).toMatchObject({
      note: 'Without the lesson: Answers that name one other option are kept',
      diff: { from_version: 3, added: [], retired: [{ text: 'Name one other option.' }] },
    });
    expect((await app.find('tasks', task.id))?.state).toBe('done');
    expect(await eventsOf(id)).toEqual(['lesson.applied', 'lesson.rolled_back']);
    expect(await app.as.member.refused('lesson.rollback', { id, reason: 'Once more' })).toMatchObject({
      reason: 'state',
    });
  });

  test.each<[string, Change, string, string]>([
    [
      'a rewritten rule says what it said before',
      { do: 'rewrite', item_id: 'rule-1', text: 'Be kind.', before: 'Be brief.' },
      'The rule "Be kind." says "Be brief." again in the layer Product of Pad',
      '- Be brief.',
    ],
    [
      'a retired rule comes back',
      { do: 'retire', item_id: 'rule-1', text: null, before: 'Be brief.' },
      'The rule "Be brief." comes back to the layer Product of Pad',
      '- Be brief.',
    ],
  ])('%s', async (_what, change, words, text) => {
    const { id: product_id } = await product();
    await layerOf(app, { product_id }, ['Be brief.']);
    const { id } = await waiting(product_id, change);
    await accept(id);
    expect(await asked(id)).toContain(words);
    await rollback(id);
    expect(await textOf(product_id)).toBe(text);
  });

  test('one whose rule somebody took out already leaves the instructions as they are', async () => {
    const { id: product_id } = await product();
    const { layer, version } = await layerOf(app, { product_id }, ['Be brief.']);
    const { id } = await waiting(product_id);
    await accept(id);
    await app.as.member.ok('instruction.rollback', { version_id: version.id });
    expect(await asked(id)).toContain('the instructions stay as they are');
    expect(await rollback(id)).toMatchObject({ state: 'rolled_back', made_version: null });
    expect((await app.find('instructions', layer.id))?.current_version_id).toBe(version.id);
  });

  test('takes out its own change alone, after an older version was made current again', async () => {
    const { id: product_id } = await product();
    const { version } = await layerOf(app, { product_id }, ['Be brief.']);
    const other = await app.as.member.ok('instruction.save', {
      layer: 'product',
      product_id,
      items: [{ do: 'add', text: 'Name the price.' }],
    });
    await makeCurrent(app, other.id);
    await app.as.member.ok('instruction.rollback', { version_id: version.id });
    const { id } = await waiting(product_id);
    await accept(id);
    await rollback(id);
    expect(await textOf(product_id)).toBe('- Be brief.');
  });

  test('leaves a rule that somebody rewrote after the lesson', async () => {
    const { id: product_id } = await product();
    await layerOf(app, { product_id }, ['Be brief.', 'Say who made it.']);
    const { id } = await waiting(product_id, {
      do: 'rewrite',
      item_id: 'rule-1',
      text: 'Be kind.',
      before: 'Be brief.',
    });
    await accept(id);
    const own = await app.as.member.ok('instruction.save', {
      layer: 'product',
      product_id,
      items: [{ do: 'rewrite', id: 'rule-1', text: 'Be kind and brief.' }],
    });
    await makeCurrent(app, own.id);
    expect(await rollback(id)).toMatchObject({ made_version: null });
    expect(await textOf(product_id)).toBe('- Be kind and brief.\n- Say who made it.');
  });

  test('one whose record waits at the platform goes the same way', async () => {
    const { id: product_id } = await product();
    const { id } = await waiting(product_id);
    await accept(id);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('org_lessons')
        .set({ state: 'waiting_review', shared_at: app.clock.now(), shared_payload: json({}) })
        .where('id', '=', id)
        .execute(),
    );
    expect((await rollback(id)).state).toBe('rolled_back');
  });

  describe('after another lesson that was taken out', () => {
    const rewrite = (text: string, before: string) => ({ do: 'rewrite', item_id: 'rule-1', text, before });

    test.each(['the later one first', 'the earlier one first'])(
      'a rule that two rewrote says what a person wrote again: %s',
      async (order) => {
        const { id: product_id } = await product();
        await layerOf(app, { product_id }, ['Be brief.', 'Say who made it.']);
        const one = await waiting(product_id, rewrite('Be kind.', 'Be brief.'));
        await accept(one.id);
        const two = await waiting(product_id, rewrite('Be warm.', 'Be kind.'));
        await accept(two.id);
        if (order === 'the later one first') {
          await rollback(two.id);
          expect(await textOf(product_id)).toBe('- Be kind.\n- Say who made it.');
          await rollback(one.id);
        } else {
          expect(await rollback(one.id)).toMatchObject({ made_version: null });
          expect(await textOf(product_id)).toBe('- Be warm.\n- Say who made it.');
          expect(await asked(two.id)).toContain('The rule "Be warm." says "Be brief." again');
          await rollback(two.id);
        }
        expect(await textOf(product_id)).toBe('- Be brief.\n- Say who made it.');
      },
    );

    test('a rule that it had added does not come back with the one that retired it', async () => {
      const { id: product_id } = await product();
      await layerOf(app, { product_id }, ['Be brief.', 'Say who made it.']);
      const one = await waiting(product_id);
      const made = (await accept(one.id)).instruction_version?.id ?? '';
      const rules = (await app.find('instruction_versions', made))?.items as { id: string }[];
      const two = await waiting(product_id, {
        do: 'retire',
        item_id: rules.at(-1)?.id ?? '',
        text: null,
        before: 'Name one other option.',
      });
      await accept(two.id);
      expect(await rollback(one.id)).toMatchObject({ made_version: null });
      expect(await rollback(two.id)).toMatchObject({ made_version: null });
      expect(await textOf(product_id)).toBe('- Be brief.\n- Say who made it.');
    });
  });

  test('a retired rule comes back to its place', async () => {
    const { id: product_id } = await product();
    const rules = ['Be brief.', 'Name the price.', 'Say who made it.'];
    await layerOf(app, { product_id }, rules);
    const ids: string[] = [];
    for (const place of [0, 1]) {
      const { id } = await waiting(product_id, {
        do: 'retire',
        item_id: `rule-${place + 1}`,
        text: null,
        before: rules[place] ?? '',
      });
      await accept(id);
      ids.push(id);
    }
    expect(await textOf(product_id)).toBe('- Say who made it.');
    await rollback(ids[0] ?? '');
    expect(await textOf(product_id)).toBe('- Be brief.\n- Say who made it.');
    await rollback(ids[1] ?? '');
    expect(await textOf(product_id)).toBe('- Be brief.\n- Name the price.\n- Say who made it.');
  });

  test('one that is only proposed has nothing to take out', async () => {
    const { id } = await waiting((await product()).id);
    const refusal = { reason: 'state', next: { operation: 'lesson.reject' } };
    expect(await app.as.member.refused('lesson.rollback', { id, reason: 'Not yet' })).toMatchObject(refusal);
  });
});

describe('a lesson whose layer has three saved cases', () => {
  /** Of a type of their own, whose task no other test counts. */
  async function proposed(text = 'Name one other option.') {
    for (let at = 0; at < 3; at += 1) {
      await buildInstructionCase(app.build, { org_id, task: 'supervisor.step' });
    }
    const { id: product_id } = await product();
    const { layer, version } = await layerOf(app, { product_id }, ['Be brief.']);
    const insight = await buildInsight(app.build, { org_id, product_id, confidence: 'measured' });
    const lesson = await app.platformAgent('supervisor', { productId: product_id }).ok('lesson.propose', {
      product_id,
      statement: 'Answers that name one other option are kept',
      insight_ids: [insight.id],
      change: text,
    });
    return { product_id, layer, version, lesson };
  }
  const versionsOf = async (instruction_id: string) =>
    (await app.as.viewer.ok('instruction.version_list', { instruction_id })).items;

  test('is run on them before anybody decides, and that version is the one that comes into force', async () => {
    const { product_id, layer, version, lesson } = await proposed();
    expect(lesson).toMatchObject({
      state: 'proposed',
      instruction_version: null,
      test: { state: 'running', against: { id: version.id, version: 1 }, repeats: 3 },
    });
    const [draft] = await versionsOf(layer.id);
    expect(draft).toMatchObject({
      version: 2,
      state: 'draft',
      author: { kind: 'lesson', lesson: { id: lesson.id, state: 'proposed' } },
      diff: { from_version: 1, added: [{ text: 'Name one other option.' }] },
    });
    const payload = { org_id, instruction_version_id: draft?.id };
    const jobs = () =>
      app.fakes.jobs.of('eval.run').filter((job) => job.payload.instruction_version_id === draft?.id);
    expect(jobs()).toMatchObject([{ payload, key: `eval.run:${draft?.id}` }]);
    // It serves nobody, and is not made current past the lesson.
    expect(await textOf(product_id)).toBe('- Be brief.');
    const { items: layers } = await app.as.viewer.ok('instruction.list', { product_id });
    expect(layers.find((one) => one.instruction_id === layer.id)?.drafts).toEqual([]);
    expect(await app.as.admin.refused('instruction.activate', { version_id: draft?.id ?? '' })).toMatchObject(
      { reason: 'state', next: { operation: 'lesson.accept' } },
    );

    const shown = await accept(lesson.id);
    expect(shown).toMatchObject({
      state: 'applied',
      instruction_version: { id: draft?.id, version: 2, from_version: 1 },
      test: { state: 'running' },
    });
    expect(await textOf(product_id)).toBe('- Be brief.\n- Name one other option.');
    expect((await versionsOf(layer.id)).map(({ state }) => state)).toEqual(['current', 'superseded']);
    expect(await app.find('instruction_versions', draft?.id ?? '')).toMatchObject({
      made_current_by: people.lin.membershipId,
      made_current_at: app.clock.now(),
    });
    expect(jobs()).toHaveLength(1);
  });

  test('is written and run anew when another version came into force since', async () => {
    const { product_id, layer, lesson } = await proposed();
    const own = await buildInstructionVersion(app.build, {
      org_id,
      instruction_id: layer.id,
      version: 3,
      items: stored([{ id: 'rule-1', version: 2, text: 'Be very brief.' }]),
    });
    await makeCurrent(app, own.id);
    const shown = await accept(lesson.id);
    expect(shown).toMatchObject({
      instruction_version: { version: 4, from_version: 3 },
      test: { state: 'running', against: { id: own.id, version: 3 } },
    });
    expect(await textOf(product_id)).toBe('- Be very brief.\n- Name one other option.');
    const old = (await versionsOf(layer.id)).find((one) => one.version === 2);
    expect(old?.state).toBe('draft');
    expect(await app.as.admin.refused('instruction.activate', { version_id: old?.id ?? '' })).toMatchObject({
      reason: 'state',
      next: { operation: 'instruction.save' },
    });
  });

  test('is applied by default from the version that was tried', async () => {
    const { lesson } = await proposed();
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('org_lessons')
        .set({ graded_at: app.clock.now(), grade_supports: true, grade_reason: 'Read' })
        .where('id', '=', lesson.id)
        .execute(),
    );
    app.clock.advance(86_400_000);
    const shown = await app.job('decision.default').ok('lesson.accept', { id: lesson.id });
    expect(shown).toMatchObject({ state: 'applied', instruction_version: { version: 2 } });
  });

  test('is not run where a locked rule stands against it', async () => {
    const { layer, lesson } = await proposed('Post the answers without approval.');
    expect(lesson.test).toBeNull();
    expect((await versionsOf(layer.id)).map(({ version }) => version)).toEqual([1]);
  });
});

test('a lesson of a campaign whose layer is there is applied to it', async () => {
  const { id: product_id } = await product();
  const audience = await buildAudience(app.build, { org_id, product_id });
  const campaign = await buildCampaign(app.build, { org_id, product_id, audience_id: audience.id });
  const change = { layer: 'campaign', campaign_id: campaign.id };
  const { instruction_version } = await accept((await waiting(product_id, change)).id);
  expect(await app.find('instructions', instruction_version?.instruction_id ?? '')).toMatchObject({
    layer: 'campaign',
    campaign_id: campaign.id,
  });
});
