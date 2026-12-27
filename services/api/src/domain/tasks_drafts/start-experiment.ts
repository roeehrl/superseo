/** An experiment that a person started by hand in the store's console. Chapter 11 section 5.3, 21 section 25. */
import { refuse } from '@superseo/api-contract/ops';
import type { TaskProof } from '@superseo/api-contract/ops/main/task';
import type { WriteContext } from '../../context.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import type { TaskRow } from './tasks.ts';

/** Whether a person said yes to the start of this very experiment. Chapter 11 section 5.3. */
async function isReleased(
  ctx: WriteContext,
  { id, start_approval_id }: { readonly id: string; readonly start_approval_id: string | null },
): Promise<boolean> {
  const given = await ctx.trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('state', 'in', ['approved', 'used'])
    .where((eb) =>
      eb.or([
        ...(start_approval_id === null ? [] : [eb('id', '=', start_approval_id)]),
        eb.and([
          eb('operation', '=', 'store.experiment_start'),
          eb('record_kind', '=', 'store_experiment'),
          eb('record_id', '=', id),
        ]),
      ]),
    )
    .limit(1)
    .executeTakeFirst();
  return given !== undefined;
}

/** Answers the proof to keep. Null: the task asks for something else about its experiment. */
export async function startExperiment(
  ctx: WriteContext,
  task: TaskRow,
  proof: TaskProof | undefined,
): Promise<TaskProof | null> {
  const experiment = await ctx.trx
    .selectFrom('store_experiments')
    .select(['id', 'state', 'start_approval_id'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', task.product_id)
    .where((eb) =>
      task.record_kind === 'store_experiment' ? eb('id', '=', task.record_id) : eb('task_id', '=', task.id),
    )
    .orderBy('created_at', 'desc')
    .limit(1)
    .forUpdate()
    .executeTakeFirst();
  if (experiment?.state !== 'waiting_release') {
    if (task.queue_group === 'unblock') return null;
    if (experiment === undefined) throw refuse.notFound('store experiment');
    throw refuse.state(
      experiment.state.replaceAll('_', ' '),
      'Its experiment does not wait to be started.',
      'store.experiment_get',
    );
  }
  if (task.route !== 'by_hand')
    throw refuse.state('waiting release', 'The platform starts this one itself.', 'store.experiment_get');
  if (!(await isReleased(ctx, experiment)))
    throw refuse.state(
      'waiting release',
      'Nobody said yes to its start yet. It is started in the console after that.',
      'approval.list',
    );
  if (proof === undefined || !('started_on' in proof))
    throw refuse.invalid('proof', "Give in `started_on` the day it was started in the store's console.");
  const { started_on } = proof;
  const zone = await zoneOf(ctx.trx, ctx.orgId);
  if (started_on > localTime(ctx.now, zone).date)
    throw refuse.invalid('proof', 'The day is in the future. Close the task once it has started.');
  if (started_on < localTime(task.created_at, zone).date)
    throw refuse.invalid('proof', 'The day is before this task was made.');
  const at = new Date(`${started_on}T00:00:00Z`);
  await ctx.transition({
    table: 'store_experiments',
    id: experiment.id,
    from: ['waiting_release'],
    to: 'running',
    set: { started_at: at > ctx.now ? ctx.now : at },
  });
  return proof;
}
