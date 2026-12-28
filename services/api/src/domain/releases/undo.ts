/** Undoing one decision that was taken by default, around `domain/machines/undo-decision.ts`. Chapter 21 section 26. */
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { MachinePort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { findLesson, takeOut } from '../instructions/index.ts';
import { decisionName, decisionRecords } from '../machines/decision-records.ts';
import { undoDecision } from '../machines/index.ts';
import type { Values } from '../machines/side-fields.ts';
import { type DecisionRef, decidersOf, decisionId, readDecisionId } from './decisions.ts';

/** How many of the runs that used a lesson are named. All of them are counted. */
const namedRuns = 50;

function refOf(input: MainInput<'decision.undo'>): DecisionRef {
  const { decision_id, record_kind, record_id } = input;
  if (decision_id !== undefined) {
    if (record_kind !== undefined || record_id !== undefined) {
      throw refuse.invalid('decision_id', 'Give the id of the decision or its record, not both.');
    }
    return readDecisionId(decision_id);
  }
  if (record_kind === undefined || record_id === undefined) {
    throw refuse.invalid('decision_id', 'Give the id of a decision, as decision.list answers it.');
  }
  return { record_kind, record_id, question_id: null };
}

/** The undo takes the machines as a port. A handler reaches them through its context, which names the event. */
const machinesOf = (ctx: WriteContext): MachinePort<Trx> => ({
  transition: (_call, change) => ctx.transition(change),
  created: (_call, made) => ctx.created(made),
});

async function findRecord(ctx: ReadContext, { record_kind, record_id }: DecisionRef): Promise<Values> {
  const { table } = decisionRecords[record_kind];
  const { rows } = await sql<Record<string, unknown>>`
    select * from ${sql.table(table)} where org_id = ${ctx.orgId} and id = ${record_id}`.execute(ctx.trx);
  const [row] = rows;
  if (row === undefined) throw refuse.notFound(record_kind.replaceAll('_', ' '));
  ctx.inScope(row.product_id as string | null);
  return row;
}

/** The runs that started with the instructions that held a lesson. What they wrote is not withdrawn. */
async function runsWith(ctx: ReadContext, versionId: unknown) {
  if (typeof versionId !== 'string') return { count: 0, runs: [] };
  const used = ctx.trx
    .selectFrom('runs')
    .where('org_id', '=', ctx.orgId)
    .where(sql<boolean>`instruction_version_ids @> array[${versionId}]::uuid[]`)
    .$if(ctx.productId !== null, (query) => query.where('product_id', '=', ctx.productId));
  const { count } = await used
    .select(({ fn }) => fn.countAll<string>().as('count'))
    .executeTakeFirstOrThrow();
  const runs = await used
    .select(['id', 'agent_type', 'created_at'])
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .limit(namedRuns)
    .execute();
  return { count: Number(count), runs };
}

export async function undo(
  ctx: WriteContext,
  input: MainInput<'decision.undo'>,
): Promise<Wire<MainData<'decision.undo'>>> {
  const ref = refOf(input);
  const { record_kind, record_id } = ref;
  const { table } = decisionRecords[record_kind];
  const before = await findRecord(ctx, ref);
  const used_by = await runsWith(ctx, record_kind === 'org_lesson' ? before.instruction_version_id : null);
  const lesson = record_kind === 'org_lesson' ? await findLesson(ctx, record_id, true) : null;
  const { state, cancelled_task_ids } = await undoDecision(ctx.port, machinesOf(ctx), ref);
  if (lesson !== null) await takeOut(ctx, lesson);
  if (record_kind === 'revision' && input.reason !== undefined) {
    await ctx.trx
      .updateTable('revisions')
      .set({ undo_reason: input.reason })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', record_id)
      .execute();
  }
  const cancelled_tasks =
    cancelled_task_ids.length === 0
      ? []
      : await ctx.trx
          .selectFrom('tasks')
          .select(['id', 'title'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', [...cancelled_task_ids])
          .orderBy('title')
          .orderBy('id')
          .execute();
  const title = decisionName(table, before);
  const product_id = (before.product_id ?? null) as string | null;
  ctx.record({ kind: record_kind, id: record_id, name: title, product_id });
  ctx.audit({
    ...(input.reason === undefined ? {} : { reason: input.reason }),
    details: { state_before: before.state, state_after: state, cancelled_tasks: cancelled_tasks.length },
  });
  return {
    id: decisionId(ref),
    record_kind,
    record_id,
    title,
    product_id,
    record_state: state,
    decided_by: (await decidersOf(ctx, [ref]))(ref),
    cancelled_tasks,
    used_by,
  };
}
