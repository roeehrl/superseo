/** What the model calls cost, summed the ways the admin app draws it. Chapter 22 section 16.7, 18b section 5.8. */
import type { ModelTier } from '@superseo/api-contract/manifest/model-tasks';
import type { OutputOf, Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/admin/price';
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { tierPlace } from './needs.ts';

type Usage = Wire<OutputOf<(typeof contracts.operations)['price.usage']>>;

const hour = 3_600_000;
/** What packages/llm writes as the reason of a call for which no pair was picked, as its run has one already. */
const keepsItsPair = 'The run keeps the pair it started with';

interface Used {
  calls: number;
  cost_micros: number;
}

/** Rows as the groups they fall in, the dearest first. */
function grouped<Row extends Used, Key extends string | null>(
  rows: readonly Row[],
  keyOf: (row: Row) => Key,
) {
  const groups = new Map<Key, Used & { rows: Row[] }>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key) ?? { calls: 0, cost_micros: 0, rows: [] };
    group.calls += row.calls;
    group.cost_micros += row.cost_micros;
    group.rows.push(row);
    groups.set(key, group);
  }
  return [...groups].map(([key, group]) => ({ key, ...group })).sort(byCost);
}
const byCost = (a: Used, b: Used) => b.cost_micros - a.cost_micros || b.calls - a.calls;
const used = ({ calls, cost_micros }: Used): Used => ({ calls, cost_micros });

export async function readUsage(
  ctx: ReadContext,
  which: {
    from: Date;
    until: Date;
    org_id?: string | undefined;
    provider?: string | undefined;
    task?: string | undefined;
    tier?: string | undefined;
  },
): Promise<Usage> {
  const { from, until } = which;
  const { scopeOrgIds } = ctx;
  const step = until.getTime() - from.getTime() <= 48 * hour + 1 ? 'hour' : 'day';
  const only = (column: RawBuilder<unknown>, value: string | undefined) =>
    value === undefined ? sql`true` : sql`${column} = ${value}`;
  const calls = sql`(
    select * from model_calls
    where created_at >= ${from} and created_at < ${until}
      and ${only(sql`org_id::text`, which.org_id)} and ${only(sql`provider`, which.provider)}
      and ${only(sql`task`, which.task)} and ${only(sql`tier`, which.tier)}
      and ${scopeOrgIds === null ? sql`true` : sql`(org_id is null or org_id = any(${[...scopeOrgIds]}::uuid[]))`}
  )`;
  const at = sql`date_trunc(${step}, c.created_at, 'UTC')`;
  const sums = sql`count(*)::int as calls, sum(c.cost_micros)::bigint as cost_micros`;

  const { rows: parts } = await sql<
    Used & {
      task: string;
      provider: string;
      name: string | null;
      tier: ModelTier | null;
      is_shadow: boolean;
      is_batch: boolean;
    }
  >`
    select c.task, c.provider, p.name, c.tier, c.is_shadow, c.is_batch, ${sums}
    from ${calls} c left join ai_providers p on p.key = c.provider
    group by c.task, c.provider, p.name, c.tier, c.is_shadow, c.is_batch`.execute(ctx.trx);
  const { rows: overTime } = await sql<Used & { at: Date; provider: string }>`
    select ${at} as at, c.provider, ${sums} from ${calls} c
    group by 1, 2 order by 1, 2`.execute(ctx.trx);
  const { rows: organizations } = await sql<Used & { org_id: string | null; org_name: string | null }>`
    select c.org_id, o.name as org_name, ${sums} from ${calls} c left join organizations o on o.id = c.org_id
    group by c.org_id, o.name`.execute(ctx.trx);
  const { rows: choices } = await sql<Usage['choices'][number]>`
    select c.task, ${at} as at, c.provider, c.model, c.tier, count(*)::int as chosen
    from ${calls} c
    where c.route_kind = 'decision' and c.attempt = 1 and not c.is_shadow
      and c.route_reason is not null and c.route_reason <> ${keepsItsPair}
    group by 1, 2, 3, 4, 5 order by 1, 2, chosen desc, 3, 4`.execute(ctx.trx);

  const sumOf = (rows: readonly Used[]): Used => ({
    calls: rows.reduce((sum, row) => sum + row.calls, 0),
    cost_micros: rows.reduce((sum, row) => sum + row.cost_micros, 0),
  });
  return {
    from,
    until,
    total: {
      ...sumOf(parts),
      shadow: sumOf(parts.filter((row) => row.is_shadow)),
      batch: sumOf(parts.filter((row) => row.is_batch)),
    },
    step,
    over_time: overTime,
    by_organization: organizations.sort(byCost),
    by_task: grouped(parts, (row) => row.task).map(({ key, rows, ...sum }) => ({
      task: key,
      ...sum,
      providers: grouped(rows, (row) => row.provider).map((one) => ({ provider: one.key, ...used(one) })),
    })),
    by_provider: grouped(parts, (row) => row.provider).map(({ key, rows, ...sum }) => ({
      provider: key,
      name: rows[0]?.name ?? key,
      ...sum,
      tiers: grouped(rows, (row) => row.tier)
        .map((one) => ({ tier: one.key, ...used(one) }))
        .sort((a, b) => tierPlace(a.tier ?? '') - tierPlace(b.tier ?? '')),
    })),
    choices,
  };
}
