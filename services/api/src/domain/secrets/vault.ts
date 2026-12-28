/**
 * `vault_entries`: sign-in secrets that a page sealed to the key of the place that will type them. Chapter
 * 24 section 8. The server cannot open one. Nothing here answers a value, except the sealed box itself, and
 * that only for the broker of a session.
 */
import { refuse } from '@superseo/api-contract/ops';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { sealedToKeyId } from './broker/sealed-box.ts';

export type VaultKind = 'password' | 'totp_seed';

/** All that can be read of an entry. */
export interface VaultEntryFacts {
  readonly id: string;
  readonly account_id: string;
  readonly place: 'cloud' | 'runner';
  readonly runner_id: string | null;
  readonly kind: VaultKind;
  readonly label: string;
  readonly origin: string;
  readonly set_at: Date;
  readonly set_by: string | null;
  readonly last_used_at: Date | null;
}

const facts = [
  'id',
  'account_id',
  'place',
  'runner_id',
  'kind',
  'label',
  'origin',
  'set_at',
  'set_by',
  'last_used_at',
] as const;

export interface VaultEntryToSave {
  readonly account_id: string;
  readonly kind: VaultKind;
  readonly label: string;
  /** The only origin into whose pages it is typed. */
  readonly origin: string;
  /** Null: the cloud. */
  readonly runner_id: string | null;
  /** The box the page made, in base64. */
  readonly sealed: string;
  /** The ids of the keys that this place opens with today: `sealingKeyId` of its public keys. */
  readonly key_ids: readonly string[];
}

const orgOf = (call: PortCall<Trx>): string => {
  if (call.orgId === null) throw new Error('A vault entry belongs to an organization');
  return call.orgId;
};

/**
 * Stores an entry, or takes the place of the one before it for this account, site, kind and place. For a
 * runner only the label is kept: `relay` is the box to send to it, in its own channel (D47).
 */
export async function saveVaultEntry(
  call: PortCall<Trx>,
  entry: VaultEntryToSave,
): Promise<{ facts: VaultEntryFacts; relay: Buffer | null }> {
  const { account_id, kind, label, runner_id } = entry;
  const origin = originOf(entry.origin);
  const box = Buffer.from(entry.sealed, 'base64');
  const keyId = sealedToKeyId(box);
  if (keyId === null || !entry.key_ids.includes(keyId)) {
    // A value in the clear comes here too, when a page did not seal it. It is not repeated.
    throw refuse.invalid('sealed', 'Load the page again and enter it once more: it was not sealed for here.');
  }
  const { caller } = call;
  const row = {
    account_id,
    kind,
    label,
    origin,
    runner_id,
    place: runner_id === null ? 'cloud' : 'runner',
    sealed_value: runner_id === null ? box : null,
    sealed_to_key_id: keyId,
    set_at: call.clock.now(),
    set_by: 'membershipId' in caller ? caller.membershipId : null,
    last_used_at: null,
  };
  const saved = await call.trx
    .insertInto('vault_entries')
    .values({ id: call.ids.next(), org_id: orgOf(call), ...row })
    .onConflict((conflict) => conflict.constraint('vault_entries_entry_key').doUpdateSet(row))
    .returning(facts)
    .executeTakeFirstOrThrow();
  return { facts: saved as VaultEntryFacts, relay: runner_id === null ? null : box };
}

function originOf(text: string): string {
  try {
    const { origin, protocol } = new URL(text);
    if (origin === text && protocol === 'https:') return origin;
  } catch {
    // Refused below.
  }
  throw refuse.invalid('origin', 'Give the address of the site alone, such as https://example.com.');
}

/** `browser.vault_list`: labels, kinds and dates, and never a value. */
export async function listVaultEntries(
  call: PortCall<Trx>,
  only: { readonly account_id?: string } = {},
): Promise<VaultEntryFacts[]> {
  let query = call.trx.selectFrom('vault_entries').select(facts).where('org_id', '=', orgOf(call));
  if (only.account_id !== undefined) query = query.where('account_id', '=', only.account_id);
  return (await query.orderBy('label').orderBy('id').execute()) as VaultEntryFacts[];
}

/** `browser.vault_remove`. The next code step of the account is then a hand-off. */
export async function removeVaultEntry(call: PortCall<Trx>, id: string): Promise<VaultEntryFacts> {
  const row = await call.trx
    .deleteFrom('vault_entries')
    .where('org_id', '=', orgOf(call))
    .where('id', '=', id)
    .returning(facts)
    .executeTakeFirst();
  if (row === undefined) throw refuse.notFound('vault entry');
  return row as VaultEntryFacts;
}

/**
 * The sealed boxes of an account for the cloud broker that holds its session. They go into that session's
 * channel and nowhere else: not into an answer, not into a log.
 */
export async function sealedEntriesForSession(
  call: PortCall<Trx>,
  accountId: string,
): Promise<{ id: string; kind: VaultKind; origin: string; sealed: Buffer }[]> {
  const rows = await call.trx
    .selectFrom('vault_entries')
    .select(['id', 'kind', 'origin', 'sealed_value'])
    .where('org_id', '=', orgOf(call))
    .where('account_id', '=', accountId)
    .where('place', '=', 'cloud')
    .execute();
  return rows.flatMap(({ id, kind, origin, sealed_value }) =>
    sealed_value === null ? [] : [{ id, kind: kind as VaultKind, origin, sealed: sealed_value }],
  );
}

/** The broker says that it typed an entry. */
export async function markVaultEntryUsed(call: PortCall<Trx>, id: string): Promise<void> {
  await call.trx
    .updateTable('vault_entries')
    .set({ last_used_at: call.clock.now() })
    .where('org_id', '=', orgOf(call))
    .where('id', '=', id)
    .execute();
}
