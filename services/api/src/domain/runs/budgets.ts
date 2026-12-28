/** The rows of `budgets` with what is spent of them. Chapter 23 section 16. */
import type { budgetSchema } from '@superseo/api-contract/ops/main/budget';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { agentNameOf } from './about.ts';

export type ShownBudget = z.infer<typeof budgetSchema>;

interface BudgetRow {
  readonly id: string;
  readonly subject: ShownBudget['subject'];
  readonly product_id: string | null;
  readonly campaign_id: string | null;
  readonly agent_id: string | null;
  readonly connection_id: string | null;
  readonly of_product_id: string | null;
  readonly name: string | null;
  readonly agent_type: string | null;
  readonly product_name: string | null;
  readonly period: ShownBudget['period'];
  readonly amount_micros: string;
  readonly spent_micros: string;
  readonly starts: Date;
  readonly ends: Date;
  readonly set_by: string | null;
  readonly set_via_login_id: string | null;
  readonly updated_at: Date;
}

/** Where the 80% of a notice stands: the row then says `warned`. */
const warnedFrom = 0.8;

/**
 * Budgets, of the wide ones first. The period of a model budget is the organization's day or month. A connection
 * counts its paid reads by the month in UTC, as the collector does (`core/paid-reads.ts` of the connectors).
 */
export async function readShownBudgets(
  ctx: ReadContext,
  where: RawBuilder<unknown> = sql`true`,
): Promise<ShownBudget[]> {
  const { rows } = await sql<BudgetRow>`
    with own as (
      select b.*, o.name as org_name,
        case when b.subject = 'connection' then 'UTC' else o.time_zone end as zone
      from budgets b join organizations o on o.id = b.org_id where b.org_id = ${ctx.orgId}
    ), mine as (
      select own.*,
        date_trunc(period, ${ctx.now}::timestamptz at time zone zone) at time zone zone as starts,
        (date_trunc(period, ${ctx.now}::timestamptz at time zone zone)
          + case period when 'day' then interval '1 day' else interval '1 month' end) at time zone zone as ends
      from own
    )
    select b.id, b.subject, b.product_id, b.campaign_id, b.agent_id, b.connection_id, b.period, b.amount_micros,
      b.starts, b.ends, b.set_by, b.set_via_login_id, b.updated_at, a.agent_type, ap.name as product_name,
      coalesce(b.product_id, c.product_id, a.product_id) as of_product_id,
      case b.subject when 'organization' then b.org_name when 'product' then p.name when 'campaign' then c.name
        when 'agent' then a.name else coalesce(nullif(n.label, ''), n.external_name, n.provider) end as name,
      case when b.subject = 'connection'
        then case when n.quota#>>'{paid,month}' = to_char(b.starts at time zone 'UTC', 'YYYY-MM')
          then (n.quota#>>'{paid,spent_micros}')::numeric::bigint else 0 end
        else (select coalesce(sum(m.cost_micros), 0)::bigint from model_calls m
          where m.org_id = ${ctx.orgId} and m.created_at >= b.starts
            and (b.subject <> 'product' or m.product_id = b.product_id)
            and (b.subject <> 'campaign' or m.campaign_id = b.campaign_id)
            and (b.subject <> 'agent' or m.run_id in (
              select r.id from runs r where r.org_id = m.org_id and r.agent_id = b.agent_id)))
          + case when b.subject in ('organization', 'product') then (
              select coalesce(sum(s.cost_micros), 0)::bigint from samples s
              where s.org_id = ${ctx.orgId} and s.sampled_at >= b.starts
                and (b.subject <> 'product' or s.product_id = b.product_id)
            ) else 0::bigint end
        end as spent_micros
    from mine b
    left join products p on p.org_id = b.org_id and p.id = b.product_id
    left join campaigns c on c.org_id = b.org_id and c.id = b.campaign_id
    left join agents a on a.org_id = b.org_id and a.id = b.agent_id
    left join products ap on ap.org_id = a.org_id and ap.id = a.product_id
    left join connections n on n.org_id = b.org_id and n.id = b.connection_id
    where ${where}
    order by array_position(array['organization', 'product', 'campaign', 'agent', 'connection'], b.subject),
      name, b.period, b.id`.execute(ctx.trx);
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.set_by, via: row.set_via_login_id })),
  );
  return rows.map((row): ShownBudget => {
    const amount = Number(row.amount_micros);
    const spent = Number(row.spent_micros);
    const share = amount === 0 ? 1 : spent / amount;
    const length = row.ends.getTime() - row.starts.getTime();
    const passed = Math.max(1, ctx.now.getTime() - row.starts.getTime());
    const agent =
      row.agent_type === null
        ? null
        : `${agentNameOf(row.agent_type, row.name)}${row.product_name === null ? '' : `, ${row.product_name}`}`;
    return {
      id: row.id,
      subject: row.subject,
      subject_id: row.product_id ?? row.campaign_id ?? row.agent_id ?? row.connection_id,
      name: agent ?? row.name ?? '',
      product_id: row.of_product_id,
      period: row.period,
      amount_micros: amount,
      spent_micros: spent,
      left_micros: Math.max(0, amount - spent),
      percent: Math.round(share * 1000) / 10,
      state: share >= 1 ? 'spent' : share >= warnedFrom ? 'warned' : 'open',
      period_starts_at: row.starts.toISOString(),
      period_ends_at: row.ends.toISOString(),
      pace_micros: Math.round((spent / passed) * length),
      set_by: named({ by: row.set_by, via: row.set_via_login_id }),
      set_at: row.updated_at.toISOString(),
    };
  });
}

/** The time zone in which the organization's days begin. */
export async function timeZoneOf(ctx: ReadContext): Promise<string> {
  const { time_zone } = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return time_zone;
}

/** One limit of the organization: what was given to it alone, then its copy of the plan's, then the plan's. */
export async function planLimit(ctx: ReadContext, key: string): Promise<number | null> {
  const { rows } = await sql<{ value: string | null }>`
    select l.value from plan_limits l
      where l.key = ${key} and (l.org_id = ${ctx.orgId}
        or (l.source = 'plan' and l.plan = (select plan from organizations where id = ${ctx.orgId})))
      order by array_position(array['own', 'assigned', 'plan'], l.source) limit 1`.execute(ctx.trx);
  const value = rows[0]?.value;
  return value === null || value === undefined ? null : Number(value);
}
