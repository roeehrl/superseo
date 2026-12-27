/** The platform's own notes about an organization. No route of the main app returns one. 18b section 5.2. */
import type { Wire } from '@superseo/api-contract/ops';
import type { customerNoteSchema } from '@superseo/api-contract/ops/admin/customer';
import type { z } from 'zod';
import type { ReadContext, WriteContext } from '../../context.ts';
import { namesOfPeople } from './team.ts';

export type CustomerNote = Wire<z.output<typeof customerNoteSchema>>;

/** The newest first. */
export async function readNotes(ctx: ReadContext, limit: number): Promise<CustomerNote[]> {
  const rows = await ctx.trx
    .selectFrom('customer_notes')
    .select(['id', 'org_id', 'note', 'added_by', 'created_at'])
    .where('org_id', '=', ctx.orgId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit)
    .execute();
  const names = await namesOfPeople(
    ctx,
    rows.map(({ added_by }) => added_by),
  );
  return rows.map(({ id, org_id, note, added_by, created_at }) => ({
    id,
    org_id,
    note,
    by: names.get(added_by) ?? 'A former member',
    at: created_at,
  }));
}

/** Its text is in the row alone: the event, the audit row and the customer's access log name the note. */
export async function addNote(ctx: WriteContext, note: string): Promise<CustomerNote> {
  const { identity_id } = ctx.who;
  if (identity_id === null) throw new Error('A note is written by a person of the platform or their agent');
  const row = await ctx.trx
    .insertInto('customer_notes')
    .values({ id: ctx.ids.next(), org_id: ctx.orgId, note, added_by: identity_id, created_at: ctx.now })
    .returning(['id', 'org_id', 'created_at'])
    .executeTakeFirstOrThrow();
  ctx.record({ kind: 'customer_note', id: row.id });
  const names = await namesOfPeople(ctx, [identity_id]);
  return { id: row.id, org_id: row.org_id, note, by: names.get(identity_id) ?? '', at: row.created_at };
}
