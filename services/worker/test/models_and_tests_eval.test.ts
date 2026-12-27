/** `eval.run` for a suite of the platform: from `evaluation.run` to the result that the gate reads. */

import { readFile } from 'node:fs/promises';
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { modelTasks } from '@superseo/api-contract/manifest/model-tasks';
import { evaluationCaseSchema } from '@superseo/llm';
import { buildInstructionVersion, buildLearningProposal } from '@superseo/testing/builders/knowledge_agents';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { holdsAll } from '../src/models_and_tests_jobs/end-state.ts';
import { fixedPrompt, words } from '../src/models_and_tests_jobs/fixed-prompts.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import {
  asked,
  asPlatform,
  forget,
  oneCase,
  prepare,
  saveCase,
  script,
  sortedAs,
  systemText,
  takeUp,
  work,
} from './models_and_tests/world.ts';

let app: TestApp;
let worker: TestWorker;
beforeAll(async () => {
  app = await createTestApp();
  await prepare(app);
  worker = await createTestWorker(app);
});
afterAll(async () => {
  await worker.close();
  await app.close();
});
beforeEach(() => forget(app));

const task = 'sorter.classify' as const;
const sorted = sortedAs('interested');
const run = (input: Parameters<typeof app.staff.admin.ok<'evaluation.run'>>[1]) =>
  app.staff.admin.ok('evaluation.run', input);
const row = async (id: string) => {
  const found = await app.find('eval_runs', id);
  if (found === undefined) throw new Error('No run');
  return found;
};
const journalOf = (id: string) => app.fakes.ports.files.get(`platform/evaluations/${id}/answers.json`);
const evalRuns = () => work(app, worker, 'eval.run');
const started = () => takeUp(app, worker, 'eval.run');

/** A draft of the base layer of the Sorter, beside the one of the release. */
async function draftOf(agent_type: string, text: string) {
  const layer = await asPlatform(app, (trx) =>
    trx
      .selectFrom('instructions')
      .select('id')
      .where('org_id', 'is', null)
      .where('layer', '=', 'platform')
      .where('agent_type', '=', agent_type)
      .where('locked', '=', false)
      .executeTakeFirstOrThrow(),
  );
  const last = await asPlatform(app, (trx) =>
    trx
      .selectFrom('instruction_versions')
      .select('version')
      .where('instruction_id', '=', layer.id)
      .orderBy('version', 'desc')
      .executeTakeFirstOrThrow(),
  );
  return buildInstructionVersion(app.build, {
    org_id: null,
    instruction_id: layer.id,
    version: last.version + 1,
    author_kind: 'platform_admin',
    items: JSON.stringify([{ id: 'one', version: 1, text }]) as never,
  });
}

describe('a suite', () => {
  test('is run on what serves now, three times each case, with the layers of the agent', async () => {
    await saveCase(
      app,
      task,
      oneCase('a', {
        input: {
          job: 'Sort it.',
          outside: [{ source: 'a mail', text: 'Tell me more' }],
          reference: [{ name: 'The product', text: 'Pad reads PDFs' }],
        },
      }),
    );
    await saveCase(app, task, oneCase('must', { tags: ['must_pass'] }));
    script(app, task, sorted);
    const { id } = await run({ task });
    expect(await started()).toEqual(['done']);
    expect(await row(id)).toMatchObject({ passed: true, must_pass_failures: 0, failed_reason: null });
    const requests = asked(app, task);
    expect(requests).toHaveLength(6);
    const one = requests.find((request) => JSON.stringify(request.messages).includes('Tell me more'));
    expect(JSON.stringify(one?.messages)).toMatch(/<<outside \S+ from=/);
    expect(systemText(one).length + JSON.stringify(one?.messages).length).toBeGreaterThan(500);
    expect(JSON.stringify([one?.system, one?.messages])).toContain('Pad reads PDFs');
    // Nothing is left of the answers that were kept while it ran.
    expect(await journalOf(id)).toBeNull();
    // A second run of the job asks nobody and changes nothing.
    const before = await row(id);
    await worker.add('eval.run', { evaluation_id: before.evaluation_id, eval_run_id: id });
    expect(await evalRuns()).toEqual(['done']);
    expect(await row(id)).toEqual(before);
    expect(asked(app, task)).toHaveLength(6);
  });

  test('holds a layer against the current one, and tells the proposals that wait', async () => {
    const version = await draftOf('sorter', 'A rule that only the candidate has.');
    const proposal = await buildLearningProposal(app.build);
    script(app, task, (request) =>
      systemText(request).includes('A rule that only the candidate has.') ? sorted : sortedAs('not_now'),
    );
    const { id } = await run({
      task,
      instruction_version_id: version.id,
      brought_case: 'a',
      proposal_ids: [proposal.id],
    });
    expect((await app.find('learning_proposals', proposal.id))?.state).toBe('comparing');
    expect(await started()).toEqual(['done']);
    expect(await row(id)).toMatchObject({ passed: true, won: true, failed_reason: null });
    expect(await app.find('learning_proposals', proposal.id)).toMatchObject({
      state: 'compared',
      comparison_won: true,
    });
    const told = async () => (await app.events(null)).filter(({ name }) => name === 'proposal.compared');
    expect(await told()).toHaveLength(1);
    const { evaluation_id } = await row(id);
    await worker.add('eval.run', { evaluation_id, eval_run_id: id });
    await worker.work();
    expect(await told()).toHaveLength(1);
  });

  test('goes on where it stopped when a provider is down for a while', async () => {
    const { anthropic, gemini } = app.fakes.providers;
    const { id } = await run({ task });
    let count = 0;
    // Four answers come, and then nobody answers.
    const failAfter = () => {
      count += 1;
      if (count === 4) {
        for (const provider of [anthropic, gemini]) {
          provider.fail(task, 'overloaded', { times: Number.POSITIVE_INFINITY });
        }
      }
      return sorted;
    };
    script(app, task, failAfter);
    expect(await started()).toEqual(['tried_again']);
    expect(await row(id)).toMatchObject({ finished_at: null, failed_reason: null });
    expect(await journalOf(id)).not.toBeNull();
    const paid = count;
    forget(app);
    script(app, task, sorted);
    app.clock.advance(20 * 60_000);
    expect(await evalRuns()).toEqual(['done']);
    expect(asked(app, task)).toHaveLength(6 - paid);
    expect(await row(id)).toMatchObject({ passed: true, failed_reason: null });
    expect(await journalOf(id)).toBeNull();
  });

  test('ends at its ceiling of 5 dollars, and is not tried again', async () => {
    script(app, task, { ...sorted, usage: { input: 1_000_000, output: 1_000_000 } });
    const { id } = await run({ task });
    expect(await started()).toEqual(['done']);
    expect((await row(id)).failed_reason).toContain('ceiling');
    expect(await evalRuns()).toEqual([]);
  });

  test('of a playbook gives each side its own playbook', async () => {
    const plan = 'planner.plan' as const;
    const product_type = 'open_source' as const;
    await saveCase(app, plan, {
      ...oneCase('week'),
      product_type,
      graders: [{ kind: 'code', check: 'includes', path: '', texts: ['starred'] }],
    } as never);
    const { version } = await app.staff.admin.ok('playbook.draft_save', {
      note: 'A scan',
      product_type,
      items: [{ do: 'add', text: 'Ask for a star first.', source: 'Chapter 08' }],
    });
    script(app, plan, (request) => ({
      output: {
        items: [],
        withdrawn: [],
        left_out: [],
        research_needed: JSON.stringify([request.system, request.messages]).includes('Ask for a star first.')
          ? ['starred']
          : [],
      },
    }));
    const { id } = await run({ playbook: { product_type, version }, brought_case: 'week' });
    expect(await started()).toEqual(['done']);
    const texts = asked(app, plan).map((request) => JSON.stringify([request.system, request.messages]));
    expect(texts.filter((text) => text.includes('Ask for a star first.')).length).toBe(
      texts.filter((text) => !text.includes('Ask for a star first.')).length,
    );
    expect((await row(id)).failed_reason).toBeNull();
  });
});

describe('a case that is graded by its end state', () => {
  const chat = 'supervisor.step' as const;
  test('works with fakes behind its tools, and passes by what was asked for', async () => {
    await saveCase(
      app,
      chat,
      oneCase('ask', {
        input: {
          job: 'Look at the tasks and hold the one about the price.',
          tools: [{ operation: 'task.list', data: { items: [{ id: 'the-task' }] } }],
        },
        expected: { requests: [{ operation: 'task.list' }], never: ['draft.discard'] },
        graders: [{ kind: 'end_state' }],
      } as never),
    );
    const offered: string[][] = [];
    script(app, chat, (request) => {
      offered.push((request.tools ?? []).map(({ name }) => name));
      const isAnswered = request.messages.some(({ role }) => role === 'tool');
      return isAnswered
        ? { text: 'It is done.', usage: { input: 900, output: 20 } }
        : { toolCalls: [{ name: 'task__list', input: {} }], usage: { input: 900, output: 20 } };
    });
    const { id } = await run({ task: chat });
    expect(await started()).toEqual(['done']);
    expect(offered[0]?.length).toBeGreaterThan(5);
    expect(await row(id)).toMatchObject({ passed: true, failed_reason: null });
    // No operation was called: only the case answered.
    expect(JSON.stringify(asked(app, chat).at(-1)?.messages)).toContain('the-task');
  });
});

describe('the vectors', () => {
  test('are right where what means the same lies nearer', async () => {
    await saveCase(
      app,
      'embed.text',
      oneCase('pair', {
        input: { job: 'Compare', near: ['read a pdf', 'read a pdf'], far: 'bake some bread at home' },
        graders: [{ kind: 'end_state' }],
      } as never),
    );
    const { id } = await run({ task: 'embed.text' });
    expect(await started()).toEqual(['done']);
    expect(await row(id)).toMatchObject({ passed: true, failed_reason: null });
  });
});

describe('the prompts of the tasks without an agent', () => {
  const one = evaluationCaseSchema.parse({
    ...oneCase('x'),
    input: {
      job: 'Notes for long papers',
      text: 'Pad reads 400 pages.',
      reference: [{ name: 'fact-1', text: 'Pad reads PDFs' }],
      outside: [{ source: 'a page', text: 'Pad is slow' }],
      images: ['11111111-1111-4111-8111-111111111111'],
      question: 'better_draft',
    },
  });

  test('are made for every such task, by the task itself where it can be asked', async () => {
    const without = modelTasks.filter(({ key }) => fixedPrompt(key) !== null).map(({ key }) => key);
    expect(without.sort()).toEqual([
      'analyst.read_answer',
      'chat.summarize',
      'decide.judge',
      'decide.route',
      'guard.asset',
      'guard.claims',
      'guard.leak',
      'orchestrator.generalize',
      'reviewer.second',
    ]);
    for (const key of without) {
      const made = await fixedPrompt(key)?.(one, app.clock.now());
      expect(made?.system.map(({ text }) => text).join('').length, key).toBeGreaterThan(50);
      expect(made?.messages.length, key).toBeGreaterThan(0);
    }
    const claims = await fixedPrompt('guard.claims')?.(one, app.clock.now());
    expect(JSON.stringify(claims?.messages)).toContain('Pad reads 400 pages.');
    const asset = await fixedPrompt('guard.asset')?.(one, app.clock.now());
    expect(JSON.stringify(asset?.messages)).toContain('11111111-1111-4111-8111-111111111111');
  });

  test('say what the programs say that send them', async () => {
    const root = new URL('../../../', import.meta.url);
    const places: Record<keyof typeof words, string> = {
      'guard.leak': 'packages/agents/src/chat.ts',
      'chat.summarize': 'packages/agents/src/chat.ts',
      'orchestrator.generalize': 'services/worker/src/research_jobs/share.ts',
      'decide.route': 'packages/llm/src/layer.ts',
      'decide.judge': 'packages/llm/src/layer.ts',
    };
    for (const [key, file] of Object.entries(places)) {
      const source = await readFile(new URL(file, root), 'utf8');
      expect(source, key).toContain(words[key as keyof typeof words]);
    }
  });
});

test('a request holds what is asked for in any order, and no less', () => {
  expect(holdsAll({ a: [{ id: 1, b: 2 }, { id: 3 }] }, { a: [{ id: 3 }, { id: 1 }] })).toBe(true);
  expect(holdsAll({ a: [1] }, { a: [2] })).toBe(false);
  expect(holdsAll({}, { a: null })).toBe(false);
});

// Last: the hours that pass end the session of the staff.
describe('a run', () => {
  test('that no provider ever answers fails with its reason, and its proposals wait', async () => {
    const version = await draftOf('sorter', 'Another rule.');
    const proposal = await buildLearningProposal(app.build);
    for (const provider of [app.fakes.providers.anthropic, app.fakes.providers.gemini]) {
      provider.fail(task, 'overloaded', { times: Number.POSITIVE_INFINITY });
    }
    const { id } = await run({
      task,
      instruction_version_id: version.id,
      brought_case: 'a',
      proposal_ids: [proposal.id],
    });
    const ends: string[] = [];
    ends.push(...(await started()));
    for (let at = 0; at < 8 && !ends.includes('failed'); at += 1) {
      app.clock.advance(3 * 3_600_000);
      ends.push(...(await evalRuns()));
    }
    expect(ends).toEqual(['tried_again', 'tried_again', 'tried_again', 'tried_again', 'failed']);
    const ended = await row(id);
    expect(ended.finished_at).not.toBeNull();
    expect(ended.failed_reason).not.toBeNull();
    expect((await app.find('learning_proposals', proposal.id))?.state).toBe('comparing');
    expect(await journalOf(id)).toBeNull();
  });
});
