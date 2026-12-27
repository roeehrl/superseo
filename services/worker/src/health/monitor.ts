/** The numbers of chapter 25 section 9 that the worker knows, read when they are asked for. */
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import type { Clock } from '@superseo/api-contract/primitives';
import type { Database } from '@superseo/db';
import type { Redis } from 'ioredis';
import type pg from 'pg';
import type { Dispatcher, HardSwitches } from '../api.ts';
import type { JobClass, Queue, Waiting } from '../queue/queue.ts';
import { readState } from '../schedule/state.ts';
import { type AutonomyNumbers, readAutonomyNumbers, renderAutonomy } from './autonomy.ts';
import { type BrowserNumbers, readBrowserNumbers, renderBrowser } from './browser.ts';
import { type CommsNumbers, type CommsTracker, readCommsNumbers, renderComms } from './comms.ts';
import {
  type ExternalNumbers,
  type FileStoreCounter,
  type FileStoreCounts,
  readExternalNumbers,
  renderExternal,
} from './external.ts';
import { type ModelNumbers, readModelNumbers, renderModels } from './models.ts';
import { type NoticeNumbers, readNoticeNumbers, renderNotices } from './notices.ts';

export interface Numbers {
  readonly queue: readonly Waiting[];
  readonly dispatcher_lag_ms: number;
  /** Null before the first sweep of a new platform. */
  readonly sweep_age_ms: number | null;
  /** Jobs that failed for good and that nobody marked as looked at. */
  readonly failed: number;
  /** All that failed for good in the last hour, marked or not. */
  readonly failed_last_hour: number;
  /** Tables kept by month that have no partition for the next month. */
  readonly partitions_missing: readonly string[];
  /** The notifier's, for each organization. */
  readonly notices: readonly NoticeNumbers[];
  readonly comms: CommsNumbers;
  readonly autonomy: AutonomyNumbers;
  readonly browser: BrowserNumbers;
  readonly models: ModelNumbers;
  readonly external: ExternalNumbers;
}

export interface Monitor {
  /** Whether the worker can do its work: the database and Redis answer. Names what does not. */
  ready(): Promise<{ readonly database: boolean; readonly redis: boolean }>;
  numbers(): Promise<Numbers>;
}

export interface MonitorParts {
  readonly pool: pg.Pool;
  readonly app: Database;
  readonly admin: Database;
  readonly system: Database;
  readonly redis: Redis;
  readonly clock: Clock;
  readonly queue: Queue;
  readonly dispatcher: Dispatcher;
  readonly kinds: readonly JobKind[];
  readonly hard?: HardSwitches | undefined;
  readonly comms?: CommsTracker | undefined;
  readonly fileStore?: FileStoreCounter | undefined;
}

export function createMonitor(parts: MonitorParts): Monitor {
  const { pool, app, admin, system, redis, clock, queue, dispatcher, kinds, hard, comms, fileStore } = parts;
  const answers = (work: Promise<unknown>) =>
    work.then(
      () => true,
      () => false,
    );
  return {
    async ready() {
      const [database, cache] = await Promise.all([answers(pool.query('select 1')), answers(redis.ping())]);
      return { database, redis: cache };
    },
    async numbers() {
      const now = clock.now();
      const [
        waiting,
        lag,
        state,
        failed,
        acked,
        missing,
        notices,
        mail,
        autonomy,
        browser,
        models,
        external,
      ] = await Promise.all([
        queue.waiting(now, kinds),
        dispatcher.lagMs(),
        readState(admin),
        queue.failed(),
        admin.transaction(
          { kind: 'job', app: 'admin' },
          (trx) => trx.selectFrom('job_acks').select('job_id').execute(),
          { readOnly: true },
        ),
        missingPartitions(pool, now),
        readNoticeNumbers({ app, system }, now),
        readCommsNumbers(admin, now, comms),
        readAutonomyNumbers({ app, admin, system, hard }, now),
        readBrowserNumbers({ app, admin, system }, now),
        readModelNumbers({ app, admin, system }, now),
        readExternalNumbers({ pool, app, admin, system, fileStore }, now),
      ]);
      const seen = new Set(acked.map(({ job_id }) => Number(job_id)));
      return {
        queue: waiting,
        dispatcher_lag_ms: lag,
        sweep_age_ms: state === null ? null : now.getTime() - state.sweptAt.getTime(),
        failed: failed.filter(({ id }) => !seen.has(id)).length,
        failed_last_hour: failed.filter(({ at }) => at.getTime() > now.getTime() - 3_600_000).length,
        partitions_missing: missing,
        notices,
        comms: mail,
        autonomy,
        browser,
        models,
        external,
      };
    },
  };
}

async function missingPartitions(pool: pg.Pool, now: Date): Promise<string[]> {
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const suffix = `_y${next.getUTCFullYear()}m${String(next.getUTCMonth() + 1).padStart(2, '0')}`;
  const { rows } = await pool.query<{ name: string }>(
    `select c.relname as name from pg_partitioned_table p join pg_class c on c.oid = p.partrelid
     where c.relnamespace = 'public'::regnamespace
       and to_regclass(format('public.%I', c.relname || $1)) is null order by 1`,
    [suffix],
  );
  return rows.map(({ name }) => name);
}

export interface RenderOptions {
  readonly hard?: HardSwitches | undefined;
  readonly fileStore?: FileStoreCounts | undefined;
}

/** As the metrics store reads them: the text format of Prometheus. */
export function renderNumbers(numbers: Numbers, now: Date, release: string, options?: RenderOptions): string {
  const lines: string[] = [];
  const gauge = (
    name: string,
    help: string,
    values: readonly (readonly [labels: string, value: number])[],
  ) => {
    lines.push(`# HELP superseo_worker_${name} ${help}`, `# TYPE superseo_worker_${name} gauge`);
    for (const [labels, value] of values) lines.push(`superseo_worker_${name}${labels} ${value}`);
  };
  const counter = (
    name: string,
    help: string,
    values: readonly (readonly [labels: string, value: number])[],
  ) => {
    lines.push(`# HELP superseo_worker_${name} ${help}`, `# TYPE superseo_worker_${name} counter`);
    for (const [labels, value] of values) lines.push(`superseo_worker_${name}${labels} ${value}`);
  };
  const byClass = (value: (row: Waiting) => number) =>
    numbers.queue.map((row): [string, number] => [`{class="${row.class satisfies JobClass}"}`, value(row)]);
  const seconds = (ms: number) => Math.max(0, Math.round(ms / 1000));

  gauge('info', 'The release that runs.', [[`{release="${release.replace(/["\\\n]/g, '')}"}`, 1]]);
  gauge(
    'oldest_waiting_job_seconds',
    'How long the oldest job that is due has waited.',
    byClass(({ oldest }) => (oldest === null ? 0 : seconds(now.getTime() - oldest.getTime()))),
  );
  gauge(
    'waiting_jobs',
    'Jobs that are due and not taken.',
    byClass(({ waiting }) => waiting),
  );
  gauge(
    'running_jobs',
    'Jobs that run.',
    byClass(({ running }) => running),
  );
  gauge('dispatcher_lag_seconds', 'How long the oldest unpublished event has waited.', [
    ['', seconds(numbers.dispatcher_lag_ms)],
  ]);
  if (numbers.sweep_age_ms !== null) {
    gauge('sweep_age_seconds', 'Time since the sweep of stored times last finished.', [
      ['', seconds(numbers.sweep_age_ms)],
    ]);
  }
  gauge('failed_jobs', 'Jobs that failed for good and were not looked at.', [['', numbers.failed]]);
  gauge('failed_jobs_last_hour', 'Jobs that failed for good in the last hour.', [
    ['', numbers.failed_last_hour],
  ]);
  gauge('partitions_missing', 'Tables with no partition for the next month.', [
    ['', numbers.partitions_missing.length],
  ]);
  renderNotices(gauge, numbers.notices);
  renderComms(gauge, numbers.comms);
  renderAutonomy(gauge, numbers.autonomy, options?.hard);
  renderBrowser(gauge, numbers.browser);
  renderModels(gauge, numbers.models);
  renderExternal(gauge, counter, numbers.external, options?.fileStore);
  return `${lines.join('\n')}\n`;
}
