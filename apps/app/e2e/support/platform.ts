/**
 * The whole platform on this machine, for a browser: both servers and the worker over a scratch database with
 * the sample organizations, on the test's clock, and the web builds of both apps behind one edge. Chapter 26
 * section 11. Only what stands outside is a fake: the model, the mail, Google, the push services, the files.
 *
 *   const platform = await startPlatform();
 *   platform.app.clock          Tuesday 12 January 2027, 09:00 UTC, until a test moves it
 *   platform.app.build          makes more records, platform.app.find looks at one
 *   platform.fakes.model        what the model answers. fakes.mail.sent, fakes.push.sent, fakes.google
 *   await platform.advance(hours(1))
 *   await platform.close()
 *
 * The worker runs by itself: a job that something queued is run at once, as it is in production.
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { buildSession } from '../../../../packages/testing/src/builders/access.ts';
import { createTestClock, type TestClock } from '../../../../packages/testing/src/clock.ts';
import type { FakeMail } from '../../../../packages/testing/src/fakes/platform-mail.ts';
import {
  createFakePlatformMail,
  fakeMailReportSecret,
} from '../../../../packages/testing/src/fakes/platform-mail.ts';
import { createFakePush } from '../../../../packages/testing/src/fakes/push.ts';
import { createFakeGoogle } from '../../../../packages/testing/src/fakes/sign-in-provider.ts';
import {
  sampleFiles,
  seedSample,
  seedSampleJobs,
} from '../../../../packages/testing/src/world/sample/index.ts';
import { createWebServer } from '../../../../scripts/dev-web-serve.ts';
import { createJobs } from '../../../../services/api/src/adapters/jobs.ts';
import { createAuthPlugin } from '../../../../services/api/src/auth/plugin.ts';
import { createLog } from '../../../../services/api/src/log-writer.ts';
import { createTestApp, type TestApp, type TestAppOptions } from '../../../../services/api/src/testing.ts';
import type { Plugin } from '../../../../services/api/src/wiring/define.ts';
import { loadPlugins } from '../../../../services/api/src/wiring/load.ts';
import {
  createNotifier,
  useNotifier as giveNotifier,
} from '../../../../services/worker/src/notifier/index.ts';
import type { JobEnd } from '../../../../services/worker/src/runner.ts';
import { createTestWorker, type TestWorker } from '../../../../services/worker/src/testing.ts';
import { type AppName, apiOf, origins } from './addresses.ts';
import { type Edge, startEdge } from './edge.ts';
import { createFilesSite } from './files.ts';
import { createGooglePage, type GooglePage } from './google.ts';
import { deployedHeaders } from './web-headers.ts';

/** A public key of web push that nobody holds the other half of (RFC 8292). A browser refuses one that is none. */
const webPushKey = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';

/** The people who sign in: `people` and `staff` of @superseo/testing/world. */
export interface Someone {
  readonly identityId: string;
  readonly email: string;
  readonly name: string;
}

export interface PlatformOptions extends Pick<TestAppOptions, 'environment' | 'fake' | 'outside' | 'ports'> {
  /** Plugins of the test's own, in the place of the one with the same routes. */
  readonly plugins?: readonly Plugin[];
  /** Which web builds are served. Both, when it is left out. */
  readonly builds?: readonly AppName[];
  /**
   * The work of the two organizations too, as `pnpm --filter @superseo/api sample` writes it: products, drafts,
   * approvals, numbers. Off, so that a test counts from nothing. Its ids are `sampleIds` of
   * @superseo/testing/world/sample.
   */
  readonly sample?: boolean;
}

/** What a file of `e2e/shots` gives by default: the records that its screen shows in its picture. */
export type Fill = (platform: Platform) => Promise<void>;

export interface PlatformFakes {
  readonly mail: ReturnType<typeof createFakePlatformMail>;
  readonly push: ReturnType<typeof createFakePush>;
  readonly google: ReturnType<typeof createFakeGoogle>;
  /** The page where a person picks an account. */
  readonly googlePage: GooglePage;
  /** What each provider answers to a task: `model.anthropic.script('sorter.classify', { output })`. */
  readonly model: TestApp['fakes']['providers'];
  readonly files: TestApp['fakes']['files'];
}

export interface Platform {
  readonly app: TestApp;
  readonly worker: TestWorker;
  readonly fakes: PlatformFakes;
  readonly edge: Edge;
  /** Every line that a program wrote to its log, first to last, as it is written in production. */
  readonly log: readonly string[];
  /** How each job of the worker ended. */
  readonly jobs: readonly JobEnd[];
  /** The organizations that no stop notice reached, for which the operator is paged. */
  readonly pages: readonly { readonly org_id: string; readonly event: string }[];
  /** Runs what is due, and what that queues for now. The worker does it by itself: this waits for its end. */
  settle(): Promise<void>;
  /**
   * Moves the clock of the servers, the worker and every open page, and runs what falls due. A long time goes by in
   * steps, half an hour each, so that what is due in between has its own moment.
   */
  advance(ms: number, step?: number): Promise<void>;
  /** Told of the new time after each step. Answers how to stop that. */
  onTime(tell: (now: Date) => Promise<void>): () => void;
  /** A session that the person has from now on, as a sign-in gives it. It is what the cookie or the phone holds. */
  session(someone: Someone, options?: { app?: AppName; phone?: boolean; orgId?: string }): Promise<string>;
  /** Reaches the servers from this process, by the names that a coding agent uses. */
  readonly fetch: typeof fetch;
  close(): Promise<void>;
}

/** Where scripts/dev-web.sh puts the web build of an app. */
export const buildOf = (name: AppName): string =>
  fileURLToPath(new URL(`../../../${name}/dist/web`, import.meta.url));

const listening = (server: Server): Promise<number> =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });

/** createTestApp gives the same plugins to both servers. Each server takes its own here, as in production. */
async function ownPlugins(given: readonly Plugin[]): Promise<Plugin[]> {
  const servers = new Map<Plugin, Set<string>>();
  for (const server of ['main', 'admin'] as const) {
    for (const { plugin } of await loadPlugins(server)) {
      const instead = given.find(({ routes }) => routes.join() === plugin.routes.join()) ?? plugin;
      servers.set(instead, (servers.get(instead) ?? new Set()).add(server));
    }
  }
  return [...servers].map(([plugin, its]) => ({
    ...plugin,
    async register(app, api) {
      if (its.has(api.server)) await plugin.register(app, api);
    },
  }));
}

/**
 * A provider that a test says nothing of. It answers that there is nothing: with no answer at all, the worker would
 * ask again, after a wait on a clock that stands still.
 */
const nobody: typeof fetch = async () => Response.json({ error: 'not_found' }, { status: 404 });

export async function startPlatform(options: PlatformOptions = {}): Promise<Platform> {
  const closing: (() => Promise<unknown>)[] = [];
  const close = async () => {
    const faults: unknown[] = [];
    for (const end of closing.splice(0).reverse()) await end().catch((error: unknown) => faults.push(error));
    if (faults.length > 0) throw new AggregateError(faults, 'The platform of the test did not close');
  };
  try {
    return await started(options, closing, close);
  } catch (error) {
    await close().catch(() => {});
    throw error;
  }
}

async function started(
  options: PlatformOptions,
  closing: (() => Promise<unknown>)[],
  close: () => Promise<void>,
): Promise<Platform> {
  // The fakes are made before the app whose clock they go by.
  let clock: Pick<TestClock, 'now'> = createTestClock();
  const time = { now: () => clock.now() };
  const mail = createFakePlatformMail({ clock: time });
  const google = createFakeGoogle({ clock: time });
  const push = createFakePush();
  const googlePage = createGooglePage(google);
  const log: string[] = [];
  const write = (line: string) => void log.push(line);

  const { plugins = [], builds = ['app', 'admin'], ports, sample = false, ...rest } = options;
  const app = await createTestApp({
    ...rest,
    secrets: { MAIL_REPORT_SECRET_FILE: fakeMailReportSecret },
    log: createLog({ level: 'info', clock: time, write }),
    // Google is the only site that a server itself calls.
    fetch: google.fetch,
    outside: rest.outside ?? nobody,
    // The real queue: the worker below runs what an operation asks for.
    ports: { jobs: createJobs(), ...ports },
    plugins: await ownPlugins([createAuthPlugin({ mailer: mail.mailer }), ...plugins]),
  });
  clock = app.clock;
  closing.push(() => app.close());

  const worker = await createTestWorker(app, {
    log: createLog({ level: 'info', clock: time, write, fields: { server: 'worker' } }),
  });
  closing.push(() => worker.close());
  if (sample) {
    // Before the worker listens: what happened long ago tells nobody of itself again.
    for (const file of sampleFiles) await app.fakes.files.files.put(file);
    await seedSample(app.owner, app.clock);
    await seedSampleJobs(worker.pool, app.clock);
  }
  const { services } = worker.worker;
  const pages: { org_id: string; event: string }[] = [];
  giveNotifier(
    services,
    createNotifier({
      app: services.app,
      system: services.system,
      clock: services.clock,
      ids: services.ids,
      log: services.log,
      jobs: services.jobs,
      machines: services.ports.machines,
      mailer: { send: (sent) => mail.mailer.send(sent as FakeMail) },
      push: push.port,
      alerts: { page: async ({ org_id, event }) => void pages.push({ org_id, event }) },
      appOrigin: origins.app,
    }),
  );

  // One round after the other: a round puts the queue's rows on the test's clock and back again.
  const jobs: JobEnd[] = [];
  let round: Promise<void> = Promise.resolve();
  let waiting = 0;
  let isOver = false;
  const inTurn = (work: () => Promise<JobEnd[]>): Promise<void> => {
    waiting += 1;
    const mine = round.then(async () => {
      waiting -= 1;
      if (!isOver) jobs.push(...(await work()));
    });
    round = mine.catch(() => {});
    return mine;
  };
  const settle = () => inTurn(() => worker.work());

  // PostgreSQL says when a job is queued, as it says it to a worker in production.
  const ear = await worker.pool.connect();
  ear.on('notification', () => {
    if (waiting > 0 || isOver) return;
    settle().catch((error: unknown) =>
      write(`${JSON.stringify({ level: 'error', message: `The worker: ${String(error)}` })}\n`),
    );
  });
  await ear.query('listen "jobs:insert"');
  closing.push(async () => {
    isOver = true;
    // A job may wait on the clock of the test, which nobody else moves now.
    let isDone = false;
    void round.finally(() => {
      isDone = true;
    });
    while (!isDone) {
      if (app.clock.waiting > 0) await app.clock.advance(60_000);
      await new Promise<void>((resolve) => void setImmediate(resolve));
    }
    ear.removeAllListeners('notification');
    ear.release(true);
  });

  const { http: main } = app.main;
  const { http: admin } = app.admin;
  await main.listen({ host: '127.0.0.1', port: 0 });
  await admin.listen({ host: '127.0.0.1', port: 0 });
  const portOf = (server: Server) => (server.address() as AddressInfo).port;
  const behind = new Map<string, { port: number; headers?: ReadonlyMap<string, string> }>([
    [new URL(origins.api).host, { port: portOf(main.server) }],
    [new URL(origins.adminApi).host, { port: portOf(admin.server) }],
  ]);
  for (const name of builds) {
    const web = createWebServer({
      folder: buildOf(name),
      api: apiOf[name],
      files: origins.files,
      uploads: origins.files,
      webPushKey,
    });
    const port = await listening(web);
    closing.push(async () => {
      web.closeAllConnections();
      web.close();
    });
    const headers = deployedHeaders([buildOf(name), new URL(apiOf[name]).host, new URL(origins.files).host]);
    behind.set(new URL(origins[name]).host, { port, headers });
  }
  const edge = await startEdge({
    programs: behind,
    sites: new Map([
      [new URL(origins.google).host, googlePage.site],
      [new URL(origins.files).host, createFilesSite(app.fakes.files)],
    ]),
  });
  closing.push(() => edge.close());

  const told = new Set<(now: Date) => Promise<void>>();
  let sessions = 0;
  return {
    app,
    worker,
    fakes: { mail, push, google, googlePage, model: app.fakes.providers, files: app.fakes.files },
    edge,
    log,
    jobs,
    pages,
    settle,
    async advance(ms, step = 30 * 60_000) {
      const until = app.clock.now().getTime() + ms;
      while (app.clock.now().getTime() < until) {
        await app.clock.advanceTo(new Date(Math.min(until, app.clock.now().getTime() + step)));
        for (const tell of told) await tell(app.clock.now());
        await inTurn(() => worker.tick());
      }
    },
    onTime(tell) {
      told.add(tell);
      return () => told.delete(tell);
    },
    async session(someone, { app: which = 'app', phone = false, orgId } = {}) {
      sessions += 1;
      const value = `e2e-${sessions}-${someone.identityId}`;
      const place = orgId ?? (await homeOf(app, someone.identityId));
      await buildSession(app.build, value, {
        identity_id: someone.identityId,
        app: which,
        kind: phone ? 'phone' : 'browser',
        device_name: phone ? 'A phone' : 'Chrome on Linux',
        current_org_id: which === 'admin' ? null : place,
        ...(which === 'admin' ? { expires_at: app.build.at(12 * 3_600_000) } : {}),
      });
      return value;
    },
    fetch: async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const program = behind.get(url.host);
      if (program === undefined) throw new Error(`The platform of the test has no ${url.host}`);
      const here = `http://127.0.0.1:${program.port}${url.pathname}${url.search}`;
      return fetch(input instanceof Request ? new Request(here, input) : here, init);
    },
    close,
  };
}

/** Where the person is a member. Null for the platform's own staff. */
async function homeOf(app: TestApp, identityId: string): Promise<string | null> {
  const found = await app.owner.transaction(
    { kind: 'job', app: 'app' },
    (trx) =>
      trx
        .selectFrom('memberships')
        .select('org_id')
        .where('identity_id', '=', identityId)
        .where('state', '=', 'active')
        .orderBy('created_at')
        .executeTakeFirst(),
    { readOnly: true },
  );
  return found?.org_id ?? null;
}
