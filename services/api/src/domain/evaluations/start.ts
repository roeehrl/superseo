/** What `evaluation.run` puts side by side, and what it would cost. Chapter 16 section 11.2, chapter 26 section 7. */
import type { AgentTypeKey } from '@superseo/api-contract/manifest/agents';
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import { type InputOf, refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/evaluation';
import { type CandidateVersion, calibratedPairs, type Pair } from '@superseo/llm';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { tasksReading } from '../instructions/platform-gate.ts';
import { activeRoute, routeVersion } from '../models/change.ts';
import { readModelSetting, skipOf } from '../models/providers.ts';
import { readRunning } from './comparisons.ts';
import { comparedWith, liveOf, nameOf, readVersions, type VersionRow, versionOf } from './playbooks.ts';
import { readWaiting, type WaitingProposal } from './proposals.ts';
import { findSuite, refuseOwnSuite, rubricsOf } from './suites.ts';

type RunInput = InputOf<(typeof contracts.operations)['evaluation.run']>;

/** The suite on which a playbook is compared: its instruction layer and its rows are what the Planner plans by. */
export const playbookTask = 'planner.plan' satisfies ModelTaskKey;
/** Each case runs so often (26 section 7.1). */
const repeats = 3;
/** One change may spend at most this on its suites (26 section 7.4). The runner stops there. */
export const ceilingMicros = 5_000_000;

/**
 * One side of a run. The runner knows a side by its instruction layer, and by that the job finds the catalog rows:
 * `playbookOfLayer`. The version of the playbook is kept beside it for the answers that name it.
 */
export interface StartedSide extends CandidateVersion {
  playbook_version_id: string | null;
}

export interface Start {
  task: ModelTaskKey;
  candidate: StartedSide;
  baseline: StartedSide | null;
  broughtCase: string | null;
  cases: number;
  /** What the candidate is, in words. */
  name: string;
  playbook: VersionRow | null;
  instructionVersionId: string | null;
  proposals: WaitingProposal[];
}

const pairName = ({ provider, model }: Pick<Pair, 'provider' | 'model'>) => `${provider} / ${model}`;

/** Whether two sides are the same work asked of the same model. */
const isSameSide = (a: StartedSide, b: Pick<StartedSide, keyof StartedSide & string>) =>
  a.provider === b.provider &&
  a.model === b.model &&
  a.settings.effort === b.settings.effort &&
  a.settings.max_output_tokens === b.settings.max_output_tokens &&
  a.instruction_version_id === b.instruction_version_id &&
  a.playbook_version_id === b.playbook_version_id;

async function readPlaybook(ctx: ReadContext, ref: NonNullable<RunInput['playbook']>) {
  const versions = await readVersions(ctx, ref.product_type);
  const version = versionOf(versions, ref.version);
  if (version.state === 'in_shadow') {
    throw refuse.state('in shadow', 'Stop its shadow run first.', 'playbook.shadow_stop');
  }
  if (version.state === 'retired') {
    throw refuse.state(
      'retired',
      'Save what it said as a new version, and compare that.',
      'playbook.draft_save',
    );
  }
  // One that is live already is run to show that it is good, against the version that served before it.
  return { version, against: version.state === 'live' ? comparedWith(version, versions) : liveOf(versions) };
}

async function readInstruction(ctx: ReadContext, id: string) {
  const version = await ctx.trx
    .selectFrom('instruction_versions as v')
    .innerJoin('instructions as i', 'i.id', 'v.instruction_id')
    .select(['v.id', 'v.version', 'i.layer', 'i.locked', 'i.agent_type', 'i.current_version_id'])
    .where('v.id', '=', id)
    .where('i.org_id', 'is', null)
    .executeTakeFirst();
  if (version === undefined) throw refuse.notFound('version of a platform layer');
  if (version.layer === 'playbook') {
    throw refuse.invalid(
      'instruction_version_id',
      'This is the layer of a playbook. Name the playbook and its version, which has the rows too.',
    );
  }
  return version;
}

/** Everything `evaluation.run` needs, for its question and for itself. It refuses what could only fail. */
export async function readStart(ctx: ReadContext, input: RunInput): Promise<Start> {
  const named = (['route_version', 'pair', 'instruction_version_id', 'playbook'] as const).filter(
    (field) => input[field] !== undefined,
  );
  if (named.length > 1) {
    throw refuse.invalid(
      named[1] as string,
      'One thing is compared at a time, or the result says nothing of it.',
    );
  }
  const task = input.task ?? (input.playbook === undefined ? undefined : playbookTask);
  if (task === undefined) throw refuse.invalid('task', 'Name the task whose suite is run.');
  refuseOwnSuite(task);
  if (input.playbook !== undefined && task !== playbookTask) {
    throw refuse.invalid('task', `A playbook is compared on the suite of ${playbookTask}.`);
  }

  const active = await activeRoute(ctx, task, null);
  const first = active?.pairs[0];
  if (active === null || first === undefined) {
    throw refuse.state('without a route', `No model serves ${task}.`, 'model.route_set');
  }
  const live: StartedSide = {
    ...first,
    route_version: active.version,
    instruction_version_id: null,
    playbook_version_id: null,
  };

  let candidate = live;
  let baseline: StartedSide | null = null;
  let name = `${pairName(live)}, which serves ${task}`;
  let playbook: VersionRow | null = null;
  if (input.playbook !== undefined) {
    const { version, against } = await readPlaybook(ctx, input.playbook);
    playbook = version;
    const sideOf = (row: VersionRow | null): StartedSide => ({
      ...live,
      instruction_version_id: row?.instruction_version_id ?? null,
      playbook_version_id: row?.id ?? null,
    });
    candidate = sideOf(version);
    baseline = sideOf(against);
    name = `the playbook ${nameOf(version)}`;
    if (input.brought_case === undefined) {
      throw refuse.invalid(
        'brought_case',
        'Name the case that this version brought: it has to pass it where the live one does not. Save one first if there is none.',
      );
    }
  } else if (input.instruction_version_id !== undefined) {
    const version = await readInstruction(ctx, input.instruction_version_id);
    if (!tasksReading({ ...version, agent_type: version.agent_type as AgentTypeKey | null }).includes(task)) {
      throw refuse.invalid(
        'task',
        `No call of ${task} has this layer in its prompt, so the two sides would be the same.`,
      );
    }
    candidate = { ...live, instruction_version_id: version.id };
    baseline =
      version.current_version_id === version.id
        ? null
        : { ...live, instruction_version_id: version.current_version_id };
    name = `version ${version.version} of the ${version.locked ? 'safety' : 'base'} layer of ${version.agent_type ?? 'every agent'}`;
  } else if (input.pair !== undefined) {
    const { provider, model, ...settings } = input.pair;
    candidate = { ...live, provider, model, settings, route_version: null };
    name = pairName(candidate);
  } else if (input.route_version !== undefined || input.place > 0) {
    const route =
      input.route_version === undefined
        ? active
        : await routeVersion(ctx, { task, orgId: null, version: input.route_version });
    const pair = route.pairs[input.place];
    if (pair === undefined) {
      throw refuse.invalid(
        'place',
        `Version ${route.version} has ${route.pairs.length} pairs, the first one 0.`,
      );
    }
    candidate = { ...live, ...pair, route_version: route.version };
    name = `${pairName(pair)}, pair ${input.place} of version ${route.version}`;
  }
  if (input.playbook === undefined && input.instruction_version_id === undefined) {
    baseline = isSameSide(candidate, live) ? null : live;
  }

  const setting = await readModelSetting(ctx);
  for (const side of [candidate, ...(baseline === null ? [] : [baseline])]) {
    const { skipped } = skipOf(setting, task, side, ctx.now);
    if (skipped === null || skipped === 'pair_down' || skipped === 'provider_down') continue;
    const why = `${pairName(side)} would not answer: ${skipped.replaceAll('_', ' ')}.`;
    if (side === candidate && input.pair !== undefined) throw refuse.invalid('pair', why);
    throw refuse.state('not able to run', why, 'model.route_get');
  }

  const suite = await findSuite(ctx, task);
  if (suite === null || suite.cases.length === 0) {
    throw refuse.state('without a case', `Save the cases of ${task} first.`, 'evaluation.case_save');
  }
  if (input.brought_case !== undefined) {
    const brought = suite.cases.find(({ key }) => key === input.brought_case);
    if (brought === undefined) {
      throw refuse.invalid('brought_case', `The suite of ${task} has no case ${input.brought_case}.`);
    }
    if (
      playbook !== null &&
      brought.product_type !== null &&
      brought.product_type !== playbook.product_type
    ) {
      throw refuse.invalid('brought_case', `${brought.key} is about another type of product.`);
    }
    if (baseline === null) {
      throw refuse.invalid('brought_case', 'There is nothing to win against: this is what serves now.');
    }
  }
  const calibrated = await calibratedPairs(ctx.trx);
  const untested = [...rubricsOf(suite).keys()].filter((rubric) => !calibrated.has(rubric));
  if (untested.length > 0) {
    throw refuse.state(
      'judged by a rubric that nobody tested',
      `The judge has to agree with a person on 27 of 30 answers for each rubric, and ${untested.length} of this suite did not get there. Save the graded answers to the suite of eval.grade, and run that.`,
      'evaluation.case_save',
    );
  }

  const versionId = playbook?.instruction_version_id ?? input.instruction_version_id ?? null;
  if (input.proposal_ids.length > 0 && playbook === null && versionId === null) {
    throw refuse.invalid(
      'proposal_ids',
      'Name the version of the playbook or of the layer that carries them out.',
    );
  }
  // What serves already is run on its own, and that decides nothing for a proposal.
  if (baseline === null && input.proposal_ids.length > 0) {
    throw refuse.invalid('proposal_ids', 'There is nothing to win against: this is what serves now.');
  }
  const proposals =
    baseline === null || (playbook === null && versionId === null)
      ? []
      : await readWaiting(ctx, {
          named: input.proposal_ids,
          instructionVersionId: versionId,
          playbookVersionId: playbook?.id ?? null,
        });
  if (proposals.length > 0 && input.brought_case === undefined) {
    throw refuse.invalid(
      'brought_case',
      'This version comes from the learning ledger, so it has to win. Name the case that it brought: it has to pass it where the current one does not. Save one first if there is none.',
    );
  }
  const running = (await readRunning(ctx, task)).filter(
    (run) => run.candidate.whole_suite && isSameSide(candidate, run.candidate),
  );
  if (running.length > 0) {
    throw refuse.state('running', 'The same comparison is under way.', 'evaluation.run_get');
  }
  return {
    task,
    candidate,
    baseline,
    broughtCase: input.brought_case ?? null,
    cases: suite.cases.length,
    name,
    playbook,
    instructionVersionId: input.instruction_version_id ?? null,
    proposals,
  };
}

/**
 * What a run would cost: as much for each answer as the last whole run of the suite, or as the last month of live
 * calls of the task. Without either it is the ceiling, at which the runner stops.
 */
export async function estimateCost(
  ctx: ReadContext,
  { task, cases, baseline }: Start,
): Promise<{ micros: number; isKnown: boolean }> {
  const answers = cases * repeats * (baseline === null ? 1 : 2);
  const { rows } = await sql<{ from_run: number | null; from_calls: number | null }>`
    select (
      select e.cost_micros::float8 / (jsonb_array_length(e.case_results) * ${repeats}::int
        * case when e.baseline is null then 1 else 2 end)
      from eval_runs e
      where e.task = ${task} and e.finished_at is not null and e.failed_reason is null
        and jsonb_array_length(e.case_results) > 0
      order by e.finished_at desc limit 1
    ) as from_run, (
      select avg(cost_micros)::float8 from model_calls
      where task = ${task} and outcome = 'ok' and created_at >= ${new Date(ctx.now.getTime() - 30 * 86_400_000)}
    ) as from_calls`.execute(ctx.trx);
  const each = rows[0]?.from_run ?? rows[0]?.from_calls ?? null;
  return each === null
    ? { micros: ceilingMicros, isKnown: false }
    : { micros: Math.min(ceilingMicros, Math.round(each * answers)), isKnown: true };
}
export const answersOf = ({ cases, baseline }: Pick<Start, 'cases' | 'baseline'>) =>
  cases * repeats * (baseline === null ? 1 : 2);
