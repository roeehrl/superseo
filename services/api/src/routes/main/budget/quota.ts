/** `budget.quota_get`: what waits, and how much of each provider's quota is used. Chapter 18 section 7. */
import { isProviderKey, modelProviders, provider } from '@superseo/api-contract/manifest/providers';
import { refuse } from '@superseo/api-contract/ops';
import contracts, { type quotaUseSchema } from '@superseo/api-contract/ops/main/budget';
import { loadConnectors } from '@superseo/connectors';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { servesProduct } from '../../../domain/connections/index.ts';
import { timeZoneOf } from '../../../domain/runs/budgets.ts';
import { runPlaces } from '../../../domain/runs/rows.ts';
import { waitOf } from '../../../domain/runs/waits.ts';

type Quota = z.infer<typeof quotaUseSchema>;

let paidBudgets: Promise<ReadonlyMap<string, number>> | undefined;
/** The month's budget of a connection for which nobody set one, by provider. */
const usualPaidBudgets = () => {
  paidBudgets ??= loadConnectors().then(
    (connectors) =>
      new Map(
        connectors.flatMap(({ provider: key, month_budget_micros: micros }) =>
          micros === undefined ? [] : [[key, micros] as const],
        ),
      ),
  );
  return paidBudgets;
};

const nameOf = (key: string): string =>
  modelProviders.find((entry) => entry.key === key)?.name ?? (isProviderKey(key) ? provider(key).name : key);

const connectionQuotaSchema = z
  .looseObject({
    used: z.number().min(0).optional().catch(undefined),
    paid: z.object({ month: z.string(), spent_micros: z.number() }).optional().catch(undefined),
  })
  .catch({});

/**
 * An entry of `provider_apps.quota_use`, as the worker writes it. What else it holds, which is the organizations
 * that use the most of the quota, is for the platform's own team alone, and is dropped here.
 */
const appQuotaSchema = z.object({
  name: z.string(),
  /** Such as "units today". */
  unit: z.string(),
  used: z.number().min(0),
  limit: z.number().nullable(),
  resets_at: z.iso.datetime({ offset: true }).nullable(),
});

const forAPerson: readonly string[] = ['approval', 'handoff', 'question', 'post_by_hand'];

interface Day {
  readonly starts: Date;
  readonly ends: Date;
}

async function dayOf(ctx: ReadContext): Promise<Day> {
  const zone = await timeZoneOf(ctx);
  const { rows } = await sql<Day>`
    select date_trunc('day', ${ctx.now}::timestamptz at time zone ${zone}) at time zone ${zone} as starts,
      (date_trunc('day', ${ctx.now}::timestamptz at time zone ${zone}) + interval '1 day') at time zone ${zone}
        as ends`.execute(ctx.trx);
  const [day] = rows;
  if (day === undefined) throw new Error('The day has no beginning');
  return day;
}

async function readQueues(ctx: ReadContext, productId: string | null, day: Day) {
  const { trx, orgId } = ctx;
  const of = (column: string) =>
    productId === null ? sql`true` : sql`${sql.ref(column)} = ${productId}::uuid`;
  const [runs] = (
    await sql<{ running: string; queued: string; oldest: Date | null }>`
      select count(*) filter (where r.state = 'running') as running,
        count(*) filter (where r.state = 'queued') as queued,
        min(r.created_at) filter (where r.state = 'queued') as oldest
      from runs r where r.org_id = ${orgId} and r.state in ('running', 'queued') and ${of('r.product_id')}`.execute(
      trx,
    )
  ).rows;
  const waits = await sql<{ waits_for: unknown; created_at: Date }>`
    select s.waits_for, s.created_at from run_steps s join runs r on r.org_id = s.org_id and r.id = s.run_id
      where s.org_id = ${orgId} and s.state = 'waiting' and r.state in ('running', 'waiting')
        and ${of('r.product_id')}`.execute(trx);
  const forPerson = waits.rows.filter((row) =>
    forAPerson.includes(waitOf(row.waits_for, row.created_at, null)?.for ?? ''),
  ).length;
  const [sessions] = (
    await sql<{ held: string; queued: string }>`
      select count(*) filter (where b.state <> 'queued') as held,
        count(*) filter (where b.state = 'queued') as queued
      from browser_sessions b where b.org_id = ${orgId}
        and b.state in ('queued', 'starting', 'running', 'handoff', 'closing') and ${of('b.product_id')}`.execute(
      trx,
    )
  ).rows;
  const [mail] = (
    await sql<{ queued: string; sent: string }>`
      select count(*) filter (where m.state in ('planned', 'retrying') and q.state = 'running'
          and coalesce(m.next_try_at, m.scheduled_at) < ${day.ends}) as queued,
        count(*) filter (where m.sent_at >= ${day.starts} and m.sent_at < ${day.ends}) as sent
      from sequence_messages m join sequences q on q.org_id = m.org_id and q.id = m.sequence_id
      where m.org_id = ${orgId} and ${of('q.product_id')}
        and (m.state in ('planned', 'retrying') or m.sent_at >= ${day.starts})`.execute(trx)
  ).rows;
  const [cap] = (
    await sql<{ cap: string }>`
      select coalesce(sum(cap_today), 0) as cap from mailboxes
        where org_id = ${orgId} and state in ('ramping', 'sending')`.execute(trx)
  ).rows;
  const [releases] = (
    await sql<{ queued: string; next_at: Date | null }>`
      select count(*) as queued, min(leaves_at) as next_at from approvals
        where org_id = ${orgId} and state = 'approved' and leaves_at is not null and ${of('product_id')}`.execute(
      trx,
    )
  ).rows;
  const [collectors] = (
    await sql<{ queued: string; today: string; failed: string }>`
      select count(*) filter (where state = 'queued') as queued,
        count(*) filter (where created_at >= ${day.starts}) as today,
        count(*) filter (where created_at >= ${day.starts} and state = 'failed') as failed
      from collector_runs where org_id = ${orgId} and ${of('product_id')}
        and (state = 'queued' or created_at >= ${day.starts})`.execute(trx)
  ).rows;
  const rounds = await sql<{ state: string; opens_at: Date; planned: number; cost: string }>`
    select state, opens_at, planned, estimated_cost_micros as cost from sample_rounds
      where org_id = ${orgId} and state in ('planned', 'open') and ${of('product_id')}
      order by opens_at, id`.execute(trx);
  const next = rounds.rows.find(({ state }) => state === 'planned');
  return {
    runs: {
      running: Number(runs?.running ?? 0),
      queued: Number(runs?.queued ?? 0),
      places: runPlaces,
      oldest_queued_at: runs?.oldest ?? null,
    },
    waits: { for_a_person: forPerson, for_a_timer: waits.rows.length - forPerson },
    browser_sessions: { held: Number(sessions?.held ?? 0), queued: Number(sessions?.queued ?? 0) },
    outbound_mail: {
      queued: Number(mail?.queued ?? 0),
      sent_today: Number(mail?.sent ?? 0),
      cap_today: Number(cap?.cap ?? 0),
    },
    releases: { queued: Number(releases?.queued ?? 0), next_at: releases?.next_at ?? null },
    collectors: {
      queued: Number(collectors?.queued ?? 0),
      today: Number(collectors?.today ?? 0),
      failed_today: Number(collectors?.failed ?? 0),
    },
    answer_samples: {
      open: rounds.rows.filter(({ state }) => state === 'open').length,
      next_round_at: next?.opens_at ?? null,
      next_round_answers: next?.planned ?? null,
      next_round_cost_micros: next === undefined ? null : Number(next.cost),
    },
  };
}

/**
 * The quotas of the organization. For one product, a connection that only other products use is left out, as
 * `connection.list` leaves it out. A mailbox and the platform's own applications serve every product.
 */
async function readQuotas(ctx: ReadContext, productId: string | null, day: Day): Promise<Quota[]> {
  const { trx, orgId, now } = ctx;
  const quotas: Quota[] = [];

  const models = await sql<{ provider: string; most: string }>`
    select provider, max(calls) as most from (
      select provider, count(*) as calls from model_calls
        where org_id = ${orgId} and created_at >= ${day.starts}
        group by provider, date_trunc('minute', created_at)) a_minute
    group by provider order by provider`.execute(trx);
  for (const { provider: key, most } of models.rows) {
    quotas.push({
      provider: key,
      name: nameOf(key),
      what: 'calls a minute, the most today',
      unit: 'count',
      used: Number(most),
      // The limit is that of the platform's own key, which all organizations share.
      limit: null,
      resets_at: day.ends.toISOString(),
      read_at: now.toISOString(),
      connection_id: null,
    });
  }

  const connections = await trx
    .selectFrom('connections as c')
    .leftJoin('budgets as b', (join) =>
      join.onRef('b.org_id', '=', 'c.org_id').onRef('b.connection_id', '=', 'c.id'),
    )
    .select([
      'c.id',
      'c.provider',
      'c.kind',
      'c.label',
      'c.external_name',
      'c.quota',
      'c.quota_read_at',
      'b.amount_micros',
    ])
    .where('c.org_id', '=', orgId)
    .where('c.state', 'in', ['healthy', 'degraded', 'lost', 'paused'])
    .$if(productId !== null, (query) => query.where(servesProduct(productId ?? '')))
    .orderBy('c.provider')
    .orderBy('c.created_at')
    .orderBy('c.id')
    .execute();
  const usual = await usualPaidBudgets();
  const month = now.toISOString().slice(0, 7);
  const nextMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
  for (const row of connections) {
    const { used, paid } = connectionQuotaSchema.parse(row.quota ?? {});
    const called = row.label === '' ? row.external_name : row.label;
    const common = {
      provider: row.provider,
      name: called === null ? nameOf(row.provider) : `${nameOf(row.provider)}, ${called}`,
      read_at: row.quota_read_at?.toISOString() ?? null,
      connection_id: row.id,
    };
    const limit = row.amount_micros === null ? usual.get(row.provider) : Number(row.amount_micros);
    if (limit !== undefined || paid !== undefined) {
      quotas.push({
        ...common,
        what: 'paid reads this month',
        unit: 'micros',
        used: paid?.month === month ? paid.spent_micros : 0,
        limit: limit ?? null,
        resets_at: nextMonth,
      });
    }
    // What a mailbox may send is counted below, by its own cap. A provider that gives nothing is "not reported".
    if (row.kind !== 'mail' && (used !== undefined || (limit === undefined && paid === undefined))) {
      quotas.push({
        ...common,
        what: "the provider's own quota",
        unit: 'of_whole',
        used: used ?? null,
        limit: used === undefined ? null : 1,
        resets_at: null,
      });
    }
  }

  const mailboxes = await sql<{ address: string; connection_id: string | null; cap: number; sent: string }>`
    select b.address, b.connection_id, b.cap_today as cap, (
      select count(*) from sequence_messages m join sequences q on q.org_id = m.org_id and q.id = m.sequence_id
        where m.org_id = b.org_id and q.mailbox_id = b.id and m.sent_at >= ${day.starts} and m.sent_at < ${day.ends}
    ) as sent
    from mailboxes b where b.org_id = ${orgId} and b.state in ('ramping', 'sending', 'paused_itself', 'paused')
    order by b.address`.execute(trx);
  for (const { address, connection_id, cap, sent } of mailboxes.rows) {
    quotas.push({
      provider: 'gmail',
      name: `Gmail, ${address}`,
      what: "sends today, of today's cap",
      unit: 'count',
      used: Number(sent),
      limit: cap,
      resets_at: day.ends.toISOString(),
      read_at: now.toISOString(),
      connection_id,
    });
  }

  const apps = await trx
    .selectFrom('provider_apps')
    .select(['provider', 'name', 'quota_use', 'quota_read_at'])
    .where('is_enabled', '=', true)
    .where('quota_read_at', 'is not', null)
    .orderBy('provider')
    .orderBy('host')
    .execute();
  for (const app of apps) {
    for (const entry of Array.isArray(app.quota_use) ? app.quota_use : []) {
      const read = appQuotaSchema.safeParse(entry);
      if (!read.success) continue;
      quotas.push({
        provider: app.provider,
        name: read.data.name,
        what: read.data.unit,
        unit: 'count',
        used: read.data.used,
        limit: read.data.limit,
        resets_at: read.data.resets_at === null ? null : new Date(read.data.resets_at).toISOString(),
        read_at: app.quota_read_at?.toISOString() ?? null,
        connection_id: null,
      });
    }
  }
  return quotas;
}

export const quota = mainPart(contracts, {
  'budget.quota_get': {
    async run(ctx, input) {
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) {
        const found = await ctx.trx
          .selectFrom('products')
          .select('id')
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', productId)
          .executeTakeFirst();
        if (found === undefined) throw refuse.notFound('product');
      }
      const day = await dayOf(ctx);
      return {
        queues: await readQueues(ctx, productId, day),
        quotas: await readQuotas(ctx, productId, day),
        read_at: ctx.now,
      };
    },
  },
});
