/**
 * What was deleted for good, kept beside the backups. A backup of the night before still holds what an owner had
 * deleted since, so a restore would bring it back. The approval of the deletion is gone then too: it was in the
 * same database. Chapter 25 section 8, chapter 24 section 13.
 *
 *   askedDeletion(ctx, job)       what was approved
 *   noteDeletion(ctx, noted)      before it is carried out
 *   repeatDeletions(ctx)          after a restore: `restore.reconcile` calls it before anything goes out
 *
 * A note holds ids, a moment and the name of a class of data, and nothing of what was deleted. The store cannot be
 * listed, so a note is found by its key: the restored database knows its organizations, and one that it does not
 * know has nothing to delete.
 */
import {
  type DataClass,
  dataClassSchema,
  dataDeletionSchema,
  organizationDeletionSchema,
} from '@superseo/api-contract/ops/main/org';
import type { FileStore } from '@superseo/api-contract/ports';
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { forgetCustomer } from './customer.ts';

export type AskedDeletion =
  | { readonly of: 'organization'; readonly operation: 'org.delete' | 'customer.delete' }
  /** What was there at that moment, which is what the owner was shown. */
  | { readonly of: DataClass; readonly made_until: Date };

/** Null: nobody approved it, or a run before this one deleted the approval with the organization. */
export async function askedDeletion(
  ctx: Pick<JobContext, 'inOrg' | 'asPlatform'>,
  { org_id, approval_id }: { readonly org_id: string; readonly approval_id: string },
): Promise<AskedDeletion | null> {
  const own = await ctx.inOrg(org_id, ({ trx }) =>
    trx
      .selectFrom('approvals')
      .select(['operation', 'payload', 'created_at'])
      .where('org_id', '=', org_id)
      .where('id', '=', approval_id)
      .where('operation', 'in', ['org.delete', 'org.data_delete'])
      .where('used_at', 'is not', null)
      .executeTakeFirst(),
  );
  if (own?.operation === 'org.delete') {
    organizationDeletionSchema.parse(own.payload);
    return { of: 'organization', operation: 'org.delete' };
  }
  if (own !== undefined) {
    return { of: dataDeletionSchema.parse(own.payload).data_class, made_until: own.created_at };
  }
  const platform = await ctx.asPlatform(({ trx }) =>
    trx
      .selectFrom('platform_approvals')
      .select('id')
      .where('id', '=', approval_id)
      .where('org_id', '=', org_id)
      .where('operation', '=', 'customer.delete')
      .where('used_at', 'is not', null)
      .executeTakeFirst(),
  );
  return platform === undefined ? null : { of: 'organization', operation: 'customer.delete' };
}

const noteSchema = z.discriminatedUnion('deletes', [
  z.strictObject({
    deletes: z.literal('organization'),
    org_id: z.uuid(),
    approval_id: z.uuid(),
    operation: z.enum(['org.delete', 'customer.delete']),
    noted_at: z.iso.datetime(),
  }),
  z.strictObject({
    deletes: z.literal('data_class'),
    org_id: z.uuid(),
    approval_id: z.uuid(),
    data_class: dataClassSchema,
    made_until: z.iso.datetime(),
    noted_at: z.iso.datetime(),
  }),
]);
export type DeletionNote = z.output<typeof noteSchema>;

export const organizationNoteKey = (orgId: string): string => `deletions/${orgId}/organization.json`;
export const classNoteKey = (orgId: string, of: DataClass, number: number): string =>
  `deletions/${orgId}/${of}/${number}.json`;

async function readNote(store: FileStore, key: string): Promise<DeletionNote | null> {
  const file = await store.get(key);
  if (file === null) return null;
  const parts: Uint8Array[] = [];
  for await (const part of file.body) parts.push(part);
  return noteSchema.parse(JSON.parse(Buffer.concat(parts).toString('utf8')));
}

const writeNote = (store: FileStore, key: string, note: DeletionNote) =>
  store.put({
    key,
    body: new TextEncoder().encode(`${JSON.stringify(note)}\n`),
    content_type: 'application/json',
  });

/** Written once for each approval, and never over another one. */
export async function noteDeletion(
  { backups, clock }: Pick<JobContext, 'backups' | 'clock'>,
  job: { readonly org_id: string; readonly approval_id: string },
  asked: AskedDeletion,
): Promise<void> {
  const about = { org_id: job.org_id, approval_id: job.approval_id, noted_at: clock.now().toISOString() };
  if (asked.of === 'organization') {
    const key = organizationNoteKey(job.org_id);
    if ((await readNote(backups, key)) !== null) return;
    await writeNote(backups, key, { deletes: 'organization', operation: asked.operation, ...about });
    return;
  }
  for (let number = 1; ; number += 1) {
    const key = classNoteKey(job.org_id, asked.of, number);
    const there = await readNote(backups, key);
    if (there?.approval_id === job.approval_id) return;
    if (there !== null) continue;
    await writeNote(backups, key, {
      deletes: 'data_class',
      data_class: asked.of,
      made_until: asked.made_until.toISOString(),
      ...about,
    });
    return;
  }
}

/** The notes of one organization. Of a class the last moment counts: what was there before it is gone. */
async function notesOf(store: FileStore, orgId: string): Promise<DeletionNote[]> {
  const whole = await readNote(store, organizationNoteKey(orgId));
  if (whole !== null) return [whole];
  const notes: DeletionNote[] = [];
  for (const of of dataClassSchema.options) {
    let last: Extract<DeletionNote, { deletes: 'data_class' }> | null = null;
    for (let number = 1; ; number += 1) {
      const note = await readNote(store, classNoteKey(orgId, of, number));
      if (note?.deletes !== 'data_class') break;
      if (last === null || note.made_until > last.made_until) last = note;
    }
    if (last !== null) notes.push(last);
  }
  return notes;
}

export interface Repeated {
  readonly organizations: number;
  readonly rows: number;
}

/**
 * Deletes the rows again that a restored database has back. Their files went for good the first time, because files
 * are in no backup. A second run finds nothing, so `restore.reconcile` may run again.
 */
export async function repeatDeletions(
  ctx: Pick<JobContext, 'asSystem' | 'asPlatform' | 'organizationIds' | 'backups' | 'signal' | 'log'>,
): Promise<Repeated> {
  let organizations = 0;
  let rows = 0;
  for (const orgId of await ctx.organizationIds()) {
    ctx.signal.throwIfAborted();
    for (const note of await notesOf(ctx.backups, orgId)) {
      if (note.deletes === 'organization') {
        const { operation, approval_id } = note;
        await forgetCustomer(ctx, orgId);
        const done = await ctx.asSystem((trx) =>
          sql<{ deleted: boolean }>`
            select app.delete_organization(${orgId}, ${operation}, ${approval_id}) as deleted`.execute(trx),
        );
        if (done.rows[0]?.deleted === true) organizations += 1;
      } else {
        const { data_class, made_until } = note;
        const done = await ctx.asSystem((trx) =>
          sql<{ row_count: string }>`
            select row_count from app.delete_data(${orgId}, ${data_class}, ${made_until})`.execute(trx),
        );
        rows += done.rows.reduce((sum, { row_count }) => sum + Number(row_count), 0);
      }
    }
  }
  ctx.log.info({ organizations, rows }, 'What had been deleted before the restore is deleted again');
  return { organizations, rows };
}
