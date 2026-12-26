/**
 * The harness of a job's test: a worker over the scratch database of a test app, on the test's clock.
 *
 *   const app = await createTestApp();
 *   const worker = await createTestWorker(app);
 *   await worker.add('data.export', { org_id: codonic.id, file_id });
 *   expect(await worker.work()).toMatchObject([{ kind: 'data.export', outcome: 'done' }]);
 *   app.clock.advance(hour);
 *   await worker.tick();
 *
 * Nothing sleeps. PostgreSQL has its own clock, by which graphile-worker takes jobs, so `work` puts the jobs
 * that are due on the test's clock in the past and the others far ahead.
 */

import { createECDH } from 'node:crypto';
import { type Log, silentLog } from '@superseo/api';
import type { TestApp } from '@superseo/api/testing';
import { isJobKind, type JobKind } from '@superseo/api-contract/manifest/jobs';
import type { Ports } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { createFakeFiles, type FakeFiles } from '@superseo/testing/fakes/files';
import { createFakeHeartbeatChecker } from '@superseo/testing/fakes/heartbeat-checker';
import { createFakeWebhookAddress } from '@superseo/testing/fakes/webhook-address';
import { runOnce } from 'graphile-worker';
import type pg from 'pg';
import { createJobs } from './api.ts';
import { assembleWorker, type Worker } from './compose.ts';
import { readWorkerConfig } from './config.ts';
import type { WorkerParts } from './context.ts';
import type { AnyJob, ConsumerFactory } from './define.ts';
import { queueLogger } from './queue/logger.ts';
import { createQueue, createQueuePool, type Queue } from './queue/queue.ts';
import { loadJobs } from './registry.ts';
import { type JobEnd, queueNow } from './runner.ts';
import { minuteJob } from './schedule/table.ts';

export interface TestWorkerOptions {
  /** Jobs of the test's own, beside or in place of those with a file. */
  readonly jobs?: readonly AnyJob[];
  /** Consumers of events, in place of those with a file. */
  readonly consumers?: readonly ConsumerFactory[];
  /** Ports of the test's own, in place of those of the app. */
  readonly ports?: Partial<Ports<Trx>>;
  readonly parts?: Partial<WorkerParts>;
  readonly environment?: Readonly<Record<string, string>>;
  /** The contents of the secret files that the test needs, by the name of the variable. */
  readonly secrets?: Readonly<Record<string, string>>;
  readonly drainMs?: number;
  readonly log?: Log;
}

/** A job as it stands in the queue. */
export interface QueuedRow {
  readonly id: string;
  readonly kind: string;
  readonly payload: Record<string, unknown>;
  readonly run_at: Date;
  readonly key: string | null;
  readonly queue: string | null;
  readonly attempts: number;
  readonly max_attempts: number;
  readonly last_error: string | null;
  readonly priority: number;
}

export interface TestWorker {
  readonly worker: Worker;
  readonly pool: pg.Pool;
  readonly heartbeat: ReturnType<typeof createFakeHeartbeatChecker>;
  /** The outside address of webhooks and of trace stores. */
  readonly address: ReturnType<typeof createFakeWebhookAddress>;
  readonly backups: FakeFiles;
  add(
    kind: JobKind,
    payload?: Readonly<Record<string, unknown>>,
    options?: { run_at?: Date; key?: string; queue?: string },
  ): Promise<void>;
  queued(kind?: JobKind): Promise<QueuedRow[]>;
  /** Runs what is due, and what that queues for now, and answers how each job ended. */
  work(): Promise<JobEnd[]>;
  /** What the queue's own clock does each minute, and then `work`. */
  tick(): Promise<JobEnd[]>;
  /** Puts the queue's rows of the graphile clock on the test's clock, for a worker that runs by itself. */
  makeDue(): Promise<void>;
  close(): Promise<void>;
}

const workerVariables = {
  R2_BUCKET_BACKUPS: 'backups',
  HEARTBEAT_URL_FILE: '/run/secrets/heartbeat_url',
  PUSH_TOKEN_FILE: '/run/secrets/push_token',
  WEBPUSH_PRIVATE_KEY_FILE: '/run/secrets/webpush_private_key',
} as const;

/** A pair of keys of web push, since one that is no pair is refused where it is read. */
function webPushKeys() {
  const pair = createECDH('prime256v1');
  return {
    WEBPUSH_PUBLIC_KEY: pair.generateKeys('base64url'),
    WEBPUSH_PRIVATE_KEY_FILE: pair.getPrivateKey('base64url'),
  };
}

export const workerEnvironment = (app: Readonly<Record<string, string>>): Record<string, string> => ({
  ...app,
  ...workerVariables,
});

export async function createTestWorker(app: TestApp, options: TestWorkerOptions = {}): Promise<TestWorker> {
  const { clock, database } = app;
  const { api } = app.main;
  const log = options.log ?? silentLog;
  const pool = createQueuePool(database.url, 8, log);
  const ends: JobEnd[] = [];
  const nextOf = new Map<string, Date>();
  const real = createQueue({ pool, log });
  const queue: Queue = {
    ...real,
    async settle(jobId, settled) {
      if (settled.next !== null) nextOf.set(jobId, settled.next);
      await real.settle(jobId, settled);
    },
  };
  const heartbeat = createFakeHeartbeatChecker(clock);
  const address = createFakeWebhookAddress();
  const backups = createFakeFiles({ clock, bucket: 'backups' });
  // The main server's parts over this queue, with the platform's handle, as the worker's own root makes them.
  const main = await app.another({
    platform: database.admin,
    ports: { ...app.fakes.ports, jobs: createJobs(), ...options.ports },
  });
  const { WEBPUSH_PUBLIC_KEY, ...keys } = webPushKeys();
  const secrets: Readonly<Record<string, string>> = { ...keys, ...options.secrets };
  const values = Object.fromEntries(
    Object.entries({ ...api.config.values, ...workerVariables, WEBPUSH_PUBLIC_KEY, ...options.environment })
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [name, String(value)]),
  );
  const config = {
    ...readWorkerConfig(values, (path) => {
      const name = Object.keys(values).find((variable) => values[variable] === path) ?? '';
      return secrets[name] ?? `the text of ${path}`;
    }),
    ...options.parts?.config,
  };
  const own = new Map((options.jobs ?? []).map((job) => [job.kind, job]));
  const worker = await assembleWorker(
    {
      config,
      app: database.api,
      admin: database.admin,
      system: database.system,
      redis: api.redis,
      clock,
      ids: api.ids,
      log,
      fetch: () => Promise.reject(new Error('A test reaches no network')),
      outside: () => Promise.reject(new Error('A test reaches no network')),
      ports: main.ports,
      pipeline: main.pipeline,
      queue,
      backups: backups.files,
      sender: address,
      heartbeat,
      ...options.parts,
    },
    {
      pool,
      definitions: new Map([...(await loadJobs()), ...own]),
      ended: (end) => ends.push(end),
      ...(options.consumers === undefined ? {} : { consumers: options.consumers }),
      ...(options.drainMs === undefined ? {} : { drainMs: options.drainMs }),
    },
  );
  await queue.prepare();

  const makeDue = async () => {
    await pool.query(
      `update graphile_worker._private_jobs set run_at = case when run_at <= $1
         then '2001-01-01'::timestamptz + (run_at - '2001-01-01'::timestamptz) / 1000
         else run_at + interval '100 years' end
       where locked_at is null and run_at < '2100-01-01'`,
      [clock.now()],
    );
  };
  /** The queue writes a failure without waiting for it, so a job can be locked a moment longer than its run. */
  const settled = async () => {
    for (let look = 0; look < 1000; look += 1) {
      const { rowCount } = await pool.query(
        'select from graphile_worker._private_jobs where locked_at is not null limit 1',
      );
      if (rowCount === 0) return;
    }
    throw new Error('A job is still locked after its run');
  };
  const putBack = async () => {
    await pool.query(
      `update graphile_worker._private_jobs set run_at = run_at - interval '100 years' where run_at > '2100-01-01'`,
    );
    for (const [id, next] of nextOf) {
      await pool.query('update graphile_worker._private_jobs set run_at = $2 where id = $1', [id, next]);
    }
    nextOf.clear();
  };
  const add: TestWorker['add'] = (kind, payload, more) => queueNow(worker.services, kind, payload, more);

  async function work(): Promise<JobEnd[]> {
    const from = ends.length;
    for (let round = 0; ; round += 1) {
      if (round === 50) throw new Error('The jobs queue each other without an end');
      const before = ends.length;
      await makeDue();
      await runOnce({
        pgPool: pool,
        taskList: worker.tasks,
        logger: queueLogger(log),
        noHandleSignals: true,
        concurrency: 4,
      });
      await settled();
      await putBack();
      if (ends.length === before) return ends.slice(from);
    }
  }

  return {
    worker,
    pool,
    heartbeat,
    address,
    backups,
    add,
    async queued(kind) {
      const { rows } = await pool.query<QueuedRow>(
        `select j.id::text, t.identifier as kind, j.payload, j.run_at, j.key, q.queue_name as queue,
           j.attempts::integer, j.max_attempts::integer, j.last_error, j.priority::integer
         from graphile_worker._private_jobs j join graphile_worker._private_tasks t on t.id = j.task_id
         left join graphile_worker._private_job_queues q on q.id = j.job_queue_id
         where $1::text is null or t.identifier = $1 order by j.run_at, j.id`,
        [kind ?? null],
      );
      for (const row of rows) if (!isJobKind(row.kind)) throw new Error(`${row.kind} is no job kind`);
      return rows;
    },
    work,
    async tick() {
      await add(minuteJob, {}, { key: minuteJob, queue: minuteJob });
      return work();
    },
    makeDue,
    async close() {
      await pool.end();
    },
  };
}
