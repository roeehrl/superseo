/**
 * What each worker says of itself, in Redis, for `worker.list` (20, group `worker`): when it was last heard,
 * the kinds it serves, what it runs now and its failures. A worker that says nothing for 10 minutes is gone
 * from the list.
 */

import type { Log } from '@superseo/api';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { Clock } from '@superseo/api-contract/primitives';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import type { JobEnd } from '../runner.ts';

const prefix = 'worker:record:';
const goneAfterMs = 10 * 60_000;
export const heardEveryMs = 30_000;

export const workerRecordSchema = z.object({
  id: z.string(),
  release: z.string(),
  started_at: z.iso.datetime(),
  heartbeat_at: z.iso.datetime(),
  /** How many jobs it runs at once. */
  concurrency: z.int(),
  kinds: z.array(z.string()),
  running: z.array(
    z.object({
      job_id: z.string(),
      kind: z.string(),
      org_id: z.string().nullable(),
      since: z.iso.datetime(),
    }),
  ),
  jobs_done: z.int(),
  /** Tries that failed, and jobs that failed for good, since it started. */
  tries_failed: z.int(),
  jobs_failed: z.int(),
});
export type WorkerRecord = z.output<typeof workerRecordSchema>;

/** The workers that were heard in the last 10 minutes. */
export async function readWorkers(redis: Redis): Promise<WorkerRecord[]> {
  const found: WorkerRecord[] = [];
  // SCAN knows nothing of a prefix that the connection puts before its keys.
  const before = redis.options.keyPrefix ?? '';
  let cursor = '0';
  do {
    const [next, keys] = await redis.scan(cursor, 'MATCH', `${before}${prefix}*`, 'COUNT', 200);
    cursor = next;
    const own = keys.map((key) => key.slice(before.length));
    for (const text of own.length === 0 ? [] : await redis.mget(own)) {
      if (text === null) continue;
      const record = workerRecordSchema.safeParse(JSON.parse(text));
      if (record.success) found.push(record.data);
    }
  } while (cursor !== '0');
  return found.sort((a, b) => a.id.localeCompare(b.id));
}

export interface WorkerWord {
  started(run: { kind: JobKind; job_id: string; org_id: string | null }): void;
  ended(end: JobEnd): void;
  record(): WorkerRecord;
  /** Writes the record now. */
  tell(): Promise<void>;
  /** Writes it every 30 seconds until the signal, and then takes it away. */
  run(signal: AbortSignal): Promise<void>;
}

export function createWorkerWord(parts: {
  readonly redis: Redis;
  readonly clock: Clock;
  readonly log: Log;
  readonly id: string;
  readonly release: string;
  readonly concurrency: number;
  readonly kinds: readonly JobKind[];
}): WorkerWord {
  const { redis, clock, log, id, release, concurrency, kinds } = parts;
  const startedAt = clock.now().toISOString();
  const running = new Map<string, WorkerRecord['running'][number]>();
  let done = 0;
  let triesFailed = 0;
  let failed = 0;

  const record = (): WorkerRecord => ({
    id,
    release,
    started_at: startedAt,
    heartbeat_at: clock.now().toISOString(),
    concurrency,
    kinds: [...kinds],
    running: [...running.values()],
    jobs_done: done,
    tries_failed: triesFailed,
    jobs_failed: failed,
  });
  const tell = async () => {
    await redis.set(`${prefix}${id}`, JSON.stringify(record()), 'PX', goneAfterMs);
  };
  return {
    started({ kind, job_id, org_id }) {
      running.set(job_id, { job_id, kind, org_id, since: clock.now().toISOString() });
    },
    ended({ job_id, outcome }) {
      running.delete(job_id);
      if (outcome === 'done') done += 1;
      if (outcome === 'tried_again' || outcome === 'failed') triesFailed += 1;
      if (outcome === 'failed') failed += 1;
    },
    record,
    tell,
    async run(signal) {
      while (!signal.aborted) {
        await tell().catch((error: unknown) => log.warn({ error }, 'The worker’s record was not written'));
        await clock.wait(heardEveryMs, signal).catch(() => undefined);
      }
      await redis.del(`${prefix}${id}`).catch(() => undefined);
    },
  };
}
