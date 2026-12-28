/** The dated marks that a collector leaves on the numbers. Chapter 15 sections 3, 5 and 18. */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';

export interface MarkToWrite {
  /** Null: on every product of the organization. */
  readonly product_id: string | null;
  /** `gap`: days that nobody read. `source_break`: the source changed what it counts. */
  readonly kind: 'gap' | 'source_break';
  /** The word of a collector, a metric or a dimension's value. `''`: everything. */
  readonly subject: string;
  readonly starts_on: string;
  /** Left out: it still goes on, or it is one moment. */
  readonly ends_on?: string | null;
  /** Who writes it: the kind of the job. */
  readonly source: string;
  readonly note: string;
}

/** Writes a mark once. The same one with another end or another note is brought up to date. */
export async function annotate(call: PortCall<Trx>, mark: MarkToWrite): Promise<void> {
  const { product_id, kind, subject, starts_on, ends_on = null, source, note } = mark;
  const { trx, orgId } = call;
  if (orgId === null) throw new Error('A mark on the numbers belongs to an organization');
  const found = await trx
    .updateTable('annotations')
    .set({ ends_on, note })
    .where('org_id', '=', orgId)
    .where('product_id', 'is not distinct from', product_id)
    .where('kind', '=', kind)
    .where('subject', '=', subject)
    .where('starts_on', '=', starts_on)
    .where('source', '=', source)
    .returning('id')
    .execute();
  if (found.length > 0) return;
  await trx
    .insertInto('annotations')
    .values({ org_id: orgId, product_id, kind, subject, starts_on, ends_on, source, note })
    .execute();
}
