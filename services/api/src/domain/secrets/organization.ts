/** The data key of an organization, and what is encrypted with it. Chapter 24 section 8. */
import { randomBytes } from 'node:crypto';
import { refuse } from '@superseo/api-contract/ops';
import type { PortCall, SecretPlace } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { decrypt, encrypt, withKey } from './envelope.ts';
import type { MasterKeys } from './keys.ts';

export const orgKeyPlace = (orgId: string): string => `org_keys ${orgId}`;
const placeOf = (place: SecretPlace, orgId: string): string => `${place.table} ${place.id} of ${orgId}`;

function orgOf(call: PortCall<Trx>): string {
  if (call.orgId === null) throw new Error(`${call.operation} has no organization, so it has no data key`);
  return call.orgId;
}

async function readKey(trx: Trx, keys: MasterKeys, orgId: string): Promise<Buffer | null> {
  const row = await trx
    .selectFrom('org_keys')
    .select(['wrapped_key', 'master_key_id'])
    .where('org_id', '=', orgId)
    .executeTakeFirst();
  if (row === undefined) return null;
  return decrypt(keys.byId(row.master_key_id).key, orgKeyPlace(orgId), row.wrapped_key);
}

/** Two calls at once: the second waits for the first one's row, and both use its key. */
async function readOrMakeKey(call: PortCall<Trx>, keys: MasterKeys, orgId: string): Promise<Buffer> {
  const held = await readKey(call.trx, keys, orgId);
  if (held !== null) return held;
  const { current } = keys;
  await withKey(randomBytes(32), (made) =>
    call.trx
      .insertInto('org_keys')
      .values({
        org_id: orgId,
        wrapped_key: encrypt(current.key, orgKeyPlace(orgId), made),
        master_key_id: current.id,
        wrapped_at: call.clock.now(),
      })
      .onConflict((conflict) => conflict.column('org_id').doNothing())
      .execute(),
  );
  const key = await readKey(call.trx, keys, orgId);
  if (key === null) throw new Error(`Organization ${orgId} got no data key`);
  return key;
}

export async function seal(
  call: PortCall<Trx>,
  keys: MasterKeys,
  place: SecretPlace,
  value: string | Uint8Array,
): Promise<Buffer> {
  const orgId = orgOf(call);
  return withKey(await readOrMakeKey(call, keys, orgId), (key) =>
    encrypt(key, placeOf(place, orgId), Buffer.from(value)),
  );
}

export async function open(
  call: PortCall<Trx>,
  keys: MasterKeys,
  place: SecretPlace,
  ciphertext: Uint8Array,
): Promise<Buffer> {
  const orgId = orgOf(call);
  const held = await readKey(call.trx, keys, orgId);
  if (held === null) {
    // An organization gets its key when it is made, so nothing of one without a key was ever sealed for it.
    throw refuse.state(
      'without a key',
      'Nothing of this organization can be opened: it has no key for its credentials yet. Connect it again.',
      'connection.list',
    );
  }
  return withKey(held, (key) => decrypt(key, placeOf(place, orgId), ciphertext));
}
