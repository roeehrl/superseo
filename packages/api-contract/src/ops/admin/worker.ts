/** `worker` of the admin registry: The worker processes. Chapter 18b section 5.1, chapter 25 sections 2 and 9. */
import { z } from 'zod';
import { jobKindSchema } from '../../manifest/jobs.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { jobIdSchema, jobQueueSchema } from './job.ts';

const count = z.int().nonnegative();

/**
 * What a worker says of itself: one entry, by its id, of the row `worker.records` of `platform_settings`.
 * `keepWorkerRecord` of the API's `domain/fleet/workers.ts` writes it, for the worker to call every 30 seconds.
 */
export const workerRecordSchema = z.object({
  id: z.string().min(1),
  release: z.string(),
  started_at: timestampSchema,
  heartbeat_at: timestampSchema,
  /** How many jobs it runs at once. */
  concurrency: z.int().positive(),
  kinds: z.array(z.string()),
  running: z.array(
    z.object({
      job_id: z.string(),
      kind: z.string(),
      org_id: idSchema.nullable(),
      since: timestampSchema,
    }),
  ),
  jobs_done: count,
  /** Tries that failed, and jobs that failed for good, since it started. */
  tries_failed: count,
  jobs_failed: count,
  /** By kind, the jobs that were done and those that failed for good, since it started. For `job.stats`. */
  ended: z.record(z.string(), z.tuple([count, count])),
});
export type WorkerRecord = z.output<typeof workerRecordSchema>;

/** A worker says something every 30 seconds. The owner is paged after 10 minutes of silence. */
export const workerSilence = { late_after_minutes: 2, silent_after_minutes: 10 } as const;

export default adminContracts('worker', {
  'worker.list': operation({
    input: z.strictObject({}),
    output: z.strictObject({
      /** The newest first. One that fell silent stays for a day. */
      workers: z.array(
        z.strictObject({
          id: z.string(),
          release: z.string(),
          health: z.enum(['well', 'late', 'silent']),
          started_at: timestampSchema,
          heartbeat_at: timestampSchema,
          concurrency: count,
          queues: z.array(jobQueueSchema),
          kinds: z.array(jobKindSchema),
          running: z.array(
            z.strictObject({
              job_id: jobIdSchema,
              kind: z.string(),
              /** Null: a job of the platform, or of an organization outside the caller's scope. */
              org_id: idSchema.nullable(),
              org_name: z.string().nullable(),
              since: timestampSchema,
            }),
          ),
          jobs_done: count,
          tries_failed: count,
          jobs_failed: count,
        }),
      ),
      silence: z.strictObject({ late_after_minutes: count, silent_after_minutes: count }),
      /** When a worker last acted on every stored time that was due, which is once a minute. */
      last_sweep_at: timestampSchema.nullable(),
    }),
  }),
});
