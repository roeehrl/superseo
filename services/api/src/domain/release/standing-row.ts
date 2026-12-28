/**
 * The one place that writes an approval row of the kind `standing`. The release step alone imports it, so
 * that nothing else can make one: no operation takes its fields.
 */
import type { Desk } from './desk.ts';
import { mayBeReleased } from './inside.ts';
import { useBy } from './payload.ts';
import {
  type ApprovalRow,
  itemColumns,
  type Reading,
  readingColumns,
  recordsLeave,
  type StoredItem,
} from './rows.ts';
import type { StandingRow } from './standing-stop.ts';

export async function bornReleased(
  desk: Desk,
  released: {
    readonly item: StoredItem;
    readonly hash: string;
    readonly operation: string;
    readonly standing: StandingRow;
    readonly leaves_at: Date;
    readonly reading: Reading | null;
  },
): Promise<ApprovalRow> {
  const { item, hash, operation, standing, leaves_at } = released;
  if (!mayBeReleased(operation)) throw new Error(`${operation} is never released under a standing approval`);
  const row = await desk.trx
    .insertInto('approvals')
    .values({
      ...itemColumns(desk, item, hash, operation),
      kind: 'standing',
      standing_approval_id: standing.id,
      state: 'approved',
      ...readingColumns({ ...released.reading, said: 'agreed' }),
      leaves_at,
      use_by: useBy(item.payload, leaves_at),
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await desk.trx
    .updateTable('standing_approvals')
    .set({ miss_streak: 0 })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', standing.id)
    .execute();
  await desk.call.emit({
    name: 'standing.released',
    record: { kind: 'approval', id: row.id },
    product_id: row.product_id,
    state_after: 'approved',
    params: { approval_id: row.id, standing_approval_id: standing.id },
  });
  await recordsLeave(desk, row);
  return row;
}
