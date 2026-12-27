/**
 * The end of the access at the provider, once a connection was removed: chapter 21 section 16, chapter 24 section 8.
 *
 * A provider cannot take it back, so it is asked by the job `connection.end_access`, which `connection.disconnect`
 * queues in its transaction. Until then the one credential that it is asked with stays, on a connection that is
 * removed and that nothing else can use. The job deletes it whatever the provider says.
 */
import type { ConnectorPort, PortCall } from '@superseo/api-contract/ports';
import { json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { namedBy } from '../../pipeline/who.ts';
import { raiseTask } from '../machines/raise-task.ts';
import {
  connectionProduct,
  connectionUse,
  reconnectKind,
  type ConnectionUse as Use,
} from '../machines/reconnect.ts';
import { SecretDoesNotOpen } from '../secrets/envelope.ts';
import { adapters } from './adapters.ts';
import { type ConnectionRow, providerName } from './record.ts';

/**
 * The apps whose adapters have an end that leaves the access itself in place. What a person grants to one Google
 * client is one grant for everything they connected through it, so ending it would end their other connections
 * too: the adapters stop the notices alone.
 */
const grantStays: ReadonlySet<string> = new Set(['google']);

/**
 * What the removal does at the provider. An installation of the platform's app is one for the account there,
 * whoever connected it, so it stays while another connection works through it. That is never said.
 */
export async function endOf(
  ctx: Pick<ReadContext, 'trx'>,
  row: Pick<ConnectionRow, 'id' | 'provider' | 'state' | 'external_id'>,
): Promise<'ends' | 'less' | 'stays'> {
  const adapter = (await adapters()).get(row.provider);
  if (row.state === 'connecting' || adapter?.revoke === undefined) return 'stays';
  if (adapter.revoke_ends === 'less' || (adapter.app !== undefined && grantStays.has(adapter.app))) {
    return 'less';
  }
  if (adapter.connect.kind !== 'app_install' || row.external_id === null) return 'ends';
  const { rows } = await sql<{ connection_id: string }>`
    select connection_id from app.connections_by_external(${row.provider}, ${row.external_id})
    where connection_id <> ${row.id}`.execute(ctx.trx);
  return rows.length === 0 ? 'ends' : 'stays';
}

/** Removes the connection. Answers whether the access is going to be ended at the provider. */
export async function removeConnection(ctx: WriteContext, row: ConnectionRow): Promise<boolean> {
  const end = await endOf(ctx, row);
  if (end === 'stays') {
    await ctx.connectors.host.connect.remove(ctx.port, row.id);
    return false;
  }
  await ctx.transition({ table: 'connections', id: row.id, to: 'removed' });
  // The provider is asked with the one that reads. No other is needed any more.
  await ctx.trx
    .deleteFrom('connection_secrets')
    .where('org_id', '=', ctx.orgId)
    .where('connection_id', '=', row.id)
    .where('slot', '<>', 'read')
    .execute();
  await ctx.enqueue({
    kind: 'connection.end_access',
    payload: { connection_id: row.id },
    key: `connection.end_access:${row.id}`,
  });
  return end === 'ends';
}

export interface EndParts {
  /** One transaction of the organization. */
  inOrg<Result>(work: (call: PortCall<Trx>) => Promise<Result>): Promise<Result>;
  readonly ports: { readonly connectors: ConnectorPort<Trx> & Pick<ReadContext['connectors'], 'host'> };
}

const readRemoved = (call: PortCall<Trx>, id: string, lock = false) => {
  const query = call.trx
    .selectFrom('connections')
    .select(['id', 'provider', 'label', 'state', 'external_id'])
    .select((eb) =>
      eb
        .exists(
          eb
            .selectFrom('connection_secrets as s')
            .select('s.id')
            .whereRef('s.org_id', '=', 'connections.org_id')
            .whereRef('s.connection_id', '=', 'connections.id'),
        )
        .as('has_credential'),
    )
    .where('org_id', '=', call.orgId)
    .where('id', '=', id)
    .where('state', '=', 'removed');
  return (lock ? query.forUpdate() : query).executeTakeFirst();
};

/** `ended` is null where the access was never going to end there, which the person was told before they confirmed. */
async function forgetCredential(
  call: PortCall<Trx>,
  connectionId: string,
  ended: boolean | null,
): Promise<void> {
  const row = await readRemoved(call, connectionId, true);
  // Done by a run before this one.
  if (row === undefined || !row.has_credential) return;
  const name = row.label === '' ? providerName(row.provider) : row.label;
  await call.trx
    .deleteFrom('connection_secrets')
    .where('org_id', '=', call.orgId)
    .where('connection_id', '=', row.id)
    .execute();
  await call.trx
    .insertInto('audit_log')
    .values({
      org_id: call.orgId,
      operation: 'connection.disconnect',
      effect: 'DANGER',
      record_kind: 'connection',
      record_id: row.id,
      record_name: name,
      channel: null,
      ...namedBy(call.caller),
      outcome: 'ok',
      details: json({ credential_deleted: true, ended_at_provider: ended === true }),
    })
    .execute();
  if (ended === false) await askPerson(call, row.id, name, providerName(row.provider));
}

/** They were told that the access ends there too. It did not, so a person has to end it. */
async function askPerson(call: PortCall<Trx>, id: string, name: string, provider: string): Promise<void> {
  const { rows } = await sql<Use & { product_id: string }>`
    select ${connectionUse}, p.product_id from connections c join lateral ${connectionProduct} p on true
    where c.org_id = ${call.orgId} and c.id = ${id}`.execute(call.trx);
  const [use] = rows;
  if (use === undefined) return;
  await raiseTask(call, {
    product_id: use.product_id,
    kind: reconnectKind(use),
    title: `End the access at ${provider}`,
    reason: `The connection ${name} was removed, and ${provider} did not confirm that its access ended. End it there.`,
    record: { kind: 'connection', id },
  });
}

/** After the last try of `connection.end_access`: the credential goes, and a person ends the access. */
export async function gaveUpEnding(call: PortCall<Trx>, connectionId: string): Promise<void> {
  const row = await readRemoved(call, connectionId);
  if (row === undefined) return;
  await forgetCredential(call, connectionId, (await endOf(call, row)) === 'ends' ? false : null);
}

/** The work of `connection.end_access`. A second run finds no credential, and asks nobody. */
export async function endAccess(
  { inOrg, ports }: EndParts,
  job: { readonly org_id: string; readonly connection_id: string },
): Promise<void> {
  const { org_id, connection_id } = job;
  const found = await inOrg(async (call) => {
    const row = await readRemoved(call, connection_id);
    if (row === undefined || !row.has_credential) return null;
    // Asked anew: since the removal another connection may have come to work through the same installation.
    return { end: await endOf(call, row) };
  });
  if (found === null) return;
  let ended: boolean | null = null;
  if (found.end !== 'stays') {
    let answered = false;
    try {
      answered = await ports.connectors.host.connect.revoke(org_id, connection_id);
    } catch (error) {
      // Nobody can use such a credential, and it goes all the same.
      if (!(error instanceof SecretDoesNotOpen)) throw error;
    }
    if (found.end === 'ends') ended = answered;
  }
  await inOrg((call) => forgetCredential(call, connection_id, ended));
}
