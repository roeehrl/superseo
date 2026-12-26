/**
 * Takes away what is past its kept-for period in every table that is kept by month: events and webhook
 * deliveries after 14 days (chapter 27 section 17). A part of the job `retention.purge`. A cursor older than
 * that answers "missed", whether or not the job has run.
 */
import type { Clock } from '@superseo/api-contract/primitives';
import type { Database } from '@superseo/db';
import { sql } from 'kysely';

export interface Expired {
  readonly table: string;
  readonly rows: number;
  readonly partitions: number;
}

/** `system` is the database as `superseo_system`. */
export async function expireEvents(system: Database, clock: Clock): Promise<Expired[]> {
  const { rows } = await system.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<{ table_name: string; rows_deleted: number; partitions_dropped: number }>`
      select * from app.expire_monthly(${clock.now()}::timestamptz)`.execute(trx),
  );
  return rows.map((row) => ({
    table: row.table_name,
    rows: row.rows_deleted,
    partitions: row.partitions_dropped,
  }));
}
