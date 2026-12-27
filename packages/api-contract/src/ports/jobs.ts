import type { JobKind } from '../manifest/jobs.ts';

export interface QueuedJob {
  readonly kind: JobKind;
  /** With `org_id`, which the pipeline added. A job without one runs as the platform's own. */
  readonly payload: Readonly<Record<string, unknown>>;
  readonly run_at: Date | null;
  readonly key: string | null;
  readonly queue: string | null;
  readonly keep_later?: boolean;
}

/**
 * The worker's queue (graphile-worker, 25 section 2). `add` writes the job in the transaction it is given,
 * so a call that is undone leaves no job.
 */
export interface JobPort<Trx = unknown> {
  add(trx: Trx, job: QueuedJob): Promise<void>;
}
