/** Exports and the ones that repeat. Chapter 19 section 24, chapter 18b section 3.5. */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/org';
import type { ExportFormat, ExportWindowDays } from '@superseo/api-contract/ops/main/org';
import { orgFileKey } from '@superseo/api-contract/ports';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { addDays, localTime, momentOf, weekdayOf } from '../release/zone.ts';
import { type FileRow, listed, madeBy, shown } from './files.ts';

type Operations = (typeof contracts)['operations'];
type Export = Wire<z.output<Operations['org.export_start']['output']>>;
type Schedule = NonNullable<Wire<z.output<Operations['org.export_schedule_set']['output']>>['schedule']>;
export type ExportRecord = Schedule['holds']['records'][number];
export type Every = Schedule['every'];

const contentTypes: Readonly<Record<ExportFormat, string>> = {
  csv: 'text/csv',
  json: 'application/json',
  jsonl: 'application/x-ndjson',
};
const formatOf = (contentType: string | null): ExportFormat | null =>
  contentType === 'text/csv'
    ? 'csv'
    : contentType === 'application/json'
      ? 'json'
      : contentType === 'application/x-ndjson'
        ? 'jsonl'
        : null;

/** What the job `data.export` reads in `files.holds`. */
export interface Holds {
  readonly records: readonly ExportRecord[];
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly window_days?: ExportWindowDays | undefined;
  readonly product_id?: string | undefined;
}

/** "drafts, leads and 3 more", for an export that was given no name. */
export function nameOf(records: readonly ExportRecord[]): string {
  const [first, second, ...rest] = records.map((record) => record.replaceAll('_', ' '));
  if (second === undefined) return `Export of ${first}`;
  return rest.length === 0
    ? `Export of ${first} and ${second}`
    : `Export of ${first}, ${second} and ${rest.length} more`;
}

/** The records without a repeat, and a format that can hold them. */
export function fitFormat(
  records: readonly ExportRecord[],
  format?: ExportFormat,
): { records: ExportRecord[]; format: ExportFormat } {
  const each = [...new Set(records)];
  const fits = format ?? (each.length === 1 ? 'csv' : 'json');
  if (fits === 'csv' && each.length > 1) {
    throw refuse.invalid(
      'format',
      'A CSV holds one kind of record. Choose json, or start one export for each.',
    );
  }
  return { records: each, format: fits };
}

export async function checkProduct(ctx: ReadContext, id: string): Promise<void> {
  ctx.inScope(id);
  const product = await ctx.trx
    .selectFrom('products')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
}

const queue = (ctx: WriteContext, file_id: string) =>
  ctx.enqueue({ kind: 'data.export', payload: { file_id }, key: `data.export:${file_id}` });

/** A row that says what is held. The job makes the file, and says for how long it is kept. */
export async function startExport(
  ctx: WriteContext,
  asked: { name: string; format: ExportFormat; holds: Holds },
): Promise<string> {
  const id = ctx.ids.next();
  const product_id = asked.holds.product_id ?? null;
  await ctx.trx
    .insertInto('files')
    .values({
      id,
      org_id: ctx.orgId,
      product_id,
      kind: 'export',
      name: asked.name,
      r2_key: orgFileKey(ctx.orgId, 'export', id),
      content_type: contentTypes[asked.format],
      holds: json({ ...asked.holds } as never),
      made_by: ctx.who.membership_id,
      made_via_login_id: ctx.who.login_id,
      run_id: ctx.who.run_id,
    })
    .execute();
  await ctx.created({ table: 'files', id, state: 'preparing', product_id });
  ctx.record({ kind: 'file', id, name: asked.name, product_id });
  await queue(ctx, id);
  return id;
}

/** Tries a failed export again, with what it was asked to hold. */
export async function retryExport(ctx: WriteContext, id: string): Promise<string> {
  const file = await ctx.trx
    .selectFrom('files')
    .select(['name', 'state', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('kind', '=', 'export')
    .where('state', '<>', 'deleted')
    .forUpdate()
    .executeTakeFirst();
  if (file === undefined) throw refuse.notFound('export');
  ctx.inScope(file.product_id);
  if (file.state !== 'failed') {
    throw refuse.state(
      file.state,
      'Only a failed export is tried again. Start a new one.',
      'org.export_list',
    );
  }
  await ctx.transition({
    table: 'files',
    id,
    from: ['failed'],
    to: 'preparing',
    set: { failed_reason: null, expires_at: null },
  });
  ctx.record({ kind: 'file', id, name: file.name, product_id: file.product_id });
  await queue(ctx, id);
  return id;
}

/** The exports of the organization, without those past their time. */
export const exportRows = (ctx: ReadContext) => listed(ctx).where('files.kind', '=', 'export');

export async function shownExports(ctx: ReadContext, rows: readonly FileRow[]): Promise<Export[]> {
  const named = await actorsOf(ctx, rows.map(madeBy));
  const ids = [...new Set(rows.flatMap((row) => row.export_schedule_id ?? []))];
  const schedules =
    ids.length === 0
      ? []
      : await ctx.trx
          .selectFrom('export_schedules')
          .select(['id', 'every'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', ids)
          .execute();
  const every = new Map(schedules.map((row) => [row.id, row.every as Every]));
  return rows.map((row) => {
    const { kind: _, ...file } = shown(row, named);
    const often = every.get(row.export_schedule_id ?? '');
    return {
      ...file,
      format: formatOf(row.content_type),
      schedule: file.schedule === null || often === undefined ? null : { ...file.schedule, every: often },
    };
  });
}

// ------------------------------------------------------------------------------------- those that repeat

/** What a schedule stores. A product that is set is also the scope of an agent of one product. */
export const scheduleRows = (ctx: ReadContext) => {
  const rows = ctx.trx.selectFrom('export_schedules').selectAll().where('org_id', '=', ctx.orgId);
  return ctx.productId === null ? rows : rows.where(sql`holds ->> 'product_id'`, '=', ctx.productId);
};
type ScheduleRow = Awaited<ReturnType<ReturnType<typeof scheduleRows>['execute']>>[number];

export const holdsOf = (row: Pick<ScheduleRow, 'holds'>): Holds => row.holds as unknown as Holds;

export async function shownSchedules(ctx: ReadContext, rows: readonly ScheduleRow[]): Promise<Schedule[]> {
  const setBy = (row: ScheduleRow) => ({ by: row.set_by, via: row.set_via_login_id });
  const named = await actorsOf(ctx, rows.map(setBy));
  const ids = rows.map(({ id }) => id);
  const last =
    ids.length === 0
      ? []
      : await ctx.trx
          .selectFrom('files')
          .distinctOn('export_schedule_id')
          .select(['id', 'state', 'export_schedule_id'])
          .where('org_id', '=', ctx.orgId)
          .where('export_schedule_id', 'in', ids)
          .orderBy('export_schedule_id')
          .orderBy('created_at', 'desc')
          .orderBy('id', 'desc')
          .execute();
  return rows.map((row) => {
    const { records, from, window_days, product_id } = holdsOf(row);
    const made = last.find((file) => file.export_schedule_id === row.id);
    return {
      schedule_id: row.id,
      name: row.name,
      holds: {
        records: [...records],
        from: from ?? null,
        window_days: window_days ?? null,
        product_id: product_id ?? null,
      },
      format: row.format as ExportFormat,
      every: row.every as Every,
      last_run_at: row.last_run_at,
      next_run_at: row.next_run_at,
      last_file:
        made === undefined
          ? null
          : { file_id: made.id, state: made.state as NonNullable<Schedule['last_file']>['state'] },
      set_by: named(setBy(row)),
      updated_at: row.updated_at,
    };
  });
}

/** At 02:00 where the organization is: tomorrow, on the next Monday, or on the first of the next month. */
export async function firstRun(ctx: ReadContext, every: Every): Promise<Date> {
  const { time_zone } = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const { date } = localTime(ctx.now, time_zone);
  let on = addDays(date, 1);
  if (every === 'week') on = addDays(date, 8 - weekdayOf(date));
  if (every === 'month') on = `${addDays(`${date.slice(0, 7)}-28`, 4).slice(0, 7)}-01`;
  return momentOf({ date: on, minutes: 120 }, time_zone);
}
