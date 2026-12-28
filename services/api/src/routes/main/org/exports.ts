/** The exports of the organization's records, once and on a schedule. Chapter 19 section 24. */
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type ExportFormat, type ExportWindowDays } from '@superseo/api-contract/ops/main/org';
import { json } from '@superseo/db';
import type { WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  checkProduct,
  exportRows,
  firstRun,
  fitFormat,
  type Holds,
  holdsOf,
  nameOf,
  retryExport,
  scheduleRows,
  shownExports,
  shownSchedules,
  startExport,
} from '../../../domain/org_data/exports.ts';
import { productOfFile } from '../../../domain/org_data/files.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

async function scheduleOf(ctx: WriteContext, id: string) {
  const row = await scheduleRows(ctx).where('id', '=', id).forUpdate().executeTakeFirst();
  if (row === undefined) throw refuse.notFound('repeating export');
  return row;
}

/** What is stored, without what was not asked for: the job reads it as it stands. */
const holds = (
  records: Holds['records'],
  from?: string | null,
  product_id?: string | null,
  to?: string,
  window_days?: ExportWindowDays | null,
) => ({
  records: [...records],
  ...(from == null ? {} : { from }),
  ...(to === undefined ? {} : { to }),
  ...(window_days == null ? {} : { window_days }),
  ...(product_id == null ? {} : { product_id }),
});

export const exportRoutes = mainPart(contracts, {
  'org.export_start': {
    async run(ctx, input) {
      let id: string;
      if (input.file_id !== undefined) id = await retryExport(ctx, input.file_id);
      else {
        const { records, format } = fitFormat(input.records ?? [], input.format);
        const { from, to, product_id } = input;
        if (from !== undefined && to !== undefined && from > to) {
          throw refuse.invalid('to', 'The last day is not before the first one.');
        }
        if (product_id !== undefined) await checkProduct(ctx, product_id);
        id = await startExport(ctx, {
          name: input.name ?? nameOf(records),
          format,
          holds: holds(records, from, product_id, to),
        });
      }
      const [made] = await shownExports(ctx, await exportRows(ctx).where('files.id', '=', id).execute());
      if (made === undefined) throw refuse.notFound('export');
      return made;
    },
  },

  'org.export_list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const { state, schedule_id, product_id = ctx.productId } = input;
      let query = exportRows(ctx).where(isAfter('files.created_at', 'files.id', readCursor(input.cursor)));
      if (state !== undefined) query = query.where('files.state', '=', state);
      if (schedule_id !== undefined) query = query.where('files.export_schedule_id', '=', schedule_id);
      if (product_id !== null) query = query.where(productOfFile, '=', product_id);
      const rows = await query
        .orderBy('files.created_at', 'desc')
        .orderBy('files.id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const items = await shownExports(ctx, rows);
      return toPage(
        rows.map((row, n) => ({ row, item: items[n] as (typeof items)[number] })),
        input.limit,
        ({ row }) => [row.created_at, row.id],
        ({ item }) => item,
      );
    },
  },

  'org.export_schedule_list': {
    async run(ctx, input) {
      const rows = await scheduleRows(ctx)
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const items = await shownSchedules(ctx, rows);
      return toPage(
        rows.map((row, n) => ({ row, item: items[n] as (typeof items)[number] })),
        input.limit,
        ({ row }) => [row.created_at, row.id],
        ({ item }) => item,
      );
    },
  },

  'org.export_schedule_set': {
    async run(ctx, input) {
      const { schedule_id } = input;
      const old = schedule_id === undefined ? undefined : await scheduleOf(ctx, schedule_id);
      if (old !== undefined && input.end) {
        await ctx.trx
          .deleteFrom('export_schedules')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', old.id)
          .execute();
        ctx.record({ kind: 'export_schedule', id: old.id, name: old.name });
        ctx.audit({ details: { ended: true } });
        return { schedule: null, ended_schedule_id: old.id };
      }

      const was = old === undefined ? undefined : holdsOf(old);
      const every = input.every ?? (old?.every as 'day' | 'week' | 'month' | undefined) ?? 'week';
      const { records, format } = fitFormat(
        input.records ?? was?.records ?? [],
        // A change to more kinds of records without a format takes the one that holds them.
        input.format ?? (input.records === undefined ? (old?.format as ExportFormat | undefined) : undefined),
      );
      if (input.from != null && input.window_days != null) {
        throw refuse.invalid('window_days', 'Choose either a first day or a moving window, not both.');
      }
      const nextFrom = input.from !== undefined ? input.from : input.window_days != null ? null : was?.from;
      const nextWindowDays =
        input.window_days !== undefined ? input.window_days : input.from != null ? null : was?.window_days;
      const product_id = input.product_id === undefined ? was?.product_id : input.product_id;
      if (product_id != null) await checkProduct(ctx, product_id);
      else ctx.inScope(null);
      if (input.next_run_at !== undefined && new Date(input.next_run_at) <= ctx.now) {
        throw refuse.invalid('next_run_at', 'The next run is still to come.');
      }
      const next =
        input.next_run_at !== undefined
          ? new Date(input.next_run_at)
          : old === undefined || old.every !== every
            ? await firstRun(ctx, every)
            : old.next_run_at;
      const values = {
        name: input.name ?? old?.name ?? nameOf(records),
        holds: json(holds(records, nextFrom, product_id, undefined, nextWindowDays)),
        format,
        every,
        next_run_at: next,
        set_by: ctx.who.membership_id,
        set_via_login_id: ctx.who.login_id,
      };
      const saved =
        old === undefined
          ? await ctx.trx
              .insertInto('export_schedules')
              .values({ id: ctx.ids.next(), org_id: ctx.orgId, ...values })
              .returningAll()
              .executeTakeFirstOrThrow()
          : await ctx.trx
              .updateTable('export_schedules')
              .set(values)
              .where('org_id', '=', ctx.orgId)
              .where('id', '=', old.id)
              .returningAll()
              .executeTakeFirstOrThrow();
      ctx.record({ kind: 'export_schedule', id: saved.id, name: saved.name });
      ctx.audit({ details: { every, format, next_run_at: next.toISOString() } });
      const [schedule] = await shownSchedules(ctx, [saved]);
      return { schedule: schedule ?? null, ended_schedule_id: null };
    },
  },
});
