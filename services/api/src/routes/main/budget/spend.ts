/** `budget.get` and `budget.ledger`: what models cost, from the calls themselves. Chapter 22 section 16.7. */
import { agentTypes } from '@superseo/api-contract/manifest/agents';
import { budgetNumbers } from '@superseo/api-contract/manifest/guardrails';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type ledgerRowSchema, modelSpendLimitKey } from '@superseo/api-contract/ops/main/budget';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { agentNameOf } from '../../../domain/runs/about.ts';
import { planLimit, readShownBudgets, timeZoneOf } from '../../../domain/runs/budgets.ts';

type LedgerRow = z.infer<typeof ledgerRowSchema>;

const chartDays = 14;
const usualLedgerDays = 28;
const mostLedgerDays = 400;
const mostRows = 2000;
const dayMs = 86_400_000;

/** The organization's day of a moment, as a date. */
const dayIn = (at: Date, zone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zone, dateStyle: 'short' }).format(at);
const daysBefore = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) - days * dayMs).toISOString().slice(0, 10);
const daysBetween = (from: string, to: string): number => (Date.parse(to) - Date.parse(from)) / dayMs;

async function needProduct(ctx: ReadContext, id: string): Promise<void> {
  const found = await ctx.trx
    .selectFrom('products')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (found === undefined) throw refuse.notFound('product');
}

interface Sums {
  readonly calls: string;
  readonly cost: string;
}
const costOf = (row: Sums | undefined) => ({
  calls: Number(row?.calls ?? 0),
  cost_micros: Number(row?.cost ?? 0),
});

export const spend = mainPart(contracts, {
  'budget.get': {
    async run(ctx, input) {
      const { trx, orgId, now } = ctx;
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await needProduct(ctx, productId);
      const zone = await timeZoneOf(ctx);
      const today = dayIn(now, zone);
      const ofProduct = productId === null ? sql`true` : sql`c.product_id = ${productId}`;
      // A run of a product is also held to the budget of the organization.
      const budgets = await readShownBudgets(
        ctx,
        productId === null
          ? sql`true`
          : sql`(b.subject = 'organization' or coalesce(b.product_id, c.product_id, a.product_id) = ${productId})`,
      );
      const byProduct = await sql<{ id: string | null; name: string | null; day: string; month: string }>`
        select c.product_id as id, p.name,
          coalesce(sum(c.cost_micros) filter (where c.created_at >= ${today}::date::timestamp at time zone ${zone}), 0)
            as day,
          sum(c.cost_micros) as month
        from model_calls c left join products p on p.org_id = c.org_id and p.id = c.product_id
        where c.org_id = ${orgId} and ${ofProduct}
          and c.created_at >= date_trunc('month', ${today}::date::timestamp) at time zone ${zone}
        group by c.product_id, p.name order by sum(c.cost_micros) desc, p.name nulls last`.execute(trx);
      const days = await sql<{ day: string; cost: string }>`
        select to_char(d.day, 'YYYY-MM-DD') as day, coalesce(sum(c.cost_micros), 0) as cost
        from generate_series(${daysBefore(today, chartDays - 1)}::timestamp, ${today}::timestamp, interval '1 day') d (day)
        left join model_calls c on c.org_id = ${orgId} and ${ofProduct}
          and c.created_at >= d.day at time zone ${zone}
          and c.created_at < (d.day + interval '1 day') at time zone ${zone}
        group by d.day order by d.day`.execute(trx);
      const sum = (field: 'day' | 'month') =>
        byProduct.rows.reduce((total, row) => total + Number(row[field]), 0);
      return {
        budgets,
        spent: { day_micros: sum('day'), month_micros: sum('month') },
        by_product: byProduct.rows.map((row) => ({
          product: row.id === null ? null : { id: row.id, name: row.name ?? '' },
          day_micros: Number(row.day),
          month_micros: Number(row.month),
        })),
        days: days.rows.map(({ day, cost }) => ({ day, cost_micros: Number(cost) })),
        run_defaults: agentTypes.map(({ key, name, budget }) => ({
          agent_type: key,
          agent_name: name,
          budget_micros: budget.budget_micros,
        })),
        plan_day_limit_micros: await planLimit(ctx, modelSpendLimitKey),
        reserve_percent: budgetNumbers.reserve_percent,
        time_zone: zone,
        read_at: now,
      };
    },
  },

  'budget.ledger': {
    async run(ctx, input) {
      const { trx, orgId, now } = ctx;
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await needProduct(ctx, productId);
      const zone = await timeZoneOf(ctx);
      const today = dayIn(now, zone);
      const to = input.to ?? today;
      const from = input.from ?? daysBefore(to, usualLedgerDays - 1);
      if (from > to) throw refuse.invalid('from', 'The range begins before it ends.');
      if (daysBetween(from, to) >= mostLedgerDays) {
        throw refuse.invalid('from', `The range is ${mostLedgerDays} days at the most.`);
      }
      const filters = [sql`c.org_id = ${orgId}`];
      if (productId !== null) filters.push(sql`c.product_id = ${productId}`);
      if (input.agent_types !== undefined)
        filters.push(sql`c.agent_type = any(${input.agent_types}::text[])`);
      if (input.provider !== undefined) filters.push(sql`c.provider = ${input.provider}`);
      const held = sql.join(filters, sql` and `);
      const start = (day: string) => sql`${day}::date::timestamp at time zone ${zone}`;
      const after = sql`(${to}::date + 1)::timestamp at time zone ${zone}`;
      const calls = sql`(
        select c.*, (c.created_at at time zone ${zone})::date as day,
          c.input_tokens + c.cache_read_tokens + c.cache_write_tokens as all_input,
          c.output_tokens + c.reasoning_tokens as all_output
        from model_calls c where ${held} and c.created_at >= ${start(from)} and c.created_at < ${after}) c`;

      const day = input.by_day ? sql`to_char(c.day, 'YYYY-MM-DD')` : sql`null::text`;
      const ofType = input.group_by === 'product' ? sql`null::text` : sql`c.agent_type`;
      const ofProduct = input.group_by === 'agent_type' ? sql`null::uuid` : sql`c.product_id`;
      const ofRun = input.group_by === 'run' ? sql`c.run_id` : sql`null::uuid`;
      const { rows } = await sql<{
        day: string | null;
        agent_type: string | null;
        product_id: string | null;
        product_name: string | null;
        run_id: string | null;
        provider: string;
        tier: string | null;
        calls: string;
        input: string;
        cached: string;
        output: string;
        cost: string;
      }>`
        with lines as (
          select ${day} as day, ${ofType} as agent_type, ${ofProduct} as product_id, ${ofRun} as run_id,
            c.provider, c.tier, count(*) as calls, sum(c.all_input) as input, sum(c.cache_read_tokens) as cached,
            sum(c.all_output) as output, sum(c.cost_micros) as cost
          from ${calls} group by 1, 2, 3, 4, c.provider, c.tier
        )
        select l.*, p.name as product_name from lines l
        left join products p on p.org_id = ${orgId} and p.id = l.product_id
        order by l.day desc nulls last, l.cost desc, l.agent_type nulls last, p.name nulls last, l.run_id, l.provider,
          l.tier limit ${mostRows + 1}`.execute(trx);
      const sums = await sql<
        Sums & { provider: string | null; tier: string | null; which: number; input: string; output: string }
      >`
        select c.provider, c.tier, grouping(c.provider, c.tier) as which, count(*) as calls,
          sum(c.cost_micros) as cost, sum(c.all_input) as input, sum(c.all_output) as output
        from ${calls} group by grouping sets ((), (c.provider), (c.tier))
        order by sum(c.cost_micros) desc nulls last, c.provider, c.tier`.execute(trx);
      const now_ = await sql<Sums>`
        select count(*) as calls, sum(c.cost_micros) as cost from model_calls c
        where ${held} and c.created_at >= ${start(today)}`.execute(trx);
      // `grouping` counts the columns that a line is not split by: 3 is the whole, 1 a provider, 2 a tier.
      const total = sums.rows.find(({ which }) => which === 3);
      return {
        from,
        to,
        time_zone: zone,
        rows: rows.slice(0, mostRows).map(
          (row): LedgerRow => ({
            day: row.day,
            agent_type: row.agent_type as LedgerRow['agent_type'],
            agent_name: row.agent_type === null ? null : agentNameOf(row.agent_type, null),
            product: row.product_id === null ? null : { id: row.product_id, name: row.product_name ?? '' },
            run_id: row.run_id,
            provider: row.provider,
            tier: row.tier,
            calls: Number(row.calls),
            input_tokens: Number(row.input),
            cached_tokens: Number(row.cached),
            output_tokens: Number(row.output),
            cost_micros: Number(row.cost),
          }),
        ),
        cut: rows.length > mostRows,
        total: {
          ...costOf(total),
          input_tokens: Number(total?.input ?? 0),
          output_tokens: Number(total?.output ?? 0),
        },
        today: costOf(now_.rows[0]),
        by_provider: sums.rows
          .filter(({ which }) => which === 1)
          .map((row) => ({ provider: row.provider ?? '', ...costOf(row) })),
        by_tier: sums.rows
          .filter(({ which }) => which === 2)
          .map((row) => ({ tier: row.tier, ...costOf(row) })),
        read_at: now,
      };
    },
  },
});
