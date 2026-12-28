/**
 * The platform's own secrets: the keys of the model providers, and its app credentials. Chapter 24 section 8.
 *
 * Each has a data key of its own, made when it is set, so that the admin app can write one and has no way to
 * open any. The main app's role reads them: the worker uses them for its calls.
 */
import { randomBytes } from 'node:crypto';
import { refuse } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { decrypt, encrypt, withKey } from './envelope.ts';
import type { MasterKeys } from './keys.ts';

type PlatformTable = 'provider_keys' | 'provider_apps';

export const platformKeyPlace = (table: PlatformTable, id: string): string =>
  `the data key of ${table} ${id}`;
const placeOf = (table: PlatformTable, id: string): string => `${table} ${id}`;

interface Wrapped {
  readonly ciphertext: Buffer;
  readonly wrapped_key: Buffer;
  readonly master_key_id: string;
}

const wrap = (keys: MasterKeys, table: PlatformTable, id: string, value: string): Promise<Wrapped> =>
  withKey(randomBytes(32), (key) => ({
    ciphertext: encrypt(key, placeOf(table, id), Buffer.from(value)),
    wrapped_key: encrypt(keys.current.key, platformKeyPlace(table, id), key),
    master_key_id: keys.current.id,
  }));

const unwrap = (keys: MasterKeys, table: PlatformTable, id: string, held: Wrapped): Promise<string> =>
  withKey(decrypt(keys.byId(held.master_key_id).key, platformKeyPlace(table, id), held.wrapped_key), (key) =>
    decrypt(key, placeOf(table, id), held.ciphertext).toString('utf8'),
  );

/** `github`, or `mastodon@fosstodon.example` for the app on one server of a provider that has many. */
export function readAppKey(key: string): { provider: string; host: string } {
  const at = key.indexOf('@');
  return at < 0 ? { provider: key, host: '' } : { provider: key.slice(0, at), host: key.slice(at + 1) };
}

/** `connector.key_set` and `provider.key_set`. The credential of an app that it replaces works 24 hours more. */
export async function setPlatformSecret(
  call: PortCall<Trx>,
  keys: MasterKeys,
  place: { readonly table: PlatformTable; readonly key: string },
  value: string,
): Promise<{ id: string }> {
  if (call.caller.server !== 'admin') throw new Error('Only the admin app sets a secret of the platform');
  if (place.table === 'provider_keys') {
    const { rows: known } = await sql`select from ai_providers where key = ${place.key}`.execute(call.trx);
    if (known.length === 0) throw refuse.notFound('model provider');
    const id = call.ids.next();
    const made = await wrap(keys, 'provider_keys', id, value);
    await sql`select app.set_provider_key(${id}, ${place.key}, ${made.ciphertext}, ${made.wrapped_key},
      ${made.master_key_id})`.execute(call.trx);
    return { id };
  }
  const { provider, host } = readAppKey(place.key);
  const { rows } = await sql<{ id: string }>`select id from app.provider_app_facts()
    where provider = ${provider} and host = ${host}`.execute(call.trx);
  const id = rows[0]?.id;
  if (id === undefined) throw refuse.notFound('connector');
  const made = await wrap(keys, 'provider_apps', id, value);
  await sql`select app.set_provider_app_credential(${id}, ${made.ciphertext}, ${made.wrapped_key},
    ${made.master_key_id})`.execute(call.trx);
  return { id };
}

/**
 * Stores the app that a connector registered on a server where the platform had none, as on a Mastodon
 * instance. False: another call was first, and its app stays.
 */
export async function addPlatformAppHost(
  call: PortCall<Trx>,
  keys: MasterKeys,
  app: { readonly provider: string; readonly host: string; readonly name: string },
  value: string,
): Promise<boolean> {
  if (app.host === '') throw new Error('An app without a host is a row of the seed');
  const id = call.ids.next();
  const made = await wrap(keys, 'provider_apps', id, value);
  const { rows } = await sql<{ added: boolean }>`select app.add_provider_app_host(${id}, ${app.provider},
    ${app.host}, ${app.name}, ${made.ciphertext}, ${made.wrapped_key}, ${made.master_key_id}) as added`.execute(
    call.trx,
  );
  return rows[0]?.added === true;
}

export interface PlatformApp {
  readonly id: string;
  readonly name: string;
  /** False while `connector.disable` holds: nothing uses the connector. */
  readonly is_enabled: boolean;
  /** Null: no credential was set. */
  readonly credential: string | null;
  /** The one before the last change, for its 24 hours. Tried when the provider refuses the new one. */
  readonly previous: string | null;
  /** How the platform's quota is shared between organizations (`connector.quota_set`). */
  readonly quota_shares: Readonly<Record<string, unknown>>;
}

/** For the connectors, inside the worker. Null for an app that the platform does not have. */
export async function openPlatformApp(
  call: PortCall<Trx>,
  keys: MasterKeys,
  at: { readonly provider: string; readonly host?: string },
): Promise<PlatformApp | null> {
  const row = await call.trx
    .selectFrom('provider_apps')
    .selectAll()
    .where('provider', '=', at.provider)
    .where('host', '=', at.host ?? '')
    .executeTakeFirst();
  if (row === undefined) return null;
  const { ciphertext, wrapped_key, master_key_id, id } = row;
  const before =
    row.previous_until !== null && row.previous_until > call.clock.now()
      ? {
          ciphertext: row.previous_ciphertext,
          wrapped_key: row.previous_wrapped_key,
          master_key_id: row.previous_master_key_id,
        }
      : null;
  const read = async (held: { [Name in keyof Wrapped]: Wrapped[Name] | null } | null) =>
    held === null || held.ciphertext === null || held.wrapped_key === null || held.master_key_id === null
      ? null
      : unwrap(keys, 'provider_apps', id, held as Wrapped);
  return {
    id,
    name: row.name,
    is_enabled: row.is_enabled,
    credential: await read({ ciphertext, wrapped_key, master_key_id }),
    previous: await read(before),
    quota_shares: row.quota_shares as Readonly<Record<string, unknown>>,
  };
}

/** For `packages/llm`, inside the worker: a model provider's key, or null when none was set. */
export async function openProviderKey(
  call: PortCall<Trx>,
  keys: MasterKeys,
  provider: string,
): Promise<string | null> {
  const row = await call.trx
    .selectFrom('provider_keys')
    .select(['id', 'ciphertext', 'wrapped_key', 'master_key_id'])
    .where('provider', '=', provider)
    .executeTakeFirst();
  if (row === undefined) return null;
  await sql`select app.mark_provider_key_used(${provider})`.execute(call.trx);
  return unwrap(keys, 'provider_keys', row.id, row);
}
