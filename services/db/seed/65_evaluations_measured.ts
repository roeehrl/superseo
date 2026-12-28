/**
 * The evaluation suites of the tasks that code or the end state can grade, from `knowledge/evaluations/`. One folder
 * is one suite, a file is one case or the list of one kind of case, and `_suite.json` holds the bars. Chapter 26
 * section 7. No judge reads these, so they open and close the gates from the first day.
 *
 * A suite that nobody changed follows its files. One that the platform's team changed keeps its cases and its bars:
 * a case that is missing there joins it, unless the team took it out.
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
/** The suites of this seed. The tasks whose answers a judge reads have a seed of their own. */
const tasks = [
  'orchestrator.turn',
  'supervisor.step',
  'auditor.check',
  'listener.score',
  'reviewer.check',
  'reviewer.second',
  'sorter.classify',
  'analyst.read_answer',
  'operator.act',
  'decide.route',
  'decide.judge',
  'guard.claims',
  'guard.leak',
  'guard.asset',
  'embed.text',
] as const satisfies readonly ModelTaskKey[];

interface Bars {
  readonly pass_bar: number;
  readonly max_drop: number;
}
interface Suite extends Bars {
  readonly task: ModelTaskKey;
  readonly cases: readonly EvaluationCase[];
}

const readJson = (path: string): unknown => JSON.parse(readFileSync(`${folder}/${path}`, 'utf8'));
const isShare = (value: unknown): value is number => typeof value === 'number' && value >= 0 && value <= 1;

function readSuite(task: ModelTaskKey): Suite {
  const { pass_bar, max_drop } = readJson(`${task}/_suite.json`) as Partial<Bars>;
  if (!isShare(pass_bar) || !isShare(max_drop))
    throw new Error(`knowledge/evaluations/${task}/_suite.json needs a pass_bar and a max_drop.`);
  // A name that begins with an underscore is no case.
  const cases = readdirSync(`${folder}/${task}`)
    .filter((file) => file.endsWith('.json') && !file.startsWith('_'))
    .sort()
    .flatMap((file) => caseFileSchema.parse(readJson(`${task}/${file}`)));
  const keys = cases.map(({ key }) => key);
  const twice = keys.find((key, index) => keys.indexOf(key) !== index);
  if (twice !== undefined) throw new Error(`knowledge/evaluations/${task} has the case ${twice} twice.`);
  return { task, cases, pass_bar, max_drop };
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

async function writeSuite(trx: Trx, { task, cases, pass_bar, max_drop }: Suite): Promise<void> {
  const written = { cases: stored(cases), pass_bar, max_drop };
  const row = await trx
    .selectFrom('evaluations')
    .select(['id', 'cases', 'pass_bar', 'max_drop', 'updated_by_identity_id'])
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
      Number(row.pass_bar) === pass_bar &&
      Number(row.max_drop) === max_drop;
    if (!isSame) await trx.updateTable('evaluations').set(written).where('id', '=', row.id).execute();
    return;
  }
  const theirs = row.cases as unknown as readonly EvaluationCase[];
  const known = new Set(theirs.map(({ key }) => key));
  const missing = cases.filter(({ key }) => !known.has(key) && !team.removed.has(key));
  if (missing.length === 0) return;
  await trx
    .updateTable('evaluations')
    .set({ cases: stored([...theirs, ...missing]) })
    .where('id', '=', row.id)
    .execute();
}

const seed: Seed = async (trx) => {
  for (const task of tasks) await writeSuite(trx, readSuite(task));
};

export default seed;
