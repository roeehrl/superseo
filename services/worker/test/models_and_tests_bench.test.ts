/** `eval.run` for an organization: from `instruction.test` to the result beside its version. */
import { codonic, createTestApp, type TestApp } from '@superseo/api/testing';
import type { InstructionTest } from '@superseo/api-contract/ops/main/instruction';
import { buildAgent } from '@superseo/testing/builders/knowledge_agents';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { failsOf } from '../src/models_and_tests_jobs/checks.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import {
  asked,
  forget,
  prepare,
  type Script,
  script,
  systemText,
  takeUp,
  work,
} from './models_and_tests/world.ts';

const org_id = codonic.id;
const task = 'drafter.brief' as const;
let app: TestApp;
let worker: TestWorker;
beforeAll(async () => {
  app = await createTestApp();
  await prepare(app);
  worker = await createTestWorker(app);
}, 60_000);
afterAll(async () => {
  await worker.close();
  await app.close();
});
beforeEach(() => forget(app));

const add = (text: string) => [{ do: 'add' as const, text }];
/** A layer of a product with a rule in force, and a draft with another beside it. */
async function drafted(rule: string) {
  const { id: product_id } = await buildProduct(app.build, { org_id, name: 'Pad' });
  const of = { layer: 'product' as const, product_id };
  const first = await app.as.member.ok('instruction.save', { ...of, items: add('The old rule.') });
  await app.as.owner.ok('instruction.activate', { version_id: first.id });
  return app.as.member.ok('instruction.save', { ...of, items: add(rule) });
}
async function saveCases(count: number, name = 'A case'): Promise<string[]> {
  const ids: string[] = [];
  for (let at = 0; at < count; at += 1) {
    const { id } = await app.as.member.ok('instruction.case_save', {
      task,
      name: `${name} ${at}`,
      inputs: {
        job: `Write brief ${at}.`,
        outside: [{ source: 'a thread', text: 'How do you read long papers?' }],
      },
      expected: {
        answer: 'It says what the person can say.',
        checks: [{ check: 'excludes', path: '', texts: ['leverage'] }],
      },
    });
    ids.push(id);
  }
  return ids;
}
const result = async (id: string): Promise<InstructionTest> => {
  const row = await app.find('instruction_versions', id);
  return row?.test_result as unknown as InstructionTest;
};
const prefersNew: Script = (request) => {
  const text = JSON.stringify(request.messages);
  const [first, second] = [text.indexOf('NEW'), text.indexOf('OLD')];
  return { output: { grade: first < second ? 'first' : 'second', reason: 'It is clearer' } };
};
/** A brief of the Drafter, with a word that says which side wrote it. */
const brief = (word: string) => ({
  kind: 'brief',
  fact_ids: [],
  structure: [word],
  timing: 'Today',
  do_not: [],
  gates: [],
  why: 'They ask',
});
const answers = () =>
  script(app, task, (request) => ({
    output: brief(
      JSON.stringify([request.system, request.messages]).includes('The new rule.') ? 'NEW' : 'OLD leverage',
    ),
  }));

describe('the test bench', () => {
  let ids: string[];
  beforeAll(async () => {
    ids = await saveCases(3);
  });

  test('runs both versions, checks them, and has a blind judge compare them', async () => {
    const draft = await drafted('The new rule.');
    const shown = await app.as.member.ok('instruction.test', { version_id: draft.id });
    expect(shown.test?.state).toBe('running');
    answers();
    script(app, 'eval.grade', prefersNew);
    expect(await takeUp(app, worker, 'eval.run')).toEqual(['done']);
    const test = await result(draft.id);
    expect(test).toMatchObject({ state: 'done', failed_reason: null });
    expect(test.results.map(({ case_id }) => case_id).sort()).toEqual([...ids].sort());
    for (const one of test.results) {
      expect(one).toMatchObject({
        passed: true,
        version: { checks: 1, checks_passed: 1, failed_checks: [] },
        against: { checks: 1, checks_passed: 0 },
        judge: { prefers: 'version', score: 1, reason: 'It is clearer' },
      });
    }
    expect(test.cost_micros).toBeGreaterThan(0);
    // Three cases, three times, on both sides, all inside the organization.
    expect(asked(app, task)).toHaveLength(18);
    expect(JSON.stringify(asked(app, 'eval.grade').map(({ messages }) => messages))).not.toContain(
      'The new rule.',
    );
    expect(JSON.stringify(asked(app, 'eval.grade')[0])).toContain('It says what the person can say.');
    const calls = await app.owner.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      trx
        .selectFrom('model_calls')
        .select('org_id')
        .where('task', 'in', [task, 'eval.grade'])
        .distinct()
        .execute(),
    );
    expect(calls).toEqual([{ org_id }]);
    const row = await app.find('instruction_versions', draft.id);
    expect(row).toMatchObject({ state: 'draft', tested_at: app.clock.now() });
    // What the operation shows is what the job wrote.
    const { items } = await app.as.viewer.ok('instruction.version_list', {
      instruction_id: draft.instruction_id,
    });
    expect(items[0]?.test).toMatchObject({ state: 'done' });
    // A second run of the job finds the test over.
    expect(await takeUp(app, worker, 'eval.run')).toEqual(['done']);
    expect(asked(app, task)).toHaveLength(18);
    expect(await result(draft.id)).toEqual(test);
  });

  test('keeps each case, and goes on with the rest after a provider was away', async () => {
    const draft = await drafted('The new rule.');
    await app.as.member.ok('instruction.test', { version_id: draft.id });
    let count = 0;
    script(app, task, (request) => {
      count += 1;
      if (count === 7) {
        for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
          provider.fail(task, 'overloaded', { times: Number.POSITIVE_INFINITY });
        }
      }
      return {
        output: brief(
          JSON.stringify([request.system, request.messages]).includes('The new rule.') ? 'NEW' : 'OLD',
        ),
      };
    });
    script(app, 'eval.grade', prefersNew);
    expect(await takeUp(app, worker, 'eval.run')).toEqual(['tried_again']);
    const half = await result(draft.id);
    expect(half).toMatchObject({ state: 'running' });
    expect(half.results).toHaveLength(1);
    forget(app);
    answers();
    script(app, 'eval.grade', prefersNew);
    await app.clock.advance(20 * 60_000);
    expect(await work(app, worker, 'eval.run')).toEqual(['done']);
    const whole = await result(draft.id);
    expect(whole.state).toBe('done');
    expect(whole.results).toHaveLength(3);
    expect(whole.results[0]).toEqual(half.results[0]);
    expect(asked(app, task)).toHaveLength(12);
  });

  test('an answer that no shape fits counts against the version', async () => {
    const draft = await drafted('The new rule.');
    await app.as.member.ok('instruction.test', { version_id: draft.id });
    script(app, task, (request) =>
      JSON.stringify([request.system, request.messages]).includes('The new rule.')
        ? { text: 'no shape at all' }
        : { output: brief('OLD') },
    );
    expect(await takeUp(app, worker, 'eval.run')).toEqual(['done']);
    const [one] = (await result(draft.id)).results;
    expect(one).toMatchObject({
      passed: false,
      version: { checks_passed: 0 },
      against: { checks_passed: 1 },
      judge: null,
    });
    expect(one?.version.failed_checks[0]).toContain('No answer');
  });

  test('a case with a rubric alone is not passed by a version that gives no answer', async () => {
    const { id } = await app.as.member.ok('instruction.case_save', {
      task,
      name: 'A rubric alone',
      inputs: { job: 'Write a brief.' },
      expected: { answer: 'It says what the person can say.' },
    });
    const draft = await drafted('The new rule.');
    await app.as.member.ok('instruction.test', { version_id: draft.id });
    script(app, task, (request) =>
      JSON.stringify([request.system, request.messages]).includes('The new rule.')
        ? { text: 'no shape at all' }
        : { output: brief('OLD') },
    );
    expect(await takeUp(app, worker, 'eval.run')).toEqual(['done']);
    const one = (await result(draft.id)).results.find(({ case_id }) => case_id === id);
    expect(one).toMatchObject({
      passed: false,
      version: { checks: 0, checks_passed: 0, failed_checks: [expect.stringContaining('No answer')] },
      against: { checks: 0, failed_checks: [] },
      judge: null,
    });
    await app.as.member.ok('instruction.case_remove', { case_id: id });
  });

  test('a case that was removed is passed over', async () => {
    const [gone] = await saveCases(1, 'Gone');
    const draft = await drafted('The new rule.');
    await app.as.member.ok('instruction.test', { version_id: draft.id });
    await app.as.member.ok('instruction.case_remove', { case_id: gone ?? '' });
    answers();
    script(app, 'eval.grade', prefersNew);
    expect(await takeUp(app, worker, 'eval.run')).toEqual(['done']);
    const test = await result(draft.id);
    expect(test.cases).toHaveLength(4);
    expect(test.results).toHaveLength(3);
  });

  test('of an own agent type uses its role, its shape and its base', async () => {
    const own = await buildAgent(app.build, {
      org_id,
      kind: 'custom',
      agent_type: 'researcher',
      name: 'Notes',
    });
    for (let at = 0; at < 3; at += 1) {
      await app.as.member.ok('instruction.case_save', {
        task: 'custom.run',
        name: `Own ${at}`,
        inputs: { job: 'Read it.' },
        expected: { checks: [{ check: 'includes', path: '', texts: ['a'] }] },
      });
    }
    const draft = await app.as.member.ok('instruction.save', {
      layer: 'role',
      agent_id: own.id,
      items: add('Read it twice.'),
    });
    await app.as.member.ok('instruction.test', { version_id: draft.id });
    script(app, 'custom.run', { output: { answer: 'a' }, text: '{"answer":"a"}' });
    expect(await takeUp(app, worker, 'eval.run')).toEqual(['done']);
    expect(await result(draft.id)).toMatchObject({ state: 'done', against: null });
    expect(
      JSON.stringify([asked(app, 'custom.run')[0]?.messages, systemText(asked(app, 'custom.run')[0])]),
    ).toContain('Read it twice.');
  });

  test('that nobody can run says so, and may be asked for again', async () => {
    const draft = await drafted('The new rule.');
    await app.as.member.ok('instruction.test', { version_id: draft.id });
    for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
      provider.fail(task, 'overloaded', { times: Number.POSITIVE_INFINITY });
    }
    const ends = [...(await takeUp(app, worker, 'eval.run'))];
    for (let at = 0; at < 6 && !ends.includes('failed'); at += 1) {
      await app.clock.advance(3 * 3_600_000);
      ends.push(...(await work(app, worker, 'eval.run')));
    }
    expect(ends.at(-1)).toBe('failed');
    const test = await result(draft.id);
    expect(test.state).toBe('failed');
    expect(test.failed_reason).not.toBe('');
    expect((await app.find('instruction_versions', draft.id))?.tested_at).toBeNull();
  });
});

test('a check says in words what is wrong', () => {
  const answer = { items: [{ kind: 'post', score: 4 }], text: 'Read it Slowly' };
  const fails = (check: object) => failsOf({ kind: 'code', path: '', ...check } as never, answer);
  expect(fails({ check: 'includes', path: 'text', texts: ['slowly'] })).toBeNull();
  expect(fails({ check: 'includes', path: 'text', texts: ['fast'] })).toBe('text does not have "fast"');
  expect(fails({ check: 'excludes', texts: ['READ'] })).toBe('The answer has "READ"');
  expect(fails({ check: 'equals', path: 'items.0.kind', value: 'post' })).toBeNull();
  expect(fails({ check: 'equals', path: 'items.0.kind', value: 'reply' })).toContain('is not');
  expect(fails({ check: 'one_of', path: 'items.0.kind', values: ['a', 'post'] })).toBeNull();
  expect(fails({ check: 'one_of', path: 'items.1.kind', values: ['a'] })).toContain('none of');
  expect(fails({ check: 'at_least', path: 'items.0.score', value: 4 })).toBeNull();
  expect(fails({ check: 'at_least', path: 'text', value: 4 })).toContain('or more');
  expect(fails({ check: 'at_most', path: 'items.0.score', value: 3 })).toContain('or less');
});
