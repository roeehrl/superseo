/** What a run of a suite proves, and what may be promoted on it. Chapters 26 section 7.4 and 16 section 11.2. */
import { agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import { type ModelTaskKey, modelTask } from '@superseo/api-contract/manifest/model-tasks';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { loadRoute, pairKey } from './routes.ts';
import { fewestGraded, summarizeShadow } from './shadow.ts';

/** A passing run opens the way for this long. */
export const passHoldsMs = 7 * 86_400_000;
export const repeats = 3;
export const repeatsToPass = 2;
/** Of 30 answers that a person graded, so many must get the same grade from the judge. */
export const judgeSample = 30;
export const judgeAgreement = 27;

export interface CandidateVersion {
  provider: string;
  model: string;
  settings: { effort?: 'low' | 'medium' | 'high' | undefined; max_output_tokens?: number | undefined };
  route_version: number | null;
  instruction_version_id: string | null;
  /** The version of the playbook whose layer that is. It says which rows of the catalog go with it. */
  playbook_version_id?: string | null;
}

export interface TryResult {
  passed: boolean;
  /** Each grader's word, or why there was no answer to grade. */
  notes: string[];
  costMicros: number;
  /** Null for an answer that came in a batch. */
  ms: number | null;
}

export interface CaseSide {
  tries: TryResult[];
  passed: boolean;
  /** One answer as it was graded, to read the case by. Null where the side gave none. */
  answer?: string | null;
}

export interface CaseResult {
  key: string;
  mustPass: boolean;
  candidate: CaseSide;
  baseline: CaseSide | null;
  /** Of the blind comparison of two passing answers, for the candidate. */
  compared: 'win' | 'loss' | 'tie' | null;
}

/** Two of three, and all three for a case that has to pass. */
export function casePasses(tries: readonly Pick<TryResult, 'passed'>[], mustPass: boolean): boolean {
  const passed = tries.filter((one) => one.passed).length;
  return tries.length > 0 && passed >= (mustPass ? tries.length : Math.min(repeatsToPass, tries.length));
}

export const scoreOf = (sides: readonly Pick<CaseSide, 'passed'>[]) =>
  sides.length === 0 ? 0 : sides.filter((side) => side.passed).length / sides.length;

/** The slowest twentieth begins here. */
export function slowestTwentieth(times: readonly number[]): number | null {
  const sorted = [...times].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? null;
}

export interface GateLimits {
  bar: number;
  maxDrop: number;
  /** What one case may cost. Null where the task's agent has no budget of its own. */
  caseBudgetMicros: number | null;
  deadlineMs: number;
}

export type GatePoint = 'must_pass' | 'score' | 'drop' | 'cost' | 'time';

export interface GateResult {
  passed: boolean;
  score: number;
  baselineScore: number | null;
  mustPassFailures: number;
  failed: { point: GatePoint; why: string }[];
}

const percent = (share: number) => `${Math.round(share * 1000) / 10}%`;
/** Scores are kept with four digits, and two that differ by less than that are the same. */
const isLess = (a: number, b: number) => a < b - 1e-9;

/** The first four points of the gate. Shadow runs and the ledger's comparison are asked for beside it. */
export function gate(cases: readonly CaseResult[], limits: GateLimits): GateResult {
  const failed: GateResult['failed'] = [];
  const broken = cases.filter((one) => one.mustPass && !one.candidate.passed);
  if (cases.length === 0) failed.push({ point: 'must_pass', why: 'The suite has no cases' });
  if (broken.length > 0) {
    failed.push({
      point: 'must_pass',
      why: `Must pass and did not: ${broken.map((one) => one.key).join(', ')}`,
    });
  }
  const score = scoreOf(cases.map((one) => one.candidate));
  if (isLess(score, limits.bar)) {
    failed.push({ point: 'score', why: `${percent(score)} is under the bar of ${percent(limits.bar)}` });
  }
  const baselines = cases.flatMap((one) => (one.baseline === null ? [] : [one.baseline]));
  const baselineScore = baselines.length === 0 ? null : scoreOf(baselines);
  if (baselineScore !== null && isLess(score, baselineScore - limits.maxDrop)) {
    const why = `${percent(score)} is more than ${percent(limits.maxDrop)} under the current version's ${percent(baselineScore)}`;
    failed.push({ point: 'drop', why });
  }
  const tries = cases.flatMap((one) => one.candidate.tries);
  const mean = tries.reduce((sum, one) => sum + one.costMicros, 0) / Math.max(1, tries.length);
  if (limits.caseBudgetMicros !== null && mean > limits.caseBudgetMicros) {
    failed.push({
      point: 'cost',
      why: `A case costs ${Math.round(mean)} of ${limits.caseBudgetMicros} micros`,
    });
  }
  const slow = slowestTwentieth(tries.flatMap((one) => (one.ms === null ? [] : [one.ms])));
  if (slow !== null && slow > limits.deadlineMs) {
    failed.push({ point: 'time', why: `The slowest twentieth takes ${slow} ms of ${limits.deadlineMs}` });
  }
  return {
    passed: failed.length === 0,
    score,
    baselineScore,
    mustPassFailures: broken.length,
    failed,
  };
}

/** The four conditions a change of the learning ledger has to win by. Null where they are not asked for. */
export function wins(
  cases: readonly CaseResult[],
  gated: GateResult,
  brought: string | null,
): boolean | null {
  if (brought === null) return null;
  const its = cases.find((one) => one.key === brought);
  if (its === undefined || its.baseline === null || !gated.passed) return false;
  const rest = cases.filter((one) => one !== its);
  const current = scoreOf(rest.flatMap((one) => (one.baseline === null ? [] : [one.baseline])));
  const count = (word: CaseResult['compared']) => cases.filter((one) => one.compared === word).length;
  return (
    its.candidate.passed &&
    !its.baseline.passed &&
    !isLess(scoreOf(rest.map((one) => one.candidate)), current) &&
    count('loss') <= count('win')
  );
}

/** Whether a rubric may gate anything: the judge graded what a person graded, and mostly agreed. */
export function judgeIsCalibrated(graded: readonly { person: boolean; judge: boolean }[]): {
  agreed: number;
  of: number;
  calibrated: boolean;
} {
  const agreed = graded.filter((one) => one.person === one.judge).length;
  const enough = graded.length >= judgeSample;
  return {
    agreed,
    of: graded.length,
    calibrated: enough && agreed / graded.length >= judgeAgreement / judgeSample,
  };
}

/**
 * For each rubric, the pairs whose judging was held against a person's. Each case of the suite of `eval.grade`
 * carries its rubric word for word, so a rubric that was changed is a new one that nobody tested. A pair is
 * known by its last run of that suite, and only a pair that serves on the route judges.
 */
export async function calibratedPairs(trx: Trx): Promise<Map<string, Set<string>>> {
  const pairs = new Map<string, Set<string>>();
  const suite = await trx
    .selectFrom('evaluations')
    .select(['id', 'cases'])
    .where('task', '=', 'eval.grade')
    .executeTakeFirst();
  const route = await loadRoute(trx, 'eval.grade', null);
  if (suite === undefined || route === null) return pairs;
  const cases = suite.cases as unknown as {
    key: string;
    input: { rubric?: string };
    expected?: { passed?: boolean };
  }[];
  for (const pair of route.pairs) {
    const last = await trx
      .selectFrom('eval_runs')
      .select('case_results')
      .where('evaluation_id', '=', suite.id)
      .where('finished_at', 'is not', null)
      .where('failed_reason', 'is', null)
      .where(sql<string>`candidate ->> 'provider'`, '=', pair.provider)
      .where(sql<string>`candidate ->> 'model'`, '=', pair.model)
      .where(sql<boolean>`candidate -> 'settings' = ${JSON.stringify(pair.settings)}::jsonb`)
      .where(sql<boolean>`coalesce((candidate ->> 'whole_suite')::boolean, false)`, '=', true)
      .orderBy('finished_at', 'desc')
      .limit(1)
      .executeTakeFirst();
    const results = new Map(
      ((last?.case_results ?? []) as unknown as CaseResult[]).map((one) => [one.key, one.candidate.passed]),
    );
    const graded = new Map<string, { person: boolean; judge: boolean }[]>();
    for (const { key, input, expected } of cases) {
      const agreed = results.get(key);
      const person = expected?.passed;
      if (input.rubric === undefined || person === undefined || agreed === undefined) continue;
      const judge = agreed ? person : !person;
      graded.set(input.rubric, [...(graded.get(input.rubric) ?? []), { person, judge }]);
    }
    for (const [rubric, answers] of graded) {
      if (!judgeIsCalibrated(answers).calibrated) continue;
      pairs.set(rubric, (pairs.get(rubric) ?? new Set()).add(pairKey(pair)));
    }
  }
  return pairs;
}

/**
 * Whether a shadow run is asked for before a promotion. For a route: step 5 of 22 section 16.8, where live
 * calls can be sampled at all. That is a call an agent run makes for an organization, and never one with
 * mail in it. For an instruction: a change to the platform base, and not one item of a playbook (16 section
 * 11.3).
 */
async function needsShadow(
  trx: Trx,
  ask: { task: ModelTaskKey; instructionVersionId: string | null },
): Promise<boolean> {
  const runners: readonly string[] = modelTask(ask.task).run_by;
  const sampled = runners.some((runner) => (agentTypeKeys as readonly string[]).includes(runner));
  if (!sampled || neverSampled.includes(ask.task)) return false;
  if (ask.instructionVersionId === null) return true;
  const base = await trx
    .selectFrom('instruction_versions')
    .innerJoin('instructions', 'instructions.id', 'instruction_versions.instruction_id')
    .select('instructions.layer')
    .where('instruction_versions.id', '=', ask.instructionVersionId)
    .executeTakeFirst();
  return base?.layer === 'platform';
}
/**
 * The Sorter's input is mail. A lesson is generalized for the platform and in no organization's run. The two
 * tasks that the engine calls beside the agent's own work are never offered for sampling.
 */
export const neverSampled: readonly ModelTaskKey[] = [
  'sorter.classify',
  'orchestrator.generalize',
  'chat.summarize',
  'decide.judge',
];

/**
 * Why the shadow run of a candidate does not carry it. Null where it ended, had at least `fewestGraded`
 * graded requests, and was not lost.
 */
async function shadowMissing(
  trx: Trx,
  ask: Pick<
    Parameters<typeof mayPromote>[1],
    'task' | 'provider' | 'model' | 'settings' | 'instructionVersionId'
  >,
): Promise<string | null> {
  const pair = JSON.stringify([{ provider: ask.provider, model: ask.model }]);
  const runs = await trx
    .selectFrom('shadow_runs')
    .leftJoin('model_routes', 'model_routes.id', 'shadow_runs.candidate_route_id')
    .select(['shadow_runs.id', 'shadow_runs.ended_at', 'model_routes.pairs'])
    .where('shadow_runs.task', '=', ask.task)
    .where((row) =>
      ask.instructionVersionId === null
        ? row(sql<boolean>`model_routes.pairs @> ${pair}::jsonb`, '=', true)
        : row('shadow_runs.candidate_instruction_version_id', '=', ask.instructionVersionId),
    )
    .orderBy('shadow_runs.started_at', 'desc')
    .execute();
  const last = runs.find(
    ({ pairs }) =>
      ask.instructionVersionId !== null ||
      (pairs as unknown as CandidateVersion[]).some(
        (one) =>
          one.provider === ask.provider &&
          one.model === ask.model &&
          one.settings?.effort === ask.settings.effort &&
          one.settings?.max_output_tokens === ask.settings.max_output_tokens,
      ),
  );
  if (last === undefined) return 'No shadow run was made of this candidate beside the live version';
  if (last.ended_at === null) return 'The shadow run of this candidate has not ended';
  const { verdict, graded } = await summarizeShadow(trx, last.id);
  if (verdict === 'lost') return 'The candidate lost its shadow run';
  // A result from too few requests is not read (18b section 5.10).
  if (verdict === 'too_few') {
    return `The shadow run of this candidate needs ${fewestGraded - graded} more graded requests`;
  }
  return null;
}

export interface Promotion {
  allowed: boolean;
  /** The run it stands on, for `model_routes.eval_run_id`. */
  evalRunId: string | null;
  /** True where the owner's reason stands in for a passing run: the route is shown as "not evaluated". */
  overridden: boolean;
  why: string;
}

/** The cases of the suite as it is now that must pass, and that a run did not have or did not pass. */
async function unprovedOf(trx: Trx, task: ModelTaskKey, cases: readonly CaseResult[]): Promise<string[]> {
  const suite = await trx
    .selectFrom('evaluations')
    .select('cases')
    .where('task', '=', task)
    .executeTakeFirst();
  const passed = new Set(cases.filter(({ candidate }) => candidate.passed).map(({ key }) => key));
  return ((suite?.cases ?? []) as unknown as { key: string; tags?: string[] }[])
    .filter(({ key, tags }) => tags?.includes('must_pass') && !passed.has(key))
    .map(({ key }) => key);
}

/**
 * Whether a version may be made active, for `model.route_set` and the publishing of a platform
 * instruction. The owner's typed reason can stand in for every point but the first: a pair that fails a
 * case that must pass is never promoted, and one that was never run on them has not passed them.
 */
export async function mayPromote(
  trx: Trx,
  ask: {
    task: ModelTaskKey;
    provider: string;
    model: string;
    /** Of the pair on the route. Another effort is another candidate. */
    settings: CandidateVersion['settings'];
    instructionVersionId: string | null;
    now: Date;
    /** A change of the learning ledger has to win and not only pass. */
    mustWin?: boolean;
    overrideReason?: string | null;
  },
): Promise<Promotion> {
  const runs = await trx
    .selectFrom('eval_runs')
    .select(['id', 'passed', 'won', 'must_pass_failures', 'finished_at', 'case_results'])
    .where('task', '=', ask.task)
    .where('finished_at', 'is not', null)
    .where('failed_reason', 'is', null)
    .where(sql<string>`candidate ->> 'provider'`, '=', ask.provider)
    .where(sql<string>`candidate ->> 'model'`, '=', ask.model)
    .where(sql<boolean>`candidate -> 'settings' = ${JSON.stringify(ask.settings)}::jsonb`)
    .where(
      sql<string | null>`candidate ->> 'instruction_version_id'`,
      'is not distinct from',
      ask.instructionVersionId,
    )
    // A few cases of a nightly pass do not stand for the suite.
    .where(sql<boolean>`coalesce((candidate ->> 'whole_suite')::boolean, false)`, '=', true)
    .orderBy('finished_at', 'desc')
    .execute();
  const last = runs[0];
  if (last === undefined) {
    const why = 'No finished run of the whole suite for this task, model and instruction version';
    return { allowed: false, evalRunId: null, overridden: false, why };
  }
  if (last.must_pass_failures > 0) {
    const why = `${last.must_pass_failures} cases that must pass did not. No reason stands in for that`;
    return { allowed: false, evalRunId: last.id, overridden: false, why };
  }
  const unproved = await unprovedOf(trx, ask.task, last.case_results as unknown as CaseResult[]);
  if (unproved.length > 0) {
    const why = `The last run did not pass every case that must pass now: ${unproved.join(', ')}. No reason stands in for that`;
    return { allowed: false, evalRunId: last.id, overridden: false, why };
  }
  const fresh = last.finished_at !== null && ask.now.getTime() - last.finished_at.getTime() <= passHoldsMs;
  const good = ask.mustWin ? last.won === true : last.passed === true;
  const shadow = (await needsShadow(trx, ask)) ? await shadowMissing(trx, ask) : null;
  if (fresh && good && shadow === null)
    return { allowed: true, evalRunId: last.id, overridden: false, why: 'The last run passed' };
  if (ask.overrideReason?.trim()) {
    return { allowed: true, evalRunId: last.id, overridden: true, why: ask.overrideReason.trim() };
  }
  const why = !fresh
    ? 'The last run is older than 7 days'
    : !good
      ? `The last run did not ${ask.mustWin ? 'win' : 'pass'}`
      : (shadow ?? '');
  return { allowed: false, evalRunId: last.id, overridden: false, why };
}
