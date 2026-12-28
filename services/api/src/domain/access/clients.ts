/** `mcp.client_list`: the registered clients that a caller has to do with. Chapter 24 section 5. */
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import { onlyOwn } from './filters.ts';

/**
 * A registration belongs to no organization, and anyone's client can register itself. So a client is listed for
 * whoever holds or held a login of it: the name of another customer's own agent is nobody else's to read. As
 * with the logins, an admin sees those of the organization and any other person their own.
 */
export async function listClients(
  ctx: ReadContext,
  input: { cursor?: string | undefined; limit: number; is_verified?: boolean | undefined },
) {
  const own = onlyOwn(ctx);
  let query = ctx.trx
    .selectFrom('mcp_clients as client')
    .innerJoin('mcp_logins as login', 'login.client_id', 'client.id')
    .select([
      'client.id',
      'client.client_id',
      'client.name',
      'client.is_verified',
      'client.registered_by',
      'client.redirect_uris',
      'client.created_at',
      sql<string>`count(*) filter (where login.state = 'active' and login.expires_at > ${ctx.now})`.as(
        'active',
      ),
      sql<Date | null>`max(login.last_used_at)`.as('last_used_at'),
    ])
    .where('client.server', '=', 'main')
    .where('login.org_id', '=', ctx.orgId)
    .where(isAfter('client.created_at', 'client.id', readCursor(input.cursor)));
  if (own !== null) query = query.where('login.identity_id', '=', own);
  if (input.is_verified !== undefined) query = query.where('client.is_verified', '=', input.is_verified);
  const rows = await query
    .groupBy('client.id')
    .orderBy('client.created_at', 'desc')
    .orderBy('client.id', 'desc')
    .limit(input.limit + 1)
    .execute();
  return toPage(
    rows,
    input.limit,
    (row) => [row.created_at, row.id],
    (row) => ({
      id: row.id,
      client_id: row.client_id,
      name: row.name,
      is_verified: row.is_verified,
      registered_by: row.registered_by as 'metadata_document' | 'dynamic',
      redirect_uris: row.redirect_uris,
      registered_at: row.created_at,
      active_logins: Number(row.active),
      last_used_at: row.last_used_at,
    }),
  );
}
