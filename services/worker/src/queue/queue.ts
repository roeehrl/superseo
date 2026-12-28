/**
 * The worker's own side of the queue: graphile-worker in the same PostgreSQL (25 section 2). Everybody else
 * uses the functions of @superseo/db/queue.
 *
 * Its connections are those of the user in DATABASE_URL_FILE, with no role set: that user owns the queue's
 * schema. It has to be a member of superseo_api, superseo_admin and superseo_system, and may create in the
 * database and in the schema `app`.
 */

import type { Log } from '@superseo/api';
import { prepareQueue } from '@superseo/db/queue';
import pg from 'pg';
import { queueLogger } from './logger.ts';

/** What a failed try leaves on its job. */
export interface Settled {
  /** The next try. Null: it failed for good. */
  readonly next: Date | null;
  /** Whether the try counts. One that a stop of the worker cut short does not (25 section 6). */
  readonly counts: boolean;
}

export type JobClass = 'agents' | 'mail' | 'notices' | 'collectors' | 'other';

export interface Waiting {
  readonly class: JobClass;
  /** Jobs that are due and that nobody has taken. */
  readonly waiting: number;
  readonly running: number;
  /** When the oldest of the waiting ones was due. */
  readonly oldest: Date | null;
}

export interface Queue {
  /** Brings the queue's schema and its functions up to date. Workers that start together may all do it. */
  prepare(): Promise<void>;
  /** Called by the runner just before a failed try is handed to graphile-worker. */
  settle(jobId: string, settled: Settled): Promise<void>;
  /** Whether another job has this key by now: work that was asked for again while the job ran. */
  isKeyTaken(key: string, jobId: string): Promise<boolean>;
  /** By the classes that 25 section 9 watches, of the kinds given. */
  waiting(at: Date, kinds: readonly string[]): Promise<Waiting[]>;
  /** The numbers of the jobs that failed for good, with the time of their last try. */
  failed(): Promise<{ id: number; at: Date }[]>;
}

/** Its connections. One that breaks while it is idle or in use is logged, and the pool makes another. */
export function createQueuePool(connectionString: string, max: number, log: Log): pg.Pool {
  const pool = new pg.Pool({ connectionString, max });
  const broke = (error: Error) => log.error({ error }, 'The queue’s connection');
  pool.on('error', broke);
  pool.on('connect', (client) => client.on('error', broke));
  return pool;
}

export function createQueue(parts: { readonly pool: pg.Pool; readonly log: Log }): Queue {
  const { pool, log } = parts;
  return {
    prepare: () => prepareQueue(pool, queueLogger(log)),

    /**
     * graphile-worker has one rule for every task: 25 tries, and e^tries seconds between them, which it adds
     * to `run_at` when it is told of the failure. So the tries and the time are put right on the row first.
     * Its public functions leave a job alone that is running, hence the table itself.
     */
    async settle(jobId, { next, counts }) {
      await pool.query(
        `update graphile_worker._private_jobs set
           attempts = case when $2 then attempts else greatest(attempts - 1, 0) end,
           max_attempts = case when $3::timestamptz is null then greatest(attempts, 1)
             else greatest(max_attempts, attempts + 1) end,
           run_at = case when $3::timestamptz is null then run_at else $3::timestamptz - exp(least(
             case when $2 then attempts else greatest(attempts - 1, 0) end, 10)) * interval '1 second' end
         where id = $1`,
        [jobId, counts, next],
      );
    },

    async isKeyTaken(key, jobId) {
      const { rowCount } = await pool.query(
        'select from graphile_worker._private_jobs where key = $1 and id <> $2',
        [key, jobId],
      );
      return rowCount === 1;
    },

    async waiting(at, kinds) {
      const { rows } = await pool.query<{
        class: JobClass;
        waiting: number;
        running: number;
        oldest: Date | null;
      }>(
        `select c.class,
           count(j.id) filter (where j.is_available and j.run_at <= $1)::integer as waiting,
           count(j.id) filter (where j.locked_at is not null)::integer as running,
           min(j.run_at) filter (where j.is_available and j.run_at <= $1) as oldest
         from (values ('agents'), ('mail'), ('notices'), ('collectors'), ('other')) c (class)
         left join (
           select j.*, case
             when t.identifier like 'run.%' then 'agents'
             when t.identifier like 'mail.%' or t.identifier like 'send.%' then 'mail'
             when t.identifier in ('notify.send', 'notify.nudge') then 'notices'
             when t.identifier like 'collect.%' or t.identifier like 'sample.%' or t.identifier like 'listen.%'
               then 'collectors'
             else 'other' end as class
           from graphile_worker._private_jobs j
           join graphile_worker._private_tasks t on t.id = j.task_id
           where t.identifier = any ($2)
         ) j on j.class = c.class
         group by c.class`,
        [at, kinds],
      );
      return rows;
    },

    async failed() {
      const { rows } = await pool.query<{ id: string | number; at: Date }>(
        `select id, updated_at as at from graphile_worker._private_jobs
         where attempts >= max_attempts and locked_at is null`,
      );
      return rows.map(({ id, at }) => ({ id: Number(id), at }));
    },
  };
}
