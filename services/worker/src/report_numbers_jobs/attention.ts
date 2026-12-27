/** A source that a person has to mend: one task while it is open, and it is done when the source reads again. */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { raiseTask } from '@superseo/api/machines';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { CollectorRun } from '../collecting/index.ts';

const kind = 'measure.repair';

export const askForRepair = (
  call: PortCall<Trx>,
  { product_id, source }: Pick<CollectorRun, 'product_id' | 'source'>,
  { title, reason }: { readonly title: string; readonly reason: string },
): Promise<string | null> =>
  raiseTask(call, { product_id, kind, title, reason, record: { kind: 'metric_source', id: source.id } });

export async function repaired(call: PortCall<Trx>, { source }: Pick<CollectorRun, 'source'>): Promise<void> {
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
