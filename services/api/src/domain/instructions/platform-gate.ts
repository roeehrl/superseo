/**
 * What a version of a platform layer has to have shown before it serves: its comparison on the suite of every task
 * that reads the layer, one of them won, and for the base of a role a run beside the live version on real requests.
 * Chapter 16 sections 11.2 and 11.3, chapter 26 section 7.4.
 */
import { agentType, agentTypeKeys } from '@superseo/api-contract/manifest/agents';
import type { ModelTaskKey } from '@superseo/api-contract/manifest/model-tasks';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { platformGateSchema } from '@superseo/api-contract/ops/admin/instruction';
import { fewestGraded, summarizeShadow } from '@superseo/llm';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import {
  describeRuns,
  gateOf,
  type RunRow,
  readMustPass,
  readRuns,
  runRows,
} from '../evaluations/comparisons.ts';
import { canBeShadowed } from '../models/promotion.ts';

export type PlatformGate = Wire<z.output<typeof platformGateSchema>>;

interface GatedLayer {
  readonly locked: boolean;
  readonly agent_type: (typeof agentTypeKeys)[number] | null;
}
interface GatedVersion {
  readonly id: string;
  readonly eval_run_id: string | null;
}

/** The tasks whose prompt has the layer: those of its agent, or of every agent for the layer that all of them read. */
export const tasksReading = ({ agent_type }: GatedLayer): ModelTaskKey[] => [
  ...new Set(
    (agent_type === null ? agentTypeKeys : [agent_type]).flatMap(
      (type): readonly ModelTaskKey[] => agentType(type).model_tasks,
    ),
  ),
];

/** The version of a platform layer that `model.shadow_start` tries beside the one that serves. */
export async function candidateLayer(
  ctx: ReadContext,
  id: string,
  task: ModelTaskKey,
): Promise<{ id: string; name: string }> {
  const field = 'instruction_version_id';
  const row = await ctx.trx
    .selectFrom('instruction_versions as v')
    .innerJoin('instructions as i', 'i.id', 'v.instruction_id')
    .select(['v.id', 'v.version', 'v.state', 'i.layer', 'i.locked', 'i.agent_type'])
    .where('v.id', '=', id)
    .where('i.org_id', 'is', null)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('version of a platform layer');
  if (row.layer === 'playbook') {
    throw refuse.invalid(
      field,
      'This is the layer of a playbook, whose versions playbook.shadow_start tries.',
    );
  }
  if (row.locked) {
    throw refuse.invalid(field, 'A safety layer goes live on its suites alone, with no shadow run.');
  }
  if (row.state === 'current' || row.state === 'superseded') {
    throw refuse.state(
      row.state,
      'A candidate is a version that did not go live yet.',
      'instruction.draft_save',
    );
  }
  const layer = { locked: row.locked, agent_type: row.agent_type as GatedLayer['agent_type'] };
  if (!tasksReading(layer).includes(task)) {
    throw refuse.invalid('task', `No call of ${task} has this layer in its prompt.`);
  }
  return { id: row.id, name: `the base of ${row.agent_type ?? 'every agent'}, version ${row.version}` };
}

/** The newest run about each version for each task. An older one says nothing: the version was asked again since. */
async function newestRuns(ctx: ReadContext, ids: readonly string[]): Promise<ReadonlyMap<string, RunRow>> {
  if (ids.length === 0) return new Map();
  const about = sql<string>`e.candidate ->> 'instruction_version_id'`;
  const runs = readRuns(
    await runRows(ctx)
      .where(about, 'in', [...ids])
      .orderBy('e.created_at')
      .orderBy('e.id')
      .execute(),
  );
  return new Map(runs.map((run) => [`${run.candidate.instruction_version_id} ${run.task}`, run]));
}

/** Why its shadow runs do not carry a version of a base, or null: the same measure as that of a route. */
async function shadowLacks(ctx: ReadContext, layer: GatedLayer, id: string): Promise<string | null> {
  // 16 section 11.3 asks it of the base. Where no call of the agent may be sampled there is nothing to run beside.
  if (layer.locked || !tasksReading(layer).some(canBeShadowed)) return null;
  const ended = await ctx.trx
    .selectFrom('shadow_runs')
    .select('id')
    .where('candidate_instruction_version_id', '=', id)
    .where('ended_at', 'is not', null)
    .orderBy('started_at', 'desc')
    .orderBy('id')
    .execute();
  if (ended.length === 0) return 'It never ran beside the live version on real requests';
  let most = 0;
  for (const run of ended) {
    const { verdict, graded } = await summarizeShadow(ctx.trx, run.id);
    if (verdict === 'lost') return 'It lost its shadow run';
    if (verdict !== 'too_few') return null;
    most = Math.max(most, graded);
  }
  return `Its shadow run has ${most} graded requests, and it takes ${fewestGraded}`;
}

/** The same reason for several tasks is said once, with their names. */
function wordsOf(lacking: readonly { task: string; why: string | null }[]): string[] {
  const tasks = new Map<string, string[]>();
  for (const { task, why } of lacking) tasks.set(why ?? '', [...(tasks.get(why ?? '') ?? []), task]);
  return [...tasks].map(([why, of]) => `${why} (${of.join(', ')})`);
}

/** The gate of each version. `currentVersionId` is what serves now, which the other side of a run has to have been. */
export async function platformGates(
  ctx: ReadContext,
  layer: GatedLayer,
  versions: readonly GatedVersion[],
  currentVersionId: string | null,
): Promise<ReadonlyMap<string, PlatformGate>> {
  const runs = await newestRuns(
    ctx,
    versions.map(({ id }) => id),
  );
  const mustPass = await readMustPass(ctx, [...runs.values()]);
  const refs = new Map((await describeRuns(ctx, [...runs.values()])).map((ref) => [ref.id, ref]));
  const gates = new Map<string, PlatformGate>();
  for (const { id, eval_run_id } of versions) {
    const suites = tasksReading(layer).map((task) => {
      const run = runs.get(`${id} ${task}`);
      const gate = gateOf(
        run,
        {
          isAbout: (candidate) => candidate.instruction_version_id === id,
          // The case that a change brought is one of one suite. On the others it has to be no worse.
          mustWin: run !== undefined && run.won !== null,
          isAgainstLive: (baseline) => (baseline?.instruction_version_id ?? null) === currentVersionId,
        },
        mustPass,
        ctx.now,
      );
      return { task, ...gate, eval_run_id: run?.id ?? null, is_won: run?.won === true };
    });
    const lacking = suites.filter(({ is_met }) => !is_met);
    const why = wordsOf(lacking);
    const isWon = suites.some(({ is_won }) => is_won);
    // Said only where nothing else is left: a suite that is still to be run can be the one that it wins.
    if (lacking.length === 0 && !isWon) {
      why.push('It passed every suite and won none: name the case that it brought');
    }
    const lacksShadow = await shadowLacks(ctx, layer, id);
    if (lacksShadow !== null) why.push(lacksShadow);
    const held = suites.flatMap(({ is_met, holds_until }) => (is_met && holds_until ? [holds_until] : []));
    gates.set(id, {
      is_met: why.length === 0,
      why: why.length === 0 ? null : why.join('. '),
      can_be_overridden: why.length > 0 && lacking.every((one) => one.can_be_overridden),
      holds_until: held.length === 0 ? null : new Date(Math.min(...held.map((until) => until.getTime()))),
      comparison: refs.get(eval_run_id ?? '') ?? null,
      suites,
      lacks_shadow_run: lacksShadow !== null,
    });
  }
  return gates;
}
