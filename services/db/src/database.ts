import type { Clock } from '@superseo/api-contract/primitives';
import { Kysely, PostgresDialect, type RawBuilder, sql, type Transaction } from 'kysely';
import { type Caller, setCaller } from './caller.ts';
import { createPool, type PoolOptions } from './pool.ts';
import type { DB } from './schema.generated.ts';

export type Trx = Transaction<DB>;

export interface TransactionOptions {
  /** A "View as" session whose writing is not turned on, and every other call that must change nothing. */
  readOnly?: boolean;
}

export interface Database {
  /**
   * Runs `work` in one transaction that first sets the caller. There is no way to query without a caller:
   * the policies read these settings, and a row of another organization does not exist inside `work`.
   * A throw undoes the whole transaction.
   */
  transaction<Result>(
    caller: Caller,
    work: (trx: Trx) => Promise<Result>,
    options?: TransactionOptions,
  ): Promise<Result>;
  close(): Promise<void>;
}

export interface DatabaseOptions extends PoolOptions {
  clock: Pick<Clock, 'now'>;
}

/** What PostgreSQL answers to a statement that a policy or a grant does not allow. */
const refused = '42501';
const isPolicyRefusal = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === refused;

/** What a program notices outside of any record. Chapter 24 section 13, chapter 25 section 9. */
export type NoticedKind = 'policy_refusal' | 'admin_name_public' | 'secret_in_log';
export const noteSecurityEvent = (trx: Trx, kind: NoticedKind) =>
  sql`select app.note_security_event(${kind})`.execute(trx);

/** The database as one role sees it. Each program makes one in its composition root. */
export function createDatabase(options: DatabaseOptions): Database {
  const { clock, ...poolOptions } = options;
  const kysely = new Kysely<DB>({ dialect: new PostgresDialect({ pool: createPool(poolOptions) }) });
  const run = <Result>(caller: Caller, work: (trx: Trx) => Promise<Result>, readOnly: boolean) =>
    kysely
      .transaction()
      .setAccessMode(readOnly ? 'read only' : 'read write')
      .execute(async (trx) => {
        await setCaller(caller, clock.now()).execute(trx);
        return work(trx);
      });
  return {
    async transaction(caller, work, { readOnly = false } = {}) {
      try {
        return await run(caller, work, readOnly);
      } catch (error) {
        // A policy that refuses means a fault in a query, or somebody at work who should not be. The refusal undid
        // the transaction, so what tells of it is written in one of its own. The caller gets the refusal itself.
        if (isPolicyRefusal(error))
          await run(caller, (trx) => noteSecurityEvent(trx, 'policy_refusal'), false).catch(() => undefined);
        throw error;
      }
    },
    close: () => kysely.destroy(),
  };
}

/** A value for a jsonb column. The driver would send an array as a PostgreSQL array. */
export function json<Value>(value: Value): RawBuilder<Value> {
  return sql<Value>`${JSON.stringify(value)}::jsonb`;
}
