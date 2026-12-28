/** A connection as `connection` answers it: its health, its access and what works through it. */
import type { AgentTypeKey } from '@superseo/api-contract/manifest/agents';
import type { ConnectionState } from '@superseo/api-contract/manifest/machines/connection';
import type { ConnectionKind, CredentialKind } from '@superseo/api-contract/manifest/providers';
import { isProviderKey, provider } from '@superseo/api-contract/manifest/providers';
import { refuse } from '@superseo/api-contract/ops';
import type { Connections } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { adapters } from './adapters.ts';
import { platformApps } from './apps.ts';

export type ConnectionRow = Selectable<Connections>;

export const isInUse = ({ state }: ConnectionRow): boolean => state === 'healthy' || state === 'degraded';

export interface ConnectionUse {
  readonly what: 'source' | 'numbers' | 'account' | 'mailbox';
  readonly id: string;
  readonly name: string;
  readonly product_id: string | null;
}

/** What works through each of them, of every product. */
export async function usesOf(
  ctx: ReadContext,
  ids: readonly string[],
): Promise<Map<string, ConnectionUse[]>> {
  const uses = new Map<string, ConnectionUse[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return uses;
  const { rows } = await sql<ConnectionUse & { connection_id: string }>`
    select s.connection_id, 'source' as what, s.id,
      coalesce(s.repository, s.store, s.url, s.kind) as name, s.product_id
    from product_sources s
    where s.org_id = ${ctx.orgId} and s.connection_id = any (${ids}::uuid[]) and s.removed_at is null
    union all
    select m.connection_id, 'numbers', m.id, case m.target when '' then m.source else m.target end, m.product_id
    from metric_sources m where m.org_id = ${ctx.orgId} and m.connection_id = any (${ids}::uuid[])
    union all
    select a.connection_id, 'account', a.id, a.handle, null
    from accounts a
    where a.org_id = ${ctx.orgId} and a.connection_id = any (${ids}::uuid[]) and a.removed_at is null
    union all
    select b.connection_id, 'mailbox', b.id, b.address::text, null
    from mailboxes b
    where b.org_id = ${ctx.orgId} and b.connection_id = any (${ids}::uuid[]) and b.state <> 'removed'
    order by what, name, id`.execute(ctx.trx);
  for (const { connection_id, ...use } of rows) uses.get(connection_id)?.push(use);
  return uses;
}

/**
 * Each connection of the organization with each product that its accounts and mailboxes work for: one whose places name
 * the account, whose tasks, texts and posts leave from it, whose sequences go out from the mailbox, or whose standing
 * approvals name either.
 */
const workedFor = (orgId: string) => sql<{ connection_id: string; product_id: string }>`(
  with work as (
    select u.account_id as source_id, u.product_id from product_venues u where u.org_id = ${orgId}
    union select t.account_id, t.product_id from tasks t where t.org_id = ${orgId}
    union select coalesce(d.account_id, d.mailbox_id), d.product_id from drafts d where d.org_id = ${orgId}
    union select p.account_id, p.product_id from placements p where p.org_id = ${orgId}
    union select q.mailbox_id, q.product_id from sequences q where q.org_id = ${orgId}
    union select coalesce(s.account_id, s.mailbox_id), s.product_id from standing_approvals s
      where s.org_id = ${orgId}
  )
  select a.connection_id, work.product_id from accounts a join work on work.source_id = a.id
    where a.org_id = ${orgId} and a.connection_id is not null and a.removed_at is null
      and work.product_id is not null
  union
  select b.connection_id, work.product_id from mailboxes b join work on work.source_id = b.id
    where b.org_id = ${orgId} and b.connection_id is not null and b.state <> 'removed'
      and work.product_id is not null)`;

/** The products of `workedFor`, by the id of the connection. */
async function servedThrough(ctx: ReadContext, ids: readonly string[]): Promise<Map<string, string[]>> {
  const served = new Map<string, string[]>();
  if (ids.length === 0) return served;
  const { rows } = await sql<{ connection_id: string; product_id: string }>`
    select worked.connection_id, p.id as product_id
    from ${workedFor(ctx.orgId)} worked join products p on p.org_id = ${ctx.orgId} and p.id = worked.product_id
    where worked.connection_id = any (${ids}::uuid[]) and p.state <> 'archived'
    order by p.name, p.id`.execute(ctx.trx);
  for (const { connection_id, product_id } of rows) {
    served.set(connection_id, [...(served.get(connection_id) ?? []), product_id]);
  }
  return served;
}

/** The connections whose `product_ids` name the product, for a person who asks for one. */
export const worksFor = (orgId: string, productId: string) => sql<boolean>`(${usedByProduct(productId)}
  or c.id in (select worked.connection_id from ${workedFor(orgId)} worked
    where worked.product_id = ${productId}))`;

/** The connections that a source or a number of the product names. `c` is the row of `connections`. */
export const usedByProduct = (productId: string) => sql<boolean>`exists (
  select from product_sources s where s.org_id = c.org_id and s.connection_id = c.id and s.removed_at is null
    and s.product_id = ${productId}
  union all
  select from metric_sources m where m.org_id = c.org_id and m.connection_id = c.id
    and m.product_id = ${productId})`;

/**
 * What an agent of one product may see: the connections it uses, and those that serve no single product.
 * One that only other products use is theirs. `c` is the row of `connections`.
 */
export const servesProduct = (productId: string) => sql<boolean>`(
  not exists (
    select from product_sources s
    where s.org_id = c.org_id and s.connection_id = c.id and s.removed_at is null
    union all select from metric_sources m where m.org_id = c.org_id and m.connection_id = c.id)
  or ${usedByProduct(productId)}
  or exists (
    select from accounts a where a.org_id = c.org_id and a.connection_id = c.id and a.removed_at is null
    union all
    select from mailboxes b where b.org_id = c.org_id and b.connection_id = c.id and b.state <> 'removed'))`;

/** The connection, for a caller who may see it. One that is disconnected is not there any more. */
export async function findConnection(ctx: ReadContext, id: string): Promise<ConnectionRow> {
  const row = await ctx.trx
    .selectFrom('connections')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('state', '<>', 'removed')
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('connection');
  const { productId } = ctx;
  if (productId !== null) {
    const uses = (await usesOf(ctx, [id])).get(id) ?? [];
    const shared = uses.length === 0 || uses.some(({ product_id }) => product_id === null);
    if (!shared && !uses.some(({ product_id }) => product_id === productId)) {
      ctx.inScope(uses[0]?.product_id ?? null);
    }
  }
  return row;
}

export const providerName = (key: string): string => (isProviderKey(key) ? provider(key).name : key);

const quotaSchema = z.object({
  used: z.number().optional().catch(undefined),
  paid: z.object({ month: z.string(), spent_micros: z.number() }).optional().catch(undefined),
});

/** Paid reads are counted by the month in UTC (23 section 16). */
function budgetOf(
  quota: z.infer<typeof quotaSchema>,
  set: number | undefined,
  byDefault: number | undefined,
  now: Date,
) {
  const amount_micros = set ?? byDefault;
  if (amount_micros === undefined) return null;
  const month = now.toISOString().slice(0, 7);
  const spent_micros = quota.paid?.month === month ? quota.paid.spent_micros : 0;
  return {
    month,
    amount_micros,
    spent_micros,
    is_default: set === undefined,
    is_spent: spent_micros >= amount_micros,
    starts_again_at: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)),
  };
}

/** The runs that used them last, of a product that the caller may see. */
async function lastRuns(ctx: ReadContext, rows: readonly ConnectionRow[]) {
  const ids = rows.flatMap(({ last_used_run_id }) => (last_used_run_id === null ? [] : [last_used_run_id]));
  if (ids.length === 0) return new Map<string, AgentTypeKey>();
  const { productId } = ctx;
  const runs = await ctx.trx
    .selectFrom('runs')
    .select(['id', 'agent_type'])
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', ids)
    .$if(productId !== null, (query) =>
      query.where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId ?? '')])),
    )
    .execute();
  return new Map(runs.map(({ id, agent_type }) => [id, agent_type as AgentTypeKey]));
}

const needsOf: Readonly<
  Partial<Record<ConnectionState, 'reconnect' | 'attention' | 'finish_connecting' | 'resume'>>
> = { lost: 'reconnect', degraded: 'attention', connecting: 'finish_connecting', paused: 'resume' };

const refsOf = (row: ConnectionRow): ActorRef[] => [
  { by: row.owner_id },
  { by: row.connected_by },
  { by: row.reconnected_by },
  { by: row.paused_by, via: row.paused_via_login_id },
];

const lastUse = (run_id: string | null, runs: ReadonlyMap<string, AgentTypeKey>) => {
  const agent_type = runs.get(run_id ?? '');
  return run_id === null || agent_type === undefined ? null : { run_id, agent_type };
};

/** The rows as the answers show them. What a provider said of one goes to the text from outside. */
export async function showConnections(ctx: ReadContext, rows: readonly ConnectionRow[]) {
  const ids = rows.map(({ id }) => id);
  const known = await adapters();
  const [apps, uses, named, budgets, keys] = [
    await platformApps(ctx, known),
    await usesOf(ctx, ids),
    await actorsOf(ctx, rows.flatMap(refsOf)),
    await ctx.trx
      .selectFrom('budgets')
      .select(['connection_id', 'amount_micros'])
      .where('org_id', '=', ctx.orgId)
      .where('subject', '=', 'connection')
      .where('period', '=', 'month')
      .where('connection_id', 'in', ids.length === 0 ? [null] : ids)
      .execute(),
    await ctx.trx
      .selectFrom('connection_secrets')
      .select(['connection_id', 'set_at'])
      .where('org_id', '=', ctx.orgId)
      .where('slot', '=', 'read')
      .where('connection_id', 'in', ids.length === 0 ? [null] : ids)
      .execute(),
  ];
  const runs = await lastRuns(ctx, rows);
  const served = await servedThrough(ctx, ids);
  return rows.map((row) => {
    const state = row.state as ConnectionState;
    const quota = quotaSchema.parse(row.quota ?? {});
    const set = budgets.find(({ connection_id }) => connection_id === row.id)?.amount_micros;
    const own = (uses.get(row.id) ?? []).filter(
      ({ product_id }) => ctx.productId === null || product_id === null || product_id === ctx.productId,
    );
    // A check that failed is told while the state is still the old one: the first refusal is only a doubt.
    const said = [...new Set([state === 'healthy' ? null : row.state_reason, row.last_error])]
      .filter((text) => text !== null)
      .join('. ');
    if (said !== '') {
      ctx.outside({
        from: providerName(row.provider),
        source: `connection:${row.id}`,
        read_at: row.last_checked_at ?? row.state_at,
        text: said,
      });
    }
    const act = (at: Date | null, ref: ActorRef) => (at === null ? null : { by: named(ref), at });
    return {
      id: row.id,
      provider: row.provider,
      provider_name: providerName(row.provider),
      host: row.host === '' ? null : row.host,
      kind: row.kind as ConnectionKind,
      label: row.label,
      owner: named({ by: row.owner_id }),
      state,
      state_at: row.state_at,
      needs: needsOf[state] ?? null,
      second_try_at: row.first_refused_at !== null && isInUse(row) ? row.next_check_at : null,
      switched_off: apps.isOff(row.provider, row.host),
      external_name: row.external_name,
      access: {
        credential: row.credential_kind as CredentialKind,
        scopes: row.scopes,
        can_write: row.can_write,
        set_at:
          keys.find(({ connection_id }) => connection_id === row.id)?.set_at ??
          row.reconnected_at ??
          row.connected_at,
      },
      used_for: own,
      // Each name once: a repository can be a source, its stars one number and its traffic another.
      used_names: [...new Set(own.map(({ name }) => name))],
      product_ids: [
        ...new Set([...own.map(({ product_id }) => product_id), ...(served.get(row.id) ?? [])]),
      ].filter((id): id is string => id !== null && (ctx.productId === null || id === ctx.productId)),
      last_checked_at: row.last_checked_at,
      last_ok_at: row.last_ok_at,
      last_used_at: row.last_used_at,
      last_used_by: lastUse(row.last_used_run_id, runs),
      lapse:
        row.grant_ends_at !== null
          ? { at: row.grant_ends_at, renews_itself: false }
          : row.access_ends_at === null
            ? null
            : { at: row.access_ends_at, renews_itself: row.renews_itself },
      consent_expires_at:
        row.consent_state_hash === null && state !== 'connecting' ? null : row.consent_expires_at,
      slowed_until: row.slowed_until !== null && row.slowed_until > ctx.now ? row.slowed_until : null,
      quota:
        quota.used === undefined
          ? null
          : { used_percent: Math.round(quota.used * 1000) / 10, read_at: row.quota_read_at },
      read_budget: budgetOf(
        quota,
        set === undefined ? undefined : Number(set),
        known.get(row.provider)?.month_budget_micros,
        ctx.now,
      ),
      connected: act(row.connected_at, { by: row.connected_by }),
      reconnected: act(row.reconnected_at, { by: row.reconnected_by }),
      paused:
        state === 'paused' ? act(row.paused_at, { by: row.paused_by, via: row.paused_via_login_id }) : null,
    };
  });
}

export async function showConnection(ctx: ReadContext, row: ConnectionRow) {
  const [shown] = await showConnections(ctx, [row]);
  if (shown === undefined) throw new Error('A connection was not shown');
  return shown;
}
