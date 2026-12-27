/** What these jobs ask of a person: one task for a record while it is open, and done when its cause is over. */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';

export async function closeTasks(
  call: PortCall<Trx>,
  record: { readonly kind: string; readonly id: string },
  kinds: readonly TaskKind[],
): Promise<void> {
  const tasks = await call.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', call.orgId)
    .where('record_kind', '=', record.kind)
    .where('record_id', '=', record.id)
    .where('kind', 'in', [...kinds])
    .where('state', '=', 'needs_person')
    .execute();
  for (const { id } of tasks) {
    await follow(actOf(call), 'tasks', id, { from: ['needs_person'], to: 'done', event: 'task.done' });
  }
}
