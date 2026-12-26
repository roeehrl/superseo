/**
 * How a builder makes a record. Chapter 26 section 2.
 *
 * A builders file is packages/testing/src/builders/<area>.ts, where the area is a group of operations or a
 * migration's subject. It has one function for one table:
 *
 *   export const buildFact = (build: Build, values: Given<Facts, 'org_id'>) =>
 *     build.row('facts', { statement: `Fact ${build.next()}`, source_place: 'The README', ...values });
 *
 * `values` needs only what no default can know, which is the ids of the records it belongs to. Every other
 * column has a default that makes the row valid, and that a reader of a test does not have to know. A value
 * that must be unique takes a number from `build.next()`. A builder makes one row. A test that needs three
 * calls three builders, so that it shows what it stands on.
 */
import type { Database, DB, Trx } from '@superseo/db';
import type { Insertable, Selectable } from 'kysely';

type Table = keyof DB;

export interface Build {
  /** A number that no other call of this test database got. */
  next(): number;
  /** The moment of the test's clock, with an offset in milliseconds. */
  at(offsetMs?: number): Date;
  /** Inserts one row and answers it whole. It passes every policy. */
  row<Name extends Table>(table: Name, values: Insertable<DB[Name]>): Promise<Selectable<DB[Name]>>;
}

/** What a builder is given: any column, and those of `Needed` for certain. */
export type Given<Columns, Needed extends keyof Insertable<Columns> = never> = Partial<Insertable<Columns>> &
  Required<Pick<Insertable<Columns>, Needed>>;

/** `database` is the owner's of the test database: `createBuild(test.owner, clock)`. */
export function createBuild(database: Database, clock: { now(): Date }): Build {
  let given = 0;
  return {
    next() {
      given += 1;
      return given;
    },
    at: (offsetMs = 0) => new Date(clock.now().getTime() + offsetMs),
    row<Name extends Table>(table: Name, values: Insertable<DB[Name]>) {
      return database.transaction({ kind: 'job', app: 'app' }, async (trx: Trx) => {
        // The union of 150 tables is more than the compiler can hold: the signature above is what is checked.
        const insert = trx.insertInto(table as 'facts').values(values as never);
        return (await insert.returningAll().executeTakeFirstOrThrow()) as unknown as Selectable<DB[Name]>;
      });
    },
  };
}
