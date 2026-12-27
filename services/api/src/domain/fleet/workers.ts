/**
 * What the workers say of themselves: the row `worker.records` of `platform_settings`, an object of the records
 * by the id of the worker. The two writers here are for the worker's own loop, as a job over the admin role: its
 * record every 30 seconds, and once more when it stops as it should.
 */
import {
  type WorkerRecord,
  workerRecordSchema,
  workerSilence,
} from '@superseo/api-contract/ops/admin/worker';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { countEnded } from './ended.ts';
import { holdSetting } from './settings.ts';

const recordsKey = 'worker.records';
/** `services/worker/src/schedule/state.ts` writes it at every sweep. */
const scheduleKey = 'worker.schedule';

async function entryOf(trx: Trx, id: string): Promise<WorkerRecord | null> {
  const { rows } = await sql<{ entry: unknown }>`
    select value -> ${id}::text as entry from platform_settings where key = ${recordsKey}`.execute(trx);
  const parsed = workerRecordSchema.safeParse(rows[0]?.entry);
  return parsed.success ? parsed.data : null;
}

/**
 * Writes one worker's record beside the others, drops those that have been silent for a day, and counts the jobs
 * that ended since its last record.
 */
export async function keepWorkerRecord(trx: Trx, record: WorkerRecord, now: Date): Promise<void> {
  // Workers that write at once wait for each other: what ended is a difference to the record before.
  await holdSetting({ trx }, recordsKey);
  await countEnded(trx, (await entryOf(trx, record.id))?.ended ?? {}, record.ended, now);
  const own = json({ [record.id]: workerRecordSchema.parse(record) } as JsonObject);
  await sql`
    insert into platform_settings as s (key, value, changed_at) values (${recordsKey}, ${own}::jsonb, ${now})
    on conflict (key) do update set changed_at = excluded.changed_at, value = (
      select coalesce(jsonb_object_agg(r.key, r.value), '{}') from jsonb_each(s.value) r
      where (r.value ->> 'heartbeat_at')::timestamptz > ${now}::timestamptz - interval '1 day'
    ) || excluded.value`.execute(trx);
}

/** For a worker that stops as it should: counts what ended since its last record, and takes the record away. */
export async function dropWorkerRecord(trx: Trx, last: WorkerRecord, now: Date): Promise<void> {
  await keepWorkerRecord(trx, last, now);
  await sql`update platform_settings set value = value - ${last.id}::text where key = ${recordsKey}`.execute(
    trx,
  );
}

/** The newest first. One that was last heard of more than a day ago is gone. */
export async function readWorkerRecords(trx: Trx, now: Date): Promise<WorkerRecord[]> {
  const row = await trx
    .selectFrom('platform_settings')
    .select('value')
    .where('key', '=', recordsKey)
    .executeTakeFirst();
  if (row === undefined) return [];
  const oldest = now.getTime() - 24 * 60 * 60_000;
  return Object.values(z.record(z.string(), workerRecordSchema).parse(row.value))
    .filter((record) => Date.parse(record.heartbeat_at) > oldest)
    .sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at) || a.id.localeCompare(b.id));
}

export function workerHealth(
  record: Pick<WorkerRecord, 'heartbeat_at'>,
  now: Date,
): 'well' | 'late' | 'silent' {
  const minutes = (now.getTime() - Date.parse(record.heartbeat_at)) / 60_000;
  if (minutes >= workerSilence.silent_after_minutes) return 'silent';
  return minutes >= workerSilence.late_after_minutes ? 'late' : 'well';
}

export async function lastSweep(trx: Trx): Promise<Date | null> {
  const row = await trx
    .selectFrom('platform_settings')
    .select('value')
    .where('key', '=', scheduleKey)
    .executeTakeFirst();
  const { swept_at } = z.looseObject({ swept_at: z.iso.datetime().nullish() }).parse(row?.value ?? {});
  return swept_at === undefined || swept_at === null ? null : new Date(swept_at);
}
