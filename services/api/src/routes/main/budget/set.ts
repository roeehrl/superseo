/** `budget.set`. Chapter 23 section 16: inside the plan's limits, and no agent raises its own budget. */
import { budgetSubjects } from '@superseo/api-contract/manifest/guardrails';
import { type MainInput, refuse } from '@superseo/api-contract/ops';
import contracts, { modelSpendLimitKey } from '@superseo/api-contract/ops/main/budget';
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { agentNameOf } from '../../../domain/runs/about.ts';
import { planLimit, readShownBudgets, type ShownBudget } from '../../../domain/runs/budgets.ts';
import { runwayJob } from '../../../domain/runway/consumer.ts';

type Asked = MainInput<'budget.set'>;

interface Target {
  /** What it is called, for the person. */
  readonly name: string;
  readonly productId: string | null;
  readonly columns: {
    readonly product_id: string | null;
    readonly campaign_id: string | null;
    readonly agent_id: string | null;
    readonly connection_id: string | null;
  };
}

const none = { product_id: null, campaign_id: null, agent_id: null, connection_id: null };
const dollars = (micros: number): string => `$${(micros / 1_000_000).toFixed(2)}`;

/** The record that the budget is for. */
async function targetOf(ctx: ReadContext, { subject, subject_id: id }: Asked): Promise<Target> {
  const { trx, orgId } = ctx;
  if (subject === 'organization') {
    if (id !== undefined) {
      throw refuse.invalid('subject_id', 'The budget of the organization names no other record.');
    }
    return { name: 'the organization', productId: null, columns: none };
  }
  if (id === undefined) throw refuse.invalid('subject_id', `Name the ${subject} that the budget is for.`);
  switch (subject) {
    case 'product': {
      const row = await trx
        .selectFrom('products')
        .select('name')
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .executeTakeFirst();
      if (row === undefined) throw refuse.notFound('product');
      ctx.inScope(id);
      return { name: row.name, productId: id, columns: { ...none, product_id: id } };
    }
    case 'campaign': {
      const row = await trx
        .selectFrom('campaigns')
        .select(['name', 'product_id'])
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .executeTakeFirst();
      if (row === undefined) throw refuse.notFound('campaign');
      ctx.inScope(row.product_id);
      return { name: row.name, productId: row.product_id, columns: { ...none, campaign_id: id } };
    }
    case 'agent': {
      const row = await trx
        .selectFrom('agents')
        .select(['name', 'agent_type', 'product_id', 'removed_at'])
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .executeTakeFirst();
      if (row === undefined || row.removed_at !== null) throw refuse.notFound('agent');
      ctx.inScope(row.product_id);
      return {
        name: `the ${agentNameOf(row.agent_type, row.name)}`,
        productId: row.product_id,
        columns: { ...none, agent_id: id },
      };
    }
    case 'connection': {
      const row = await trx
        .selectFrom('connections')
        .select(['provider', 'label', 'state'])
        .where('org_id', '=', orgId)
        .where('id', '=', id)
        .executeTakeFirst();
      if (row === undefined || row.state === 'removed') throw refuse.notFound('connection');
      return {
        name: `paid reads of ${row.label === '' ? row.provider : row.label}`,
        productId: null,
        columns: { ...none, connection_id: id },
      };
    }
  }
}

/** How many days the organization's month of now has. */
async function daysOfMonth(ctx: ReadContext): Promise<number> {
  const { rows } = await sql<{ days: number }>`
    select extract(day from date_trunc('month', ${ctx.now}::timestamptz at time zone time_zone)
      + interval '1 month' - interval '1 day')::int as days
    from organizations where id = ${ctx.orgId}`.execute(ctx.trx);
  const [month] = rows;
  if (month === undefined) throw new Error('The organization is gone');
  return month.days;
}

/**
 * The budget of anything stays under what the plan gives the whole organization: for a day, and for a month that
 * many days. The organization's own budget for a day is what holds its runs to the plan, so it can be made
 * lower and is never taken away.
 */
async function holdToPlan(
  ctx: ReadContext,
  { subject, period, amount_micros: amount }: Asked,
  before: ShownBudget | undefined,
): Promise<void> {
  if (subject === 'connection') return;
  const most = await planLimit(ctx, modelSpendLimitKey);
  if (most === null) return;
  const allows = `Your plan allows ${dollars(most)} a day for models`;
  if (amount === null) {
    if (subject !== 'organization' || period !== 'day' || before === undefined) return;
    throw refuse.limit(
      `${allows}, and this budget holds the organization to it. Set it to ${dollars(most)} or less.`,
    );
  }
  if (period === 'day') {
    if (amount > most) throw refuse.limit(`${allows}.`);
    return;
  }
  const inMonth = most * (await daysOfMonth(ctx));
  if (amount > inMonth) throw refuse.limit(`${allows}, which is ${dollars(inMonth)} this month.`);
}

/**
 * A platform agent moves what is not spent between the products: below the organization, inside its total, and
 * never for itself. Chapter 22 section 2.
 */
async function holdAgent(ctx: ReadContext, asked: Asked, target: Target, before: ShownBudget | undefined) {
  const { caller, orgId, trx } = ctx;
  if (caller.kind !== 'platform_agent') return;
  const { subject, period, amount_micros: amount } = asked;
  if (subject === 'organization' || subject === 'connection') {
    throw refuse.never({
      text: 'An agent sets budgets below the organization alone. An admin sets this one.',
    });
  }
  const isMore = amount === null || amount > (before?.amount_micros ?? Number.POSITIVE_INFINITY);
  const run = await trx
    .selectFrom('runs')
    .select('agent_id')
    .where('org_id', '=', orgId)
    .where('id', '=', caller.runId)
    .executeTakeFirst();
  if (isMore && target.columns.agent_id !== null && target.columns.agent_id === run?.agent_id) {
    throw refuse.never({ text: 'No agent raises its own budget. An admin can.' });
  }
  if (amount === null) throw refuse.never({ text: 'An agent takes no budget away. An admin can.' });
  const all = await trx
    .selectFrom('budgets')
    .select(['id', 'subject', 'amount_micros'])
    .where('org_id', '=', orgId)
    .where('period', '=', period)
    .execute();
  const total = all.find((row) => row.subject === 'organization');
  if (total === undefined) {
    throw refuse.state(
      'no total',
      `The organization has no budget for a ${period}, so nothing says how much there is to share. An admin sets it.`,
    );
  }
  // The products share the whole. A campaign or an agent spends out of its product's part.
  const others =
    subject === 'product'
      ? all
          .filter((row) => row.subject === 'product' && row.id !== before?.id)
          .reduce((sum, row) => sum + Number(row.amount_micros), 0)
      : 0;
  if (others + amount > Number(total.amount_micros)) {
    throw refuse.budget(
      `The organization has ${dollars(Number(total.amount_micros))} for the ${period}, and ${dollars(others)} of it is given to other products.`,
    );
  }
}

async function checked(ctx: ReadContext, asked: Asked) {
  const allowed: readonly string[] = budgetSubjects.find(({ key }) => key === asked.subject)?.periods ?? [];
  if (!allowed.includes(asked.period)) {
    throw refuse.invalid('period', 'Paid reads of a connection have a budget for a month.');
  }
  const target = await targetOf(ctx, asked);
  const { product_id, campaign_id, agent_id, connection_id } = target.columns;
  const [before] = await readShownBudgets(
    ctx,
    sql`b.subject = ${asked.subject} and b.period = ${asked.period}
      and b.product_id is not distinct from ${product_id}::uuid
      and b.campaign_id is not distinct from ${campaign_id}::uuid
      and b.agent_id is not distinct from ${agent_id}::uuid
      and b.connection_id is not distinct from ${connection_id}::uuid`,
  );
  await holdToPlan(ctx, asked, before);
  await holdAgent(ctx, asked, target, before);
  return { target, before };
}

/** What is spent in the period so far, also where no budget stands yet. */
async function spentSoFar(ctx: ReadContext, asked: Asked, target: Target): Promise<number> {
  const { product_id, campaign_id, agent_id, connection_id } = target.columns;
  if (connection_id !== null) {
    const { rows } = await sql<{ spent: string }>`
      select coalesce((quota#>>'{paid,spent_micros}')::numeric::bigint, 0) as spent from connections
        where org_id = ${ctx.orgId} and id = ${connection_id}
          and quota#>>'{paid,month}' = to_char(${ctx.now}::timestamptz at time zone 'UTC', 'YYYY-MM')`.execute(
      ctx.trx,
    );
    return Number(rows[0]?.spent ?? 0);
  }
  const { rows } = await sql<{ spent: string }>`
    select coalesce(sum(m.cost_micros), 0) as spent from model_calls m join organizations o on o.id = m.org_id
      where m.org_id = ${ctx.orgId}
        and m.created_at >= date_trunc(${asked.period}, ${ctx.now}::timestamptz at time zone o.time_zone)
          at time zone o.time_zone
        and (${product_id}::uuid is null or m.product_id = ${product_id}::uuid)
        and (${campaign_id}::uuid is null or m.campaign_id = ${campaign_id}::uuid)
        and (${agent_id}::uuid is null or m.run_id in (
          select r.id from runs r where r.org_id = m.org_id and r.agent_id = ${agent_id}::uuid))`.execute(
    ctx.trx,
  );
  return Number(rows[0]?.spent ?? 0);
}

export const change = mainPart(contracts, {
  'budget.set': {
    async would(ctx, asked) {
      const { target, before } = await checked(ctx, asked);
      const spent = before?.spent_micros ?? (await spentSoFar(ctx, asked, target));
      const { amount_micros: amount, period } = asked;
      const each = period === 'day' ? 'a day' : 'a month';
      const already = `${dollars(spent)} is already spent ${period === 'day' ? 'today' : 'this month'}.`;
      if (amount === null) {
        return {
          what:
            before === undefined
              ? `No budget ${each} is set for ${target.name}, so nothing changes.`
              : `Takes away the budget of ${dollars(before.amount_micros)} ${each} for ${target.name}. ${already}`,
        };
      }
      const was = before === undefined ? '' : `, in place of ${dollars(before.amount_micros)}`;
      const stops =
        asked.subject === 'connection' ? 'No more is read.' : 'The runs under it stop at their next step.';
      return {
        what: `Sets ${dollars(amount)} ${each} for ${target.name}${was}. ${already}${spent >= amount ? ` ${stops}` : ''}`,
      };
    },
    async run(ctx, asked) {
      const { target, before } = await checked(ctx, asked);
      const { subject, period, amount_micros: amount } = asked;
      if (amount === (before?.amount_micros ?? null)) {
        ctx.unchanged();
        return { budget: before ?? null };
      }
      let budget: ShownBudget | null = null;
      let id = before?.id;
      if (amount === null) {
        await ctx.trx
          .deleteFrom('budgets')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', id ?? '')
          .execute();
      } else {
        const who = { set_by: ctx.who.membership_id, set_via_login_id: ctx.who.login_id };
        // Two calls that set the same budget at once end in one row, with the later amount.
        const row = await ctx.trx
          .insertInto('budgets')
          .values({
            id: ctx.ids.next(),
            org_id: ctx.orgId,
            subject,
            period,
            amount_micros: amount,
            ...target.columns,
            ...who,
          })
          .onConflict((conflict) =>
            conflict.constraint('budgets_one_key').doUpdateSet({ amount_micros: amount, ...who }),
          )
          .returning('id')
          .executeTakeFirstOrThrow();
        id = row.id;
        [budget = null] = await readShownBudgets(ctx, sql`b.id = ${id}`);
        // A higher budget can be passed again, and is then told again.
        await ctx.trx
          .updateTable('budgets')
          .set({
            ...(budget?.state === 'open' ? { warned_period: null } : {}),
            ...(budget?.state === 'spent' ? {} : { spent_period: null }),
            amount_micros: amount,
          })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', id)
          .execute();
      }
      ctx.record({
        kind: 'budget',
        id: id ?? '',
        name: `Budget for ${target.name}, by ${period}`,
        product_id: target.productId,
      });
      ctx.audit({
        details: { subject, period, before_micros: before?.amount_micros ?? null, after_micros: amount },
      });
      // What is left of a month is one of the things that say until when a product runs alone.
      await ctx.enqueue(runwayJob(ctx.orgId));
      return { budget };
    },
  },
});
