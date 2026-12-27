import { isDeepStrictEqual } from 'node:util';
import { modelTask } from '@superseo/api-contract/manifest/model-tasks';
import { type AdminInput, refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/admin/evaluation';
import { type EvaluationCase, startEvaluation } from '@superseo/llm';
import type { ReadContext } from '../../context.ts';
import { adminRoutes } from '../../declare.ts';
import {
  caseBudget,
  describeRuns,
  gateOf,
  numbersOf,
  type RunRow,
  readMustPass,
  readRuns,
  readSpentToday,
  runRows,
  stateOf,
} from '../../domain/evaluations/comparisons.ts';
import { tieToRun } from '../../domain/evaluations/proposals.ts';
import { answersOf, ceilingMicros, estimateCost, readStart } from '../../domain/evaluations/start.ts';
import {
  barsOf,
  findSuite,
  isMustPass,
  lockSuite,
  readSuite,
  readSuites,
  refuseOwnSuite,
  type SuiteRow,
  showCase,
  stored,
  writeCase,
} from '../../domain/evaluations/suites.ts';
import { activeRoute } from '../../domain/models/change.ts';

/** How many `most_used` shows, as AdminRoutes does (18b section 5.10). */
const mostUsed = 9;

const percent = (part: number) => `${Math.round(part * 1000) / 10}%`;
/** What a case costs is often less than a cent. */
const exactDollars = (micros: number) => `$${(micros / 1_000_000).toFixed(6)}`;
const dollars = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

/** The case that `evaluation.case_remove` is about, for its question and for itself. */
async function readRemoved(ctx: ReadContext, { task, key }: AdminInput<'evaluation.case_remove'>) {
  const suite = await findSuite(ctx, task);
  const removed = suite?.cases.find((one) => one.key === key);
  if (suite === null || removed === undefined) throw refuse.notFound('case of this suite');
  if (isMustPass(removed)) ctx.needRole('owner');
  return { suite, removed };
}

/** The bars of a suite before and after, for `evaluation.gate_set`. */
async function readBars(ctx: ReadContext, input: AdminInput<'evaluation.gate_set'>) {
  refuseOwnSuite(input.task);
  if (input.pass_bar === undefined && input.max_drop === undefined) {
    throw refuse.invalid('pass_bar', 'Give the bar, the drop that is allowed, or both.');
  }
  const before = barsOf(input.task, await findSuite(ctx, input.task));
  return {
    before,
    bars: { pass_bar: input.pass_bar ?? before.pass_bar, max_drop: input.max_drop ?? before.max_drop },
  };
}

/**
 * What a finished run fell short of, from its own numbers, by the limits as they are now: the points of the gate
 * (26 section 7.4), and the conditions of a win (16 section 11.2).
 */
async function fellShort(
  ctx: ReadContext,
  run: RunRow,
  bars: { pass_bar: number; max_drop: number },
): Promise<string[]> {
  if (run.finished_at === null || run.failed_reason !== null) return [];
  const short: string[] = [];
  if (run.passed === false) {
    const broken = run.case_results.filter((one) => one.mustPass && !one.candidate.passed);
    if (broken.length > 0) short.push(`Must pass and did not: ${broken.map(({ key }) => key).join(', ')}`);
    const mine = numbersOf(run.case_results, 'candidate');
    const score = mine.score ?? 0;
    if (score < bars.pass_bar - 1e-9) {
      short.push(`${percent(score)} is under the bar of ${percent(bars.pass_bar)}`);
    }
    const current = numbersOf(run.case_results, 'baseline').score;
    if (current !== null && score < current - bars.max_drop - 1e-9) {
      short.push(
        `${percent(score)} is more than ${percent(bars.max_drop)} under the current version's ${percent(current)}`,
      );
    }
    const budget = caseBudget(run.task);
    const cost = mine.cost_per_case_micros;
    if (budget !== null && cost !== null && cost > budget) {
      short.push(`A case costs ${exactDollars(cost)}, and may cost ${exactDollars(budget)}`);
    }
    const deadline = (await activeRoute(ctx, run.task, null))?.deadline_ms ?? modelTask(run.task).deadline_ms;
    const slowest = mine.slowest_twentieth_ms;
    if (slowest !== null && slowest > deadline) {
      short.push(`The slowest twentieth takes ${slowest} ms, and may take ${deadline} ms`);
    }
    if (short.length === 0) short.push('It fell short of a bar or a limit that was changed since');
  }
  const { brought_case } = run.candidate;
  if (run.won !== false || brought_case === null) return short;
  const its = run.case_results.find(({ key }) => key === brought_case);
  if (its?.candidate.passed !== true) short.push(`It does not pass ${brought_case}, the case it brought`);
  if (its?.baseline?.passed === true) short.push(`The current version passes ${brought_case} too`);
  const rest = run.case_results.filter((one) => one !== its);
  const [mine, theirs] = [numbersOf(rest, 'candidate').score ?? 0, numbersOf(rest, 'baseline').score ?? 0];
  if (mine < theirs - 1e-9) {
    short.push(`Over the other cases it has ${percent(mine)} and the current version ${percent(theirs)}`);
  }
  if (run.losses > run.wins) short.push(`Read side by side it lost ${run.losses} and won ${run.wins}`);
  return short;
}

/**
 * One saved case as both versions answered it (18b section 5.11). A case can hold a hostile text and an answer can
 * repeat it, so an answer goes beside the data, as the case's own texts from outside do.
 */
function showAnswers(ctx: ReadContext, run: RunRow, key: string, suite: SuiteRow | null) {
  const result = run.case_results.find((one) => one.key === key);
  if (result === undefined) throw refuse.notFound('case of this comparison');
  const saved = suite?.cases.find((one) => one.key === key);
  const answerOf = (side: 'candidate' | 'baseline') => {
    const text = result[side]?.answer ?? null;
    if (text === null) return null;
    const from = `case ${key}, ${side}`;
    ctx.outside({ from, source: 'evaluation.run', read_at: run.finished_at ?? ctx.now, text });
    return { stands_in: from, characters: text.length };
  };
  return {
    key,
    case: saved === undefined ? null : showCase(ctx, saved, suite?.updated_at ?? ctx.now),
    candidate: answerOf('candidate'),
    baseline: answerOf('baseline'),
  };
}

/** The last whole run of every other candidate that was given exactly the cases of this one. */
async function readOnSameCases(ctx: ReadContext, run: RunRow) {
  const keys = run.case_results.map(({ key }) => key).sort();
  if (keys.length === 0) return [];
  const others = readRuns(
    await runRows(ctx)
      .where('e.evaluation_id', '=', run.evaluation_id)
      .where('e.finished_at', 'is not', null)
      .where('e.failed_reason', 'is', null)
      .orderBy('e.finished_at', 'desc')
      .orderBy('e.id', 'desc')
      .limit(200)
      .execute(),
  );
  const nameOf = ({ candidate: { provider, model, settings, ...side } }: RunRow) =>
    JSON.stringify([
      provider,
      model,
      settings.effort,
      settings.max_output_tokens,
      side.instruction_version_id,
      side.playbook_version_id,
    ]);
  const seen = new Set([nameOf(run)]);
  const last = others.filter((other) => {
    const isWhole = other.candidate.whole_suite;
    const isSame = isDeepStrictEqual(other.case_results.map(({ key }) => key).sort(), keys);
    if (!isWhole || !isSame || seen.has(nameOf(other))) return false;
    seen.add(nameOf(other));
    return true;
  });
  const live = (await activeRoute(ctx, run.task, null))?.pairs[0];
  const described = await describeRuns(ctx, last);
  return last.flatMap((other, at) => {
    const shown = described[at];
    if (shown === undefined || other.finished_at === null) return [];
    const { provider, model, settings } = other.candidate;
    return [
      {
        eval_run_id: other.id,
        candidate: shown.candidate,
        is_live:
          live?.provider === provider &&
          live.model === model &&
          live.settings.effort === settings.effort &&
          live.settings.max_output_tokens === settings.max_output_tokens &&
          other.candidate.instruction_version_id === null &&
          other.candidate.playbook_version_id === null,
        wins: other.wins,
        losses: other.losses,
        ties: other.ties,
        must_pass_failures: other.must_pass_failures,
        numbers: numbersOf(other.case_results, 'candidate'),
        finished_at: other.finished_at,
      },
    ];
  });
}

export default adminRoutes(contracts, {
  'evaluation.list': {
    async run(ctx, input) {
      const all = await readSuites(ctx);
      const limit = input.limit ?? (input.show === 'most_used' ? mostUsed : all.length);
      const spent = await readSpentToday(ctx);
      return {
        suites: all.slice(0, limit),
        counts: {
          suites: all.length,
          with_cases: all.filter(({ cases }) => cases.length > 0).length,
          cases: all.reduce((sum, { cases }) => sum + cases.length, 0),
          running: (
            await ctx.trx.selectFrom('eval_runs').select('id').where('finished_at', 'is', null).execute()
          ).length,
        },
        spent_today_micros: [...spent.values()].reduce((sum, micros) => sum + micros, 0),
      };
    },
  },

  'evaluation.get': {
    async run(ctx, input) {
      if ((input.task === undefined) === (input.evaluation_id === undefined)) {
        throw refuse.invalid('task', 'Name a task, or the id of a suite.');
      }
      if (input.task !== undefined) return readSuite(ctx, input.task);
      const row = await ctx.trx
        .selectFrom('evaluations')
        .select('task')
        .where('id', '=', input.evaluation_id ?? '')
        .executeTakeFirst();
      const suite = (await readSuites(ctx)).find(({ task }) => task === row?.task);
      if (suite === undefined) throw refuse.notFound('suite');
      return readSuite(ctx, suite.task);
    },
  },

  'evaluation.case_save': {
    async run(ctx, input) {
      const { task, rubric } = input;
      refuseOwnSuite(task);
      const suite = await lockSuite(ctx, task);
      const before = suite.cases.find(({ key }) => key === input.case.key);
      // What has to pass is the owner's: a save must not take away what `evaluation.case_remove` asks them for.
      if (before !== undefined && isMustPass(before)) ctx.needRole('owner');
      const isOtherRubric = rubric !== undefined && rubric !== suite.rubric;
      if (isOtherRubric && suite.rubric !== null) ctx.needRole('owner');
      const saved = await writeCase(ctx, input, suite);
      const cases: EvaluationCase[] =
        before === undefined
          ? [...suite.cases, saved]
          : suite.cases.map((one) => (one === before ? saved : one));
      ctx.record({ kind: 'evaluation', id: suite.id, name: `${task}, case ${saved.key}` });
      if (isDeepStrictEqual(before, saved) && !isOtherRubric) ctx.unchanged();
      else {
        await ctx.trx
          .updateTable('evaluations')
          .set({
            cases: stored(cases),
            ...(rubric === undefined ? {} : { rubric }),
            updated_by_identity_id: ctx.who.identity_id,
          })
          .where('id', '=', suite.id)
          .execute();
      }
      ctx.audit({
        details: {
          case: saved.key,
          is_new: before === undefined,
          is_must_pass: isMustPass(saved),
          came_from: saved.came_from,
          is_other_rubric: isOtherRubric,
          cases: cases.length,
        },
      });
      return {
        task,
        evaluation_id: suite.id,
        case: showCase(ctx, saved, ctx.now),
        is_new: before === undefined,
        cases: cases.length,
      };
    },
  },

  'evaluation.case_remove': {
    async would(ctx, input) {
      const { suite, removed } = await readRemoved(ctx, input);
      return {
        what: `${removed.key} would leave the suite of ${input.task}, which has ${suite.cases.length - 1} after it.${isMustPass(removed) ? ' It is a case that must pass: no run would ask for it any more.' : ''} Runs of the past keep its result.`,
      };
    },
    async run(ctx, input) {
      refuseOwnSuite(input.task);
      if ((await findSuite(ctx, input.task)) !== null) await lockSuite(ctx, input.task);
      const { suite, removed } = await readRemoved(ctx, input);
      const cases = suite.cases.filter((one) => one !== removed);
      await ctx.trx
        .updateTable('evaluations')
        .set({ cases: stored(cases), updated_by_identity_id: ctx.who.identity_id })
        .where('id', '=', suite.id)
        .execute();
      ctx.record({ kind: 'evaluation', id: suite.id, name: `${input.task}, case ${removed.key}` });
      ctx.audit({
        reason: input.reason,
        details: { case: removed.key, was_must_pass: isMustPass(removed), cases: cases.length },
      });
      return { task: input.task, evaluation_id: suite.id, key: removed.key, cases: cases.length };
    },
  },

  'evaluation.run': {
    async would(ctx, input) {
      const start = await readStart(ctx, input);
      const { micros, isKnown } = await estimateCost(ctx, start);
      const { cases, baseline, proposals } = start;
      return {
        what: [
          `The ${cases === 1 ? 'case' : `${cases} cases`} of ${start.task} would run on ${start.name}${baseline === null ? '' : ', and on what serves now'}, each three times: ${answersOf(start)} answers.`,
          `It is paid from the platform's own model budget, ${isKnown ? `about ${dollars(micros)}` : 'and no earlier run says how much'}. It stops at ${dollars(ceilingMicros)}.`,
          ...(proposals.length === 0
            ? []
            : [
                `${proposals.length === 1 ? 'One proposal waits' : `${proposals.length} proposals wait`} for it.`,
              ]),
        ].join(' '),
        cost_micros: micros,
      };
    },
    async run(ctx, input) {
      const task = input.task ?? (input.playbook === undefined ? undefined : 'planner.plan');
      // The suite is held, so that two calls do not start the same comparison.
      if (task !== undefined) {
        await ctx.trx.selectFrom('evaluations').select('id').where('task', '=', task).forUpdate().execute();
      }
      const start = await readStart(ctx, input);
      const { playbook } = start;
      const { evaluationId, evalRunId } = await startEvaluation(ctx.trx, {
        task: start.task,
        candidate: start.candidate,
        baseline: start.baseline,
        broughtCase: start.broughtCase,
        startedBy: ctx.who.identity_id,
      });
      if (playbook?.state === 'draft') {
        await ctx.transition({
          table: 'playbook_versions',
          id: playbook.id,
          to: 'in_evaluation',
          set: { eval_run_id: evalRunId },
        });
      } else if (playbook?.state === 'in_evaluation') {
        await ctx.trx
          .updateTable('playbook_versions')
          .set({ eval_run_id: evalRunId })
          .where('id', '=', playbook.id)
          .execute();
      }
      if (start.instructionVersionId !== null) {
        await ctx.trx
          .updateTable('instruction_versions')
          .set({ eval_run_id: evalRunId })
          .where('id', '=', start.instructionVersionId)
          .execute();
      }
      await tieToRun(ctx, start.proposals, evalRunId);
      await ctx.enqueue({
        kind: 'eval.run',
        payload: { evaluation_id: evaluationId, eval_run_id: evalRunId },
        key: `eval.run:${evalRunId}`,
      });
      ctx.record({ kind: 'eval_run', id: evalRunId, name: `${start.task}: ${start.name}` });
      ctx.audit({
        details: {
          task: start.task,
          cases: start.cases,
          brought_case: start.broughtCase,
          playbook_version_id: playbook?.id ?? null,
          instruction_version_id: start.instructionVersionId,
          route_version: start.candidate.route_version,
          proposal_ids: start.proposals.map(({ id }) => id),
        },
      });
      const [shown] = await describeRuns(
        ctx,
        readRuns(await runRows(ctx).where('e.id', '=', evalRunId).execute()),
      );
      if (shown === undefined) throw new Error(`The run ${evalRunId} was not kept`);
      return shown;
    },
  },

  'evaluation.run_get': {
    async run(ctx, { eval_run_id: id, case: key }) {
      const [run] = readRuns(await runRows(ctx).where('e.id', '=', id).execute());
      if (run === undefined) throw refuse.notFound('comparison');
      const [shown] = await describeRuns(ctx, [run]);
      if (shown === undefined) throw new Error(`The run ${id} was not read`);
      const suite = await findSuite(ctx, run.task);
      const bars = barsOf(run.task, suite);
      const brought = run.candidate.brought_case;
      const opens = gateOf(
        run,
        { isAbout: () => true, mustWin: brought !== null },
        await readMustPass(ctx, [run]),
        ctx.now,
      );
      const proposals = await ctx.trx
        .selectFrom('learning_proposals')
        .select('id')
        .where('eval_run_id', '=', id)
        .where('org_id', 'is', null)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      const sideOf = (side: RunRow['case_results'][number]['candidate']) => ({
        passed: side.passed,
        tries: side.tries.map(({ passed, notes, costMicros, ms }) => ({
          passed,
          notes,
          cost_micros: Math.round(costMicros),
          ms: ms === null ? null : Math.round(ms),
        })),
      });
      return {
        ...shown,
        evaluation_id: run.evaluation_id,
        bars,
        fell_short: await fellShort(ctx, run, bars),
        gate: { is_open: opens.is_met, why: opens.why, holds_until: opens.holds_until },
        numbers: {
          candidate: numbersOf(run.case_results, 'candidate'),
          baseline: run.baseline === null ? null : numbersOf(run.case_results, 'baseline'),
        },
        duration_ms: run.duration_ms,
        results: run.case_results.map((one) => ({
          key: one.key,
          is_must_pass: one.mustPass,
          is_brought: one.key === brought,
          candidate: sideOf(one.candidate),
          baseline: one.baseline === null ? null : sideOf(one.baseline),
          compared: one.compared,
        })),
        one_case: key === undefined ? null : showAnswers(ctx, run, key, suite),
        on_same_cases: stateOf(run) === 'done' ? await readOnSameCases(ctx, run) : [],
        proposal_ids: proposals.map((one) => one.id),
      };
    },
  },

  'evaluation.gate_set': {
    async would(ctx, input) {
      const { before, bars } = await readBars(ctx, input);
      const words = (one: typeof bars) =>
        `${percent(one.pass_bar)} of the cases have to pass, and at most ${percent(one.max_drop)} under the current version`;
      return {
        what: `For ${input.task}, from the next run: ${words(bars)}. Now: ${words(before)}.${modelTask(input.task).evaluation.must_pass === null ? '' : ' The cases that must pass stay as they are.'}`,
      };
    },
    async run(ctx, input) {
      refuseOwnSuite(input.task);
      const { id } = await lockSuite(ctx, input.task);
      const { before, bars } = await readBars(ctx, input);
      ctx.record({ kind: 'evaluation', id, name: `${input.task}, the bars` });
      if (isDeepStrictEqual(before, bars)) ctx.unchanged();
      else {
        await ctx.trx
          .updateTable('evaluations')
          .set({
            pass_bar: `${bars.pass_bar}`,
            max_drop: `${bars.max_drop}`,
            updated_by_identity_id: ctx.who.identity_id,
          })
          .where('id', '=', id)
          .execute();
      }
      ctx.audit({
        reason: input.reason,
        details: {
          before_pass_bar: before.pass_bar,
          after_pass_bar: bars.pass_bar,
          before_max_drop: before.max_drop,
          after_max_drop: bars.max_drop,
        },
      });
      return { task: input.task, evaluation_id: id, bars, before };
    },
  },
});
