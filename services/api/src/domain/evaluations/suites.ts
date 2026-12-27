/** The suites and their cases. Chapter 26 sections 7.1 to 7.4, chapter 16 section 11.1. */
import { type ModelTaskKey, modelTask, modelTasks } from '@superseo/api-contract/manifest/model-tasks';
import { type AdminInput, type OutputOf, refuse, type Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/evaluation';
import { calibratedPairs, type EvaluationCase, evaluationCaseSchema } from '@superseo/llm';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { activeRoutes, type RouteRow } from '../models/rows.ts';
import { describeRuns, readRuns, readSpentToday, runRows } from './comparisons.ts';

type Answers = typeof contracts.operations;
type SuiteEntry = OutputOf<Answers['evaluation.list']>['suites'][number];
type Suite = OutputOf<Answers['evaluation.get']>;
type CaseLabel = SuiteEntry['cases'][number];
type SuiteCase = Suite['cases'][number];
type CaseInput = z.output<Answers['evaluation.case_save']['input']>['case'];

const shownRuns = 20;
/** Where the row of 26 section 7.3 says "As stated", the bar is the one of `evaluations`. */
const usualBar = 0.85;
const usualDrop = 0.03;

const casesSchema = z.array(evaluationCaseSchema);
export const isMustPass = (one: Pick<EvaluationCase, 'tags'>) => one.tags.includes('must_pass');

/** The column of the cases. What a case asks and expects is any JSON, which its type does not say. */
export const stored = (cases: readonly EvaluationCase[]) => sql<string>`${JSON.stringify(cases)}::jsonb`;

function suiteRows(ctx: ReadContext) {
  return ctx.trx
    .selectFrom('evaluations as v')
    .leftJoin('platform_staff as changer', 'changer.identity_id', 'v.updated_by_identity_id')
    .selectAll('v')
    .select('changer.email as changer');
}
type StoredSuite = Awaited<ReturnType<ReturnType<typeof suiteRows>['execute']>>[number];
export interface SuiteRow extends Omit<StoredSuite, 'cases' | 'pass_bar' | 'max_drop'> {
  cases: EvaluationCase[];
  pass_bar: number;
  max_drop: number;
}
const readSuiteRow = (row: StoredSuite): SuiteRow => ({
  ...row,
  cases: casesSchema.parse(row.cases),
  pass_bar: Number(row.pass_bar),
  max_drop: Number(row.max_drop),
});

export async function findSuite(ctx: ReadContext, task: ModelTaskKey): Promise<SuiteRow | null> {
  const row = await suiteRows(ctx).where('v.task', '=', task).executeTakeFirst();
  return row === undefined ? null : readSuiteRow(row);
}

export const barsOf = (task: ModelTaskKey, suite: SuiteRow | null) => ({
  pass_bar: suite?.pass_bar ?? modelTask(task).evaluation.bar ?? usualBar,
  max_drop: suite?.max_drop ?? usualDrop,
});

/** The suite of a task, held until the transaction ends. One that is not there yet begins with no case. */
export async function lockSuite(ctx: WriteContext, task: ModelTaskKey): Promise<SuiteRow> {
  const { pass_bar, max_drop } = barsOf(task, null);
  await ctx.trx
    .insertInto('evaluations')
    .values({
      id: ctx.ids.next(),
      task,
      pass_bar: `${pass_bar}`,
      max_drop: `${max_drop}`,
      created_at: ctx.now,
    })
    .onConflict((conflict) => conflict.column('task').doNothing())
    .execute();
  await ctx.trx.selectFrom('evaluations').select('id').where('task', '=', task).forUpdate().execute();
  const suite = await findSuite(ctx, task);
  if (suite === null) throw new Error(`The suite of ${task} was not kept`);
  return suite;
}

/** The cases an organization keeps for its own agent types are its own, and gate nothing here (16 section 11.1). */
export function refuseOwnSuite(task: ModelTaskKey): void {
  if (task === 'custom.run') {
    throw refuse.invalid(
      'task',
      'Each organization keeps the cases of its own agent types, on its test bench.',
    );
  }
}

const labelOf = (one: EvaluationCase): CaseLabel => ({
  key: one.key,
  is_must_pass: isMustPass(one),
  tags: one.tags,
  product_type: one.product_type,
  came_from: one.came_from,
  graded_by: [...new Set(one.graders.map(({ kind }) => kind))],
});

/** A case as an answer has it. A text from outside goes beside the data and never into it. */
export function showCase(ctx: ReadContext, one: EvaluationCase, savedAt: Date): SuiteCase {
  const { outside, ...input } = one.input;
  for (const [place, { source, text }] of (outside ?? []).entries()) {
    ctx.outside({ from: `case ${one.key}, text ${place}`, source, read_at: savedAt, text });
  }
  return {
    ...labelOf(one),
    input: {
      ...input,
      ...(outside === undefined
        ? {}
        : { outside: outside.map(({ source, text }) => ({ source, characters: text.length })) }),
    } as SuiteCase['input'],
    expected: one.expected,
    graders: one.graders as SuiteCase['graders'],
  };
}

/** The last whole run in which the pair that serves a task was on either side, with the score it had there. */
async function readLiveScores(ctx: ReadContext, routes: readonly RouteRow[]) {
  const live = routes.flatMap(({ task, pairs: [pair] }) => (pair === undefined ? [] : [{ task, ...pair }]));
  const { rows } = await sql<{ task: string; id: string; score: string | null; finished_at: Date }>`
    select distinct on (l.task) l.task, e.id, side.score, e.finished_at
    from jsonb_to_recordset(${JSON.stringify(live)}::jsonb)
      as l (task text, provider text, model text, settings jsonb)
    join eval_runs e on e.task = l.task and e.finished_at is not null and e.failed_reason is null
      and e.candidate -> 'whole_suite' is distinct from 'false'::jsonb
    cross join lateral (values (e.candidate, e.score), (e.baseline, e.baseline_score)) as side (version, score)
    where side.version ->> 'provider' = l.provider and side.version ->> 'model' = l.model
      and side.version -> 'settings' = l.settings and side.score is not null
      and side.version ->> 'instruction_version_id' is null and side.version ->> 'playbook_version_id' is null
    order by l.task, e.finished_at desc`.execute(ctx.trx);
  return new Map(rows.map((row) => [row.task, row]));
}

async function readCalls(ctx: ReadContext): Promise<ReadonlyMap<string, number>> {
  const { rows } = await sql<{ task: string; calls: number }>`
    select task, count(*)::int as calls from model_calls
    where created_at >= ${new Date(ctx.now.getTime() - 86_400_000)} and org_id is not null and not is_shadow
    group by task`.execute(ctx.trx);
  return new Map(rows.map(({ task, calls }) => [task, calls]));
}

/** One entry for each model task, the most used first. A task without a suite is there, with no case. */
export async function readSuites(ctx: ReadContext): Promise<Wire<SuiteEntry>[]> {
  const suites = (await suiteRows(ctx).execute()).map(readSuiteRow);
  const routes = await activeRoutes(ctx);
  const scores = await readLiveScores(ctx, routes);
  const spent = await readSpentToday(ctx);
  const calls = await readCalls(ctx);
  const last = await describeRuns(
    ctx,
    readRuns(
      await runRows(ctx)
        .distinctOn('e.task')
        .orderBy('e.task')
        .orderBy('e.created_at', 'desc')
        .orderBy('e.id', 'desc')
        .execute(),
    ),
  );
  return modelTasks
    .map(({ key, evaluation }): Wire<SuiteEntry> => {
      const suite = suites.find((one) => one.task === key) ?? null;
      const route = routes.find((one) => one.task === key);
      const score = scores.get(key);
      return {
        task: key,
        id: suite?.id ?? null,
        measures: evaluation.measures,
        must_pass: evaluation.must_pass,
        starts_with: evaluation.cases,
        bars: barsOf(key, suite),
        cases: (suite?.cases ?? []).map(labelOf),
        live: {
          route_version: route?.version ?? null,
          is_starting_guess: route?.is_starting_guess ?? false,
          score: score === undefined ? null : Number(score.score),
          eval_run_id: score?.id ?? null,
          finished_at: score?.finished_at ?? null,
        },
        last_run: last.find((run) => run.task === key) ?? null,
        spent_today_micros: spent.get(key) ?? 0,
        calls_last_24_hours: calls.get(key) ?? 0,
      };
    })
    .sort((a, b) => b.calls_last_24_hours - a.calls_last_24_hours);
}

/** The rubrics that the cases of a suite are judged by, each with how many. */
export function rubricsOf(suite: Pick<SuiteRow, 'cases' | 'rubric'> | null): Map<string, number> {
  const rubrics = new Map<string, number>();
  for (const one of suite?.cases ?? []) {
    const own = new Set(
      one.graders.flatMap((grader) =>
        grader.kind === 'judge' ? [grader.rubric ?? suite?.rubric ?? ''] : [],
      ),
    );
    for (const rubric of own) rubrics.set(rubric, (rubrics.get(rubric) ?? 0) + 1);
  }
  return rubrics;
}

/** One suite whole. */
export async function readSuite(ctx: ReadContext, task: ModelTaskKey): Promise<Wire<Suite>> {
  const suite = await findSuite(ctx, task);
  const entry = (await readSuites(ctx)).find((one) => one.task === task);
  if (entry === undefined) throw new Error(`${task} is no model task`);
  const calibrated = await calibratedPairs(ctx.trx);
  const runs = readRuns(
    await runRows(ctx)
      .where('e.task', '=', task)
      .orderBy('e.created_at', 'desc')
      .orderBy('e.id', 'desc')
      .limit(shownRuns)
      .execute(),
  );
  return {
    ...entry,
    cases: (suite?.cases ?? []).map((one) => showCase(ctx, one, suite?.updated_at ?? ctx.now)),
    rubric: suite?.rubric ?? null,
    rubrics: [...rubricsOf(suite)].map(([rubric, cases]) => ({
      rubric,
      cases,
      is_calibrated: calibrated.has(rubric),
    })),
    changed_by: suite?.changer ?? null,
    changed_at: suite?.changer == null ? null : suite.updated_at,
    runs: await describeRuns(ctx, runs),
  };
}

/** An answer that a person graded, which the judge is tested on (26 section 7.2). */
const gradedAnswerSchema = z.looseObject({
  rubric: z.string().min(1),
  request: z.string(),
  answer: z.string(),
});

/** The case as it is kept, from what a person or an agent wrote. It refuses one that could grade nothing. */
export async function writeCase(
  ctx: ReadContext,
  {
    task,
    case: given,
    rubric,
  }: Pick<AdminInput<'evaluation.case_save'>, 'task' | 'rubric'> & { case: CaseInput },
  suite: SuiteRow,
): Promise<EvaluationCase> {
  const before = suite.cases.find((one) => one.key === given.key);
  const { run_id, came_from, input, ...rest } = given;
  if ((came_from === 'own_run') !== (run_id !== undefined)) {
    throw refuse.invalid(
      'run_id',
      came_from === 'own_run'
        ? 'Name the run it was taken from.'
        : 'Only a case that was taken from a run of the platform owner names one.',
    );
  }
  if (run_id !== undefined) {
    const { rows } = await sql<{ is_own: boolean }>`
      select app.is_platform_owners_run(${run_id}) as is_own`.execute(ctx.trx);
    if (rows[0]?.is_own !== true) {
      throw refuse.invalid(
        'run_id',
        "A case never comes from a customer's run. Only a run of the platform owner's own organization may become one.",
      );
    }
  }
  const outside = input.outside?.map(({ source, text }, place) => {
    const kept = before?.input.outside?.[place];
    const words = text ?? (kept?.source === source ? kept.text : undefined);
    if (words === undefined) {
      throw refuse.invalid(
        'case',
        `Give the text of the outside block ${place}: the saved case has none there.`,
      );
    }
    return { source, text: words };
  });
  const graders = given.graders;
  if (graders.every(({ kind }) => kind === 'person')) {
    throw refuse.invalid(
      'case',
      'The gate does not wait for a person, so a case has a grader besides: code, the end state or the judge.',
    );
  }
  const judged = graders.some((grader) => grader.kind === 'judge' && grader.rubric === undefined);
  if (judged && (rubric ?? suite.rubric) === null) {
    throw refuse.invalid('rubric', 'The judge reads by a rubric. Give the suite one, or the grader its own.');
  }
  if (task === 'eval.grade') checkGraded(given);
  return evaluationCaseSchema.parse({
    ...rest,
    input: { ...input, ...(outside === undefined ? {} : { outside }) },
    came_from: run_id === undefined ? came_from : `${came_from}:${run_id}`,
  });
}

/** Whether the judge agrees is read from the check of `passed`, so a case without it would test nothing. */
function checkGraded({ input, expected, graders }: CaseInput): void {
  const hasWhatIsGraded = gradedAnswerSchema.safeParse(input).success;
  if (!hasWhatIsGraded || typeof expected.passed !== 'boolean') {
    throw refuse.invalid(
      'case',
      'A case of eval.grade is one answer that a person graded: input has rubric, request and answer, and expected.passed is what the person said.',
    );
  }
  const holds = graders.some(
    (grader) =>
      grader.kind === 'code' &&
      grader.check === 'equals' &&
      grader.path === 'passed' &&
      grader.value === expected.passed,
  );
  if (!holds) {
    throw refuse.invalid(
      'case',
      'Its grader is the check equals on the path passed, with the word of the person as the value.',
    );
  }
}
