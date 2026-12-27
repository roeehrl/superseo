/**
 * The limits of one organization, and what it uses of them: chapter 18b section 5.2 and chapter 25
 * section 14. They are read by the admin app and by the organization itself, so nothing here names the other
 * server. The order is that of `planLimit`: its own limit, its copy of the plan's, the plan's.
 */
import { type PlanLimitKey, planLimits } from '@superseo/api-contract/manifest/access';
import { askSupport, refuse } from '@superseo/api-contract/ops';
import type { limitUseSchema } from '@superseo/api-contract/ops/main/billing';
import type { Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { staffNames } from '../fleet/names.ts';

export type LimitUse = z.infer<typeof limitUseSchema>;
export interface CustomerLimit extends LimitUse {
  readonly own: { set_by: string | null; set_at: Date; reason: string } | null;
}

/** What each limit counts, for the one organization and at the moment of the call. */
const counted = (orgId: string, now: Date): Readonly<Record<PlanLimitKey, RawBuilder<string>>> => ({
  products: sql`select count(*) from products where org_id = ${orgId} and state <> 'archived'`,
  people: sql`select count(*) from memberships where org_id = ${orgId} and state = 'active'`,
  agent_logins: sql`select count(*) from mcp_logins
    where org_id = ${orgId} and server = 'main' and state = 'active' and expires_at > ${now}`,
  // The day of the organization, as the budgets count it.
  model_spend_day: sql`select coalesce(sum(cost_micros), 0) from model_calls where org_id = ${orgId}
    and created_at >= (select date_trunc('day', ${now}::timestamptz at time zone time_zone) at time zone time_zone
      from organizations where id = ${orgId})`,
  runs_at_once: sql`select count(*) from runs where org_id = ${orgId} and state = 'running'`,
  browser_sessions_at_once: sql`select count(*) from browser_sessions
    where org_id = ${orgId} and state in ('starting', 'running', 'handoff', 'closing')`,
  mailboxes: sql`select count(*) from mailboxes where org_id = ${orgId} and state <> 'removed'`,
  emails_a_day: sql`select coalesce(max(cap_today), 0) from mailboxes
    where org_id = ${orgId} and state <> 'removed'`,
  tracked_prompts: sql`select count(*) from prompts where org_id = ${orgId} and state <> 'retired'`,
  runners: sql`select count(*) from runners where org_id = ${orgId} and state = 'enrolled'`,
  files_kept: sql`select coalesce(sum(size_bytes), 0) from files where org_id = ${orgId} and state = 'ready'`,
  calls_a_minute: sql`select coalesce(max(calls), 0) from (select count(*) as calls from mcp_calls
    where org_id = ${orgId} and server = 'main' and at > ${now}::timestamptz - interval '7 days'
      and at <= ${now} group by login_id, date_trunc('minute', at)) as minutes`,
});

interface LimitRow {
  readonly key: string;
  readonly source: string;
  readonly value: string | null;
  readonly reason: string;
  readonly set_by: string | null;
  readonly updated_at: Date;
}

async function readRows(ctx: Pick<ReadContext, 'trx' | 'orgId'>, key?: PlanLimitKey): Promise<LimitRow[]> {
  const { rows } = await sql<LimitRow>`
    select l.key, l.source, l.value, l.reason, l.set_by, l.updated_at from plan_limits l
    where (l.org_id = ${ctx.orgId} or (l.source = 'plan'
        and l.plan = (select plan from organizations where id = ${ctx.orgId})))
      and (${key ?? null}::text is null or l.key = ${key ?? null})
    order by array_position(array['own', 'assigned', 'plan'], l.source)`.execute(ctx.trx);
  return rows;
}

const numberOf = (row: LimitRow | undefined): number | null =>
  row?.value == null ? null : Number(row.value);

/**
 * One limit in force for each of these organizations: null where there is none. For work that is made outside a
 * handler, such as a run that starts or a session that opens. `checkRoom` counts and refuses inside one.
 */
export async function limitsInForce(
  trx: Trx,
  orgIds: readonly string[],
  key: PlanLimitKey,
): Promise<ReadonlyMap<string, number | null>> {
  const { rows } = await sql<{ id: string; value: string | null }>`
    select o.id, (select l.value from plan_limits l
      where l.key = ${key} and (l.org_id = o.id or (l.source = 'plan' and l.plan = o.plan))
      order by array_position(array['own', 'assigned', 'plan'], l.source) limit 1) as value
    from organizations o where o.id = any (${[...orgIds]}::uuid[])`.execute(trx);
  return new Map(rows.map(({ id, value }) => [id, value === null ? null : Number(value)]));
}

const stateOf = (value: number | null, used: number): LimitUse['state'] => {
  if (value === null || used < value) return 'open';
  return used === value ? 'reached' : 'over';
};

/** Every limit of `ctx.orgId` with its use, and who set the ones that are its own. */
export async function readLimits(ctx: ReadContext): Promise<CustomerLimit[]> {
  const rows = await readRows(ctx);
  const counts = counted(ctx.orgId, ctx.now);
  const { rows: uses } = await sql<Record<string, string>>`select ${sql.join(
    planLimits.map(({ key }) => sql`(${counts[key]})::text as ${sql.ref(key)}`),
  )}`.execute(ctx.trx);
  const staff = await staffNames(
    ctx,
    rows.filter(({ source }) => source === 'own').map(({ set_by }) => set_by),
  );
  return planLimits.map(({ key, name, counts: what, unit }) => {
    const mine = rows.filter((row) => row.key === key);
    const own = mine.find(({ source }) => source === 'own');
    const plan_value = numberOf(mine.find(({ source }) => source !== 'own'));
    const value = own === undefined ? plan_value : numberOf(own);
    const used = Number(uses[0]?.[key] ?? 0);
    return {
      key,
      name,
      counts: what,
      unit,
      value,
      plan_value,
      set_by: own === undefined ? 'plan' : 'own',
      used,
      state: stateOf(value, used),
      own:
        own === undefined
          ? null
          : {
              set_by: own.set_by === null ? null : (staff.get(own.set_by) ?? null),
              set_at: own.updated_at,
              reason: own.reason,
            },
    };
  });
}

/** For the organization itself, which reads where a limit comes from and not who of the platform set it. */
export const withoutOwn = ({ own: _own, ...limit }: CustomerLimit): LimitUse => limit;

/**
 * Refuses when `adding` more would pass the limit. An operation that makes a product, invites a person or
 * connects a mailbox calls it before it writes. Two calls at once wait for each other.
 */
export async function checkRoom(
  ctx: Pick<ReadContext, 'trx' | 'orgId' | 'now'>,
  key: PlanLimitKey,
  adding = 1,
): Promise<void> {
  const [row] = await readRows(ctx, key);
  const value = numberOf(row);
  if (value === null) return;
  await sql`select pg_advisory_xact_lock(hashtextextended(${`limit ${ctx.orgId} ${key}`}, 0))`.execute(
    ctx.trx,
  );
  const { rows } = await sql<{ used: string }>`
    select (${counted(ctx.orgId, ctx.now)[key]})::text as used`.execute(ctx.trx);
  const used = Number(rows[0]?.used ?? 0);
  if (used + adding <= value) return;
  const { name } = planLimits.find((limit) => limit.key === key) ?? { name: key };
  throw refuse.limit(`${name}: ${used} of ${value} are used, and this needs ${adding} more. ${askSupport}`);
}
