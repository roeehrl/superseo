/**
 * The composition root of the worker. It takes the parts of the main server, puts the queue, the event
 * dispatcher and the schedule beside them, and finds the jobs by where their files stand.
 */
import { randomUUID } from 'node:crypto';
import { createCandidateInstructions, createEngine } from '@superseo/agents';
import { assemble, createLog, createSecurityNotes, groupLoaders } from '@superseo/api';
import { type JobKind, jobs as manifestJobs } from '@superseo/api-contract/manifest/jobs';
import type { FileStore, Ports } from '@superseo/api-contract/ports';
import { type Clock, randomIds, systemClock } from '@superseo/api-contract/primitives';
import { createOutsideFetch, loadConnectors, missingAdapters } from '@superseo/connectors';
import { createDatabase, type Database, type Trx } from '@superseo/db';
import { createShadowRunner } from '@superseo/llm';
import { parseCronItems, type Runner, run, type TaskList } from 'graphile-worker';
import { Redis } from 'ioredis';
import type pg from 'pg';
import { createEngineDeps } from './agents/deps.ts';
import {
  createDefaults,
  createDeliveries,
  createDispatcher,
  createJobs,
  createRates,
  createSweep,
  createWebhookSender,
  loadPorts,
  refuseUnbuilt,
  type WholePorts,
  webhookConsumer,
} from './api.ts';
import type { WorkerConfig } from './config.ts';
import { organizationIds, type Services, type WorkerParts } from './context.ts';
import type { AnyJob, ConsumerFactory } from './define.ts';
import { createFileStoreCounter, instrumentWorkerFileStore } from './health/external.ts';
import { createHeartbeatChecker } from './health/heartbeat.ts';
import { createMonitor, type Monitor } from './health/monitor.ts';
import { createWorkerWord, type WorkerWord } from './health/record.ts';
import { createTrials } from './models_and_tests_jobs/trial-setup.ts';
import { listenMailReports } from './notifier/index.ts';
import { queueLogger } from './queue/logger.ts';
import { createQueue, createQueuePool } from './queue/queue.ts';
import { loadConsumers, loadJobs, missingKinds } from './registry.ts';
import { createRouteCaller } from './routes.ts';
import { createTask, type JobEnd } from './runner.ts';
import { createScheduler } from './schedule/scheduler.ts';
import { minuteJob } from './schedule/table.ts';
import { closeWorkerTracer } from './telemetry/index.ts';

/** Jobs that run get this long to finish when the worker is told to stop (25 section 6). */
const drainMs = 60_000;

export interface Worker {
  readonly services: Services;
  readonly definitions: ReadonlyMap<JobKind, AnyJob>;
  readonly tasks: TaskList;
  readonly monitor: Monitor;
  readonly word: WorkerWord;
  /** Takes jobs until `stop`. It brings the queue's schema up to date first. */
  start(): Promise<Working>;
}

export interface Working {
  /** False once it was told to stop. */
  working(): boolean;
  /** Takes no more jobs, lets those that run finish within 60 seconds, and gives the rest back. */
  stop(): Promise<void>;
  /** Settles when it no longer takes jobs, and rejects when the queue broke. */
  readonly ended: Promise<void>;
}

export interface AssembleOptions {
  /** Connections for the queue, as the user that owns its schema. */
  readonly pool: pg.Pool;
  /** Without it, every kind that has a file. */
  readonly definitions?: ReadonlyMap<JobKind, AnyJob>;
  /** Without them, every one that has a file, beside the webhooks. */
  readonly consumers?: readonly ConsumerFactory[];
  readonly drainMs?: number;
  /** Told how each job ended. */
  readonly ended?: (end: JobEnd) => void;
}

/** Everything but the connections and the outside. A test gives its own parts. */
export async function assembleWorker(parts: WorkerParts, options: AssembleOptions): Promise<Worker> {
  const { app, admin, system, redis, clock, ids, log, ports, pipeline, queue, config } = parts;
  const { pool } = options;
  const { machines, jobs } = ports;
  const definitions = options.definitions ?? (await loadJobs());
  const { hard } = config.api;

  const agents = await createEngineDeps(parts);

  const services: Services = {
    ...parts,
    hard,
    jobs,
    routes: createRouteCaller(pipeline),
    agents,
    engine: createEngine(agents),
    shadows: createShadowRunner({
      layer: ports.model,
      database: app,
      clock,
      ids,
      instructions: createCandidateInstructions({ database: app }),
    }),
    deliveries: createDeliveries({
      database: app,
      redis,
      clock,
      ids,
      jobs,
      machines,
      secrets: ports.secrets,
      sender: parts.sender,
    }),
    defaults: createDefaults({ database: app, clock, ids, jobs, machines, pipeline, hard }),
    sweep: createSweep({ app, system, admin, clock, ids, jobs, machines }),
    scheduler: createScheduler({
      app,
      admin,
      organizationIds: () => organizationIds(system),
      jobs,
      clock,
      log,
      definitions,
    }),
    get dispatcher() {
      return dispatcher;
    },
  };
  const consumers = (options.consumers ?? (await loadConsumers())).map((create) => create(services));
  const dispatcher = createDispatcher({
    system,
    database: app,
    redis,
    clock,
    log,
    consumers: [webhookConsumer(jobs), ...consumers],
  });

  const word = createWorkerWord({
    redis,
    admin,
    clock,
    log,
    id: randomUUID(),
    release: config.api.values.RELEASE,
    concurrency: config.jobs,
    kinds: [...definitions.keys()],
  });
  const ended = (end: JobEnd) => {
    word.ended(end);
    options.ended?.(end);
  };
  const tasks: TaskList = Object.fromEntries(
    [...definitions].map(([kind, definition]) => [
      kind,
      createTask(definition, { services, started: word.started, ended }),
    ]),
  );

  return {
    services,
    definitions,
    tasks,
    monitor: createMonitor({
      pool,
      app,
      admin,
      system,
      redis,
      clock,
      queue,
      dispatcher,
      // Every kind of the manifest: a job that this worker cannot run waits too, and has to be seen.
      kinds: manifestJobs.map(({ key }) => key),
      hard,
      fileStore: parts.fileStore,
    }),
    word,
    async start() {
      await queue.prepare();
      const stopMailReports = await listenMailReports(redis).catch((error: unknown) => {
        log.warn({ error }, 'The listener for mail reports could not start');
        return () => {};
      });
      const runner: Runner = await run({
        pgPool: pool,
        concurrency: config.jobs,
        noHandleSignals: true,
        gracefulShutdownAbortTimeout: options.drainMs ?? drainMs,
        logger: queueLogger(log),
        taskList: tasks,
        // The one clock of the queue. Every other schedule is queued by this job (src/schedule).
        parsedCronItems: parseCronItems([
          {
            task: minuteJob,
            match: '* * * * *',
            identifier: minuteJob,
            options: { jobKey: minuteJob, jobKeyMode: 'replace', queueName: minuteJob, backfillPeriod: 0 },
          },
        ]),
      });
      const stopping = new AbortController();
      const loops = Promise.all([dispatcher.run(stopping.signal), word.run(stopping.signal)]);
      let stopped: Promise<void> | null = null;
      return {
        working: () => stopped === null,
        stop: () => {
          stopped ??= (async () => {
            await runner.stop();
            stopping.abort();
            stopMailReports();
            await loops;
          })();
          return stopped;
        },
        ended: runner.promise,
      };
    },
  };
}

export interface Program {
  readonly worker: Worker;
  close(): Promise<void>;
}

/** The parts of the real worker. It throws when one is missing, so that a worker that starts is whole. */
export async function compose(config: WorkerConfig): Promise<Program> {
  const clock: Clock = systemClock;
  const ids = randomIds;
  let database: Database | undefined;
  const notes = createSecurityNotes({
    server: 'main',
    clock,
    database: () => database,
    log: () => log,
  });
  const log = createLog({
    level: config.api.values.LOG_LEVEL,
    clock,
    fields: { service: 'worker', release: config.api.values.RELEASE },
    onSecret: () => void notes.note('secret_in_log'),
  });
  const definitions = await loadJobs();
  const adapters = missingAdapters(await loadConnectors());
  refuseUnbuilt({ config: config.api, log }, 'The worker', 'the job kinds', missingKinds(definitions));
  refuseUnbuilt({ config: config.api, log }, 'The worker', 'the provider adapters', adapters);
  const connectionString = config.api.secret('DATABASE_URL_FILE');
  const app = createDatabase({ connectionString, role: 'superseo_api', clock });
  database = app;
  const admin = createDatabase({ connectionString, role: 'superseo_admin', clock, maxConnections: 3 });
  const system = createDatabase({ connectionString, role: 'superseo_system', clock, maxConnections: 3 });
  const pool = createQueuePool(connectionString, config.jobs + 4, log);
  const redis = new Redis(config.api.secret('REDIS_URL_FILE'), {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
  });
  redis.on('error', (error) => log.error({ error }, 'Redis'));
  const close = async () => {
    redis.disconnect();
    await Promise.all([app.close(), admin.close(), system.close(), pool.end(), closeWorkerTracer(config)]);
  };
  try {
    const fileStore = createFileStoreCounter();
    const ports: { -readonly [Name in keyof Ports<Trx>]?: Ports<Trx>[Name] } = {
      jobs: createJobs(),
      rates: createRates({ redis, clock }),
    };
    const { api } = config;
    const shared = { server: 'main', database: app, platform: admin, redis, clock, ids, log, fetch } as const;
    const parts = { ...shared, config: api, ports: ports as Ports<Trx> };
    Object.assign(ports, await loadPorts(parts));
    ports.files = instrumentWorkerFileStore(ports.files as FileStore, fileStore);
    const whole = ports as WholePorts;
    const outside = createOutsideFetch();
    const { pipeline } = assemble({ ...parts, ports: whole, loaders: await groupLoaders('main') });
    const { files: rawBackups } = await loadPorts(
      { ...parts, config: { ...api, values: { ...api.values, R2_BUCKET_FILES: config.backupBucket } } },
      ['files'],
    );
    const backups = instrumentWorkerFileStore(rawBackups as FileStore, fileStore);
    const trials = createTrials({ ...config.trials, clock, outside, log });
    const worker = await assembleWorker(
      {
        config,
        app,
        admin,
        system,
        redis,
        clock,
        ids,
        log,
        fetch,
        outside,
        ports: whole,
        pipeline,
        queue: createQueue({ pool, log }),
        backups,
        sender: createWebhookSender(),
        heartbeat: createHeartbeatChecker(config.secret('HEARTBEAT_URL_FILE'), fetch),
        fileStore,
        ...(trials === undefined ? {} : { trials }),
      },
      { pool, definitions },
    );
    return { worker, close };
  } catch (error) {
    await close();
    throw error;
  }
}
