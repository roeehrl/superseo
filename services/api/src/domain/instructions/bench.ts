/** The test bench: a version beside the current one, on the organization's own saved cases. Chapter 16 section 8. */
import { agentType, agentTypeKeys, ownSubagentTypes } from '@superseo/api-contract/manifest/agents';
import { type ModelTaskKey, modelTaskSchema } from '@superseo/api-contract/manifest/model-tasks';
import type { OutputOf } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/instruction';
import type { InstructionTest } from '@superseo/api-contract/ops/main/instruction';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { groupBy } from './group.ts';
import { entryOf, type LayerRow } from './layers.ts';

export type TestBench = NonNullable<
  OutputOf<(typeof contracts)['operations']['instruction.version_list']>['test_bench']
>;

/** 16 section 8: with fewer saved cases for a task there is no test of it. */
export const neededCases = 3;
/** 16 section 11: how often each side answers each case. */
export const testRepeats = 3;
const costWindowDays = 30;

export interface SavedCase {
  readonly id: string;
  readonly task: ModelTaskKey;
  readonly name: string;
}

/** What of a layer says who reads it. */
export type TestedLayer = Pick<LayerRow, 'layer' | 'locked' | 'agent_type'>;

/** The types of the platform whose prompt has a layer: each spec of chapter 22 says which layers its agent gets. */
const readersOf = (number: number) =>
  agentTypeKeys
    .map(agentType)
    .filter(({ instruction_layers }) => (instruction_layers as readonly number[]).includes(number));

/**
 * The tasks whose prompt has the layer, so that a case of theirs says something about it. An own type reads its own
 * role layer, and beside it what the type that it stands on reads.
 */
async function tasksOf(ctx: ReadContext, layer: TestedLayer): Promise<ReadonlySet<ModelTaskKey>> {
  if (layer.layer === 'role') {
    return new Set(
      layer.agent_type === null ? [ownSubagentTypes.model_task] : agentType(layer.agent_type).model_tasks,
    );
  }
  const readers = readersOf(entryOf(layer).number);
  const own = await ctx.trx
    .selectFrom('agents')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'custom')
    .where('removed_at', 'is', null)
    .where(
      'agent_type',
      'in',
      readers.map(({ key }) => key),
    )
    .limit(1)
    .executeTakeFirst();
  return new Set([
    ...readers.flatMap(({ model_tasks }): readonly ModelTaskKey[] => model_tasks),
    ...(own === undefined ? [] : [ownSubagentTypes.model_task]),
  ]);
}

/** The tasks that read some layer of the organization. A case of another could never test anything. */
export const testedTasks: ReadonlySet<ModelTaskKey> = new Set([
  ...[4, 5, 6, 7].flatMap(readersOf).flatMap(({ model_tasks }): readonly ModelTaskKey[] => model_tasks),
  ownSubagentTypes.model_task,
]);

/** How many cases each task has, and whether they are enough for a test. */
export const countTasks = (cases: readonly Pick<SavedCase, 'task'>[]) =>
  [...groupBy(cases, ({ task }) => task)].map(([task, own]) => ({
    task,
    cases: own.length,
    is_enough: own.length >= neededCases,
  }));

/** The saved cases that a version of this layer would be run on, in the order in which they were saved. */
export async function casesFor(ctx: ReadContext, layer: TestedLayer): Promise<SavedCase[]> {
  const tasks = await tasksOf(ctx, layer);
  const rows = await ctx.trx
    .selectFrom('instruction_cases')
    .select(['id', 'task', 'name'])
    .where('org_id', '=', ctx.orgId)
    .orderBy('task')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  return rows.flatMap(({ id, task, name }) => {
    const known = modelTaskSchema.safeParse(task).data;
    return known === undefined || !tasks.has(known) ? [] : [{ id, task: known, name }];
  });
}

/** The cases of the tasks that have enough of them. */
export function testable(cases: readonly SavedCase[]): SavedCase[] {
  const counts = groupBy(cases, ({ task }) => task);
  return cases.filter(({ task }) => (counts.get(task)?.length ?? 0) >= neededCases);
}

/** The most that one answer of a task may cost: the budget of the dearest agent's step that makes it. */
function mostFor(task: ModelTaskKey): number {
  const agents = agentTypeKeys.map(agentType).filter(({ model_tasks }) => model_tasks.includes(task));
  const of = agents.length === 0 ? agentTypeKeys.map(agentType) : agents;
  return Math.max(...of.map(({ budget }) => Math.ceil(budget.budget_micros / budget.max_steps)));
}

/** What a run on these cases would cost: what the organization paid for a call of each task lately. */
export async function estimateCost(
  ctx: ReadContext,
  cases: readonly SavedCase[],
  sides: 1 | 2,
): Promise<{ micros: number; is_known: boolean }> {
  if (cases.length === 0) return { micros: 0, is_known: true };
  const since = new Date(ctx.now.getTime() - costWindowDays * 86_400_000);
  const { rows } = await sql<{ task: string; cost: string }>`
    select task, avg(cost_micros) as cost from model_calls
    where org_id = ${ctx.orgId} and task = any(${[...new Set(cases.map(({ task }) => task))]}::text[])
      and created_at >= ${since} and outcome = 'ok' and not is_shadow
    group by task`.execute(ctx.trx);
  const paid = new Map(rows.map(({ task, cost }) => [task, Number(cost)]));
  const micros = cases.reduce((sum, { task }) => sum + (paid.get(task) ?? mostFor(task)), 0);
  return {
    micros: Math.ceil(micros * testRepeats * sides),
    is_known: cases.every(({ task }) => paid.has(task)),
  };
}

const tooFew = (cases: readonly SavedCase[]): string =>
  cases.length === 0
    ? 'No case is saved for a task that reads this layer. A task needs three.'
    : `No task that reads this layer has three saved cases yet.`;

/** What the test bench would do with a draft of this layer. It says the cost before anything runs. */
export async function describeBench(ctx: ReadContext, layer: LayerRow): Promise<TestBench> {
  const cases = await casesFor(ctx, layer);
  const run = testable(cases);
  const cost = await estimateCost(ctx, run, layer.current_version_id === null ? 1 : 2);
  return {
    can_run: run.length > 0,
    why_not: run.length > 0 ? null : tooFew(cases),
    tasks: countTasks(cases),
    needed_cases: neededCases,
    cases: run.length,
    estimated_cost_micros: run.length > 0 ? cost.micros : null,
    is_cost_known: run.length > 0 && cost.is_known,
  };
}

/**
 * Queues a run of a version beside the one it is held against, on these cases. The job `eval.run` writes the end into
 * the version. It informs a person and is no gate (16 section 8).
 */
export async function startTest(
  ctx: WriteContext,
  versionId: string,
  against: InstructionTest['against'],
  cases: readonly SavedCase[],
): Promise<{ estimated_cost_micros: number }> {
  const cost = await estimateCost(ctx, cases, against === null ? 1 : 2);
  const test: InstructionTest = {
    state: 'running',
    started_at: ctx.now.toISOString(),
    finished_at: null,
    against,
    cases: [...cases],
    repeats: testRepeats,
    estimated_cost_micros: cost.micros,
    cost_micros: null,
    duration_ms: null,
    results: [],
    failed_reason: null,
    failed_run_id: null,
  };
  await ctx.trx
    .updateTable('instruction_versions')
    .set({ test_result: json(test), tested_at: null })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', versionId)
    .execute();
  await ctx.enqueue({
    kind: 'eval.run',
    payload: { instruction_version_id: versionId },
    key: `eval.run:${versionId}`,
  });
  return { estimated_cost_micros: cost.micros };
}
