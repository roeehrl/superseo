/**
 * What the worker does with the file store: `retention.purge` removes what is past its kept-for period, and
 * `data.delete` removes an organization's files with its rows. Chapter 02 section 5.
 *
 * The bytes go after the rows are read and before the rows are marked, so a run that stops in between is
 * done again by the next one: removing a file twice is no fault.
 */
import type { FileStore, MachinePort, PortCall } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import { type Database, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';
import { rawFilesDueBefore } from './kept.ts';
import { managed, readFilesArea } from './store.ts';
import { settleUpload } from './uploads.ts';

export interface RetentionParts {
  /** As the role of the main app, which the worker is. */
  readonly database: Database;
  readonly files: FileStore;
  readonly machines: MachinePort<Trx>;
  readonly clock: Clock;
  readonly ids: IdSource;
  /** Aborted when the worker has to stop. What is left is the next night's. */
  readonly signal?: AbortSignal;
}

export interface Purged {
  readonly files: number;
  readonly recordings: number;
  readonly raw_files: number;
  readonly uploads_settled: number;
}

/** A deleted row's bytes are removed again for this long, so that a worker that was down still gets them. */
const deletedWithinMs = 40 * 86_400_000;
const atOnce = 500;

export async function purgeOrganizationFiles(parts: RetentionParts, orgId: string): Promise<Purged> {
  const { database, files, clock, signal } = parts;
  const now = clock.now();
  const job = <Result>(work: (trx: Trx) => Promise<Result>) =>
    database.transaction({ kind: 'job', app: 'app', orgId }, work);

  /** Removes the bytes of a page of rows, marks the rows, and goes on until a page is not full. */
  async function each<Row>(
    read: (trx: Trx) => Promise<Row[]>,
    keys: (row: Row) => readonly (string | null)[],
    mark: (trx: Trx, rows: Row[]) => Promise<unknown>,
  ): Promise<{ rows: number; removed: number }> {
    const count = { rows: 0, removed: 0 };
    for (;;) {
      signal?.throwIfAborted();
      const rows = await job(read);
      if (rows.length === 0) return count;
      for (const key of rows.flatMap(keys)) {
        if (key === null) continue;
        await files.remove(key);
        count.removed += 1;
      }
      await job((trx) => mark(trx, rows));
      count.rows += rows.length;
      if (rows.length < atOnce) return count;
    }
  }
  const idsOf = (rows: readonly { id: string }[]) => rows.map(({ id }) => id);

  const settled = await settleUploads(parts, orgId);

  const settings = await job((trx) =>
    trx
      .selectFrom('org_settings')
      .select(['raw_files_kept_days', 'recordings_kept_days'])
      .where('org_id', '=', orgId)
      .executeTakeFirst(),
  );

  // Rows of `files` that a person, or the expiry of an export, deleted.
  const deleted = await job((trx) =>
    trx
      .selectFrom('files')
      .select('r2_key')
      .where('org_id', '=', orgId)
      .where('state', '=', 'deleted')
      .where('deleted_at', '>', new Date(now.getTime() - deletedWithinMs))
      .execute(),
  );
  let removedFiles = 0;
  for (const { r2_key } of deleted) {
    signal?.throwIfAborted();
    if ((await managed(files).head(r2_key)) === null) continue;
    await files.remove(r2_key);
    removedFiles += 1;
  }

  // Recordings: their own time, or sooner where the organization shortened it.
  const shortened = settings?.recordings_kept_days ?? null;
  const endedBefore = shortened === null ? null : new Date(now.getTime() - shortened * 86_400_000);
  const recordings = await each(
    (trx) =>
      trx
        .selectFrom('recordings')
        .select(['id', 'file_key', 'place'])
        .where('org_id', '=', orgId)
        .where('state', 'in', ['stored', 'lost'])
        .where((eb) =>
          eb.or([
            eb('kept_until', '<=', now),
            ...(endedBefore === null ? [] : [eb('ended_at', '<=', endedBefore)]),
          ]),
        )
        .orderBy('id')
        .limit(atOnce)
        .execute(),
    // A runner's recording is on its machine: its name there is no key of the file store.
    ({ place, file_key }) => [place === 'cloud' ? file_key : null],
    (trx, rows) =>
      trx
        .updateTable('recordings')
        .set({ state: 'deleted', file_key: null, action_log: json([]), deleted_at: now })
        .where('org_id', '=', orgId)
        .where('id', 'in', idsOf(rows))
        .execute(),
  );

  // Raw files of collectors, and the screenshots and trees of samples.
  const due = rawFilesDueBefore(now, settings?.raw_files_kept_days ?? null);
  const runs = await each(
    (trx) =>
      trx
        .selectFrom('collector_runs')
        .select(['id', 'raw_file_key'])
        .where('org_id', '=', orgId)
        .where('created_at', '<=', due)
        .where('raw_file_key', 'is not', null)
        .where('raw_file_deleted_at', 'is', null)
        .orderBy('id')
        .limit(atOnce)
        .execute(),
    ({ raw_file_key }) => [raw_file_key],
    (trx, rows) =>
      trx
        .updateTable('collector_runs')
        .set({ raw_file_deleted_at: now })
        .where('org_id', '=', orgId)
        .where('id', 'in', idsOf(rows))
        .execute(),
  );
  const samples = await each(
    (trx) =>
      trx
        .selectFrom('samples')
        .select(['id', 'screenshot_key', 'tree_key'])
        .where('org_id', '=', orgId)
        .where('sampled_at', '<=', due)
        .where('files_deleted_at', 'is', null)
        .where((eb) => eb.or([eb('screenshot_key', 'is not', null), eb('tree_key', 'is not', null)]))
        .orderBy('id')
        .limit(atOnce)
        .execute(),
    ({ screenshot_key, tree_key }) => [screenshot_key, tree_key],
    (trx, rows) =>
      trx
        .updateTable('samples')
        .set({ files_deleted_at: now })
        .where('org_id', '=', orgId)
        .where('sampled_at', '<=', due)
        .where('id', 'in', idsOf(rows))
        .execute(),
  );

  // The list of a page that a person took out as a file. It has no row, and its address lasted for minutes.
  signal?.throwIfAborted();
  const read = await managed(files).removeArea(orgId, readFilesArea, new Date(now.getTime() - 86_400_000));

  return {
    files: removedFiles + read,
    recordings: recordings.rows,
    raw_files: runs.removed + samples.removed,
    uploads_settled: settled,
  };
}

/** Moves every upload of the organization that has arrived, or has not for too long. */
async function settleUploads(parts: RetentionParts, orgId: string): Promise<number> {
  const { database, files, machines, clock, ids } = parts;
  return database.transaction({ kind: 'job', app: 'app', orgId }, async (trx) => {
    const waiting = await trx
      .selectFrom('files')
      .select('id')
      .where('org_id', '=', orgId)
      .where('kind', '=', 'upload')
      .where('state', '=', 'preparing')
      .orderBy(sql`created_at`)
      .limit(atOnce)
      .execute();
    const call: PortCall<Trx> = {
      trx,
      caller: {
        kind: 'job',
        server: 'main',
        channel: null,
        orgId,
        jobKind: 'retention.purge',
      },
      operation: 'retention.purge',
      orgId,
      clock,
      ids,
      // The machine of a file names no event, and its change queues nothing.
      emit: () => Promise.reject(new Error('A file has no event')),
      enqueue: () => Promise.reject(new Error('A file queues no job')),
    };
    let settled = 0;
    for (const { id } of waiting) {
      if ((await settleUpload(call, machines, files, id)) !== 'waiting') settled += 1;
    }
    return settled;
  });
}

/** For `data.delete` of a whole organization. Answers how many files there were. */
export const removeOrganizationFiles = (files: FileStore, orgId: string): Promise<number> =>
  managed(files).removeOrganization(orgId);
