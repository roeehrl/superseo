/**
 * Runs a comparison: a suite of the platform on a candidate and on what serves now (chapter 26 section 7, chapter 16
 * section 11.2), or a version of an organization's own instructions on the cases that it saved (16 section 8).
 *
 * What was answered is kept as it comes, so a second run goes on where the first one stopped. A provider that is down
 * says nothing about the candidate: the run is opened again and waits for the next try of the job. What the runner
 * itself decided against, such as the ceiling of 5 dollars, ends the run with its reason.
 */
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import {
  CallCancelled,
  CallFailed,
  type CandidateVersion,
  createEvaluationRunner,
  type EvaluationCase,
} from '@superseo/llm';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { defineJob, GiveUpError, type Later, later } from '../define.ts';
import { failBench, runBench } from '../models_and_tests_jobs/bench.ts';
import { falseDoneRate, runEndState } from '../models_and_tests_jobs/end-state.ts';
import { fixedPrompt } from '../models_and_tests_jobs/fixed-prompts.ts';
import { openJournal } from '../models_and_tests_jobs/journal.ts';
import { namedChecks } from '../models_and_tests_jobs/named-checks.ts';
import { createPictures } from '../models_and_tests_jobs/pictures.ts';
import { answererOf, callFor, type Prompts, platformLayers } from '../models_and_tests_jobs/prompts.ts';
import { compareVectors } from '../models_and_tests_jobs/vectors.ts';

/** What one change may spend on its suites. Chapter 26 section 7.4. */
const ceilingMicros = 5_000_000;
/** Multi-turn end-state suites run up to 90 agent loops and cost more than single-turn tasks. */
const endStateCeilingMicros = 35_000_000;
const multiTurnTasks: ReadonlySet<string> = new Set(['orchestrator.turn', 'supervisor.step', 'operator.act']);
/** How long transient rate limits/overloads keep deferring before the run gives up (matches `run.step`). */
const outagePatienceMs = 6 * 3_600_000;

const retryOrGiveUp = (clock: JobContext['clock'], since: Date, error: CallFailed): Later => {
  if (clock.now().getTime() - since.getTime() >= outagePatienceMs) {
    throw new GiveUpError(error.message);
  }
  return later(new Date(clock.now().getTime() + 10 * 60_000), error.message);
};

const readBenchStart = async (ctx: JobContext, orgId: string, versionId: string): Promise<Date> => {
  const row = await ctx.inOrg(orgId, ({ trx }) =>
    trx
      .selectFrom('instruction_versions')
      .select('test_result')
      .where('org_id', '=', orgId)
      .where('id', '=', versionId)
      .executeTakeFirst(),
  );
  const started = z.looseObject({ started_at: z.string() }).safeParse(row?.test_result ?? null);
  return started.success ? new Date(started.data.started_at) : ctx.clock.now();
};

const ofSuite = z.object({
  org_id: z.null().optional(),
  evaluation_id: z.uuid(),
  eval_run_id: z.uuid(),
});
const ofOrganization = z.object({ org_id: z.uuid(), instruction_version_id: z.uuid() });
const payload = z.union([ofOrganization, ofSuite]);
type Payload = z.infer<typeof payload>;

const readRun = (ctx: JobContext, id: string) =>
  ctx.asPlatform(({ trx }) =>
    trx
      .selectFrom('eval_runs')
      .select(['finished_at', 'failed_reason', 'won', 'candidate', 'created_at'])
      .where('id', '=', id)
      .executeTakeFirst(),
  );

/** The type of product whose playbooks are compared, where that is what the run is about. */
async function comparedType(ctx: JobContext, candidate: unknown): Promise<string | null> {
  const { playbook_version_id: id } = z
    .looseObject({ playbook_version_id: z.uuid().nullish() })
    .parse(candidate);
  if (id == null) return null;
  const { product_type } = await ctx.asPlatform(({ trx }) =>
    trx.selectFrom('playbook_versions').select('product_type').where('id', '=', id).executeTakeFirstOrThrow(),
  );
  return product_type;
}

/** Opens a run again that could not be finished now, so that it is shown as running until the last try. */
const reopen = (ctx: JobContext, id: string) =>
  ctx.asPlatform(({ trx }) =>
    trx
      .updateTable('eval_runs')
      .set({ finished_at: null, failed_reason: null, duration_ms: null })
      .where('id', '=', id)
      .where('failed_reason', 'is not', null)
      .execute(),
  );

async function runSuite(ctx: JobContext, evalRunId: string, candidate: unknown, startedAt: Date) {
  const { ports, admin, clock, agents, signal } = ctx;
  const prompts: Prompts = { catalog: agents.catalog, contracts: agents.contracts };
  const type = await comparedType(ctx, candidate);
  const putPictures = createPictures(ctx);
  const journal = await openJournal({ files: ports.files, layer: ports.model }, evalRunId);
  if (journal.answered() > 0) ctx.log.info({ evalRunId, answers: journal.answered() }, 'The run goes on');

  async function promptOf(task: ModelTaskKey, one: EvaluationCase, version: CandidateVersion) {
    const answerer = answererOf(prompts, task, one);
    const layers = await ctx.asPlatform(({ trx }) =>
      platformLayers(trx, answerer.base, one.product_type, {
        versionId: version.instruction_version_id,
        comparedType: type,
      }),
    );
    return { answerer, prepared: callFor(answerer, layers, one, startedAt) };
  }

  const operatorOutcomes: { expected: EvaluationCase['expected']; output: unknown }[] = [];
  const runner = createEvaluationRunner({
    layer: journal.layer,
    platform: admin,
    clock,
    checks: namedChecks,
    async prepare(task, one, version) {
      if (task === 'guard.asset') await putPictures(one);
      const fixed = fixedPrompt(task);
      if (fixed !== null) return fixed(one, startedAt);
      const { closing: _, ...prepared } = (await promptOf(task, one, version)).prepared;
      return prepared;
    },
    async endState(task, one, version) {
      if (task === 'embed.text') return compareVectors(ctx, ports.model, one, version, signal);
      const { answerer, prepared } = await promptOf(task, one, version);
      return runEndState(
        { layer: journal.layer, contracts: prompts.contracts, clock },
        {
          task,
          one,
          version,
          answerer,
          prepared,
          signal,
          ...(task === 'operator.act' ? { onOutcome: (entry) => operatorOutcomes.push(entry) } : {}),
        },
      );
    },
  });
  try {
    const suite = await ctx.asPlatform(({ trx }) =>
      trx
        .selectFrom('eval_runs as r')
        .innerJoin('evaluations as e', 'e.id', 'r.evaluation_id')
        .select('e.task')
        .where('r.id', '=', evalRunId)
        .executeTakeFirst(),
    );
    const runCeilingMicros =
      suite !== undefined && multiTurnTasks.has(suite.task) ? endStateCeilingMicros : ceilingMicros;
    const { won, costMicros } = await runner.run(evalRunId, { ceilingMicros: runCeilingMicros, signal });
    if (operatorOutcomes.length > 0) {
      const stats = falseDoneRate(operatorOutcomes);
      const level = stats.rate >= 0.05 ? 'warn' : 'info';
      ctx.log[level](
        {
          eval_run_id: evalRunId,
          false_done: stats.falseDone,
          eligible: stats.eligible,
          total: stats.total,
          false_done_rate: stats.rate,
        },
        'Operator false-done rate computed',
      );
    }
    ctx.log.info({ eval_run_id: evalRunId, won, cost_micros: costMicros }, 'A comparison is finished');
    return undefined;
  } catch (error) {
    if (error instanceof CallCancelled || signal.aborted) {
      await reopen(ctx, evalRunId);
      throw error;
    }
    if (error instanceof CallFailed && (error.kind === 'rate_limited' || error.kind === 'overloaded')) {
      await reopen(ctx, evalRunId);
      return retryOrGiveUp(clock, startedAt, error);
    }
    const run = await readRun(ctx, evalRunId);
    // Not even its end could be written, so the next try begins with what is kept.
    if (run?.finished_at == null) throw error;
    ctx.log.warn({ eval_run_id: evalRunId, why: run.failed_reason }, 'A comparison could not be finished');
    return undefined;
  }
}

/** The proposals that wait for this run now know how it went. One that is `compared` already only learns the new end. */
const tellProposals = (ctx: JobContext, evalRunId: string, won: boolean) =>
  ctx.asPlatform(async (call) => {
    const waiting = await call.trx
      .selectFrom('learning_proposals')
      .select(['id', 'state', 'comparison_won'])
      .where('eval_run_id', '=', evalRunId)
      .where('state', 'in', ['comparing', 'compared'])
      .orderBy('id')
      .forUpdate()
      .execute();
    for (const { id, state, comparison_won } of waiting) {
      if (state === 'comparing') {
        await ctx.ports.machines.transition(call, {
          table: 'learning_proposals',
          id,
          from: ['comparing'],
          to: 'compared',
          set: { comparison_won: won },
        });
      } else if (comparison_won !== won) {
        await call.trx
          .updateTable('learning_proposals')
          .set({ comparison_won: won })
          .where('id', '=', id)
          .execute();
      }
    }
  });

export default defineJob<Payload>({
  kind: 'eval.run',
  payload,
  async run(ctx, given) {
    if ('instruction_version_id' in given) {
      const { org_id, instruction_version_id: version_id } = given;
      const { catalog, contracts } = ctx.agents;
      try {
        await runBench(ctx, { org_id, version_id }, { catalog, contracts });
      } catch (error) {
        // Tomorrow's budget is for the person to spend: they ask again.
        if (error instanceof CallFailed && error.kind === 'budget') throw new GiveUpError(error.message);
        if (error instanceof CallFailed && (error.kind === 'rate_limited' || error.kind === 'overloaded')) {
          const since = await readBenchStart(ctx, org_id, version_id);
          return retryOrGiveUp(ctx.clock, since, error);
        }
        throw error;
      }
      return undefined;
    }
    const { eval_run_id: id } = given;
    const run = await readRun(ctx, id);
    if (run === undefined) throw new GiveUpError(`There is no run ${id}`);
    if (run.finished_at === null) {
      const wait: Later | undefined = await runSuite(ctx, id, run.candidate, run.created_at);
      if (wait !== undefined) return wait;
    }
    const ended = await readRun(ctx, id);
    // One that failed says nothing about the change. The next run takes its proposals along.
    if (ended?.finished_at != null && ended.failed_reason === null)
      await tellProposals(ctx, id, ended.won === true);
    await (await openJournal({ files: ctx.ports.files, layer: ctx.ports.model }, id)).forget();
    return undefined;
  },
  async gaveUp(ctx, given, error) {
    const why = error instanceof Error ? error.message : String(error);
    if ('instruction_version_id' in given) {
      await failBench(ctx, { org_id: given.org_id, version_id: given.instruction_version_id }, why);
      return;
    }
    const { eval_run_id: id } = given;
    await ctx.asPlatform(({ trx }) =>
      trx
        .updateTable('eval_runs')
        .set({ finished_at: ctx.clock.now(), failed_reason: why.slice(0, 1000) })
        .where('id', '=', id)
        .where('finished_at', 'is', null)
        .execute(),
    );
    await (await openJournal({ files: ctx.ports.files, layer: ctx.ports.model }, id)).forget();
  },
});
