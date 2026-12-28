/**
 * The worker's queue: graphile-worker in the same PostgreSQL, so that a job stands or falls with the
 * transaction that queued it (25 section 2).
 *
 * Its tables have row-level security and no policy, so only their owner can write to them. The roles of the
 * servers queue through `app.queue_job`, a function of that owner.
 */
import type { JobPort } from '@superseo/api-contract/ports';
import { type JsonObject, json, type Trx } from '@superseo/db';
import { sql } from 'kysely';

export function createJobs(): JobPort<Trx> {
  return {
    async add(trx, job) {
      const fn = job.keep_later === true ? sql.raw('app.queue_sweep_job') : sql.raw('app.queue_job');
      await sql`select ${fn}(
        kind => ${job.kind}::text,
        payload => ${json(job.payload as JsonObject)}::jsonb,
        queue => ${job.queue}::text,
        run_at => ${job.run_at}::timestamptz,
        key => ${job.key}::text
      )`.execute(trx);
    },
  };
}
