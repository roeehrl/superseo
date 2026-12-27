import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import type { MainInput } from '@superseo/api-contract/ops';
import { evaluationCaseSchema } from '@superseo/llm';
import { buildAgent, buildInstructionCase } from '@superseo/testing/builders/knowledge_agents';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { evaluationCaseOf, readCase } from '../../../../src/domain/instructions/index.ts';
import { add } from './world.ts';

type SaveCase = MainInput<'instruction.case_save'>;

const org_id = codonic.id;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());

const good = {
  task: 'drafter.write' as const,
  name: 'First email to a studio lead',
  inputs: {
    job: 'Write the first email.',
    reference: [{ name: 'Fact sheet', text: 'Pad reads plan sets.' }],
    outside: [{ source: 'https://studio.example/team', text: 'We check every plan twice.' }],
  },
  expected: {
    answer: 'A short email with one question.',
    checks: [{ check: 'excludes' as const, texts: ['game changer'] }],
    rubric: 'Prefer the one that asks one thing.',
  },
} satisfies SaveCase;
const save = (input: SaveCase) => app.as.member.ok('instruction.case_save', input);
const refused = (input: SaveCase) => app.as.member.refused('instruction.case_save', input);
const list = (input: MainInput<'instruction.case_list'> = {}) =>
  app.as.viewer.ok('instruction.case_list', input);

describe('instruction.case_save', () => {
  test('keeps the frozen inputs and what is expected, and shows text from outside beside them', async () => {
    const answer = await app.as.member.call('instruction.case_save', good);
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    const { data, outside } = answer;
    expect(data).toEqual({
      id: expect.any(String),
      task: 'drafter.write',
      name: good.name,
      inputs: {
        job: good.inputs.job,
        reference: good.inputs.reference,
        outside: [{ source: 'https://studio.example/team', characters: 26 }],
      },
      expected: { ...good.expected, checks: [{ check: 'excludes', path: '', texts: ['game changer'] }] },
      saved_by: expect.objectContaining({ id: people.lin.membershipId }),
      created_at: app.clock.now().toISOString(),
      updated_at: app.clock.now().toISOString(),
    });
    expect(JSON.stringify(data)).not.toContain('every plan twice');
    expect(outside).toMatchObject([
      { source: 'https://studio.example/team', text: 'We check every plan twice.' },
    ]);

    const row = await app.find('instruction_cases', data.id);
    if (row === undefined) throw new Error('No row');
    expect(row.org_id).toBe(org_id);
    // The runner of the suites takes it as it is.
    const one = evaluationCaseOf(readCase(row as never));
    expect(evaluationCaseSchema.parse(one)).toMatchObject({
      input: { job: good.inputs.job, outside: good.inputs.outside },
      expected: { answer: good.expected.answer },
      graders: [
        { kind: 'code', check: 'excludes', texts: ['game changer'] },
        { kind: 'judge', rubric: good.expected.rubric },
      ],
    });
  });

  test('changes what is named and leaves the rest, a text from outside too', async () => {
    const { id: case_id } = await save(good);
    const renamed = await app.agent.operate.ok('instruction.case_save', { case_id, name: 'Second try' });
    expect(renamed).toMatchObject({ id: case_id, name: 'Second try', inputs: { job: good.inputs.job } });
    const source = good.inputs.outside[0]?.source ?? '';
    const answer = await app.as.member.call('instruction.case_save', {
      case_id,
      inputs: { job: 'Write it shorter.', outside: [{ source }] },
    });
    expect(answer).toMatchObject({
      status: 'ok',
      data: { name: 'Second try', inputs: { job: 'Write it shorter.', reference: [] } },
      outside: [{ text: 'We check every plan twice.' }],
    });
    // Another source is another text, and it has to be given.
    expect(
      await refused({ case_id, inputs: { job: 'Write.', outside: [{ source: 'https://else.example' }] } }),
    ).toMatchObject({ field: 'inputs' });
    expect(await refused({ case_id: codonic.id, name: 'Nobody' })).toMatchObject({ reason: 'not_found' });

    const events = (await app.events()).length;
    await save({ case_id, name: 'Second try' });
    expect(await app.events(), 'the same again changes nothing').toHaveLength(events);
  });

  test.each([
    ['task', { task: undefined }],
    ['task', { task: 'eval.grade' as const }],
    // The Researcher and the Operator read no layer of an organization.
    ['task', { task: 'researcher.search' as const }],
    ['task', { task: 'operator.act' as const }],
    ['name', { name: undefined }],
    ['inputs', { inputs: undefined }],
    ['inputs', { inputs: { job: 'Write.', outside: [{ source: 'A reply' }] } }],
    ['expected', { expected: undefined }],
    ['expected', { expected: {} }],
  ])('refuses a new one without what it needs: %s', async (field, more) => {
    expect(await refused({ ...good, ...more })).toMatchObject({ reason: 'invalid', field });
  });
});

describe('instruction.case_list', () => {
  test('lists by task, the newest first, in pages, with the count of every task', async () => {
    const task: ModelTaskKey = 'listener.score';
    const ids: string[] = [];
    for (const name of ['One', 'Two', 'Three']) {
      app.clock.advance(1000);
      ids.unshift((await save({ ...good, task, name })).id);
    }
    await save({ ...good, task: 'planner.plan' });
    // A task that the platform does not have now is left out.
    await buildInstructionCase(app.build, { org_id, task: 'gone.task' });
    await buildInstructionCase(app.build, { org_id, task });
    const first = await list({ task, limit: 2 });
    expect(first.needed_cases).toBe(3);
    expect(first.tasks).toEqual(
      expect.arrayContaining([
        { task, cases: 4, is_enough: true },
        { task: 'planner.plan', cases: 1, is_enough: false },
      ]),
    );
    const second = await list({ task, limit: 2, cursor: first.next_cursor ?? '' });
    const all = [...first.items, ...second.items].map(({ id }) => id);
    expect(all.filter((id) => ids.includes(id))).toEqual(ids);
    expect(all).toHaveLength(4);
    expect(second.next_cursor).toBeNull();
    expect((await list()).items.some((one) => one.task === 'planner.plan')).toBe(true);
    expect((await app.other.ok('instruction.case_list', {})).items).toEqual([]);
  });

  test('the cases of an own subagent type are those of custom.run', async () => {
    const { id: agent_id } = await buildAgent(app.build, {
      org_id,
      kind: 'custom',
      agent_type: 'researcher',
      name: 'Reader',
    });
    const draft = await app.as.member.ok('instruction.save', {
      layer: 'role',
      agent_id,
      items: add('Read the changelog.'),
    });
    for (const name of ['One', 'Two', 'Three']) await save({ ...good, task: 'custom.run', name });
    const { test_bench } = await app.as.viewer.ok('instruction.version_list', {
      instruction_id: draft.instruction_id,
    });
    expect(test_bench).toMatchObject({ can_run: true, tasks: [{ task: 'custom.run', cases: 3 }] });
  });
});

describe('instruction.case_remove', () => {
  test('takes it off the bench, and a test that ran keeps it', async () => {
    const task: ModelTaskKey = 'drafter.brief';
    const ids: string[] = [];
    for (const name of ['One', 'Two', 'Three']) ids.push((await save({ ...good, task, name })).id);
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const draft = await app.as.member.ok('instruction.save', {
      layer: 'role',
      agent_type: 'drafter',
      product_id,
      items: add('Read the page twice.'),
    });
    await app.as.member.ok('instruction.test', { version_id: draft.id });

    const [case_id = ''] = ids;
    expect(await app.as.member.ok('instruction.case_remove', { case_id })).toEqual({
      case_id,
      task,
      name: 'One',
      left: 2,
      is_enough: false,
    });
    expect(await app.find('instruction_cases', case_id)).toBeUndefined();
    const { items } = await app.as.viewer.ok('instruction.version_list', {
      instruction_id: draft.instruction_id,
    });
    expect(items[0]?.test?.cases).toContainEqual({ id: case_id, task, name: 'One' });
    expect(await app.as.member.refused('instruction.case_remove', { case_id })).toMatchObject({
      reason: 'not_found',
    });
  });
});
