/** Numbers that cost money for each run: it says the cost first. Chapter 15 section 4.1, chapter 09 section 4. */
import type { ProviderKey } from '@superseo/api-contract/manifest/providers';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/metric';
import type { ReadContext, WriteContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { adapters } from '../../../domain/connections/index.ts';
import { fitsBudgets } from '../../../domain/machines/conditions.ts';
import { checkNoRun, startRun } from '../../../domain/metrics/collect.ts';
import {
  collectorEntry,
  connectionsOf,
  isUsable,
  providerName,
  type SourceRecord,
  showRuns,
  sourceName,
} from '../../../domain/metrics/index.ts';
import { findProduct, mustBeInUse } from '../../../domain/products/find.ts';
import { dataOf } from '../../../domain/sources/index.ts';

const source = 'keyword_data';
/** The most queries of one run: the provider's own limits. */
const most = { volumes: 1_000, related: 20 } as const;

interface Asked {
  readonly product_id: string;
  readonly connection_id: string;
  readonly kind: 'volumes' | 'related';
  readonly queries: readonly string[];
  readonly country?: string | undefined;
  readonly language?: string | undefined;
}

const dollars = (micros: number): string => `$${(micros / 1_000_000).toFixed(2)}`;

interface Plan {
  readonly queries: string[];
  readonly provider: string;
  readonly cost_micros: number;
}

/** Everything that can refuse it, and what it can cost at most. */
async function planOf(ctx: ReadContext, asked: Asked): Promise<Plan> {
  mustBeInUse(await findProduct(ctx, asked.product_id));
  const connection = (await connectionsOf(ctx, [asked.connection_id])).get(asked.connection_id);
  if (connection === undefined) throw refuse.notFound('connection');
  const providers: readonly string[] = collectorEntry(source)?.providers ?? [];
  if (!providers.includes(connection.provider)) {
    throw refuse.invalid(
      'connection_id',
      `Volumes of queries come from ${providers.map(providerName).join(' or ')}.`,
    );
  }
  if (!isUsable(connection.state)) {
    throw refuse.state(connection.state, 'This connection has to work first.', 'connection.reconnect');
  }
  const queries = [...new Set(asked.queries.map((query) => query.toLowerCase()))];
  if (queries.length > most[asked.kind]) {
    throw refuse.invalid('queries', `One run takes up to ${most[asked.kind]} of them.`);
  }
  if (queries.some((query) => query.split(/\s+/).length > 10)) {
    throw refuse.invalid('queries', 'A query has up to 10 words.');
  }
  const adapter = (await adapters()).get(connection.provider as ProviderKey);
  const read = adapter?.reads[asked.kind === 'volumes' ? 'start_volumes' : 'start_related'];
  const cost_micros = read?.cost_micros?.({ keywords: queries, reference: asked.product_id }) ?? 0;
  if (cost_micros > 0) {
    // A provider that costs money has a budget for each month, and is not read before a person set one.
    const { read_budget: budget } = dataOf(
      await ctx.call('connection.get', { connection_id: connection.id }),
    );
    if (budget !== null && budget.amount_micros - budget.spent_micros < cost_micros) {
      throw refuse.budget(
        `It costs up to ${dollars(cost_micros)}, and ${dollars(Math.max(0, budget.amount_micros - budget.spent_micros))} of this month's ${dollars(budget.amount_micros)} for ${providerName(connection.provider)} is left.`,
        { operation: 'budget.set' },
      );
    }
    if (!(await fitsBudgets(ctx.trx, { productId: asked.product_id, costMicros: cost_micros }))) {
      throw refuse.budget('The budget of this product or of the organization is spent.', {
        operation: 'budget.set',
      });
    }
  }
  return { queries, provider: providerName(connection.provider), cost_micros };
}

/** The one source of paid numbers of a product and a connection, with what its next run asks for. */
async function setRequest(
  ctx: WriteContext,
  asked: Asked,
  queries: readonly string[],
): Promise<SourceRecord> {
  const known = await ctx.trx
    .selectFrom('metric_sources')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', asked.product_id)
    .where('source', '=', source)
    .where('target', '=', asked.connection_id)
    .forUpdate()
    .executeTakeFirst();
  if (known !== undefined) await checkNoRun(ctx, known.id);
  const request = {
    kind: asked.kind,
    queries: [...queries],
    country: asked.country ?? null,
    language: asked.language ?? null,
  };
  const values = {
    connection_id: asked.connection_id,
    settings: { request },
    is_on: true,
    is_paid: true,
    paid_confirmed_at: ctx.now,
    paid_confirmed_by: ctx.who.membership_id,
    paid_confirmed_via_login_id: ctx.who.login_id,
    // Each run is asked for by itself: a yes to one is no yes to the next.
    next_run_at: null,
  };
  if (known !== undefined) {
    return ctx.trx
      .updateTable('metric_sources')
      .set(values)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', known.id)
      .returningAll()
      .executeTakeFirstOrThrow();
  }
  const made = await ctx.trx
    .insertInto('metric_sources')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      product_id: asked.product_id,
      source,
      target: asked.connection_id,
      ...values,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  return made;
}

export default mainPart(contracts, {
  'metric.collect_paid': {
    async acts_on(ctx, input) {
      const { cost_micros } = await planOf(ctx, input);
      return { product_id: input.product_id, cost_micros };
    },
    async would(ctx, input) {
      const { queries, provider, cost_micros } = await planOf(ctx, input);
      const what = input.kind === 'volumes' ? 'the volumes of' : 'the queries near';
      return {
        what: `Asks ${provider} for ${what} ${queries.length} ${queries.length === 1 ? 'query' : 'queries'}. It costs up to ${dollars(cost_micros)}.`,
        cost_micros,
      };
    },
    async run(ctx, input) {
      const { queries, cost_micros } = await planOf(ctx, input);
      const row = await setRequest(ctx, input, queries);
      const run = await startRun(ctx, row);
      ctx.record({
        kind: 'metric_source',
        id: row.id,
        name: sourceName(source),
        product_id: row.product_id,
      });
      ctx.audit({
        details: { collector_run_id: run.id, kind: input.kind, queries: queries.length, cost_micros },
      });
      const [shown] = await showRuns(ctx, [{ ...run, source, target: row.target }]);
      return { run: shown as NonNullable<typeof shown>, queries: queries.length, cost_micros };
    },
  },
});
