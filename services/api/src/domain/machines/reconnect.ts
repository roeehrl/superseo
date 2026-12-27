/** The task by which a person renews the access of a connection: chapter 21 section 16. */
import type { TaskKind } from '@superseo/api-contract/manifest/task-kinds';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { type RawBuilder, sql } from 'kysely';
import { raiseTask } from './raise-task.ts';

/** What a connection is used for, as `connectionUse` reads it. */
export interface ConnectionUse {
  readonly provider?: unknown;
  readonly has_mailbox?: unknown;
  readonly has_numbers?: unknown;
  readonly has_store?: unknown;
  readonly has_account?: unknown;
}

/** The columns of `ConnectionUse` for the row `c` of `connections`. */
export const connectionUse: RawBuilder<unknown> = sql`c.provider,
  exists (select from mailboxes m where m.org_id = c.org_id and m.connection_id = c.id) as has_mailbox,
  exists (select from metric_sources m where m.org_id = c.org_id and m.connection_id = c.id) as has_numbers,
  exists (select from product_sources s where s.org_id = c.org_id and s.connection_id = c.id and s.store is not null) as has_store,
  exists (select from accounts a where a.org_id = c.org_id and a.connection_id = c.id) as has_account`;

/** The product whose task it is: one that uses the connection, or the oldest one. */
export const connectionProduct: RawBuilder<unknown> = sql`(select p.id as product_id from products p
  where p.org_id = c.org_id and p.state <> 'archived'
  order by exists (select from metric_sources m where m.org_id = c.org_id and m.connection_id = c.id and m.product_id = p.id)
      or exists (select from product_sources s where s.org_id = c.org_id and s.connection_id = c.id and s.product_id = p.id) desc,
    p.created_at limit 1)`;

/** The kind of the task, by what the connection is used for. */
export function reconnectKind(use: ConnectionUse): TaskKind {
  if (use.has_mailbox === true) return 'outreach.reconnect';
  if (use.provider === 'github') return 'oss.connect';
  if (use.has_store === true) return 'stores.connect';
  if (use.has_numbers === true) return 'measure.repair';
  return use.has_account === true ? 'communities.account_setup' : 'measure.connect';
}

/**
 * For the connectors, in the transaction that marks a connection as lost. One task while it is open. An
 * organization with no product has nobody's work waiting for the connection, so there is no task: the notice
 * of `connection.lost` tells the owner all the same.
 */
export async function raiseReconnect(
  call: PortCall<Trx>,
  lost: { readonly id: string; readonly label: string; readonly provider: string; readonly reason: string },
): Promise<string | null> {
  const { rows } = await sql<ConnectionUse & { product_id: string }>`
    select ${connectionUse}, p.product_id from connections c join lateral ${connectionProduct} p on true
    where c.org_id = ${call.orgId} and c.id = ${lost.id}`.execute(call.trx);
  const use = rows[0];
  if (use === undefined) return null;
  return raiseTask(call, {
    product_id: use.product_id,
    kind: reconnectKind(use),
    title: `Reconnect ${lost.label || lost.provider}`,
    reason: lost.reason,
    record: { kind: 'connection', id: lost.id },
  });
}
