/**
 * Ends the access that an organization gave at its providers, before the organization is deleted with its
 * credentials: after that nobody could. Chapter 19 section 24, chapter 24 section 8. What the end of one connection
 * does is the rule of `connection.disconnect`. One that was disconnected a moment ago is asked here too, because its
 * own job finds no organization any more.
 */
import { adapters } from '@superseo/api/connections';
import { endOf } from '@superseo/api/domain/connections/end-access';
import { SecretDoesNotOpen } from '@superseo/api/domain/secrets/index';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';

export interface EndedAccess {
  readonly ended: number;
  /** The provider of each connection whose access is still there: a person ends it at the provider. */
  readonly stays: readonly string[];
  /** How many of those can be ended, and did not confirm it now. The next try asks them again, and no other. */
  readonly unconfirmed: number;
}

interface Held {
  readonly id: string;
  readonly provider: string;
  readonly is_removed: boolean;
  readonly end: 'ends' | 'less' | 'stays';
  /** An installation of the platform's app is one for the account there, for all connections through it. */
  readonly installation: string | null;
}

async function readHeld({ trx }: PortCall<Trx>, orgId: string): Promise<Held[]> {
  const known = await adapters();
  const rows = await trx
    .selectFrom('connections as c')
    .select(['c.id', 'c.provider', 'c.state', 'c.external_id'])
    .select((eb) =>
      eb
        .exists(
          eb
            .selectFrom('connection_secrets as s')
            .select('s.id')
            .whereRef('s.org_id', '=', 'c.org_id')
            .whereRef('s.connection_id', '=', 'c.id'),
        )
        .as('has_credential'),
    )
    .where('c.org_id', '=', orgId)
    .where('c.state', '<>', 'connecting')
    .orderBy('c.id')
    .execute();
  const held: Held[] = [];
  for (const { id, provider, state, external_id, has_credential } of rows) {
    const adapter = known.get(provider);
    const isInstalled =
      adapter?.revoke !== undefined && adapter.connect.kind === 'app_install' && external_id !== null;
    // Nothing is held of it: no credential, and no installation that the platform's own app could use.
    if (!has_credential && (!isInstalled || state === 'removed')) continue;
    let end = await endOf({ trx }, { id, provider, state, external_id });
    if (end === 'stays' && isInstalled) {
      // A connection of the same organization goes as well, and is no reason to leave the installation.
      const others = await sql`select from app.connections_by_external(${provider}, ${external_id})
        where org_id <> ${orgId}`.execute(trx);
      // It is that organization's access, and no person has to end it for this one.
      if (others.rows.length > 0) continue;
      end = 'ends';
    }
    held.push({
      id,
      provider,
      is_removed: state === 'removed',
      end,
      installation: isInstalled ? `${provider} ${external_id}` : null,
    });
  }
  return held;
}

export async function endAccess(ctx: JobContext, orgId: string): Promise<EndedAccess> {
  const { connect } = ctx.ports.connectors.host;
  const stays: string[] = [];
  const over = new Set<string>();
  let ended = 0;
  let unconfirmed = 0;
  for (const one of await ctx.inOrg(orgId, (call) => readHeld(call, orgId))) {
    ctx.signal.throwIfAborted();
    let isOver = one.installation !== null && over.has(one.installation);
    let opens = true;
    if (!isOver && one.end !== 'stays') {
      try {
        isOver = await connect.revoke(orgId, one.id);
      } catch (error) {
        if (!(error instanceof SecretDoesNotOpen)) throw error;
        opens = false;
      }
    }
    if (!isOver) {
      stays.push(one.provider);
      if (one.end === 'ends' && opens) unconfirmed += 1;
      continue;
    }
    ended += 1;
    if (one.installation !== null) over.add(one.installation);
    // Its credential is worth nothing now, so the next try does not ask with it again.
    await ctx.inOrg(orgId, async (call) => {
      if (!one.is_removed) return connect.remove(call, one.id);
      await call.trx
        .deleteFrom('connection_secrets')
        .where('org_id', '=', orgId)
        .where('connection_id', '=', one.id)
        .execute();
    });
  }
  return { ended, stays, unconfirmed };
}
