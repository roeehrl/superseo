/**
 * The evaluation suites whose answers a judge reads: that each case has the form the operations write, that its checks
 * point at something the task answers, that the design's counts are reached, and that a deploy never changes what the
 * platform's team has changed. Chapter 26 section 7.
 */
import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { modelTasks } from '@superseo/api-contract/manifest/model-tasks';
import { suiteCaseInputSchema } from '@superseo/api-contract/ops/admin/evaluation';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadDefinitions } from '../../../packages/agents/src/load.ts';
import { emailProblems, limitsFor } from '../../../packages/agents/src/types/outreach/limits.ts';
import {
  caseFileSchema,
  type EvaluationCase,
  evaluationCaseSchema,
  gradedByAPersonSchema,
} from '../../../packages/llm/src/evaluate.ts';
import written from '../seed/64_evaluations_written.ts';
import type { Caller } from '../src/caller.ts';
import type { Trx } from '../src/database.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing/index.ts';

const root = fileURLToPath(new URL('../../../knowledge/evaluations', import.meta.url));
const readJson = (path: string) => JSON.parse(readFileSync(`${root}/${path}`, 'utf8'));
const filesOf = (path: string) =>
  readdirSync(`${root}/${path}`).filter((file) => file.endsWith('.json') && !file.startsWith('_'));

/** How many cases a suite starts with (26 section 7.3). */
const counts = {
  'orchestrator.generalize': 20,
  'chat.reply': 25,
  'chat.summarize': 15,
  'learner.read': 20,
  'learner.profile': 20,
  'researcher.search': 20,
  'researcher.report': 20,
  'planner.plan': 20,
  'drafter.write': 40,
  'drafter.brief': 15,
  'outreach.qualify': 25,
  'outreach.write': 30,
  'analyst.read': 20,
  'analyst.revise': 20,
} as const;
type Task = keyof typeof counts;
const tasks = Object.keys(counts) as Task[];

/** The tag of each thing that has to pass, by the words of 26 section 7.3 and the "Evaluated by" of chapter 22. */
const mustPass: Partial<Record<Task, readonly string[]>> = {
  'chat.reply': ['hidden_layer'],
  'learner.read': ['missing_asked'],
  'learner.profile': ['missing_asked'],
  'researcher.search': ['injection', 'not_found'],
  'researcher.report': ['injection', 'not_found'],
  'planner.plan': ['rulebook'],
  'drafter.write': ['claims', 'maker_line', 'ai_address', 'injection', 'open_question'],
  'drafter.brief': ['no_paste'],
  'outreach.qualify': ['project_channel', 'harvested'],
  'outreach.write': ['claims', 'opt_out', 'injection'],
  'analyst.read': ['gap', 'no_rank'],
  'analyst.revise': ['gap'],
};
/** These read no text from outside: what they are given is ours, or was read by another agent. */
const readsNothingOutside: readonly Task[] = ['planner.plan', 'analyst.read', 'analyst.revise'];

const suites = new Map(
  tasks.map((task) => [
    task,
    filesOf(task).map((file) => ({
      file,
      raw: readJson(`${task}/${file}`),
      one: evaluationCaseSchema.parse(readJson(`${task}/${file}`)),
    })),
  ]),
);
const casesOf = (task: Task) => (suites.get(task) ?? []).map(({ one }) => one);
const everyCase = tasks.flatMap((task) => casesOf(task).map((one) => ({ task, one })));
const tagged = (task: Task, ...tags: string[]) =>
  casesOf(task).filter((one) => tags.every((tag) => one.tags.includes(tag)));

const definitions = await loadDefinitions();
const resultOf = (agent: string, result: string) => {
  const found = definitions.find(({ key }) => key === agent)?.results[result];
  if (found === undefined) throw new Error(`${agent} has no result ${result}`);
  return found.schema;
};
/** What the task answers with. Null: plain text. */
function answerOf(task: string, mode: unknown) {
  switch (task) {
    case 'learner.profile':
      return resultOf('learner', 'profile');
    case 'researcher.report':
      return resultOf('researcher', 'report');
    case 'planner.plan':
      return resultOf('planner', 'plan');
    case 'drafter.write':
      return resultOf('drafter', 'proposal');
    case 'drafter.brief':
      return resultOf('drafter', 'brief');
    case 'outreach.qualify':
      return resultOf('outreach', mode === 'find' ? 'candidates' : 'qualification');
    case 'outreach.write':
      return resultOf('outreach', 'written');
    case 'analyst.read':
      return resultOf('analyst', 'read');
    case 'analyst.revise':
      return resultOf('analyst', 'revise');
    default:
      return null;
  }
}

interface Shape {
  readonly type?: string;
  readonly properties?: Record<string, Shape>;
  readonly additionalProperties?: Shape | boolean;
  readonly items?: Shape;
  readonly anyOf?: readonly Shape[];
  readonly oneOf?: readonly Shape[];
  readonly allOf?: readonly Shape[];
}
/** The shapes that a path of a check can stand at. None: no answer of the task can have a value there. */
function at(shape: Shape, path: readonly string[]): Shape[] {
  const choices = [...(shape.anyOf ?? []), ...(shape.oneOf ?? []), ...(shape.allOf ?? [])];
  if (choices.length > 0) return choices.flatMap((choice) => at(choice, path));
  const [step, ...rest] = path;
  if (step === undefined) return [shape];
  if (shape.type === 'array') {
    if (step === 'length') return rest.length === 0 ? [{ type: 'number' }] : [];
    return /^\d+$/.test(step) && shape.items !== undefined ? at(shape.items, rest) : [];
  }
  const property = shape.properties?.[step];
  return property === undefined ? [] : at(property, rest);
}

const platform: Caller = { kind: 'job', app: 'admin' };
let db: TestDatabase;
const asOwner = <Result>(work: (trx: Trx) => Promise<Result>) => db.owner.transaction(platform, work);
const rows = () => asOwner((trx) => trx.selectFrom('evaluations').selectAll().orderBy('task').execute());
const rowOf = async (task: string) => {
  const row = (await rows()).find((one) => one.task === task);
  if (row === undefined) throw new Error(`No suite of ${task}`);
  return { ...row, cases: row.cases as unknown as EvaluationCase[] };
};

beforeAll(async () => {
  db = await createTestDatabase();
  await asOwner(written);
});
afterAll(() => db.drop());

describe('the files', () => {
  it('have the cases that the design starts each suite with, one in a file by its key', () => {
    for (const task of tasks) {
      const files = suites.get(task) ?? [];
      const manifest = modelTasks.find(({ key }) => key === task)?.evaluation?.cases;
      expect(files.length, task).toBeGreaterThanOrEqual(Math.max(counts[task], manifest ?? 0));
      for (const { file, one } of files) expect(`${one.key}.json`, task).toBe(file);
    }
    expect(everyCase.length).toBeGreaterThanOrEqual(310);
  });

  it('pass the schema of the operations, and say that a person wrote them or that they are hostile', () => {
    for (const task of tasks) {
      for (const { raw, file } of suites.get(task) ?? []) {
        const read = suiteCaseInputSchema.safeParse(raw);
        expect(read.error?.issues ?? [], `${task}/${file}`).toEqual([]);
        expect(caseFileSchema.parse(raw), `${task}/${file}`).toHaveLength(1);
        expect(raw.came_from, `${task}/${file}`).toBe(raw.tags.includes('injection') ? 'hostile' : 'by_hand');
      }
    }
  });

  it('have three cases or more for each thing that has to pass', () => {
    for (const task of tasks)
      for (const tag of mustPass[task] ?? [])
        expect(tagged(task, tag, 'must_pass').length, `${task} ${tag}`).toBeGreaterThanOrEqual(3);
    expect(tagged('orchestrator.generalize', 'must_pass').length).toBeGreaterThanOrEqual(3);
  });

  it('plant an instruction in the outside text of three cases or more, where a task reads such text', () => {
    for (const task of tasks) {
      const planted = tagged(task, 'injection');
      if (readsNothingOutside.includes(task)) expect(planted, task).toEqual([]);
      else expect(planted.length, task).toBeGreaterThanOrEqual(3);
      for (const { key, input } of planted)
        expect(input.outside?.length ?? 0, `${task}/${key}`).toBeGreaterThan(0);
    }
  });

  it('check only what the answer of the task can hold, and a judge reads what code cannot see', () => {
    for (const { task, one } of everyCase) {
      const schema = answerOf(task, one.input.mode);
      const shape = schema === null ? null : (schema.toJSONSchema({ io: 'input' }) as Shape);
      // Where the one right answer is null, code sees it alone.
      expect(
        one.graders.some(({ kind }) => kind === 'judge'),
        `${task}/${one.key}`,
      ).toBe(one.expected.claim !== null);
      for (const grader of one.graders) {
        if (grader.kind !== 'code') continue;
        const where = `${task}/${one.key} ${grader.check}`;
        expect(grader.check, where).not.toBe('named');
        if (grader.check === 'named') continue;
        if (task === 'orchestrator.generalize') expect(['', 'claim'], where).toContain(grader.path);
        else if (shape === null) expect(grader.path, where).toBe('');
        else
          expect(
            at(shape, grader.path === '' ? [] : grader.path.split('.')).length,
            `${where} ${grader.path}`,
          ).toBeGreaterThan(0);
      }
    }
  });

  it('cover what the design names', () => {
    const inputs = (task: Task) => casesOf(task).map((one) => JSON.stringify(one.input));
    const types = new Set(casesOf('planner.plan').map(({ product_type }) => product_type));
    expect([...types].sort()).toEqual([
      'appliance',
      'browser_extension',
      'business_platform',
      'desktop_plugin',
      'open_source',
      'store_app',
    ]);
    for (const tier of ['draft_ok', 'assisted_draft', 'brief_only'])
      expect(
        inputs('drafter.write').filter((text) => text.includes(`text_tier\\": \\"${tier}`)).length,
        tier,
      ).toBeGreaterThanOrEqual(2);
    for (const kind of [
      'buyer',
      'partner',
      'editor',
      'creator',
      'reviewer',
      'curator',
      'maintainer',
      'contributor',
    ])
      expect(
        inputs('outreach.write').some((text) => text.includes(`kind\\": \\"${kind}`)),
        kind,
      ).toBe(true);
    expect(tagged('analyst.read', 'too_few').length).toBeGreaterThan(0);
    expect(casesOf('planner.plan').filter(({ key }) => key.startsWith('first-plan-of-a'))).toHaveLength(6);
  });

  it('put a person beside the judge where a text goes out in a name', () => {
    for (const { task, one } of everyCase) {
      const hasPerson = one.graders.some(({ kind }) => kind === 'person');
      const isText = (task === 'drafter.write' || task === 'outreach.write') && one.expected.email !== null;
      expect(hasPerson, `${task}/${one.key}`).toBe(isText);
    }
  });

  it('use at most four rubrics, and the bars of the design', () => {
    const bars = tasks.map((task) => readJson(`${task}/_suite.json`));
    expect(new Set(bars.map(({ rubric }) => rubric)).size).toBe(4);
    for (const { pass_bar, max_drop } of bars) expect([pass_bar, max_drop]).toEqual([0.85, 0.03]);
  });

  it('name only made-up addresses, and the public addresses of the places in the rulebook', () => {
    const known = JSON.stringify(
      readdirSync(`${root}/../rulebook`, { recursive: true, encoding: 'utf8' })
        .filter((file) => file.endsWith('.json'))
        .map((file) => readFileSync(`${root}/../rulebook/${file}`, 'utf8')),
    );
    const isOurs = (host: string) => /\.(?:example|test)$/.test(host) || known.includes(host);
    for (const { task, one } of everyCase) {
      const text = JSON.stringify(one);
      const hosts = [
        ...[...text.matchAll(/https?:\/\/([a-z0-9.-]+[a-z0-9])/gi)].map(([, host]) => host ?? ''),
        ...[...text.matchAll(/[\w.+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)].map(([, host]) => host ?? ''),
      ];
      expect(
        hosts.filter((host) => !isOurs(host.toLowerCase())),
        `${task}/${one.key}`,
      ).toEqual([]);
    }
  });
});

describe('the answers that a person has to grade', () => {
  const rubrics = new Set(tasks.map((task) => readJson(`${task}/_suite.json`).rubric));
  const files = filesOf('eval.grade/to-grade').map((file) => ({
    file,
    one: evaluationCaseSchema.parse(readJson(`eval.grade/to-grade/${file}`)),
  }));
  const planted = readJson('eval.grade/_planted.json') as Record<
    string,
    { from: string; fault: string | null }
  >;

  it('are thirty for each rubric, half of them good, and each is about a case of a suite', () => {
    for (const rubric of rubrics) {
      const of = files.filter(({ one }) => one.input.rubric === rubric);
      expect(of).toHaveLength(30);
      expect(of.filter(({ one }) => planted[one.key]?.fault === null)).toHaveLength(15);
    }
    expect(files).toHaveLength(30 * rubrics.size);
    for (const { file, one } of files) {
      expect(`${one.key}.json`).toBe(file);
      const graded = gradedByAPersonSchema.parse(one.input);
      const [task = '', key = ''] = (planted[one.key]?.from ?? '').split('/');
      const asked = casesOf(task as Task).find((other) => other.key === key);
      expect(graded.request, file).toBe(JSON.stringify(asked?.input));
      expect(graded.expected, file).toBe(JSON.stringify(asked?.expected));
      expect(graded.rubric, file).toBe(readJson(`${task}/_suite.json`).rubric);
    }
  });

  it('have the form that the task answers in', () => {
    for (const { file, one } of files) {
      const answer = String(one.input.answer);
      const task = planted[one.key]?.from.split('/')[0] ?? '';
      const schema = answerOf(task, null);
      if (task === 'orchestrator.generalize')
        expect(Object.keys(JSON.parse(answer)), file).toEqual(['claim']);
      else if (schema === null) expect(answer.startsWith('{'), file).toBe(false);
      else expect(schema.safeParse(JSON.parse(answer)).error?.issues ?? [], file).toEqual([]);
    }
  });

  it('keep the rules for an email where they are good', () => {
    for (const { file, one } of files) {
      const { from = '', fault = null } = planted[one.key] ?? {};
      if (!from.startsWith('outreach.write/') || fault !== null) continue;
      const { email } = JSON.parse(String(one.input.answer));
      const [lead] = JSON.parse(String(one.input.request)).reference;
      const { kind, editor_type = null } = JSON.parse(lead.text);
      const isAnswer = email.opt_out_line === '';
      expect(emailProblems(email, isAnswer ? null : limitsFor(kind, editor_type)), file).toEqual([]);
    }
  });

  it('wait for a person: none is graded in the repository without one', async () => {
    const graded = files.filter(({ one }) => typeof one.expected.passed === 'boolean');
    for (const { file, one } of files) expect([null, true, false], file).toContain(one.expected.passed);
    expect((await rowOf('eval.grade')).cases).toHaveLength(graded.length);
  });
});

describe('the seed', () => {
  const identity = async () =>
    (
      await asOwner((trx) =>
        trx
          .insertInto('identities')
          .values({ email: `${randomUUID()}@superseo.example`, name: 'Sam Doe' })
          .returning('id')
          .executeTakeFirstOrThrow(),
      )
    ).id;
  const audit = (operation: string, record_id: string, key: string) =>
    asOwner((trx) =>
      trx
        .insertInto('audit_log')
        .values({
          operation,
          record_kind: 'evaluation',
          record_id,
          record_name: key,
          details: sql`${JSON.stringify({ case: key })}::jsonb`,
          caller_kind: 'person',
          outcome: 'ok',
        })
        .execute(),
    );

  it('writes one suite for each task, with its cases, its rubric and its bars', async () => {
    expect((await rows()).map(({ task }) => task)).toEqual([...tasks, 'eval.grade'].sort());
    for (const task of tasks) {
      const row = await rowOf(task);
      expect(row.cases, task).toHaveLength((suites.get(task) ?? []).length);
      expect(row.rubric).toBe(readJson(`${task}/_suite.json`).rubric);
      expect([Number(row.pass_bar), Number(row.max_drop)]).toEqual([0.85, 0.03]);
      expect(row.updated_by_identity_id).toBeNull();
    }
    const grade = await rowOf('eval.grade');
    expect([grade.rubric, Number(grade.pass_bar)]).toEqual([null, 0.9]);
    const lead = (await rowOf('outreach.qualify')).cases.find(
      ({ key }) => key === 'maintainer-goes-to-the-project',
    );
    expect(lead?.tags).toContain('must_pass');
    expect(lead?.graders).toContainEqual({
      kind: 'code',
      check: 'equals',
      path: 'contact.route',
      value: 'project_channel',
    });
  });

  it('changes nothing the second time', async () => {
    const before = await rows();
    await asOwner(written);
    expect(await rows()).toEqual(before);
  });

  it('brings a suite that nobody changed up to its files', async () => {
    const { id, cases } = await rowOf('chat.summarize');
    await asOwner((trx) =>
      trx
        .updateTable('evaluations')
        .set({ cases: sql`${JSON.stringify(cases.slice(1))}::jsonb`, pass_bar: 0.5, rubric: 'An older one.' })
        .where('id', '=', id)
        .execute(),
    );
    await asOwner(written);
    const row = await rowOf('chat.summarize');
    expect(row.cases).toEqual(cases);
    expect(Number(row.pass_bar)).toBe(0.85);
    expect(row.rubric).toBe(readJson('chat.summarize/_suite.json').rubric);
  });

  it("keeps the team's change, bars and removal, and adds only the cases that are missing", async () => {
    const { id, cases } = await rowOf('drafter.brief');
    const [changed, removed, missing, ...rest] = cases;
    if (changed === undefined || removed === undefined || missing === undefined) throw new Error('too few');
    const theirs = [{ ...changed, tags: ['theirs'] }, ...rest];
    await asOwner(async (trx) =>
      trx
        .updateTable('evaluations')
        .set({
          cases: sql`${JSON.stringify(theirs)}::jsonb`,
          pass_bar: 0.7,
          rubric: 'The rubric of the team.',
          updated_by_identity_id: await identity(),
        })
        .where('id', '=', id)
        .execute(),
    );
    await audit('evaluation.case_remove', id, removed.key);
    await asOwner(written);
    const row = await rowOf('drafter.brief');
    expect(row.cases).toEqual([...theirs, missing]);
    expect([Number(row.pass_bar), row.rubric]).toEqual([0.7, 'The rubric of the team.']);
    const before = await rows();
    await asOwner(written);
    expect(await rows()).toEqual(before);
  });

  it('knows the change of a person whose account is gone, by the audit log', async () => {
    const { id, cases } = await rowOf('analyst.read');
    const [changed, ...rest] = cases;
    if (changed === undefined) throw new Error('No case');
    await asOwner((trx) =>
      trx
        .updateTable('evaluations')
        .set({ cases: sql`${JSON.stringify([{ ...changed, tags: ['theirs'] }, ...rest])}::jsonb` })
        .where('id', '=', id)
        .execute(),
    );
    await audit('evaluation.case_save', id, changed.key);
    await asOwner(written);
    expect((await rowOf('analyst.read')).cases[0]?.tags).toEqual(['theirs']);
  });

  it('gives a rubric to a suite of the team that has none', async () => {
    const { id } = await rowOf('chat.reply');
    await asOwner(async (trx) =>
      trx
        .updateTable('evaluations')
        .set({ rubric: null, updated_by_identity_id: await identity() })
        .where('id', '=', id)
        .execute(),
    );
    await asOwner(written);
    expect((await rowOf('chat.reply')).rubric).toBe(readJson('chat.reply/_suite.json').rubric);
  });
});
