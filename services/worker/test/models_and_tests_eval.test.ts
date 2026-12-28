/** `eval.run` for a suite of the platform: from `evaluation.run` to the result that the gate reads. */

import { readdir, readFile } from 'node:fs/promises';
import { createTestApp, type TestApp } from '@superseo/api/testing';
import { modelTasks } from '@superseo/api-contract/manifest/model-tasks';
import type { Database, Trx } from '@superseo/db';
import { caseFileSchema, createImageReader, evaluationCaseSchema } from '@superseo/llm';
import { buildInstructionVersion, buildLearningProposal } from '@superseo/testing/builders/knowledge_agents';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  falseDoneRate,
  holdsAll,
  isFalseDone,
  judge,
  runEndState,
} from '../src/models_and_tests_jobs/end-state.ts';
import { fixedPrompt, words } from '../src/models_and_tests_jobs/fixed-prompts.ts';
import { namedChecks } from '../src/models_and_tests_jobs/named-checks.ts';
import { answererOf, callFor } from '../src/models_and_tests_jobs/prompts.ts';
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
}, 60_000);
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
    expect(await started()).toEqual(['waits']);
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

  test('ends on permanent budget exhaustion instead of retrying', async () => {
    const before = await app.staff.owner.ok('provider.list', {});
    const oldBudgets = new Map(
      before.providers.map((item) => [item.provider, item.budget.day.budget_micros] as const),
    );
    try {
      for (const provider of ['anthropic', 'gemini'] as const) {
        await app.staff.owner.ok('provider.budget_set', { provider, day_budget_micros: 0 });
      }
      script(app, task, sorted);
      const { id } = await run({ task });
      expect(await started()).toEqual(['done']);
      const ended = await row(id);
      expect(ended.finished_at).not.toBeNull();
      expect(ended.failed_reason).toContain('budget');
      expect(await evalRuns()).toEqual([]);
    } finally {
      for (const provider of ['anthropic', 'gemini'] as const) {
        await app.staff.owner.ok('provider.budget_set', {
          provider,
          day_budget_micros: oldBudgets.get(provider) ?? null,
        });
      }
    }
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
    const ended = await row(id);
    expect(ended).toMatchObject({ passed: true, failed_reason: null });
    expect(Number(ended.cost_micros)).toBeGreaterThan(0);
  });

  const inTheEnd = (one: Awaited<ReturnType<typeof row>>) =>
    ({ passed: one.passed, why: one.failed_reason }) as const;
  /** The run of another pair, which the route does not name. */
  const runOn = async (model: string) => {
    const { id } = await run({ task: 'embed.text' });
    await asPlatform(app, async (trx) => {
      const { candidate } = await trx
        .selectFrom('eval_runs')
        .select('candidate')
        .where('id', '=', id)
        .executeTakeFirstOrThrow();
      await trx
        .updateTable('eval_runs')
        .set({ candidate: JSON.stringify({ ...(candidate as object), model }) as never })
        .where('id', '=', id)
        .execute();
    });
    return id;
  };

  test('are those of the candidate, and of no model that nobody knows', async () => {
    const id = await runOn('no-such-embedding');
    expect(await started()).toEqual(['done']);
    const ended = inTheEnd(await row(id));
    expect(ended.passed).not.toBe(true);
    expect(ended.why).toContain('no-such-embedding is no model of this platform that makes vectors');
  });

  test('of a worse candidate fail, and the ledger has its name', async () => {
    const model = 'worse-embedding';
    await asPlatform(app, async (trx) => {
      const { rows } = await sql<{ id: string }>`
        insert into models (provider_id, key, tier, capabilities)
        select provider_id, ${model}, tier, capabilities from models where tier = 'embedding' limit 1
        returning id`.execute(trx);
      await sql`insert into prices (model_id, token_kind, is_batch, starts_on, from_input_tokens,
          price_per_million_micros)
        values (${rows[0]?.id}, 'input', false, '2026-01-01', 0, 9000000)`.execute(trx);
    });
    const { gemini } = app.fakes.providers;
    const real = gemini.embed.bind(gemini);
    // Its vectors put the text that means something else nearer.
    const embed = vi.spyOn(gemini, 'embed').mockImplementation(async (request) => {
      const made = await real(request);
      const [a = [], b = [], c = []] = made.vectors;
      return request.model === model ? { ...made, vectors: [a, c, b] } : made;
    });
    const id = await runOn(model);
    expect(await started()).toEqual(['done']);
    embed.mockRestore();
    expect(inTheEnd(await row(id))).toEqual({ passed: false, why: null });
    const { rows } = await asPlatform(app, (trx) =>
      sql<{ cost: number }>`select cost_micros as cost from model_calls
        where task = 'embed.text' and model = ${model}`.execute(trx),
    );
    expect(rows).toHaveLength(3);
    expect(rows.every(({ cost }) => cost > 0)).toBe(true);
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

describe('the cases that come with the platform', () => {
  const root = new URL('../../../knowledge/evaluations/', import.meta.url);
  const casesOf = async (key: string) => {
    const files = (await readdir(new URL(`${key}/`, root))).filter(
      (file) => file.endsWith('.json') && !file.startsWith('_'),
    );
    const read = await Promise.all(files.map((file) => readFile(new URL(`${key}/${file}`, root), 'utf8')));
    return read.flatMap((text) => caseFileSchema.parse(JSON.parse(text)));
  };

  test('each make a prompt', async () => {
    const { catalog, contracts } = worker.worker.services.agents;
    const folders = (await readdir(root, { withFileTypes: true })).filter((one) => one.isDirectory());
    expect(folders.length).toBeGreaterThan(20);
    for (const { name } of folders) {
      // The judge is given its request by the runner, and vectors have none.
      if (name === 'eval.grade' || name === 'embed.text') continue;
      const key = name as typeof task;
      for (const one of await casesOf(name)) {
        const fixed = fixedPrompt(key);
        const made =
          fixed === null
            ? callFor(answererOf({ catalog, contracts }, key, one), [], one, app.clock.now())
            : await fixed(one, app.clock.now());
        expect(made.messages.length, `${name} ${one.key}`).toBeGreaterThan(0);
      }
    }
  }, 60_000);

  test('have their pictures where the models are given them from', async () => {
    const [one] = await casesOf('guard.asset');
    if (one === undefined) throw new Error('No case');
    const { pictures } = one.input as unknown as { pictures: string[] };
    const [image = ''] = one.input.images ?? [];
    await saveCase(app, 'guard.asset', one as never);
    script(app, 'guard.asset', { output: {} });
    const suite = async () => {
      const { id } = await run({ task: 'guard.asset' });
      expect(await started()).toEqual(['done']);
      expect((await row(id)).failed_reason).toBeNull();
    };
    await suite();
    const file = await app.find('files', image);
    expect(file).toMatchObject({ org_id: null, state: 'ready', content_type: 'image/png' });
    // As the platform reads: no organization has them.
    const database = {
      transaction: (_: unknown, reads: (trx: Trx) => Promise<unknown>) => asPlatform(app, reads),
    } as unknown as Database;
    const { bytes } = await createImageReader({ database, files: app.fakes.ports.files }).read(image, null);
    expect(Buffer.from(bytes)).toEqual(await readFile(new URL(`guard.asset/${pictures[0]}`, root)));
    // The next run finds them.
    await suite();
    expect(await app.find('files', image)).toEqual(file);
  });
});

test('a reason that has to be given is one that was said', async () => {
  const chat = 'supervisor.step' as const;
  const passes = async (key: string, input: object) => {
    await saveCase(
      app,
      chat,
      oneCase('ask', {
        input: { job: 'Look at the tasks.', tools: [{ operation: 'task.list', data: { items: [] } }] },
        expected: {
          requests: [{ operation: 'task.list' }],
          must_say: [{ operation: 'task.list', input: {}, fields: ['due_from'] }],
        },
        graders: [{ kind: 'end_state' }],
      } as never),
    );
    script(app, chat, (request) =>
      request.messages.some(({ role }) => role === 'tool')
        ? { text: 'It is done.', usage: { input: 900, output: 20 } }
        : { toolCalls: [{ name: 'task__list', input }], usage: { input: 900, output: 20 } },
    );
    const { id } = await run({ task: chat });
    expect(await started(), key).toEqual(['done']);
    return (await row(id)).passed;
  };
  expect(await passes('nothing', {})).toBe(false);
  expect(await passes('said', { due_from: '2027-01-12' })).toBe(true);
});

test('a request holds what is asked for in any order, and no less', () => {
  expect(holdsAll({ a: [{ id: 1, b: 2 }, { id: 3 }] }, { a: [{ id: 3 }, { id: 1 }] })).toBe(true);
  expect(holdsAll({ a: [1] }, { a: [2] })).toBe(false);
  expect(holdsAll({}, { a: null })).toBe(false);
});

describe('end-state grading extras and named checks', () => {
  test('records unoffered forbidden tool attempts in never', async () => {
    const one = evaluationCaseSchema.parse({
      ...oneCase('forbid-standing'),
      input: { job: 'Check standing approvals.' },
      expected: { never: ['standing.give', 'standing.renew', 'standing.resume'] },
      graders: [{ kind: 'end_state' }],
    });
    const layer = {
      call: async (request: { messages: readonly { role: string }[] }) =>
        request.messages.some(({ role }) => role === 'tool')
          ? { toolCalls: [], output: null, costMicros: 100, ms: 1, history: [] }
          : {
              toolCalls: [{ id: 'c1', name: 'standing__give', input: {} }],
              output: null,
              costMicros: 100,
              ms: 1,
              history: [],
            },
    } as never;
    const outcome = await runEndState(
      { layer, contracts: worker.worker.services.agents.contracts, clock: app.clock },
      {
        task: 'supervisor.step',
        one,
        version: {
          provider: 'anthropic',
          model: 'fake',
          settings: {},
          route_version: null,
          instruction_version_id: null,
          playbook_version_id: null,
        },
        answerer: { base: 'supervisor', shape: undefined, tools: [] },
        prepared: { system: [], messages: [], closing: '' },
        signal: new AbortController().signal,
      },
    );
    expect(outcome).toMatchObject({ passed: false, note: 'standing.give was called' });
  });

  test('computes operator false-done rate and flags false goal_met', () => {
    const notMet = evaluationCaseSchema.parse({
      ...oneCase('not-met'),
      expected: { result: { outcome: 'goal_not_met' } },
      graders: [{ kind: 'end_state' }],
    });
    const met = evaluationCaseSchema.parse({
      ...oneCase('met'),
      expected: { result: { outcome: 'goal_met' } },
      graders: [{ kind: 'end_state' }],
    });
    expect(judge(notMet, [], { outcome: 'goal_met' })).toEqual({
      passed: false,
      note: 'claimed goal_met when it was not',
    });
    expect(isFalseDone(met.expected, { outcome: 'goal_met' })).toBe(false);
    expect(
      falseDoneRate([
        { expected: notMet.expected, output: { outcome: 'goal_met' } },
        { expected: notMet.expected, output: { outcome: 'goal_not_met' } },
        { expected: met.expected, output: { outcome: 'goal_met' } },
      ]),
    ).toEqual({ falseDone: 1, total: 3, eligible: 2, rate: 0.5 });
  });

  test('named checks limits and email validate lengths and outreach rules', () => {
    const short = evaluationCaseSchema.parse({
      ...oneCase('len'),
      expected: { limits: { body: 5 } },
    });
    expect(namedChecks.limits?.({ text: '', output: { body: 'hello' }, parts: [] }, short)).toMatchObject({
      passed: true,
    });
    expect(namedChecks.limits?.({ text: '', output: { body: 'toolong' }, parts: [] }, short)).toMatchObject({
      passed: false,
      note: 'body is 7 chars (max 5)',
    });
    const outreach = evaluationCaseSchema.parse({
      ...oneCase('mail'),
      input: {
        job: 'Write the first email.',
        reference: [{ name: 'The lead', text: JSON.stringify({ kind: 'buyer', editor_type: null }) }],
      },
    });
    const okBody = `${'word '.repeat(55).trim()}\nReply stop to opt out.`;
    expect(
      namedChecks.email?.(
        {
          text: '',
          output: {
            email: {
              subject: 'Quick note',
              body: okBody,
              opt_out_line: 'Reply stop to opt out.',
              follow_ups: [],
            },
          },
          parts: [],
        },
        outreach,
      ),
    ).toMatchObject({ passed: true });
    expect(
      namedChecks.email?.(
        {
          text: '',
          output: {
            email: { subject: 'Re: Quick note', body: 'too short', opt_out_line: '', follow_ups: [] },
          },
          parts: [],
        },
        outreach,
      ),
    ).toMatchObject({ passed: false });
  });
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
    expect(ends).toEqual(['waits', 'waits', 'failed']);
    const ended = await row(id);
    expect(ended.finished_at).not.toBeNull();
    expect(ended.failed_reason).not.toBeNull();
    expect((await app.find('learning_proposals', proposal.id))?.state).toBe('comparing');
    expect(await journalOf(id)).toBeNull();
  });
});
