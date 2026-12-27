/** What the composition root puts together, and what a job is given of it. */

import type { Engine, EngineDeps } from '@superseo/agents';
import type { Log, Pipeline } from '@superseo/api';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { FileStore, JobPort, PortCall } from '@superseo/api-contract/ports';
import type { Clock, IdSource } from '@superseo/api-contract/primitives';
import type { Database, Trx } from '@superseo/db';
import type { ShadowRunner } from '@superseo/llm';
import type { Redis } from 'ioredis';
import { sql } from 'kysely';
import {
  asJob,
  type Defaults,
  type Deliveries,
  type Dispatcher,
  type HardSwitches,
  jobCall,
  type LeavesFrom,
  type Sweep,
  type WebhookSender,
  type WholePorts,
} from './api.ts';
import type { WorkerConfig } from './config.ts';
import { checkLeaving } from './gate.ts';
import type { FileStoreCounter } from './health/external.ts';
import type { HeartbeatChecker } from './health/heartbeat.ts';
import type { Queue } from './queue/queue.ts';
import type { RouteCaller } from './routes.ts';
import type { Scheduler } from './schedule/scheduler.ts';

/** The adapters and the databases. The programs give real ones, and a test gives fakes. */
export interface WorkerParts {
  readonly config: WorkerConfig;
  /** As `superseo_api`: route calls and the jobs of an organization. */
  readonly app: Database;
  /** As `superseo_admin`: the platform's own tables. */
  readonly admin: Database;
  /** As `superseo_system`: the functions written for the platform's upkeep, and no table. */
  readonly system: Database;
  readonly redis: Redis;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly log: Log;
  readonly fetch: typeof fetch;
  /** For an address that an organization typed: it reaches the public internet alone. */
  readonly outside: typeof fetch;
  /** The ports of the main server, whose model layer writes for the platform too. */
  readonly ports: WholePorts;
  readonly pipeline: Pick<Pipeline, 'call' | 'runApproved'>;
  readonly queue: Queue;
  /** The bucket that holds the backups. */
  readonly backups: FileStore;
  /** Posts to an outside address that an organization gave: public addresses only. */
  readonly sender: WebhookSender;
  readonly heartbeat: HeartbeatChecker;
  readonly fileStore?: FileStoreCounter | undefined;
}

export interface Services extends WorkerParts {
  readonly hard: HardSwitches;
  readonly jobs: JobPort<Trx>;
  readonly routes: RouteCaller;
  readonly agents: EngineDeps;
  readonly engine: Engine;
  readonly shadows: ShadowRunner;
  readonly dispatcher: Dispatcher;
  readonly deliveries: Deliveries;
  readonly defaults: Defaults;
  readonly sweep: Sweep;
  readonly scheduler: Scheduler;
}

export interface JobContext extends Services {
  readonly kind: JobKind;
  /** The queue's number of the job. */
  readonly jobId: string;
  /** Which try this is, from 1. */
  readonly attempt: number;
  /** Aborted when the worker has to stop: 60 seconds after it was told to. */
  readonly signal: AbortSignal;
  readonly now: Date;
  /**
   * One transaction of an organization, as `superseo_api` under its policies. What it writes, its events and
   * its jobs stand or fall together. No transaction should be open while something outside answers.
   */
  inOrg<Result>(orgId: string, work: (call: PortCall<Trx>) => Promise<Result>): Promise<Result>;
  /** One transaction of the platform, as `superseo_admin`: its settings, its knowledge, its rulebook. */
  asPlatform<Result>(work: (call: PortCall<Trx>) => Promise<Result>): Promise<Result>;
  /** One transaction as `superseo_system`, for its functions. */
  asSystem<Result>(work: (trx: Trx) => Promise<Result>): Promise<Result>;
  organizationIds(): Promise<string[]>;
  /**
   * The last look at the switches and the pauses, in the transaction that marks something as leaving. It
   * throws when one of them holds it, and the job is queued again.
   */
  checkLeaving(call: PortCall<Trx>, from: Partial<LeavesFrom>): Promise<void>;
}

export interface JobRun {
  readonly kind: JobKind;
  readonly jobId: string;
  readonly attempt: number;
  readonly signal: AbortSignal;
}

export function createJobContext(services: Services, run: JobRun): JobContext {
  const { app, admin, system, clock, ids, jobs, hard } = services;
  const { kind } = run;
  return {
    ...services,
    ...run,
    now: clock.now(),
    log: withFields(services.log, { job: run.jobId, kind }),
    inOrg: (orgId, work) =>
      app.transaction({ kind: 'job', app: 'app', orgId }, (trx) =>
        work(jobCall({ trx, jobKind: kind, orgId, clock, ids, jobs })),
      ),
    asPlatform: (work) =>
      asJob({ database: admin, clock, ids, jobs }, { server: 'admin', orgId: null, jobKind: kind }, work),
    asSystem: (work) => system.transaction({ kind: 'job', app: 'app' }, work),
    organizationIds: () => organizationIds(system),
    async checkLeaving(call, from) {
      if (call.orgId === null) throw new Error(`${kind} sends for no organization`);
      await checkLeaving(call.trx, call.orgId, hard, from);
    },
  };
}

export async function organizationIds(system: Database): Promise<string[]> {
  const { rows } = await system.transaction({ kind: 'job', app: 'app' }, (trx) =>
    sql<{ id: string }>`select id from app.organization_ids() as id`.execute(trx),
  );
  return rows.map(({ id }) => id);
}

export function withFields(log: Log, more: Readonly<Record<string, unknown>>): Log {
  return {
    debug: (fields, message) => log.debug({ ...more, ...fields }, message),
    info: (fields, message) => log.info({ ...more, ...fields }, message),
    warn: (fields, message) => log.warn({ ...more, ...fields }, message),
    error: (fields, message) => log.error({ ...more, ...fields }, message),
  };
}
