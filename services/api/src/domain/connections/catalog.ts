/** What can be connected: the providers of the manifest that a person of the organization connects. */
import type { ConnectionState } from '@superseo/api-contract/manifest/machines/connection';
import { type ConnectionKind, type ProviderKey, providers } from '@superseo/api-contract/manifest/providers';
import { askSupport } from '@superseo/api-contract/ops';
import type { Connector } from '@superseo/connectors';
import type { ReadContext } from '../../context.ts';
import { type Adapters, adapters, givesOf, limitsOf } from './adapters.ts';
import { type PlatformApps, platformApps } from './apps.ts';
import { changesOf } from './changes.ts';
import { servesProduct } from './record.ts';

const howOf = { oauth: 'consent', app_install: 'app_install', key: 'values', none: 'nothing' } as const;

/** Why it cannot be connected now, in words for the person. Null: it can. */
export function unavailable(key: ProviderKey, known: Adapters, apps: PlatformApps): string | null {
  if (!known.has(key)) return `This release of SuperSEO cannot connect it. ${askSupport}`;
  if (apps.isOff(key)) return `SuperSEO has switched it off at the moment. ${askSupport}`;
  if (apps.lacksApp(key)) return `SuperSEO has not set up its own app there yet. ${askSupport}`;
  return null;
}

const fieldsOf = (adapter: Connector | undefined) =>
  adapter?.connect.kind === 'key'
    ? adapter.connect.fields.map(({ name, label, secret, required }) => ({ name, label, secret, required }))
    : [];

export async function readCatalog(
  ctx: ReadContext,
  { kind, not_connected }: { readonly kind?: ConnectionKind | undefined; readonly not_connected: boolean },
) {
  const known = await adapters();
  const apps = await platformApps(ctx, known);
  const { productId } = ctx;
  const connected = await ctx.trx
    .selectFrom('connections as c')
    .select(['c.id', 'c.provider', 'c.label', 'c.state'])
    .where('c.org_id', '=', ctx.orgId)
    .where('c.state', '<>', 'removed')
    .$if(productId !== null, (query) => query.where(servesProduct(productId ?? '')))
    .orderBy('c.created_at')
    .orderBy('c.id')
    .execute();
  return providers.flatMap((entry) => {
    const { key, name, connect, connection_kind } = entry;
    if (connection_kind === null || (kind !== undefined && connection_kind !== kind)) return [];
    const connections = connected
      .filter((row) => row.provider === key)
      .map(({ id, label, state }) => ({ id, label, state: state as ConnectionState }));
    if (not_connected && connections.length > 0) return [];
    const adapter = known.get(key);
    return [
      {
        provider: key,
        name,
        kind: connection_kind,
        gives: givesOf(key),
        asks: {
          credential: connect.credential,
          steps: connect.steps,
          scopes: [...connect.scopes],
          how: adapter === undefined ? null : howOf[adapter.connect.kind],
          fields: fieldsOf(adapter),
          needs_host: adapter?.readHost !== undefined,
        },
        limits: limitsOf(key, adapter),
        connections,
        unavailable: unavailable(key, known, apps),
        dated_changes: changesOf(ctx.now, key),
      },
    ];
  });
}
