/**
 * Ends the access that an organization gave at its providers, before the organization is deleted with its
 * credentials: after that nobody could. A provider that does not answer holds up no deletion. Chapter 19 section
 * 24, chapter 24 section 8.
 */
import { adapters } from '@superseo/api/connections';
import { SecretDoesNotOpen } from '@superseo/api/domain/secrets/index';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';

export interface EndedAccess {
  readonly ended: number;
  /** It stays at the provider, where a person can end it: it has no way to, did not answer, or shares it. */
  readonly stays: number;
}

export async function endAccess(ctx: JobContext, orgId: string): Promise<EndedAccess> {
  const known = await adapters();
  const connections = await ctx.inOrg(orgId, async ({ trx }) => {
    const rows = await trx
      .selectFrom('connections')
      .select(['id', 'provider', 'external_id'])
      .where('org_id', '=', orgId)
      .where('state', 'not in', ['connecting', 'removed'])
      .orderBy('id')
      .execute();
    const found: { readonly id: string; readonly may_end: boolean }[] = [];
    for (const { id, provider, external_id } of rows) {
      const adapter = known.get(provider);
      let may_end = adapter?.revoke !== undefined;
      // An installation of the platform's app is one for the account there, whoever connected it.
      if (may_end && adapter?.connect.kind === 'app_install' && external_id !== null) {
        const others = await sql`select from app.connections_by_external(${provider}, ${external_id})
          where org_id <> ${orgId}`.execute(trx);
        may_end = others.rows.length === 0;
      }
      found.push({ id, may_end });
    }
    return found;
  });
  let ended = 0;
  for (const { id, may_end } of connections) {
    ctx.signal.throwIfAborted();
    if (!may_end) continue;
    try {
      if (await ctx.ports.connectors.host.connect.revoke(orgId, id)) ended += 1;
    } catch (error) {
      if (!(error instanceof SecretDoesNotOpen)) throw error;
    }
  }
  return { ended, stays: connections.length - ended };
}
