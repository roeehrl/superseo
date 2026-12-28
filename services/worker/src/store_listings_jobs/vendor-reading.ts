/**
 * A reading of the App Store's search, bought from the rank-tracking vendor. Chapter 11 sections 4.3 and 12, chapter
 * 15 sections 4.2 and 8.2.
 *
 * A reading is ordered and paid first, and is ready some minutes later. The order is a planned row of `samples` before
 * it is sent: its id goes with the order, its setting then has the number of the task, and its cost is set aside from
 * the first moment. So a run that is stopped anywhere finds its order again, and nothing is bought twice. When the
 * reading comes, the row makes place for the sample that has it.
 *
 * Without the vendor there is no reading, and none is made up.
 */
import { budgetsOver } from '@superseo/api/domain/samples/cost';
import { isConnectorError } from '@superseo/connectors';
import { json } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { type Asks, asksOf, orWait } from '../github_jobs/reading.ts';
import { contextFor } from '../operation-context.ts';
import { type FailedReason, keepFailure, keepReading, type TrackedQuery } from '../sampling/index.ts';
import type { OrgCall } from './source.ts';
import { atDepth, type Term, tryAgain } from './term.ts';

const kind = 'sample.store_search';
const provider = 'store_rank_vendor';
const adapter_version = 'rank-vendor-1';
/** The vendor sells results by the hundred, at 0.12 cents. */
const depth = 100;
const priceMicros = 1_200;
/** The platform has no account there, or its team switched the vendor off. */
const missing: ReadonlySet<string> = new Set(['not_connected', 'app_refused', 'connector_off']);
const minute = 60_000;
const looksAgainMs = 15 * minute;
/** The vendor says 45 minutes. After a day the order is given up. */
const patienceMs = 24 * 60 * minute;

const locationsShape = z.array(z.object({ location_code: z.int(), country: z.string() }));
const languagesShape = z.array(z.object({ language_code: z.string() }));
const orderShape = z.object({ task_id: z.string(), cost_micros: z.number() });
const foundShape = z.discriminatedUnion('state', [
  z.object({ state: z.literal('found'), task_id: z.string(), cost_micros: z.number().nullable() }),
  z.object({ state: z.literal('too_early'), ask_again_at: z.string() }),
  z.object({ state: z.literal('not_ordered') }),
]);
const readingShape = z.discriminatedUnion('state', [
  z.object({ state: z.literal('waiting') }),
  z.object({ state: z.literal('failed'), reason: z.string() }),
  z.object({
    state: z.literal('ready'),
    read_at: z.string().nullable(),
    apps: z.array(z.object({ position: z.int(), app_id: z.string(), url: z.string().nullable() })),
  }),
]);

interface Order {
  readonly id: string;
  readonly asked_at: Date;
  readonly task_id: string | null;
  readonly cost_micros: number;
}

async function openOrder({ trx, orgId }: OrgCall, { id }: TrackedQuery): Promise<Order | null> {
  const { rows } = await sql<Omit<Order, 'cost_micros'> & { cost_micros: string }>`
    select id, asked_at, setting ->> 'vendor_task_id' as task_id, cost_micros from samples
    where org_id = ${orgId} and kind = 'store_rank' and tracked_query_id = ${id} and state = 'planned'
    order by sampled_at desc limit 1`.execute(trx);
  const [row] = rows;
  return row === undefined ? null : { ...row, cost_micros: Number(row.cost_micros) };
}

/** What readings of the vendor cost in the running day and month. The budgets count calls of models alone. */
async function spentHere({ trx, orgId, clock }: OrgCall, productId: string) {
  const at = clock.now();
  const { rows } = await sql<Record<'day' | 'month' | 'product_day' | 'product_month', string>>`
    select coalesce(sum(cost_micros) filter (where today), 0) as day, coalesce(sum(cost_micros), 0) as month,
      coalesce(sum(cost_micros) filter (where today and product_id = ${productId}), 0) as product_day,
      coalesce(sum(cost_micros) filter (where product_id = ${productId}), 0) as product_month
    from (select s.product_id, s.cost_micros, s.sampled_at at time zone o.time_zone
          >= date_trunc('day', ${at}::timestamptz at time zone o.time_zone) as today
        from samples s join organizations o on o.id = s.org_id
        where s.org_id = ${orgId} and s.kind = 'store_rank' and s.sampled_at at time zone o.time_zone
          >= date_trunc('month', ${at}::timestamptz at time zone o.time_zone)) mine`.execute(trx);
  const of = (key: 'day' | 'month' | 'product_day' | 'product_month') => Number(rows[0]?.[key] ?? 0);
  return {
    organization: { day: of('day'), month: of('month') },
    product: { day: of('product_day'), month: of('product_month') },
  };
}

/** Sets the money aside and writes the order down, before it is sent. Null: a budget has no room for it. */
const plan = (ctx: JobContext, orgId: string, query: TrackedQuery): Promise<Order | null> =>
  ctx.inOrg(orgId, async (call) => {
    const budgets = await budgetsOver(contextFor(call, ctx), query.product_id, priceMicros);
    const spent = await spentHere(call, query.product_id);
    const fits = budgets.every(
      ({ subject, period, left_micros }) =>
        left_micros - (subject === 'organization' ? spent.organization : spent.product)[period] >=
        priceMicros,
    );
    if (!fits) return null;
    const asked_at = call.clock.now();
    const id = ctx.ids.next();
    await call.trx
      .insertInto('samples')
      .values({
        id,
        org_id: orgId,
        product_id: query.product_id,
        kind: 'store_rank',
        engine: query.engine,
        tracked_query_id: query.id,
        setting: json({ ...query.setting, depth }),
        state: 'planned',
        sampled_at: asked_at,
        asked_at,
        adapter_version,
        cost_micros: priceMicros,
      })
      .execute();
    return { id, asked_at, task_id: null, cost_micros: priceMicros };
  });

const forget = ({ trx, orgId }: OrgCall, { id }: Order) =>
  trx
    .deleteFrom('samples')
    .where('org_id', '=', orgId)
    .where('id', '=', id)
    .where('state', '=', 'planned')
    .execute();

/** The vendor has it, and will say so under this number. */
const ordered = (
  ctx: JobContext,
  orgId: string,
  order: Order,
  given: { readonly task_id: string; readonly cost_micros: number | null },
): Promise<Order> =>
  ctx.inOrg(orgId, async ({ trx }) => {
    const cost_micros = given.cost_micros ?? order.cost_micros;
    await trx
      .updateTable('samples')
      .set({
        cost_micros,
        setting: sql`setting || jsonb_build_object('vendor_task_id', ${given.task_id}::text)`,
      })
      .where('org_id', '=', orgId)
      .where('id', '=', order.id)
      .where('state', '=', 'planned')
      .execute();
    return { ...order, task_id: given.task_id, cost_micros };
  });

/** What the vendor calls the storefront and the language. Null: it does not read there. */
async function settingAtVendor({ ask }: Asks, { setting }: TrackedQuery) {
  const { country, language } = setting;
  const locations = await ask('locations', {}, locationsShape);
  const location = locations.find((one) => one.country === country.toLowerCase());
  const languages = (await ask('languages', {}, languagesShape)).map(({ language_code }) => language_code);
  const wanted = language.toLowerCase();
  const known =
    languages.find((code) => code.toLowerCase() === wanted) ??
    languages.find((code) => code.toLowerCase() === wanted.split(/[-_]/)[0]);
  return location === undefined || known === undefined
    ? null
    : { location_code: location.location_code, language_code: known };
}

export async function readAtVendor(
  ctx: JobContext,
  org_id: string,
  { query, listing, failed_tries }: Term,
): Promise<Later | undefined> {
  const asks = asksOf(ctx, org_id, { provider, connection_id: null });
  const now = () => ctx.clock.now();
  const fail = async (order: Order | null, reason: FailedReason, says: string) => {
    const how = { read_at: now(), adapter_version, cost_micros: order?.cost_micros ?? 0 };
    await ctx.inOrg(org_id, async (call) => {
      if (order !== null) await forget(call, order);
      await keepFailure(call, ctx, atDepth(query, depth), how, reason);
    });
    ctx.log.warn({ org_id, tracked_query_id: query.id, reason: says }, 'The vendor gave no reading');
    return reason === 'setting_mismatch' ? undefined : tryAgain(ctx, failed_tries, says);
  };

  const work = async (): Promise<Later | undefined> => {
    let order = await ctx.inOrg(org_id, (call) => openOrder(call, query));
    if (order !== null && now().getTime() - order.asked_at.getTime() >= patienceMs)
      return fail(order, 'timeout', 'The vendor did not read the store within a day');
    if (order !== null && order.task_id === null) {
      // The answer to the order was lost. It may be paid, so it is looked for before another one is sent.
      const args = { reference: order.id, since: order.asked_at.toISOString() };
      const found = await asks.ask('find_reading', args, foundShape);
      if (found.state === 'too_early')
        return later(new Date(found.ask_again_at), 'The vendor cannot say yet whether it has the order');
      if (found.state === 'found') order = await ordered(ctx, org_id, order, found);
      else {
        const lost = order;
        await ctx.inOrg(org_id, (call) => forget(call, lost));
        order = null;
      }
    }
    if (order === null) {
      const setting = await settingAtVendor(asks, query);
      if (setting === null)
        return fail(null, 'setting_mismatch', 'The vendor does not read this storefront or language');
      const planned = await plan(ctx, org_id, query);
      if (planned === null) {
        ctx.log.warn(
          { org_id, tracked_query_id: query.id },
          'The budget has no room for a reading of the App Store',
        );
        return undefined;
      }
      const args = {
        keyword: query.text,
        ...setting,
        depth,
        reference: planned.id,
        most_micros: planned.cost_micros,
      };
      try {
        await ordered(ctx, org_id, planned, await asks.ask('start_reading', args, orderShape));
      } catch (error) {
        // Only where the vendor certainly did not take it may the order be written off.
        if (isConnectorError(error) && error.happened === 'no') {
          await ctx.inOrg(org_id, (call) => forget(call, planned));
          throw error;
        }
        return later(new Date(now().getTime() + looksAgainMs), 'The answer to the order was lost');
      }
      return later(new Date(now().getTime() + looksAgainMs), 'The vendor reads the store');
    }

    const read = await asks.ask('reading', { task_id: order.task_id, reference: order.id }, readingShape);
    if (read.state === 'waiting')
      return later(new Date(now().getTime() + looksAgainMs), 'The vendor reads the store');
    if (read.state === 'failed') return fail(order, 'timeout', read.reason);
    const own = read.apps.find(({ app_id }) => app_id === listing.item_id);
    const paid = order;
    await ctx.inOrg(org_id, async (call) => {
      await forget(call, paid);
      await keepReading(call, ctx, kind, {
        query: atDepth(query, depth),
        reading: {
          position: own?.position ?? null,
          result_url: own?.url ?? null,
          ai_overview_shown: null,
          // Apple's public search comes near what a phone shows, and is not the same (15 section 8.2).
          approximate: true,
        },
        how: {
          read_at: read.read_at === null ? now() : new Date(read.read_at),
          adapter_version,
          cost_micros: paid.cost_micros,
        },
      });
    });
    return undefined;
  };

  return orWait(ctx, async () => {
    try {
      return await work();
    } catch (error) {
      if (!isConnectorError(error) || !missing.has(error.kind)) throw error;
      ctx.log.info({ org_id, tracked_query_id: query.id }, 'The rank-tracking vendor is not connected');
      return undefined;
    }
  });
}
