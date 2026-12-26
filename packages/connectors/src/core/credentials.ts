/**
 * The credentials of connections: `connection_secrets`, written and never shown. Chapter 24 section 8.
 *
 * `put` answers what a person may see of it: a label and dates. `take` answers the value, to the connector
 * host alone. Nothing in this package hands it on.
 */
import type { PortCall, SecretsPort } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import type { Credential } from './adapter.ts';

export type StoredSlot = 'read' | 'write' | 'member' | 'consent';

export interface SecretAt {
  readonly connection_id: string;
  readonly slot: StoredSlot;
  /** The member whose authorization it is. Set for the slot `member` alone. */
  readonly membership_id?: string | null;
}

export interface SecretFacts {
  readonly slot: StoredSlot;
  readonly membership_id: string | null;
  readonly label: string;
  readonly set_at: Date;
  /** Null: the platform renewed it itself. */
  readonly set_by: string | null;
  readonly expires_at: Date | null;
  readonly last_used_at: Date | null;
}

export interface TakenSecret {
  readonly id: string;
  readonly credential: Credential;
  readonly expires_at: Date | null;
  readonly ends_at: Date | null;
}

export interface CredentialStore {
  put(
    call: PortCall<Trx>,
    at: SecretAt,
    value: {
      readonly credential: Credential;
      readonly expires_at: Date | null;
      readonly ends_at: Date | null;
      readonly label?: string;
    },
  ): Promise<SecretFacts>;
  facts(call: PortCall<Trx>, connectionId: string): Promise<SecretFacts[]>;
  /**
   * With `lock`, nobody else takes it for a change until this transaction ends. With `unused`, it is not
   * marked as used, because only its dates are read.
   */
  take(
    call: PortCall<Trx>,
    at: SecretAt,
    options?: { lock?: boolean; unused?: boolean },
  ): Promise<TakenSecret | null>;
  /** One slot, or everything of a connection that is disconnected. */
  remove(call: PortCall<Trx>, connectionId: string, slot?: StoredSlot): Promise<void>;
}

const shown = ['slot', 'membership_id', 'label', 'set_at', 'set_by', 'expires_at', 'last_used_at'] as const;

export function createCredentialStore(secrets: Pick<SecretsPort<Trx>, 'seal' | 'open'>): CredentialStore {
  const orgOf = (call: PortCall<Trx>): string => {
    if (call.orgId === null) throw new Error('A connection belongs to an organization');
    return call.orgId;
  };
  return {
    async put(call, at, { credential, expires_at, ends_at, label }) {
      const org_id = orgOf(call);
      // Its id is bound into it, so a new value is a new row that takes the old one's place.
      const id = call.ids.next();
      const sealed = JSON.stringify({ credential, ends_at });
      const { caller } = call;
      const row = {
        id,
        ciphertext: await secrets.seal(call, { table: 'connection_secrets', id }, sealed),
        expires_at,
        set_at: call.clock.now(),
        set_by: 'membershipId' in caller ? caller.membershipId : null,
        last_used_at: null,
        ...(label === undefined ? {} : { label }),
      };
      const saved = await call.trx
        .insertInto('connection_secrets')
        .values({
          ...row,
          org_id,
          used_for: 'connection',
          connection_id: at.connection_id,
          slot: at.slot,
          membership_id: at.membership_id ?? null,
        })
        .onConflict((conflict) =>
          conflict
            .columns(['org_id', 'connection_id', 'slot', 'membership_id'])
            .where('used_for', '=', 'connection')
            .doUpdateSet(row),
        )
        .returning(shown)
        .executeTakeFirstOrThrow();
      return saved as SecretFacts;
    },

    async facts(call, connectionId) {
      const rows = await call.trx
        .selectFrom('connection_secrets')
        .select(shown)
        .where('org_id', '=', orgOf(call))
        .where('connection_id', '=', connectionId)
        .where('slot', '<>', 'consent')
        .orderBy('slot')
        .orderBy('set_at')
        .execute();
      return rows as SecretFacts[];
    },

    async take(call, at, options = {}) {
      let query = call.trx
        .selectFrom('connection_secrets')
        .select(['id', 'ciphertext', 'expires_at'])
        .where('org_id', '=', orgOf(call))
        .where('connection_id', '=', at.connection_id)
        .where('slot', '=', at.slot)
        .where('membership_id', 'is not distinct from', at.membership_id ?? null);
      if (options.lock === true) query = query.forUpdate();
      const row = await query.executeTakeFirst();
      if (row === undefined) return null;
      const opened = await secrets.open(call, { table: 'connection_secrets', id: row.id }, row.ciphertext);
      const { credential, ends_at } = JSON.parse(opened.toString('utf8')) as {
        credential: Credential;
        ends_at: string | null;
      };
      opened.fill(0);
      if (options.unused !== true) {
        await call.trx
          .updateTable('connection_secrets')
          .set({ last_used_at: call.clock.now() })
          .where('org_id', '=', orgOf(call))
          .where('id', '=', row.id)
          .execute();
      }
      return {
        id: row.id,
        credential,
        expires_at: row.expires_at,
        ends_at: ends_at === null ? null : new Date(ends_at),
      };
    },

    async remove(call, connectionId, slot) {
      let query = call.trx
        .deleteFrom('connection_secrets')
        .where('org_id', '=', orgOf(call))
        .where('connection_id', '=', connectionId);
      if (slot !== undefined) query = query.where('slot', '=', slot);
      await query.execute();
    },
  };
}
