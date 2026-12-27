/**
 * The runs of the evaluation suites, read: what was compared, how it ended, and whether a version may go live on
 * it. Chapter 26 sections 7.1 to 7.4, chapter 16 section 11.2. The groups `evaluation`, `playbook`, `instruction`
 * and `review` of the admin registry stand on this.
 */
import { agentTypes } from '@superseo/api-contract/manifest/agents';
import { isModelTask, type ModelTaskKey, modelTask } from '@superseo/api-contract/manifest/model-tasks';
import type { OutputOf, Wire } from '@superseo/api-contract/ops';
import type {
  comparisonGateSchema,
  comparisonRefSchema,
  comparisonSideSchema,
} from '@superseo/api-contract/ops/admin/evaluation';
import type { CaseResult } from '@superseo/llm';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';

export type ComparisonRef = Wire<z.output<typeof comparisonRefSchema>>;
export type ComparisonGate = Wire<z.output<typeof comparisonGateSchema>>;
type Side = z.output<typeof comparisonSideSchema>;

/** A won comparison, and a passing run, opens the gate for so long (16 section 11.2, 26 section 7.4). */
export const passHoldsMs = 7 * 86_400_000;

/** One side as `startEvaluation` of packages/llm keeps it, with the version of a playbook beside it. */
const storedSideSchema = z.object({
  provider: z.string().default(''),
  model: z.string().default(''),
  settings: z
    .object({
      effort: z.enum(['low', 'medium', 'high']).optional(),
      max_output_tokens: z.number().optional(),
    })
    .default({}),
  route_version: z.number().nullable().default(null),
  instruction_version_id: z.string().nullable().default(null),
  playbook_version_id: z.string().nullable().default(null),
  whole_suite: z.boolean().default(true),
  brought_case: z.string().nullable().default(null),
});
export type StoredSide = z.output<typeof storedSideSchema>;

/** Runs with who started them. Every reader names the task, the suite or the ids. */
export function runRows(ctx: ReadContext) {
  return ctx.trx
    .selectFrom('eval_runs as e')
    .leftJoin('platform_staff as starter', 'starter.identity_id', 'e.started_by_identity_id')
    .selectAll('e')
    .select('starter.email as starter');
}
type StoredRun = Awaited<ReturnType<ReturnType<typeof runRows>['execute']>>[number];

/**
 * What a case left. `answer` is the text of one graded answer of a side, which the runner keeps for the case to be
 * read as both versions answered it. Runs from before it was kept have none, and a case that is graded by its end
 * state has none.
 */
type KeptSide = CaseResult['candidate'] & { answer?: string | null };
export type KeptResult = Omit<CaseResult, 'candidate' | 'baseline'> & {
  candidate: KeptSide;
  baseline: KeptSide | null;
};

export interface RunRow extends Omit<StoredRun, 'task' | 'candidate' | 'baseline' | 'case_results'> {
  task: ModelTaskKey;
  candidate: StoredSide;
  baseline: StoredSide | null;
  case_results: KeptResult[];
}

/** A run of a task that left the code is left out. */
export function readRuns(rows: readonly StoredRun[]): RunRow[] {
  return rows.flatMap((row) =>
    isModelTask(row.task)
      ? [
          {
            ...row,
            task: row.task,
            candidate: storedSideSchema.parse(row.candidate),
            baseline: row.baseline === null ? null : storedSideSchema.parse(row.baseline),
            case_results: row.case_results as unknown as KeptResult[],
          },
        ]
      : [],
  );
}

export const stateOf = (run: Pick<RunRow, 'finished_at' | 'failed_reason'>): ComparisonRef['state'] =>
  run.finished_at === null ? 'running' : run.failed_reason === null ? 'done' : 'failed';

export const share = (value: string | number | null): number | null =>
  value === null ? null : Number(value);

/** The cases that have to pass, by their suite as it is now. */
export type MustPass = ReadonlyMap<string, readonly string[]>;
export async function readMustPass(ctx: ReadContext, runs: readonly RunRow[]): Promise<MustPass> {
  const tasks = [...new Set(runs.map(({ task }) => task))];
  if (tasks.length === 0) return new Map();
  const { rows } = await sql<{ task: string; keys: string[] }>`
    select v.task, array_agg(c ->> 'key') as keys
    from evaluations v cross join lateral jsonb_array_elements(v.cases) c
    where v.task = any (${tasks}::text[]) and c -> 'tags' @> '["must_pass"]'
    group by v.task`.execute(ctx.trx);
  return new Map(rows.map(({ task, keys }) => [task, keys]));
}

/** Rows as the answers of every operation show them. */
export async function describeRuns(ctx: ReadContext, rows: readonly RunRow[]): Promise<ComparisonRef[]> {
  const ids = [
    ...new Set(
      rows
        .flatMap(({ candidate, baseline }) => [candidate, baseline])
        .flatMap((side) => side?.playbook_version_id ?? []),
    ),
  ];
  const playbooks =
    ids.length === 0
      ? []
      : await ctx.trx
          .selectFrom('playbook_versions')
          .select(['id', 'product_type', 'version'])
          .where('id', 'in', ids)
          .execute();
  const sideOf = (side: StoredSide): Side => {
    const playbook = playbooks.find(({ id }) => id === side.playbook_version_id);
    return {
      provider: side.provider,
      model: side.model,
      settings: {
        effort: side.settings.effort ?? null,
        max_output_tokens: side.settings.max_output_tokens ?? null,
      },
      route_version: side.route_version,
      instruction_version_id: side.instruction_version_id,
      playbook:
        playbook === undefined
          ? null
          : {
              product_type: playbook.product_type as NonNullable<Side['playbook']>['product_type'],
              version: playbook.version,
            },
    };
  };
  return rows.map((run) => ({
    id: run.id,
    task: run.task,
    state: stateOf(run),
    candidate: sideOf(run.candidate),
    baseline: run.baseline === null ? null : sideOf(run.baseline),
    is_whole_suite: run.candidate.whole_suite,
    brought_case: run.candidate.brought_case,
    cases: run.case_results.length,
    wins: run.wins,
    losses: run.losses,
    ties: run.ties,
    must_pass_failures: run.must_pass_failures,
    score: share(run.score),
    baseline_score: share(run.baseline_score),
    passed: run.passed,
    won: run.won,
    cost_micros: run.cost_micros,
    started_by: run.starter,
    started_at: run.created_at,
    finished_at: run.finished_at,
    failed_reason: run.failed_reason,
  }));
}

/** What a version asks of the run it stands on. */
export interface GateAsk {
  /** Whether the run was about this exact version. */
  isAbout: (candidate: StoredSide) => boolean;
  /** It has to win and not only pass: a version of a playbook, and what comes from the learning ledger. */
  mustWin: boolean;
  /** Whether the other side was what serves now. Left out: it is not asked. */
  isAgainstLive?: ((baseline: StoredSide | null) => boolean) | undefined;
}

export interface Gate {
  is_met: boolean;
  why: string | null;
  can_be_overridden: boolean;
  holds_until: Date | null;
}

/**
 * Whether a version may go live on a run (16 section 11.2, 26 section 7.4): it finished, it was about this exact
 * version and the whole suite, every case that must pass did, it won, and it is no older than seven days. What the
 * owner's typed reason can stand in for is said apart: never a case that must pass, nor a run that was not made.
 * The suite is asked as it is now: a defect that became a case after the run is one that nobody passed yet.
 */
export function gateOf(run: RunRow | undefined, ask: GateAsk, mustPass: MustPass, now: Date): Gate {
  const no = (why: string, can_be_overridden = false, holds_until: Date | null = null): Gate => ({
    is_met: false,
    why,
    can_be_overridden,
    holds_until,
  });
  if (run === undefined || !ask.isAbout(run.candidate)) return no('It was never compared as it is now');
  if (run.finished_at === null) return no('Its comparison is still running');
  if (run.failed_reason !== null) return no(`Its comparison could not finish: ${run.failed_reason}`);
  if (!run.candidate.whole_suite) return no('Only a few cases were run, and a gate asks for the whole suite');
  if (run.must_pass_failures > 0) {
    const cases = run.must_pass_failures === 1 ? '1 case' : `${run.must_pass_failures} cases`;
    return no(`${cases} that must pass did not. No reason stands in for that`);
  }
  const asked = mustPass.get(run.task) ?? [];
  const resultOf = (key: string) => run.case_results.find((one) => one.key === key)?.candidate;
  const unrun = asked.filter((key) => resultOf(key) === undefined);
  if (unrun.length > 0) {
    return no(`Must pass and was never run with it: ${unrun.join(', ')}. Run the suite again`);
  }
  // One that was tagged after the run could pass with two repeats of three.
  const unsteady = asked.filter((key) => resultOf(key)?.tries.some(({ passed }) => !passed));
  if (unsteady.length > 0) {
    return no(`Must pass in every repeat and did not: ${unsteady.join(', ')}. No reason stands in for that`);
  }
  const isGood = ask.mustWin ? run.won === true : run.passed === true;
  if (!isGood) return no(`It did not ${ask.mustWin ? 'win' : 'pass'} its comparison`, true);
  const until = new Date(run.finished_at.getTime() + passHoldsMs);
  if (until < now) return no('Its comparison is older than 7 days', true, until);
  if (ask.isAgainstLive !== undefined && !ask.isAgainstLive(run.baseline)) {
    return no('Another version went live since its comparison', true, until);
  }
  return { is_met: true, why: null, can_be_overridden: false, holds_until: until };
}

/** The same with the run beside it, as an answer has it. */
export async function describeGate(
  ctx: ReadContext,
  evalRunId: string | null,
  ask: GateAsk,
): Promise<ComparisonGate> {
  const runs = evalRunId === null ? [] : readRuns(await runRows(ctx).where('e.id', '=', evalRunId).execute());
  const [comparison = null] = await describeRuns(ctx, runs);
  return { ...gateOf(runs[0], ask, await readMustPass(ctx, runs), ctx.now), comparison };
}

/**
 * The test whether a version of an instruction layer won its comparison, for `instruction.promote` and
 * `review.approve`. A playbook's is in ./playbooks.ts.
 */
export const instructionGate = (
  ctx: ReadContext,
  version: { id: string; eval_run_id: string | null },
  options: { mustWin: boolean; currentVersionId: string | null },
): Promise<ComparisonGate> =>
  describeGate(ctx, version.eval_run_id, {
    isAbout: (candidate) => candidate.instruction_version_id === version.id,
    mustWin: options.mustWin,
    isAgainstLive: (baseline) => (baseline?.instruction_version_id ?? null) === options.currentVersionId,
  });

/** The runs that are under way for a task, or for every task. */
export async function readRunning(ctx: ReadContext, task?: ModelTaskKey): Promise<RunRow[]> {
  return readRuns(
    await runRows(ctx)
      .where('e.finished_at', 'is', null)
      .$if(task !== undefined, (query) => query.where('e.task', '=', task ?? ''))
      .execute(),
  );
}

/** The day begins at midnight in UTC, as the ledger counts it. */
export async function readSpentToday(ctx: ReadContext): Promise<ReadonlyMap<string, number>> {
  const { rows } = await sql<{ task: string; spent: number }>`
    select task, sum(cost_micros)::bigint as spent from eval_runs
    where finished_at >= date_trunc('day', ${ctx.now}::timestamptz, 'UTC') group by task`.execute(ctx.trx);
  return new Map(rows.map(({ task, spent }) => [task, spent]));
}

/** What one case may cost: the largest budget of one run among the agents that do the task. Null: none does. */
export function caseBudget(task: ModelTaskKey): number | null {
  const runners: readonly string[] = modelTask(task).run_by;
  const budgets = agentTypes.flatMap(({ key, budget }) =>
    runners.includes(key) ? [budget.budget_micros] : [],
  );
  return budgets.length === 0 ? null : Math.max(...budgets);
}

type RunAnswer = OutputOf<
  typeof import('@superseo/api-contract/ops/admin/evaluation')['default']['operations']['evaluation.run_get']
>;
type SideNumbers = RunAnswer['numbers']['candidate'];

/** What one side did over all of its cases. */
export function numbersOf(results: readonly KeptResult[], side: 'candidate' | 'baseline'): SideNumbers {
  const sides = results.flatMap((one) => one[side] ?? []);
  const tries = sides.flatMap((one) => one.tries);
  const times = tries.flatMap(({ ms }) => (ms === null ? [] : [ms])).sort((a, b) => a - b);
  const at = (part: number) => times[Math.max(0, Math.ceil(times.length * part) - 1)] ?? null;
  const passed = sides.filter((one) => one.passed).length;
  return {
    score: sides.length === 0 ? null : passed / sides.length,
    passed,
    cost_per_case_micros:
      tries.length === 0
        ? null
        : Math.round(tries.reduce((sum, one) => sum + one.costMicros, 0) / tries.length),
    median_ms: at(0.5),
    slowest_twentieth_ms: at(0.95),
  };
}
