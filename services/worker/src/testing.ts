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
import type { FetchedPage, PageFetcher } from '@superseo/api/domain/browser/fetcher';
import type { TestApp } from '@superseo/api/testing';
import { isJobKind, type JobKind } from '@superseo/api-contract/manifest/jobs';
import type { ProviderKey } from '@superseo/api-contract/manifest/providers';
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { Ports } from '@superseo/api-contract/ports';
import type { Credential, Exchange } from '@superseo/connectors';
import { type Replay, replay } from '@superseo/connectors/recording';
import type { Connections, Trx } from '@superseo/db';
import { buildConnection } from '@superseo/testing/builders/connections_browser';
import { createFakeFiles, type FakeFiles } from '@superseo/testing/fakes/files';
import { createFakeHeartbeatChecker } from '@superseo/testing/fakes/heartbeat-checker';
import { createFakeWebhookAddress } from '@superseo/testing/fakes/webhook-address';
import { runOnce } from 'graphile-worker';
import type { Insertable } from 'kysely';
import type pg from 'pg';
import { createJobs, jobCall } from './api.ts';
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

/** The outside that the real adapters reach, played from recordings (`packages/connectors/test/*.recordings.ts`). */
export interface TestOutside {
  /** Give it to `createTestApp({ outside: outside.fetch })`. */
  readonly fetch: typeof fetch;
  /** What the provider answers from now on, each exchange once. */
  play(...exchanges: readonly Exchange[]): Replay;
  /** What was asked since the last `play`. */
  readonly asked: Replay['asked'];
  /** What nobody asked for. */
  left(): readonly Exchange[];
}

export function createTestOutside(): TestOutside {
  let now = replay({ name: 'nothing', exchanges: [] });
  return {
    fetch: (...asked) => now.fetch(...asked),
    play(...exchanges) {
      now = replay({ name: 'the outside of a test', exchanges: [...exchanges] });
      return now;
    },
    get asked() {
      return now.asked;
    },
    left: () => now.left(),
  };
}

/** A healthy connection whose credential the real host opens. Answers its id. */
export async function connectProvider(
  app: TestApp,
  made: {
    readonly org_id: string;
    readonly provider: ProviderKey;
    readonly credential: Credential;
    /** The platform's own application there, where the provider has one. */
    readonly app?: Credential;
    readonly values?: Partial<Omit<Insertable<Connections>, 'org_id' | 'provider'>>;
  },
): Promise<string> {
  const { org_id, provider, credential } = made;
  const { api } = app.main;
  if (made.app !== undefined) {
    const row = await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .selectFrom('provider_apps')
        .select('id')
        .where('provider', '=', provider)
        .where('host', '=', '')
        .executeTakeFirstOrThrow(),
    );
    await app.staff.owner.ok('connector.key_set', {
      connector_id: row.id,
      credential: made.app as Record<string, string>,
    });
  }
  const { id } = await buildConnection(app.build, {
    org_id,
    provider,
    state: 'healthy',
    can_write: true,
    ...made.values,
  });
  await api.database.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
    app.main.api.ports.connectors.host.putCredential(
      jobCall({
        trx,
        jobKind: 'connection.health_check',
        orgId: org_id,
        clock: app.clock,
        ids: api.ids,
        jobs: api.ports.jobs,
      }),
      { connection_id: id, slot: 'read' },
      { credential, expires_at: null, ends_at: null },
    ),
  );
  return id;
}

/** What a page of the scripted browser shows. */
export interface ScriptedPage {
  readonly url?: string;
  readonly title?: string;
  /** As the broker writes it: `services/broker/src/page/tree.ts`. */
  readonly tree?: string;
  readonly is_cut?: boolean;
  readonly wall?: 'consent' | 'sign_in' | 'captcha' | 'code' | 'device_approval' | 'passkey' | null;
}
/** A page as the fetcher gives it. */
export function webPage(url: string, text: string, more: Partial<FetchedPage> = {}): FetchedPage {
  const bytes = Buffer.byteLength(text);
  return { url, status: 200, content_type: 'text/html', bytes, redirects: 0, text, ...more };
}
type AskedOfBrowser = TestApp['fakes']['browser']['asked'][number];

/**
 * The browser of the sessions of a job, and the broker that brings them up. No broker runs in a test, so `turn` does
 * what it did meanwhile: what is queued runs, and what is closing is over.
 *
 *   const browser = scriptBrowser(app, (asked) => ({ tree: 'document "Example"' }));
 *   await worker.add('sample.web_search', payload);
 *   const ends = await browser.workThrough(worker);
 *   expect(browser.opened).toEqual(['https://example.com/']);
 */
export function scriptBrowser(app: TestApp, answers: (asked: AskedOfBrowser) => ScriptedPage) {
  const opened: string[] = [];
  const typed: Readonly<Record<string, unknown>>[] = [];
  let show = answers;
  let step = 0;
  let url = 'about:blank';
  // The port has more than its one command: the fetcher, and the platform's own hosts, which nothing opens.
  const pages = new Map<string, FetchedPage | RefusedError>();
  const fetched: string[] = [];
  Object.assign(app.fakes.ports.browser, {
    platform_hosts: ['api.example.com'],
    async fetch(asks: Parameters<PageFetcher>[0]): Promise<FetchedPage> {
      fetched.push(asks.url);
      const page = pages.get(asks.url);
      if (page === undefined && asks.url.endsWith('/robots.txt'))
        return webPage(asks.url, '', { status: 404 });
      if (page === undefined) throw refuse.state('out of reach', 'The site did not answer.');
      if (page instanceof RefusedError) throw page;
      return page;
    },
  });
  app.fakes.browser.answer((asked) => {
    const { command, args } = asked;
    if (command === 'frame') {
      const at = app.clock.now().toISOString();
      return { url, at, width: 1, height: 1, content_type: 'image/png', base64: 'iVBORw0KGgo=' };
    }
    step += 1;
    const asks = args.step as { kind: string; address?: string } | undefined;
    if (asks?.address !== undefined) {
      url = asks.address;
      opened.push(url);
    }
    const page = show(asked);
    url = page.url ?? url;
    if (command === 'act') {
      typed.push(args);
      return { outcome: 'done', url, step };
    }
    const { title = 'A page', tree = '', is_cut = false, wall = null } = page;
    return { url, title, tree, element_count: 1, is_cut, tabs: 1, wall, step };
  });
  const turn = () =>
    app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => {
      const now = app.clock.now();
      await trx
        .updateTable('browser_sessions')
        .set({
          state: 'running',
          place: 'cloud',
          waits_for: null,
          starting_at: now,
          running_at: now,
          deadline_at: new Date(now.getTime() + 15 * 60_000),
        })
        .where('state', '=', 'queued')
        .execute();
      await trx
        .updateTable('browser_sessions')
        .set((eb) => ({ state: eb.ref('ends_as').$notNull(), ended_at: now }))
        .where('state', '=', 'closing')
        .execute();
    });
  return {
    /** The addresses that a step opened, in their order. */
    opened: opened as readonly string[],
    /** The arguments of each write. */
    typed: typed as readonly Readonly<Record<string, unknown>>[],
    answer(next: typeof answers): void {
      show = next;
    },
    /** What the fetcher finds at an address, or how it is refused. A robots.txt that is not given is not there. */
    serve(address: string, page: string | FetchedPage | RefusedError): void {
      pages.set(address, typeof page === 'string' ? webPage(address, page) : page);
    },
    /** The addresses that were fetched, robots.txt among them. */
    fetched: fetched as readonly string[],
    turn,
    /** Works the queue until nothing comes back within `mostMs`: the broker has its turn before each look. */
    async workThrough(worker: TestWorker, mostMs = 15 * 60_000): Promise<JobEnd[]> {
      const ends: JobEnd[] = [];
      for (let round = 0; round < 40; round += 1) {
        const now = await worker.work();
        ends.push(...now);
        const waits = now.flatMap(({ outcome, next }) =>
          outcome === 'waits' && next !== null ? [next] : [],
        );
        const next = Math.min(...waits.map((at) => at.getTime() - app.clock.now().getTime()));
        await turn();
        if (next > mostMs) return ends;
        app.clock.advance(Math.max(next, 0));
      }
      throw new Error('The jobs come back without an end');
    },
  };
}
