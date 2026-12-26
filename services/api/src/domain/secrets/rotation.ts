/**
 * The yearly change of the master key: every data key is wrapped again, and no secret is encrypted again.
 * Chapter 24 section 8.
 *
 *   1. Put the new key on the first line of MASTER_KEY_FILE and keep the old one on the second. Restart the
 *      services: what is made from now on is wrapped with the new key.
 *   2. Run `node src/domain/secrets/rewrap.ts`. It may be run again at any time.
 *   3. When it says that nothing is left on another key, take the second line out and restart.
 */
import type { Database } from '@superseo/db';
import { sql } from 'kysely';
import { decrypt, encrypt, withKey } from './envelope.ts';
import type { MasterKeys } from './keys.ts';
import { orgKeyPlace } from './organization.ts';
import { platformKeyPlace } from './platform.ts';

export interface Rewrapped {
  /** How many data keys of organizations, and of secrets of the platform, were wrapped again. */
  readonly organizations: number;
  readonly platform: number;
  /** How many are still wrapped with another key than the first of the file. */
  readonly left: number;
}

export interface RotationParts {
  /** As `superseo_api`, which holds the wrapped keys. */
  readonly api: Database;
  /** As `superseo_system`, which knows every organization. */
  readonly system: Database;
  readonly keys: MasterKeys;
}

const job = { kind: 'job', app: 'app' } as const;

export async function rewrapDataKeys({ api, system, keys }: RotationParts): Promise<Rewrapped> {
  const { current } = keys;
  const again = (place: string, wrapped: Uint8Array, id: string): Promise<Buffer> =>
    withKey(decrypt(keys.byId(id).key, place, wrapped), (key) => encrypt(current.key, place, key));

  const orgIds = await system.transaction(job, async (trx) => {
    const { rows } = await sql<{ id: string }>`select app.organization_ids() as id`.execute(trx);
    return rows.map(({ id }) => id);
  });

  let organizations = 0;
  let left = 0;
  for (const orgId of orgIds) {
    await api.transaction({ ...job, orgId }, async (trx) => {
      const row = await trx
        .selectFrom('org_keys')
        .select(['wrapped_key', 'master_key_id'])
        .where('org_id', '=', orgId)
        .where('master_key_id', '<>', current.id)
        .forUpdate()
        .executeTakeFirst();
      if (row === undefined) return;
      await trx
        .updateTable('org_keys')
        .set({
          wrapped_key: await again(orgKeyPlace(orgId), row.wrapped_key, row.master_key_id),
          master_key_id: current.id,
          wrapped_at: sql<Date>`app.now()`,
        })
        .where('org_id', '=', orgId)
        .execute();
      organizations += 1;
    });
  }

  let platform = 0;
  await api.transaction(job, async (trx) => {
    const apps = await trx
      .selectFrom('provider_apps')
      .select(['id', 'wrapped_key', 'master_key_id', 'previous_wrapped_key', 'previous_master_key_id'])
      .execute();
    const modelKeys = await trx
      .selectFrom('provider_keys')
      .select(['id', 'wrapped_key', 'master_key_id'])
      .execute();
    const held = [
      ...apps.flatMap((app) => [
        { table: 'provider_apps' as const, id: app.id, wrapped: app.wrapped_key, by: app.master_key_id },
        {
          table: 'provider_apps' as const,
          id: app.id,
          wrapped: app.previous_wrapped_key,
          by: app.previous_master_key_id,
        },
      ]),
      ...modelKeys.map((key) => ({
        table: 'provider_keys' as const,
        id: key.id,
        wrapped: key.wrapped_key,
        by: key.master_key_id,
      })),
    ];
    for (const { table, id, wrapped, by } of held) {
      if (wrapped === null || by === null || by === current.id) continue;
      const made = await again(platformKeyPlace(table, id), wrapped, by);
      const { rows } = await sql<{ done: boolean }>`
        select app.rewrap_platform_key(${wrapped}, ${made}, ${current.id}) as done`.execute(trx);
      // A credential that was set meanwhile is not matched: it is wrapped with the first key already, or
      // by a server that has not been started again, and then the next run finds it.
      if (rows[0]?.done === true) platform += 1;
      else left += 1;
    }
  });
  return { organizations, platform, left };
}
