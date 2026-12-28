/** The ways a user installs the product. Chapter 12 sections 3 and 5.3. */
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type InstallPathKind, testedSystemSchema } from '@superseo/api-contract/ops/main/source';
import { type InstallPaths, json } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { zoneOf } from '../../../domain/release/slots.ts';
import { localTime } from '../../../domain/release/zone.ts';
import { barsOf } from '../../../domain/sources/entry-bars.ts';
import { showProduct, workOn } from '../../../domain/sources/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

type InstallPath = Selectable<InstallPaths>;
const systemsSchema = z.array(testedSystemSchema);

async function findPath(ctx: ReadContext, id: string, lock = false): Promise<InstallPath> {
  let query = ctx.trx
    .selectFrom('install_paths')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const path = await query.executeTakeFirst();
  if (path === undefined) throw refuse.notFound('install path');
  ctx.inScope(path.product_id);
  return path;
}

/** What a test printed comes from outside, so it stands beside the data and not in it. */
function show(ctx: ReadContext, path: InstallPath) {
  const systems = systemsSchema.parse(path.tested_systems);
  for (const { system, output } of systems) {
    if (output === null || output === '') continue;
    ctx.outside({
      from: 'The install test',
      source: `Install path ${path.id} on ${system}`,
      read_at: path.last_tested_at ?? path.updated_at,
      text: output,
    });
  }
  return {
    id: path.id,
    product_id: path.product_id,
    kind: path.kind as InstallPathKind,
    name: path.name,
    install_line: path.install_line,
    check_command: path.check_command,
    state: path.state as 'live' | 'planned' | 'gate_not_met' | 'broken',
    last_test:
      path.last_tested_at === null
        ? null
        : { at: path.last_tested_at, systems: systems.map(({ system, result }) => ({ system, result })) },
    metric_source_id: path.metric_source_id,
    created_at: path.created_at,
    updated_at: path.updated_at,
  };
}

async function checkMetricSource(ctx: ReadContext, id: string, productId: string): Promise<void> {
  const source = await ctx.trx
    .selectFrom('metric_sources')
    .select('product_id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (source === undefined || source.product_id !== productId) throw refuse.notFound('metric source');
}

async function checkFree(
  ctx: ReadContext,
  path: { readonly id?: string; readonly product_id: string; readonly kind: string; readonly name: string },
): Promise<void> {
  const same = await ctx.trx
    .selectFrom('install_paths')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', path.product_id)
    .where('kind', '=', path.kind)
    .where('name', '=', path.name)
    .where('id', 'is distinct from', path.id ?? null)
    .executeTakeFirst();
  if (same !== undefined) {
    throw refuse.invalid('name', `The install path ${same.id} has this kind and this name already.`);
  }
}

export default mainPart(contracts, {
  'source.install_list': {
    async run(ctx, input) {
      const { kinds, states } = input;
      const productId = input.product_id ?? ctx.productId ?? undefined;
      if (input.product_id !== undefined) await showProduct(ctx, input.product_id);
      const rows = await ctx.trx
        .selectFrom('install_paths')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .where(isAfter('created_at', 'id', readCursor(input.cursor)))
        .$if(productId !== undefined, (query) => query.where('product_id', '=', productId ?? ''))
        .$if(kinds !== undefined, (query) => query.where('kind', 'in', kinds ?? []))
        .$if(states !== undefined, (query) => query.where('state', 'in', states ?? []))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const today = localTime(ctx.now, await zoneOf(ctx.trx, ctx.orgId)).date;
      const barOf = await barsOf(ctx, rows, today);
      return toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => ({ ...show(ctx, row), ...barOf(row) }),
      );
    },
  },

  'source.install_save': {
    async acts_on(ctx, input) {
      if (input.install_path_id === undefined) return { product_id: input.product_id ?? null };
      const path = await findPath(ctx, input.install_path_id);
      return { product_id: path.product_id, record: { kind: 'install_path', id: path.id } };
    },
    async run(ctx, input) {
      const {
        install_path_id: id,
        product_id: productId,
        kind,
        name,
        install_line: line,
        check_command: check,
        metric_source_id: metricSourceId,
      } = input;
      if (id === undefined) {
        if (productId === undefined) {
          throw refuse.invalid('install_path_id', 'Give install_path_id, or product_id for a new path.');
        }
        if (kind === undefined) throw refuse.invalid('kind', 'A new path needs it.');
        if (name === undefined) throw refuse.invalid('name', 'A new path needs it.');
        const { state = 'planned' } = input;
        if (state === 'live') {
          throw refuse.state('not tested', 'It is planned until its install test passes. Leave out state.');
        }
        await workOn(ctx, productId);
        await checkFree(ctx, { product_id: productId, kind, name });
        if (metricSourceId != null) await checkMetricSource(ctx, metricSourceId, productId);
        const path = await ctx.trx
          .insertInto('install_paths')
          .values({
            org_id: ctx.orgId,
            product_id: productId,
            kind,
            name,
            state,
            install_line: line ?? '',
            check_command: check ?? '',
            metric_source_id: metricSourceId ?? null,
          })
          .returningAll()
          .executeTakeFirstOrThrow();
        await ctx.created({ table: 'install_paths', id: path.id, state, product_id: productId });
        ctx.record({ kind: 'install_path', id: path.id, name, product_id: productId });
        ctx.audit({ details: { kind, state } });
        return show(ctx, path);
      }
      const path = await findPath(ctx, id, true);
      if (productId !== undefined && productId !== path.product_id) {
        throw refuse.invalid('product_id', 'An install path stays with its product.');
      }
      if (kind !== undefined && kind !== path.kind) {
        throw refuse.invalid('kind', 'A path of another kind is a new one.');
      }
      if (input.state !== undefined && input.state !== path.state) {
        throw refuse.state(
          path.state.replaceAll('_', ' '),
          'What an install path is follows from its install test.',
        );
      }
      if ([name, line, check, metricSourceId].every((one) => one === undefined)) {
        throw refuse.invalid('name', 'Give name, install_line, check_command or metric_source_id.');
      }
      if (line === '' && path.state === 'live') {
        throw refuse.invalid('install_line', 'A path that works has a line to run.');
      }
      if (name !== undefined) await checkFree(ctx, { ...path, name });
      if (metricSourceId != null) await checkMetricSource(ctx, metricSourceId, path.product_id);
      const values = {
        ...(name === undefined ? {} : { name }),
        ...(line === undefined ? {} : { install_line: line }),
        ...(check === undefined ? {} : { check_command: check }),
        ...(metricSourceId === undefined ? {} : { metric_source_id: metricSourceId }),
      };
      const changed = Object.entries(values)
        .filter(([column, value]) => path[column as keyof InstallPath] !== value)
        .map(([column]) => column);
      await workOn(ctx, path.product_id);
      ctx.record({
        kind: 'install_path',
        id: path.id,
        name: name ?? path.name,
        product_id: path.product_id,
      });
      if (changed.length === 0) ctx.unchanged();
      else {
        const lineChanged = changed.includes('install_line');
        if (lineChanged && path.state === 'live') {
          await ctx.transition({
            table: 'install_paths',
            id: path.id,
            from: ['live'],
            to: 'planned',
            set: { ...values, tested_systems: json([]), last_tested_at: null },
          });
        } else {
          await ctx.trx
            .updateTable('install_paths')
            // No test ran the new line, so what the old one passed says nothing of it.
            .set({
              ...values,
              ...(lineChanged ? { tested_systems: json([]), last_tested_at: null } : {}),
            })
            .where('org_id', '=', ctx.orgId)
            .where('id', '=', path.id)
            .execute();
        }
        ctx.audit({ details: { changed } });
      }
      return show(ctx, await findPath(ctx, path.id));
    },
  },
});
