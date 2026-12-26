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

/** The database as one role sees it. Each program makes one in its composition root. */
export function createDatabase(options: DatabaseOptions): Database {
  const { clock, ...poolOptions } = options;
  const kysely = new Kysely<DB>({ dialect: new PostgresDialect({ pool: createPool(poolOptions) }) });
  return {
    transaction(caller, work, { readOnly = false } = {}) {
      return kysely
        .transaction()
        .setAccessMode(readOnly ? 'read only' : 'read write')
        .execute(async (trx) => {
          await setCaller(caller, clock.now()).execute(trx);
          return work(trx);
        });
    },
    close: () => kysely.destroy(),
  };
}

/** A value for a jsonb column. The driver would send an array as a PostgreSQL array. */
export function json<Value>(value: Value): RawBuilder<Value> {
  return sql<Value>`${JSON.stringify(value)}::jsonb`;
}
