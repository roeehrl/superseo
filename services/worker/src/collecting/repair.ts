/** Closes open repair tasks on a metric source once it reads again. Chapter 15 section 18. */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';

const kind = 'measure.repair';

export async function repaired(
  call: PortCall<Trx>,
  { source }: { readonly source: { readonly id: string } },
): Promise<void> {
  const tasks = await call.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('record_kind', '=', 'metric_source')
    .where('record_id', '=', source.id)
    .where('kind', '=', kind)
    .where('state', '=', 'needs_person')
    .execute();
  for (const { id } of tasks) {
    await follow(actOf(call), 'tasks', id, { from: ['needs_person'], to: 'done', event: 'task.done' });
  }
}
