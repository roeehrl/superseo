/** The rows of `files` as the lists show them, and what a deletion of one looks at. Chapter 27 section 17. */
import type { FileState } from '@superseo/api-contract/manifest/machines/file';
import { refuse } from '@superseo/api-contract/ops';
import { type RawBuilder, sql } from 'kysely';
import type { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { type FileKind, type FoundFile, readableFiles } from '../../files/index.ts';

/**
 * The product whose data a row of `files` holds. The file of a repeating export names it in what it holds, a
 * trace has that of its run, and the text of a mail that of its lead.
 */
export const productOfFile: RawBuilder<string | null> = sql<string | null>`coalesce(
  files.product_id::text,
  files.holds ->> 'product_id',
  (select r.product_id::text from runs r where r.org_id = files.org_id and r.id = files.run_id),
  (select l.product_id::text from mail_messages m
    join mail_threads h on h.org_id = m.org_id and h.id = m.thread_id
    join leads l on l.org_id = h.org_id and l.id = h.lead_id
    where m.org_id = files.org_id and m.body_file_id = files.id limit 1))`;

/**
 * For an agent of one product. What holds the data of every product, such as an export of the organization, is
 * not of that one. An upload or a capture of no product is the organization's own, and open to it.
 */
function checkProduct(ctx: ReadContext, kind: FoundFile['kind'], product_id: string | null): void {
  if (ctx.productId !== null && product_id === null && kind !== 'upload' && kind !== 'capture') {
    throw refuse.scope();
  }
  ctx.inScope(product_id);
}

/** The product of a file or of a recording that was found, whose session has it. Refuses one out of scope. */
export async function scopedProduct(ctx: ReadContext, file: FoundFile): Promise<string | null> {
  const row =
    file.source === 'recording'
      ? await ctx.trx
          .selectFrom('recordings')
          .innerJoin('browser_sessions', (join) =>
            join
              .onRef('browser_sessions.org_id', '=', 'recordings.org_id')
              .onRef('browser_sessions.id', '=', 'recordings.session_id'),
          )
          .select('browser_sessions.product_id')
          .where('recordings.org_id', '=', ctx.orgId)
          .where('recordings.id', '=', file.id)
          .executeTakeFirstOrThrow()
      : await ctx.trx
          .selectFrom('files')
          .select(productOfFile.as('product_id'))
          .where('files.org_id', '=', ctx.orgId)
          .where('files.id', '=', file.id)
          .executeTakeFirstOrThrow();
  checkProduct(ctx, file.kind, row.product_id);
  return row.product_id;
}

/** The files that the caller may read, and that are not past the time they are kept for. */
export const listed = (ctx: ReadContext) =>
  readableFiles(ctx)
    .select([
      'files.id',
      'files.name',
      'files.kind',
      'files.state',
      'files.content_type',
      'files.size_bytes',
      productOfFile.as('product_id'),
      'files.holds',
      'files.made_by',
      'files.made_via_login_id',
      'files.run_id',
      'files.export_schedule_id',
      'files.created_at',
      'files.ready_at',
      'files.expires_at',
      'files.failed_reason',
    ])
    .select((eb) =>
      eb
        .selectFrom('export_schedules as schedule')
        .select('schedule.name')
        .whereRef('schedule.org_id', '=', 'files.org_id')
        .whereRef('schedule.id', '=', 'files.export_schedule_id')
        .as('schedule_name'),
    )
    .where((eb) => eb.or([eb('files.expires_at', 'is', null), eb('files.expires_at', '>', ctx.now)]));
export type FileRow = Awaited<ReturnType<ReturnType<typeof listed>['execute']>>[number];

export const madeBy = (row: FileRow) => ({ by: row.made_by, via: row.made_via_login_id, run: row.run_id });

export const shown = (row: FileRow, named: Awaited<ReturnType<typeof actorsOf>>) => ({
  file_id: row.id,
  name: row.name,
  kind: row.kind as FileKind,
  state: row.state as FileState,
  content_type: row.content_type,
  size_bytes: row.size_bytes === null ? null : Number(row.size_bytes),
  product_id: row.product_id,
  holds: row.holds as Record<string, unknown> | null,
  made_by: named(madeBy(row)),
  run_id: row.run_id,
  schedule:
    row.export_schedule_id === null ? null : { id: row.export_schedule_id, name: row.schedule_name ?? '' },
  created_at: row.created_at,
  ready_at: row.ready_at,
  expires_at: row.expires_at,
  failed_reason: row.failed_reason,
});

/** What `app.file_used_by` answers, in the words of the refusal. */
const uses: Readonly<Record<string, string>> = {
  asset: 'An asset uses it, and it stays as long as it does.',
  product_source: 'A source of the product is read from it, and it stays as long as it is.',
  store_experiment: 'It is the result of a store experiment, and stays with it.',
  mail_message: 'It is the text of a mail, and stays with its thread.',
  agent_trial: 'It is the transcript of an agent trial, and stays with it.',
  placement: 'It shows a placement as it was found, and stays with it.',
  lead_fact: 'It shows where a fact about a lead was read, and stays with it.',
};

/** Refuses a file that cannot be deleted: one that is being made, a capture, and one that is in use. */
export async function deletable(ctx: ReadContext, file_id: string) {
  const file = await ctx.trx
    .selectFrom('files')
    .select(['id', 'name', 'kind', 'state', 'size_bytes', productOfFile.as('product_id')])
    .select(sql<string | null>`app.file_used_by(org_id, id)`.as('used_by'))
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', file_id)
    .where('state', '<>', 'deleted')
    .executeTakeFirst();
  if (file === undefined) throw refuse.notFound('file');
  checkProduct(ctx, file.kind as FoundFile['kind'], file.product_id);
  if (file.kind === 'capture') {
    throw refuse.invalid('file_id', 'A capture belongs to its asset. An export or an upload can be deleted.');
  }
  if (file.state === 'preparing') {
    throw refuse.state('preparing', 'Wait until it is ready or has failed, then delete it.', 'file.get');
  }
  if (file.used_by !== null) {
    throw refuse.state('in use', uses[file.used_by] ?? 'Something still uses it.');
  }
  return file;
}
