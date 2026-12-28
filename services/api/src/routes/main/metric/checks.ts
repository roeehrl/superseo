/** Mechanism checks, and values as a file. Chapter 15 sections 6, 11.2 and 15. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/metric';
import { sql } from 'kysely';
import { z } from 'zod';
import { mainPart } from '../../../declare.ts';
import { showChecks } from '../../../domain/metrics/checks.ts';
import { pageOf, readPlace } from '../../../domain/metrics/cursor.ts';
import { exportRows } from '../../../domain/metrics/export.ts';
import { windowOf } from '../../../domain/metrics/index.ts';
import { mostRowsInFile, rowsAsFile } from '../../../domain/org_data/rows-file.ts';
import { findProduct } from '../../../domain/products/find.ts';
import { mustBeThere } from '../../../named.ts';

const placeSchema = z.tuple([z.iso.date(), z.uuid()]);

export default mainPart(contracts, {
  'metric.check_list': {
    async run(ctx, input) {
      await mustBeThere(ctx, input);
      const { campaign_id, task_id, placement_id, check, results, from, to, limit } = input;
      if (from !== undefined && to !== undefined && from > to) {
        throw refuse.invalid('to', 'The period ends before it begins.');
      }
      const after = readPlace(placeSchema, input.cursor);
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      let query = ctx.trx.selectFrom('mechanism_checks').where('org_id', '=', ctx.orgId);
      if (productId !== null) query = query.where('product_id', '=', productId);
      if (task_id !== undefined) query = query.where('task_id', '=', task_id);
      if (placement_id !== undefined) query = query.where('placement_id', '=', placement_id);
      if (check !== undefined) query = query.where('check_key', '=', check);
      if (results !== undefined) query = query.where('result', 'in', results);
      if (from !== undefined) query = query.where('due_by', '>=', from);
      if (to !== undefined) query = query.where('due_by', '<=', to);
      if (campaign_id !== undefined) {
        // A check of a placement alone belongs to the campaign of the task that made the placement.
        query = query.where(sql<boolean>`exists (
          select from tasks t where t.org_id = mechanism_checks.org_id and t.campaign_id = ${campaign_id}::uuid
            and t.id = coalesce(mechanism_checks.task_id, (select p.task_id from placements p
              where p.org_id = mechanism_checks.org_id and p.id = mechanism_checks.placement_id)))`);
      }
      const totals = await query
        .select((eb) => ['result', eb.fn.countAll<string>().as('n')])
        .groupBy('result')
        .execute();
      const rows = await query
        .selectAll()
        .$if(after !== undefined, (one) =>
          one.where(sql<boolean>`(due_by, id) < (${after?.[0]}::date, ${after?.[1]}::uuid)`),
        )
        .orderBy('due_by', 'desc')
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      const { shown, next_cursor } = pageOf(rows, limit, (row) => [row.due_by, row.id]);
      const countOf = (result: string) => Number(totals.find((one) => one.result === result)?.n ?? 0);
      return {
        items: showChecks(shown),
        next_cursor,
        counts: {
          fired: countOf('fired'),
          did_not_fire: countOf('did_not_fire'),
          unknown: countOf('unknown'),
        },
      };
    },
  },

  'metric.export': {
    async run(ctx, input) {
      const { format, metrics, surface, by, dimensions, series } = input;
      const window = await windowOf(ctx, input.window);
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      const rows = await exportRows(
        ctx,
        { productId, metrics, surface, by, dimensions, series, window },
        mostRowsInFile + 1,
      );
      return rowsAsFile(ctx, {
        name: 'numbers',
        format,
        columns: [
          { key: 'product', of: ({ product }) => product },
          { key: 'metric', of: ({ value }) => value.metric },
          { key: 'name', of: ({ value }) => value.name },
          { key: 'dimensions', of: ({ value }) => value.dimensions },
          { key: 'from', of: (row) => row.from },
          { key: 'to', of: (row) => row.to },
          { key: 'value', of: (row) => row.number },
          { key: 'text', of: (row) => row.text },
          { key: 'unit', of: ({ value }) => value.unit },
          { key: 'count', of: (row) => (row.isWindow ? row.value.count : null) },
          { key: 'base', of: (row) => (row.isWindow ? row.value.base : null) },
          { key: 'previous', of: (row) => (row.isWindow ? row.value.previous : null) },
          { key: 'difference', of: (row) => (row.isWindow ? row.value.difference : null) },
          { key: 'state', of: (row) => row.state },
          { key: 'is_provisional', of: (row) => row.is_provisional },
          { key: 'source', of: ({ value }) => value.source },
          { key: 'note', of: (row) => row.note },
          { key: 'last_day', of: ({ value }) => value.last_day },
          { key: 'fetched_at', of: ({ value }) => value.fetched_at },
          { key: 'lineage', of: ({ value }) => value.lineage },
        ],
        rows,
      });
    },
  },
});
