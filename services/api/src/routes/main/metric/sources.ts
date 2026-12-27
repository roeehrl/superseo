/** The sources of numbers and their runs. Chapter 15 sections 4 and 4.1. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/metric';
import { sql } from 'kysely';
import type { WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { checkConnection, checkNoRun, startRun } from '../../../domain/metrics/collect.ts';
import {
  collectorEntry,
  connectionsOf,
  countStandings,
  findSource,
  isUsable,
  missingSources,
  needsConnection,
  nextRun,
  providerName,
  type SourceRecord,
  scheduleOf,
  selectRuns,
  showRuns,
  showSources,
  sourceName,
  timeZoneOf,
} from '../../../domain/metrics/index.ts';
import type { RunRow } from '../../../domain/metrics/runs.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/find.ts';
import { runwayJob } from '../../../domain/runway/index.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

const about = ({ id, source, product_id }: SourceRecord) => ({
  kind: 'metric_source',
  id,
  name: sourceName(source),
  product_id,
});

/** The connection that is named has to be one of the collector's provider, and to work. */
async function chooseConnection(
  ctx: WriteContext,
  source: string,
  asked: string | undefined,
  current: string | null,
): Promise<{ id: string; resources: readonly string[]; isNew: boolean } | null> {
  const providers: readonly string[] = collectorEntry(source)?.providers ?? [];
  const id = asked ?? current;
  if (id !== null && id !== undefined) {
    const found = (await connectionsOf(ctx, [id])).get(id);
    if (found === undefined) throw refuse.notFound('connection');
    if (!providers.includes(found.provider)) {
      throw refuse.invalid(
        'connection_id',
        `${sourceName(source)} is read through ${providers.map(providerName).join(' or ')}.`,
      );
    }
    if (asked !== undefined && !isUsable(found.state)) {
      throw refuse.state(found.state, 'This connection has to work first.', 'connection.reconnect');
    }
    return { id, resources: found.selected_resources, isNew: id !== current };
  }
  if (!needsConnection(source)) return null;
  const working = await ctx.trx
    .selectFrom('connections')
    .select(['id', 'selected_resources'])
    .where('org_id', '=', ctx.orgId)
    .where('provider', 'in', [...providers])
    .where('state', 'in', ['healthy', 'degraded'])
    .orderBy('created_at')
    .execute();
  const [only] = working;
  if (only === undefined) {
    throw refuse.state(
      'not connected',
      `Connect ${providers.map(providerName).join(' or ')} first.`,
      'connection.connect',
    );
  }
  if (working.length > 1) {
    throw refuse.invalid('connection_id', 'There are several connections that could bring it. Name one.');
  }
  return { id: only.id, resources: only.selected_resources, isNew: true };
}

/** What is read has to be among what the connection may read. One that reads a single thing needs no name. */
function chooseTarget(asked: string | undefined, resources: readonly string[]): string {
  if (asked === undefined) {
    if (resources.length > 1) {
      throw refuse.invalid('target', `Name what is read: ${resources.slice(0, 20).join(', ')}.`);
    }
    return resources[0] ?? '';
  }
  if (resources.length > 0 && !resources.includes(asked)) {
    throw refuse.invalid('target', `The connection reads ${resources.slice(0, 20).join(', ')} only.`);
  }
  return asked;
}

async function checkAccount(ctx: WriteContext, source: string, accountId: string): Promise<void> {
  if (collectorEntry(source)?.browser !== 'signed_in') {
    throw refuse.invalid('account_id', 'Only a number that is read on a screen needs an account.');
  }
  const account = await ctx.trx
    .selectFrom('accounts')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', accountId)
    .where('removed_at', 'is', null)
    .executeTakeFirst();
  if (account === undefined) throw refuse.notFound('account');
}

interface Asked {
  readonly product_id?: string | undefined;
  readonly source?: string | undefined;
  readonly target?: string | undefined;
  readonly connection_id?: string | undefined;
  readonly account_id?: string | undefined;
}

/** The row of a source that nobody turned on before. */
async function makeSource(ctx: WriteContext, asked: Asked): Promise<{ row: SourceRecord; isNew: boolean }> {
  const { product_id, source } = asked;
  if (product_id === undefined || source === undefined) {
    throw refuse.invalid('metric_source_id', 'Give metric_source_id, or product_id and source.');
  }
  const product = await findProduct(ctx, product_id, true);
  mustBeInUse(product);
  const entry = collectorEntry(source);
  if (entry === null) {
    throw refuse.invalid('source', 'No collector reads a source of this name. metric.source_list has them.');
  }
  checkFree(entry.on_demand === 'metric.collect_paid');
  const known = await ctx.trx
    .selectFrom('metric_sources')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product_id)
    .where('source', '=', source)
    .$if(asked.target !== undefined, (query) => query.where('target', '=', asked.target ?? ''))
    .orderBy('created_at')
    .forUpdate()
    .execute();
  if (known.length > 1) throw refuse.invalid('target', 'There are several. Name the target or the source.');
  const [row] = known;
  if (row !== undefined) return { row, isNew: false };
  const connection = await chooseConnection(ctx, source, asked.connection_id, null);
  const target = chooseTarget(asked.target, connection?.resources ?? []);
  const made = await ctx.trx
    .insertInto('metric_sources')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      product_id,
      connection_id: connection?.id ?? null,
      source,
      target,
      is_on: false,
      expires_after_days: entry.expires_after_days,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  return { row: made, isNew: true };
}

function checkFree(isPaid: boolean): void {
  if (!isPaid) return;
  throw refuse.state(
    'paid',
    'This source costs money for each run, and says so first.',
    'metric.collect_paid',
  );
}

const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export default mainPart(contracts, {
  'metric.source_list': {
    async run(ctx, input) {
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      const { states, is_on } = input;
      const base = ctx.trx
        .selectFrom('metric_sources')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .$if(productId !== null, (query) => query.where('product_id', '=', productId ?? ''));
      const all = await base.execute();
      const missing = await missingSources(ctx, productId);
      const rows = await base
        .$if(states !== undefined, (query) => query.where('state', 'in', [...(states ?? [])]))
        .$if(is_on !== undefined, (query) => query.where('is_on', '=', is_on ?? true))
        .where(isAfter('metric_sources.created_at', 'metric_sources.id', readCursor(input.cursor)))
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(input.limit + 1)
        .execute();
      const shown = new Map(
        (await showSources(ctx, rows.slice(0, input.limit))).map((item) => [item.id, item]),
      );
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        ({ id }) => shown.get(id) ?? [],
      );
      return {
        items: page.items.flat(),
        next_cursor: page.next_cursor,
        counts: { ...(await countStandings(ctx, all)), not_connected: missing.length },
        not_connected: missing,
      };
    },
  },

  'metric.source_set': {
    async run(ctx, input) {
      let row: SourceRecord;
      let isNew = false;
      if (input.metric_source_id === undefined) {
        ({ row, isNew } = await makeSource(ctx, input));
      } else {
        if (input.source !== undefined) throw refuse.invalid('source', 'A source keeps its kind.');
        row = await findSource(ctx, input.metric_source_id);
        if (input.product_id !== undefined && input.product_id !== row.product_id) {
          throw refuse.notFound('metric source');
        }
      }
      checkFree(row.is_paid);
      const timeZone = await timeZoneOf(ctx);
      const isOn = input.is_on ?? (isNew ? true : row.is_on);
      if (isOn && !isNew) mustBeInUse(await findProduct(ctx, row.product_id));
      const isTurnedOn = isOn && !row.is_on;

      // To turn a source off, or to move its time, nothing has to work.
      const isMoved = input.connection_id !== undefined || input.target !== undefined;
      const connection =
        isMoved || isTurnedOn
          ? await chooseConnection(ctx, row.source, input.connection_id, row.connection_id)
          : null;
      const connectionId = connection?.id ?? row.connection_id;
      const target =
        isMoved && !isNew
          ? chooseTarget(input.target ?? row.target, connection?.resources ?? [])
          : row.target;
      if (input.account_id !== undefined) await checkAccount(ctx, row.source, input.account_id);
      const kept = row.settings as Record<string, unknown>;
      const settings = input.account_id === undefined ? kept : { ...kept, account_id: input.account_id };
      if (isOn && collectorEntry(row.source)?.browser === 'signed_in' && settings.account_id === undefined) {
        throw refuse.invalid(
          'account_id',
          'It is read on a screen. Name the account that is signed in there.',
        );
      }

      const { schedule: asked } = input;
      if (asked?.every === 'day' && asked.weekday !== undefined) {
        throw refuse.invalid('schedule', 'A source that is read every day has no weekday.');
      }
      const usual = scheduleOf(row);
      const schedule =
        asked === undefined
          ? row.schedule
          : {
              every: asked.every,
              at: asked.at ?? usual?.at,
              ...(asked.every === 'week' ? { weekday: asked.weekday ?? usual?.weekday ?? 1 } : {}),
            };
      const isRescheduled = !isSame(schedule, row.schedule);
      const next = scheduleOf({ ...row, schedule } as SourceRecord);
      // What is turned on is read at once, and takes everything that its source still has.
      const nextAt = !isOn
        ? null
        : isTurnedOn || connectionId !== row.connection_id || target !== row.target
          ? ctx.now
          : isRescheduled && next !== null
            ? nextRun(next, ctx.now, timeZone)
            : row.next_run_at;

      ctx.record(about(row));
      const isUnchanged =
        !isNew &&
        isOn === row.is_on &&
        connectionId === row.connection_id &&
        target === row.target &&
        !isRescheduled &&
        isSame(settings, kept);
      if (isUnchanged) {
        ctx.unchanged();
        return (await showSources(ctx, [row]))[0] as Awaited<ReturnType<typeof showSources>>[number];
      }
      if (target !== row.target) {
        const taken = await ctx.trx
          .selectFrom('metric_sources')
          .select('id')
          .where('org_id', '=', ctx.orgId)
          .where('product_id', '=', row.product_id)
          .where('source', '=', row.source)
          .where('target', '=', target)
          .executeTakeFirst();
        if (taken !== undefined) throw refuse.invalid('target', 'Another source of this product reads it.');
      }
      const changed = await ctx.trx
        .updateTable('metric_sources')
        .set({
          is_on: isOn,
          connection_id: connectionId,
          target,
          settings: settings as SourceRecord['settings'],
          schedule: schedule as SourceRecord['schedule'],
          next_run_at: nextAt,
        })
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', row.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      ctx.audit({
        details: {
          is_on: isOn,
          target_changed: target !== row.target,
          connection_changed: connectionId !== row.connection_id,
          schedule_changed: isRescheduled,
        },
      });
      // A source that lost its reader stops the streams that rest on it. 28 section 6.
      if (isOn !== row.is_on || connectionId !== row.connection_id) await ctx.enqueue(runwayJob(ctx.orgId));
      return (await showSources(ctx, [changed]))[0] as Awaited<ReturnType<typeof showSources>>[number];
    },
  },

  'metric.runs': {
    async run(ctx, input) {
      if (input.metric_source_id !== undefined) await findSource(ctx, input.metric_source_id);
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      const { metric_source_id, source, states, from, to } = input;
      let query = selectRuns(ctx).where(
        isAfter('collector_runs.created_at', 'collector_runs.id', readCursor(input.cursor)),
      );
      if (productId !== null) query = query.where('collector_runs.product_id', '=', productId);
      if (metric_source_id !== undefined) {
        query = query.where('collector_runs.metric_source_id', '=', metric_source_id);
      }
      if (source !== undefined) query = query.where('metric_sources.source', '=', source);
      if (states !== undefined) query = query.where('collector_runs.state', 'in', [...states]);
      if (from !== undefined) {
        query = query.where(sql<boolean>`collector_runs.created_at >= ${from}::date at time zone 'UTC'`);
      }
      if (to !== undefined) {
        query = query.where(sql<boolean>`collector_runs.created_at < (${to}::date + 1) at time zone 'UTC'`);
      }
      const rows = (await query
        .orderBy('collector_runs.created_at', 'desc')
        .orderBy('collector_runs.id', 'desc')
        .limit(input.limit + 1)
        .execute()) as RunRow[];
      const page = toPage(
        rows,
        input.limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      return { items: await showRuns(ctx, page.items), next_cursor: page.next_cursor };
    },
  },

  'metric.collect': {
    async run(ctx, input) {
      const source = await findSource(ctx, input.metric_source_id);
      checkFree(source.is_paid);
      if (!source.is_on) throw refuse.state('off', 'This source is turned off.', 'metric.source_set');
      mustBeInUse(await findProduct(ctx, source.product_id));
      await checkConnection(ctx, source);
      await checkNoRun(ctx, source.id);
      const run = await startRun(ctx, source);
      ctx.record(about(source));
      ctx.audit({ details: { collector_run_id: run.id } });
      const [shown] = await showRuns(ctx, [{ ...run, source: source.source, target: source.target }]);
      return shown as NonNullable<typeof shown>;
    },
  },
});
