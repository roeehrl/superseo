/**
 * One job from the queue to its end. Chapter 21 section 1, chapter 24 section 2, chapter 25 sections 2, 6
 * and 12. The payload is parsed, the switches are read, the handler runs, and what comes of it is written on
 * the job: it is done, it waits, it is tried again, or it failed for good.
 */
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { Task } from 'graphile-worker';
import { createJobContext, type JobContext, type Services, withFields } from './context.ts';
import { type AnyJob, GiveUpError, type Later } from './define.ts';
import { HeldError, heldBy, holdsOf } from './gate.ts';
import { nextTry, retryOf } from './retry.ts';

/** How long work that a switch holds waits before it is looked at again. */
const heldForMs = 60_000;

export interface JobEnd {
  readonly kind: JobKind;
  readonly job_id: string;
  readonly org_id: string | null;
  readonly outcome: 'done' | 'waits' | 'tried_again' | 'failed' | 'cut_short' | 'no_organization';
  /** When it is looked at again. */
  readonly next: Date | null;
}

export interface RunnerOptions {
  readonly services: Services;
  /** Told of each job as it starts and as it ends, for the worker's record. */
  readonly started?: (run: { kind: JobKind; job_id: string; org_id: string | null }) => void;
  readonly ended?: (end: JobEnd) => void;
}

/** What may be kept of an error: its name and message, and of a database error only which rule it broke. */
export function errorText(error: unknown): string {
  if (!(error instanceof Error)) return 'It failed with no error';
  const { code, constraint, table } = error as { code?: string; constraint?: string; table?: string };
  if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
    return ['PostgreSQL', code, table, constraint].filter(Boolean).join(' ');
  }
  return `${error.name}: ${error.message}`.split('\n', 1)[0]?.slice(0, 300) ?? error.name;
}

class CutShortError extends Error {
  override name = 'CutShortError';
}

/** Rejects when the worker has to stop, so that a handler that does not look at its signal holds nothing up. */
function untilStopped<Result>(work: Promise<Result>, signal: AbortSignal): Promise<Result> {
  return new Promise((resolve, reject) => {
    const stop = () => reject(new CutShortError('The worker stopped before it was done'));
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

export function createTask(definition: AnyJob, options: RunnerOptions): Task {
  const { services } = options;
  const { app, clock, hard, jobs, queue } = services;
  const { kind } = definition;
  const rule = definition.retry ?? retryOf(kind);
  const holds = definition.holds ?? holdsOf(kind);

  return async (raw, helpers) => {
    // The queue's own clock job carries its time beside the payload.
    const { _cron, ...payload } = (raw ?? {}) as Record<string, unknown>;
    const { id: jobId, attempts: attempt, key, job_queue_id: queueId } = helpers.job;
    const orgId = typeof payload.org_id === 'string' ? payload.org_id : null;
    const ctx = createJobContext(services, { kind, jobId, attempt, signal: helpers.abortSignal });
    const log = withFields(services.log, { job: jobId, kind, org_id: orgId, try: attempt });
    const began = clock.now().getTime();
    const end = (outcome: JobEnd['outcome'], next: Date | null = null) => {
      log.info({ outcome, next, ms: clock.now().getTime() - began }, 'Job');
      options.ended?.({ kind, job_id: jobId, org_id: orgId, outcome, next });
    };
    options.started?.({ kind, job_id: jobId, org_id: orgId });

    /** Queues the same job again. This try does not count, since the job that ran is gone with it. */
    async function wait({ later, because }: Later): Promise<void> {
      if (key === null || !(await queue.isKeyTaken(key, jobId))) {
        const name = await helpers.getQueueName(queueId);
        await app.transaction({ kind: 'job', app: 'app' }, (trx) =>
          jobs.add(trx, { kind, payload, run_at: later, key, queue: name }),
        );
      }
      log.info({ because }, 'The job waits');
      end('waits', later);
    }

    let parsed: { readonly value: never } | null = null;
    try {
      const shape = definition.payload.safeParse(payload);
      if (!shape.success) {
        const fields = shape.error.issues.map((issue) => issue.path.join('.') || 'payload').join(', ');
        throw new GiveUpError(`The payload is wrong: ${fields}`);
      }
      parsed = { value: shape.data };
      const reason = await app.transaction(
        { kind: 'job', app: 'app', orgId: orgId ?? undefined },
        async (trx) => {
          if (orgId !== null && !(await exists(trx, orgId))) return 'no_organization' as const;
          const held = await heldBy(trx, orgId, hard, holds);
          return held === null ? null : { held };
        },
        { readOnly: true },
      );
      if (reason === 'no_organization') return end('no_organization');
      if (reason !== null) {
        return await wait({ later: new Date(clock.now().getTime() + heldForMs), because: reason.held });
      }
      const said = await untilStopped(definition.run(ctx, parsed.value), helpers.abortSignal);
      if (said !== undefined) return await wait(said);
      return end('done');
    } catch (error) {
      if (error instanceof HeldError) {
        return await wait({ later: new Date(clock.now().getTime() + heldForMs), because: error.message });
      }
      if (error instanceof CutShortError) {
        await queue.settle(jobId, { next: clock.now(), counts: false });
        end('cut_short', clock.now());
        throw new Error(errorText(error));
      }
      const next = error instanceof GiveUpError ? null : nextTry(rule, attempt, clock.now());
      await queue.settle(jobId, { next, counts: true });
      if (next === null) {
        log.error({ error: errorText(error) }, 'A job failed for good');
        await forGood(ctx, parsed?.value, error);
      } else {
        log.warn({ error: errorText(error), next }, 'A job failed, and is tried again');
      }
      end(next === null ? 'failed' : 'tried_again', next);
      // What graphile-worker keeps in `last_error`. Its stack and its cause stay out of the database.
      throw new Error(errorText(error));
    }
  };

  async function forGood(ctx: JobContext, payload: never | undefined, error: unknown): Promise<void> {
    try {
      // A mark of `job.ack` was for an earlier failure of the same job.
      await ctx.asPlatform(({ trx }) =>
        trx.deleteFrom('job_acks').where('job_id', '=', Number(ctx.jobId)).execute(),
      );
      if (payload !== undefined) await definition.gaveUp?.(ctx, payload, error);
    } catch (more) {
      ctx.log.error({ error: errorText(more) }, 'What follows from a failed job could not be written');
    }
  }
}

const exists = async (trx: Parameters<typeof heldBy>[0], orgId: string): Promise<boolean> =>
  (await trx.selectFrom('organizations').select('id').where('id', '=', orgId).executeTakeFirst()) !==
  undefined;

/** Queues a job by hand, for a program or a test. A handler queues with `call.enqueue`. */
export const queueNow = (
  { app, jobs }: Pick<Services, 'app' | 'jobs'>,
  kind: JobKind,
  payload: Readonly<Record<string, unknown>> = {},
  options: { run_at?: Date; key?: string; queue?: string } = {},
): Promise<void> =>
  app.transaction({ kind: 'job', app: 'app' }, (trx) =>
    jobs.add(trx, { kind, payload, run_at: null, key: null, queue: null, ...options }),
  );
