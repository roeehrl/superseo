/**
 * How the sample writes its rows: one transaction, ids that are the same in every database, and times that
 * follow the clock. Every builder of `../../builders` takes the kit, because it is a `Build`.
 *
 *   moment(3, '09:20')   three days ago at 09:20 UTC, and never later than now
 *   ahead(3, '09:20')    three days from now at 09:20 UTC
 *   day(3), day(-3)      those days as a date
 */
import { type Database, type DB, json, type Trx } from '@superseo/db';
import { type Insertable, type Selectable, sql } from 'kysely';
import type { Build } from '../../builders/build.ts';
import { fixedId } from '../../ids.ts';

type Table = keyof DB;

/** An array for a `jsonb` column. The types of the columns say `Json`, which no array of records passes. */
export const list = (values: readonly unknown[]): never => json(values) as never;

const MINUTE = 60_000;
const DAY = 86_400_000;
/** PostgreSQL takes 65535 values in one statement. */
const ROWS_AT_ONCE = 400;

export interface Kit extends Build {
  readonly trx: Trx;
  readonly now: Date;
  /** A `Build` whose rows are written together by `flush`: for the tables that have thousands. */
  readonly later: Build;
  flush(): Promise<void>;
  moment(daysAgo: number, time?: string): Date;
  ahead(days: number, time?: string): Date;
  /** The date `daysAgo` days before today. A negative number is a day to come. */
  day(daysAgo: number): string;
  /** The first moment of the oldest month that every table kept by month has. */
  readonly oldest: Date;
}

interface Columns {
  readonly hasId: ReadonlySet<string>;
  /** `table.column` of each `jsonb` column: a plain array would reach it as an array of PostgreSQL. */
  readonly json: ReadonlySet<string>;
}

/** The `values` a builder gave, with an id made from the name of the table and the place of the row in it. */
function completer({ hasId, json: isJson }: Columns) {
  const given = new Map<string, number>();
  return (table: string, row: object): object => {
    const values = Object.fromEntries(
      Object.entries(row).map(([column, value]) => [
        column,
        Array.isArray(value) && isJson.has(`${table}.${column}`) ? json(value) : value,
      ]),
    );
    const n = (given.get(table) ?? 0) + 1;
    given.set(table, n);
    if (!hasId.has(table) || 'id' in values) return values;
    return { id: fixedId(table, `sample ${n}`), ...values };
  };
}

function at(now: Date, days: number, time: string): Date {
  const date = new Date(now.getTime() + days * DAY).toISOString().slice(0, 10);
  return new Date(`${date}T${time.length === 5 ? `${time}:00` : time}.000Z`);
}

export function createKit(trx: Trx, now: Date, columns: Columns, oldest: Date): Kit {
  const complete = completer(columns);
  const waiting = new Map<string, object[]>();
  let given = 0;
  const next = () => {
    given += 1;
    return given;
  };
  const shift = (offsetMs = 0) => new Date(now.getTime() + offsetMs);

  const kit: Kit = {
    trx,
    now,
    oldest,
    next,
    at: shift,
    async row<Name extends Table>(table: Name, values: Insertable<DB[Name]>) {
      // The union of 150 tables is more than the compiler can hold: the signature above is what is checked.
      const insert = trx.insertInto(table as 'facts').values(complete(table, values) as never);
      return (await insert.returningAll().executeTakeFirstOrThrow()) as unknown as Selectable<DB[Name]>;
    },
    later: {
      next,
      at: shift,
      async row<Name extends Table>(table: Name, values: Insertable<DB[Name]>) {
        const row = complete(table, values);
        const rows = waiting.get(table) ?? [];
        rows.push(row);
        waiting.set(table, rows);
        return row as unknown as Selectable<DB[Name]>;
      },
    },
    async flush() {
      for (const [table, rows] of waiting) {
        for (let from = 0; from < rows.length; from += ROWS_AT_ONCE) {
          const some = rows.slice(from, from + ROWS_AT_ONCE);
          await trx
            .insertInto(table as 'facts')
            .values(some as never)
            .execute();
        }
      }
      waiting.clear();
    },
    moment(daysAgo, time = '09:00') {
      const wanted = at(now, -daysAgo, time);
      return wanted < now ? wanted : shift(-MINUTE);
    },
    ahead(days, time = '09:00') {
      const wanted = at(now, days, time);
      return wanted > now ? wanted : shift(MINUTE);
    },
    day: (daysAgo) =>
      shift(-daysAgo * DAY)
        .toISOString()
        .slice(0, 10),
  };
  return kit;
}

/** Runs `work` in the one transaction of the sample, as a job of the platform, which every policy lets through. */
export function withKit(database: Database, clock: { now(): Date }, work: (kit: Kit) => Promise<void>) {
  return database.transaction({ kind: 'job', app: 'app' }, async (trx) => {
    const { rows } = await sql<{ table_name: string; column_name: string; data_type: string }>`
      select table_name, column_name, data_type from information_schema.columns
      where table_schema = 'public'
        and (data_type = 'jsonb' or (column_name = 'id' and data_type = 'uuid'))`.execute(trx);
    const kept = await sql<{ oldest: Date }>`
      select max(first_month)::timestamp at time zone 'UTC' as oldest from app.monthly_tables`.execute(trx);
    const columns: Columns = {
      hasId: new Set(rows.filter((row) => row.column_name === 'id').map((row) => row.table_name)),
      json: new Set(
        rows.filter((row) => row.data_type === 'jsonb').map((row) => `${row.table_name}.${row.column_name}`),
      ),
    };
    const oldest = kept.rows[0]?.oldest;
    if (oldest === undefined) throw new Error('No table is kept by month');
    await work(createKit(trx, clock.now(), columns, new Date(oldest)));
  });
}
