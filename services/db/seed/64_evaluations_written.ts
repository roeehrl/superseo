/**
 * The evaluation suites of the tasks whose answers a judge reads, from `knowledge/evaluations/`. One folder is one
 * suite, one file is one case, and `_suite.json` holds the rubric and the bars. Chapter 26 section 7.
 *
 * A suite that nobody changed follows its files. One that the platform's team changed keeps its cases, its bars and
 * its rubric: a case that is missing there joins it, unless the team took it out.
 *
 * An answer for the suite of `eval.grade` is loaded once a person has said whether it passes. Until then it lies in
 * `eval.grade/to-grade`, and the rubric it belongs to opens no gate (26 section 7.2).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import { sql } from 'kysely';
import { caseFileSchema, type EvaluationCase } from '../../../packages/llm/src/evaluate.ts';
import type { Trx } from '../src/database.ts';
import type { Seed } from '../src/seed.ts';

const folder = fileURLToPath(new URL('../../../knowledge/evaluations', import.meta.url));
/** The suite of the judge itself. */
const judged = 'eval.grade';
/** The suites of this seed. The other folders hold answers that code alone grades, and have a seed of their own. */
const tasks = [
  'orchestrator.generalize',
  'chat.reply',
  'chat.summarize',
  'learner.read',
  'learner.profile',
  'researcher.search',
  'researcher.report',
  'planner.plan',
  'drafter.write',
  'drafter.brief',
  'outreach.qualify',
  'outreach.write',
  'analyst.read',
  'analyst.revise',
  judged,
] as const satisfies readonly ModelTaskKey[];
type Task = (typeof tasks)[number];

interface Bars {
  readonly rubric: string | null;
  readonly pass_bar: number;
  readonly max_drop: number;
}
interface Suite extends Bars {
  readonly task: Task;
  readonly cases: readonly EvaluationCase[];
}

const readJson = (path: string): unknown => JSON.parse(readFileSync(`${folder}/${path}`, 'utf8'));
/** The cases of a folder. A name that begins with an underscore is no case. */
const readCases = (path: string): EvaluationCase[] =>
  readdirSync(`${folder}/${path}`)
    .filter((file) => file.endsWith('.json') && !file.startsWith('_'))
    .sort()
    .flatMap((file) => caseFileSchema.parse(readJson(`${path}/${file}`)));

/** What a person said is the only right answer of the judge, so the check follows it. */
const gradedByAPerson = (cases: readonly EvaluationCase[]): EvaluationCase[] =>
  cases
    .filter(({ expected }) => typeof expected.passed === 'boolean')
    .map((one) => ({
      ...one,
      graders: [{ kind: 'code', check: 'equals', path: 'passed', value: one.expected.passed }],
    }));

function readBars(task: Task): Bars {
  const { rubric, pass_bar, max_drop } = readJson(`${task}/_suite.json`) as Partial<Bars>;
  const isShare = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;
  const hasRubric = task === judged ? rubric === null : typeof rubric === 'string' && rubric.trim() !== '';
  if (rubric === undefined || !hasRubric || !isShare(pass_bar) || !isShare(max_drop))
    throw new Error(`knowledge/evaluations/${task}/_suite.json needs a rubric, a pass_bar and a max_drop.`);
  return { rubric, pass_bar, max_drop };
}

function readSuite(task: Task): Suite {
  const cases = task === judged ? gradedByAPerson(readCases(`${task}/to-grade`)) : readCases(task);
  const keys = cases.map(({ key }) => key);
  const twice = keys.find((key, index) => keys.indexOf(key) !== index);
  if (twice !== undefined) throw new Error(`knowledge/evaluations/${task} has the case ${twice} twice.`);
  return { task, cases, ...readBars(task) };
}

const stored = (value: unknown) => sql<string>`${JSON.stringify(value)}::jsonb`;
/** As it comes back from the database, without what JSON leaves out. */
const asStored = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

/** What the team did to a suite: the row forgets who changed it when that person's account is removed. */
async function changesOf(trx: Trx, id: string) {
  const rows = await trx
    .selectFrom('audit_log')
    .select(['operation', sql<string | null>`details->>'case'`.as('case_key')])
    .where('operation', 'in', ['evaluation.case_save', 'evaluation.case_remove', 'evaluation.gate_set'])
    .where('record_id', '=', id)
    .where('outcome', '=', 'ok')
    .execute();
  return {
    isAny: rows.length > 0,
    removed: new Set(
      rows.filter(({ operation }) => operation === 'evaluation.case_remove').map(({ case_key }) => case_key),
    ),
  };
}

async function writeSuite(trx: Trx, { task, cases, rubric, pass_bar, max_drop }: Suite): Promise<void> {
  const written = { cases: stored(cases), rubric, pass_bar, max_drop };
  const row = await trx
    .selectFrom('evaluations')
    .select(['id', 'cases', 'rubric', 'pass_bar', 'max_drop', 'updated_by_identity_id'])
    .where('task', '=', task)
    .executeTakeFirst();
  if (row === undefined) {
    await trx
      .insertInto('evaluations')
      .values({ task, ...written })
      .execute();
    return;
  }
  const team = await changesOf(trx, row.id);
  if (row.updated_by_identity_id === null && !team.isAny) {
    const isSame =
      isDeepStrictEqual(row.cases, asStored(cases)) &&
      row.rubric === rubric &&
      Number(row.pass_bar) === pass_bar &&
      Number(row.max_drop) === max_drop;
    if (!isSame) await trx.updateTable('evaluations').set(written).where('id', '=', row.id).execute();
    return;
  }
  const theirs = row.cases as unknown as readonly EvaluationCase[];
  const known = new Set(theirs.map(({ key }) => key));
  const missing = cases.filter(({ key }) => !known.has(key) && !team.removed.has(key));
  // Without a rubric a case with a judge stops the whole run, so an empty one is filled.
  const isWithoutRubric = row.rubric === null && rubric !== null;
  if (missing.length === 0 && !isWithoutRubric) return;
  await trx
    .updateTable('evaluations')
    .set({ cases: stored([...theirs, ...missing]), ...(isWithoutRubric ? { rubric } : {}) })
    .where('id', '=', row.id)
    .execute();
}

const seed: Seed = async (trx) => {
  for (const task of tasks) await writeSuite(trx, readSuite(task));
};

export default seed;
