/**
 * The harness of a route test. Chapter 26 section 2.
 *
 *   const app = await createTestApp();
 *   afterAll(() => app.close());
 *   const settings = await app.as.viewer.ok('settings.get', {});
 *   const refusal = await app.as.viewer.refused('settings.update', { time_zone: 'UTC' });
 *
 * It has a scratch database, migrated and seeded, with the sample organizations, both servers on it, and a
 * caller for each role, level and kind. A person's call goes over HTTP, through the typed client. A call of
 * an agent goes into the pipeline, as the connector and the worker make it.
 *
 * Every part is the real one. What stands outside the platform is a fake, and so is what a test wants to
 * look into:
 *
 *   app.fakes.jobs.of('send.approved')     the jobs that were asked for, which nothing runs
 *   app.fakes.files.kept                   the file store, and `fakes.files.fetch` for its signed addresses
 *   app.fakes.providers.anthropic.script   what the model answers to a task: the layer above it is real
 *   app.fakes.browser.answer               what the browser of a session answers
 *   app.fakes.release.asked                what the real release step was asked
 *   createTestApp({ fake: ['release'] })   a fake in the place of one of our own parts
 *   createTestApp({ outside: fetch })      the outside that connectors read
 *
 * A person's yes to a request that waits is `app.approve(id)`, and `app.runApproved(id)` then does what the
 * worker does.
 */
import { ApiFault, createApiClient } from '@superseo/api-client';
import { agentOperations } from '@superseo/api-contract/manifest/agent-operations';
import type { AgentTypeKey } from '@superseo/api-contract/manifest/agents';
import type { AdminData, AdminInput, MainData, MainInput, Server } from '@superseo/api-contract/ops';
import type { ApiCaller, PortCall, Ports } from '@superseo/api-contract/ports';
import type { Answer, Refusal } from '@superseo/api-contract/primitives';
import type { AdminOperationName, MainOperationName } from '@superseo/api-contract/registry';
import type { AuditLog, Database, DB, Events, Trx } from '@superseo/db';
import { runSeeds } from '@superseo/db/seed';
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { createTestClock, createTestIds, fixedId, type TestClock } from '@superseo/testing';
import type { Build } from '@superseo/testing/builders/build';
import { createFakeModelProvider, type FakeModelProvider } from '@superseo/testing/fakes/model-provider';
import {
  type AgentLevel,
  codonic,
  createFakePorts,
  type FakePorts,
  people,
  seedWorld,
  sessionOf,
  staff,
  tidewater,
  tokenOf,
} from '@superseo/testing/world';
import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import type { Selectable } from 'kysely';
import { assemble, groupLoaders } from './compose.ts';
import { readConfig } from './config.ts';
import { approvePlatform, deskFor, giveApproval } from './domain/release/index.ts';
import { jobCall, writeEvent } from './hub/write.ts';
import { type Log, silentLog } from './log.ts';
import type { GroupLoaders } from './pipeline/routes.ts';
import { databaseCaller } from './pipeline/who.ts';
import type { WholePorts } from './ports.ts';
import { createServer } from './server/create.ts';
import { sessionCookie } from './server/security.ts';
import { type Api, type JoinedPort, type Parts, type Plugin, portFolders } from './wiring/define.ts';
import { loadPorts } from './wiring/load.ts';

export { codonic, people, staff, tidewater };

export const testOrigins = {
  APP_ORIGIN: 'https://app.superseo.example',
  API_ORIGIN: 'https://api.superseo.example',
  ADMIN_ORIGIN: 'https://admin.superseo.example',
  ADMIN_API_ORIGIN: 'https://admin-api.superseo.example',
  RUNNER_ORIGIN: 'https://runner.superseo.example',
} as const;

/** The variables of a server that would start. */
export const testEnvironment = (server: Server): Record<string, string> => ({
  ROUTE_TABLE: server,
  ...testOrigins,
  RELEASE: 'test',
  DEPLOYMENT: 'development',
  DATABASE_URL_FILE: '/run/secrets/database_url',
  REDIS_URL_FILE: '/run/secrets/redis_url',
  R2_ACCOUNT: 'account',
  R2_BUCKET_FILES: 'files',
  R2_KEY_FILE: '/run/secrets/r2_key',
  MASTER_KEY_FILE: '/run/secrets/master_key',
  PASS_SIGNING_KEY_FILE: '/run/secrets/pass_signing_key',
  SESSION_SECRET_FILE: '/run/secrets/session_secret',
  SIGNIN_GOOGLE_CLIENT: 'client',
  SIGNIN_GOOGLE_SECRET_FILE: '/run/secrets/signin_google_secret',
  MAIL_FROM: 'SuperSEO <hello@superseo.example>',
  MAIL_KEY_FILE: '/run/secrets/mail_key',
  ...(server === 'main'
    ? { MAIL_REPORT_SECRET_FILE: '/run/secrets/mail_report_secret', WEBPUSH_PUBLIC_KEY: 'public' }
    : {}),
});

const redisUrl = 'redis://127.0.0.1:6379/0';

export interface TestAppOptions {
  /** Our own parts that this test wants as fakes, to say how they answer. */
  readonly fake?: readonly JoinedPort[];
  /** Ports of the test's own, in place of the app's. */
  readonly ports?: Partial<Ports<Trx>>;
  /** Plugins to serve, such as the sign-in. */
  readonly plugins?: readonly Plugin[];
  /** More variables of the configuration, such as `{ MCP: 'off' }`. */
  readonly environment?: Readonly<Record<string, string>>;
  /** The contents of the secret files that the test needs, by the name of the variable. */
  readonly secrets?: Readonly<Record<string, string>>;
  /** Other route files, for a test of the pipeline itself. */
  readonly loaders?: (server: Server) => Promise<GroupLoaders>;
  readonly fetch?: typeof fetch;
  /** The outside that a connector reaches. Without it, no address answers. */
  readonly outside?: typeof fetch;
  readonly log?: Log;
}

export interface TestCallOptions {
  readonly confirm?: boolean;
  /** Without one every call gets a new key. */
  readonly key?: string;
}

interface Call<
  Name extends string,
  Inputs extends { [_ in Name]: unknown },
  Data extends { [_ in Name]: unknown },
> {
  /** The whole answer. */
  call<N extends Name>(name: N, input: Inputs[N], options?: TestCallOptions): Promise<Answer<Data[N]>>;
  /** The data of a call that has to succeed. It confirms a DANGER operation. */
  ok<N extends Name>(name: N, input: Inputs[N], options?: TestCallOptions): Promise<Data[N]>;
  /** The refusal of a call that has to be refused. It confirms a DANGER operation. */
  refused<N extends Name>(name: N, input: unknown, options?: TestCallOptions): Promise<Refusal>;
}
export type MainCalls = Call<
  MainOperationName,
  { [Name in MainOperationName]: MainInput<Name> },
  { [Name in MainOperationName]: MainData<Name> }
>;
export type AdminCalls = Call<
  AdminOperationName,
  { [Name in AdminOperationName]: AdminInput<Name> },
  { [Name in AdminOperationName]: AdminData<Name> }
>;

type Send = (name: string, input: unknown, options: TestCallOptions) => Promise<Answer<unknown>>;

/** Keeps the last fault of a server, so that a test shows it and not only the code 500. */
function watched(log: Log): { log: Log; fault(): unknown } {
  let last: unknown;
  return {
    log: {
      ...log,
      error(fields, message) {
        last = fields.error;
        log.error(fields, message);
      },
    },
    fault: () => last,
  };
}

function calls(send: Send) {
  return {
    call: (name: string, input: unknown, options: TestCallOptions = {}) => send(name, input, options),
    async ok(name: string, input: unknown, options: TestCallOptions = {}) {
      const answer = await send(name, input, { confirm: true, ...options });
      if (answer.status !== 'ok') throw new Error(`${name} answered ${JSON.stringify(answer)}`);
      return answer.data;
    },
    async refused(name: string, input: unknown, options: TestCallOptions = {}) {
      const answer = await send(name, input, { confirm: true, ...options });
      if (answer.status !== 'refused') throw new Error(`${name} was not refused: ${JSON.stringify(answer)}`);
      return answer.refusal;
    },
  };
}

export interface TestServer {
  readonly api: Api;
  /** For a request that the callers below do not make: `app.http.inject({ ... })`. */
  readonly http: FastifyInstance;
}

export interface TestApp {
  readonly database: TestDatabase;
  /** Passes every policy: to look at what a call left. */
  readonly owner: Database;
  /** Makes records: `buildFact(app.build, { org_id: codonic.id })`. */
  readonly build: Build;
  readonly clock: TestClock;
  readonly fakes: TestFakes;
  readonly main: TestServer;
  readonly admin: TestServer;
  /** The people of Codonic by their role, in the page. */
  readonly as: Readonly<Record<'owner' | 'admin' | 'member' | 'viewer', MainCalls>>;
  /** The owner of Tidewater, who must see nothing of Codonic. */
  readonly other: MainCalls;
  /** Dana's coding agent, by the level of its login. */
  readonly agent: Readonly<Record<AgentLevel, MainCalls>>;
  /** The coding agent of Tidewater's owner. */
  readonly otherAgent: MainCalls;
  /**
   * A platform agent of Codonic, with the operations of its type. Its run is made with the first call,
   * unless the test gives the id of one.
   */
  platformAgent(type: AgentTypeKey, options?: { productId?: string | null; runId?: string }): MainCalls;
  /** A worker job of Codonic. */
  job(kind: string): MainCalls;
  /** The platform's staff by their role, in the admin app. */
  readonly staff: Readonly<Record<'owner' | 'admin' | 'scoped' | 'support', AdminCalls>>;
  /** The platform owner's coding agent, by the level of its login. */
  readonly staffAgent: Readonly<Record<'read_only' | 'administer', AdminCalls>>;
  /** Anyone at all: a caller of the pipeline of a server. */
  caller(caller: ApiCaller & { server: 'main' }): MainCalls;
  adminCaller(caller: ApiCaller & { server: 'admin' }): AdminCalls;
  /** The rows of `audit_log` that calls of one operation left. */
  audit(operation: string): Promise<Selectable<AuditLog>[]>;
  /** The events of an organization, first to last. Null: the platform's own. */
  events(orgId?: string | null): Promise<Selectable<Events>[]>;
  /** One row as it stands, whoever it belongs to. */
  find<Name extends keyof DB>(table: Name, id: string): Promise<Selectable<DB[Name]> | undefined>;
  /** The owner of Codonic, or of the platform, says yes to a request that waits. */
  approve(approvalId: string, server?: Server): Promise<void>;
  /** Runs what was approved, as the worker does after a yes. */
  runApproved(approvalId: string, server?: Server): Promise<Answer<unknown>>;
  /** The main server once more, over the same database and fakes, with other parts: for the worker. */
  another(parts: Partial<Parts>): Promise<Api>;
  close(): Promise<void>;
}

export interface TestFakes extends FakePorts {
  readonly providers: Readonly<Record<'anthropic' | 'gemini', FakeModelProvider>>;
}

/** The two files of keys, as `readMasterKeys` and the passes want them. */
export const testKeys = {
  MASTER_KEY_FILE: Buffer.alloc(32, 'the master key of a test').toString('base64'),
  PASS_SIGNING_KEY_FILE: Buffer.alloc(32, 'the pass key of a test').toString('base64'),
};

/** An `inject` with the form of `fetch`, so that the typed client runs against the server in memory. */
function fetchOf(server: TestServer, cookie: string): typeof fetch {
  return async (url, init = {}) => {
    const { pathname, search } = new URL(String(url));
    const response = await server.http.inject({
      method: (init.method ?? 'GET') as 'GET' | 'POST',
      url: `${pathname}${search}`,
      headers: {
        ...(init.headers as Record<string, string>),
        cookie: `${sessionCookie(server.api.server)}=${cookie}`,
        origin: server.api.config.appOrigin,
      },
      ...(init.body == null ? {} : { payload: String(init.body) }),
    });
    return new Response(response.payload, {
      status: response.statusCode,
      headers: { 'x-request-id': String(response.headers['x-request-id']) },
    });
  };
}

export async function createTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  process.env.RELEASE ??= 'test';
  const clock = createTestClock();
  const ids = createTestIds(7);
  const database = await createTestDatabase({ clock });
  // The people and the logins of every test have the same ids, and all tests share one Redis.
  const redis = new Redis(redisUrl, { lazyConnect: true, keyPrefix: `${database.name}:` });
  try {
    const { build } = await seedWorld(database.owner, clock);
    // Without the day-one data: a test makes the places, the knowledge and the suites it speaks of.
    await runSeeds({ connectionString: database.url, clock, before: 60 });
    const fakes: TestFakes = {
      ...createFakePorts({ clock, ids }),
      providers: {
        anthropic: createFakeModelProvider({ id: 'anthropic', clock }),
        gemini: createFakeModelProvider({ id: 'gemini', clock }),
      },
    };
    const watch = watched(options.log ?? silentLog);
    const noNetwork = () => Promise.reject(new Error('A test reaches no network'));
    // What a connector reaches. A plain error reads as "unavailable", and the connector then waits on the test's
    // clock, which stands still while a job runs. This is the answer for an address that is not public: no second try.
    const noOutside = () =>
      Promise.reject(Object.assign(new Error('A test reaches no network'), { code: 'BLOCKED_ADDRESS' }));
    // The two that reach outside the platform by themselves.
    const faked = new Set<JoinedPort>(['files', 'browser', ...(options.fake ?? [])]);
    const real = (Object.keys(portFolders) as JoinedPort[]).filter((name) => !faked.has(name));

    async function assembled(server: Server, more: Partial<Parts> = {}): Promise<Api> {
      const secrets: Record<string, string> = {
        DATABASE_URL_FILE: database.url,
        REDIS_URL_FILE: redisUrl,
        ...testKeys,
        ...options.secrets,
      };
      const environment = { ...testEnvironment(server), ...options.environment };
      const names = new Map(Object.entries(environment).map(([name, path]) => [path, name]));
      const config = readConfig(
        environment,
        (path) => secrets[names.get(path) ?? ''] ?? `the text of ${path}`,
      );
      const ports = { ...fakes.ports, ...more.ports };
      const parts: Parts = {
        server,
        config,
        database: server === 'main' ? database.api : database.admin,
        redis,
        clock,
        ids,
        log: watch.log,
        fetch: options.fetch ?? noNetwork,
        outside: options.outside ?? noOutside,
        providers: Object.values(fakes.providers),
        ...more,
        ports,
      };
      const loaded = await loadPorts(parts, real);
      Object.assign(ports, loaded, options.ports);
      if (!faked.has('release') && !faked.has('autonomy') && options.ports?.release === undefined) {
        const { release, autonomy } = ports;
        Object.assign(ports, fakes.release.watching({ release, autonomy }));
      }
      // A fake has what the port's contract names, and no more.
      return assemble({
        ...parts,
        ports: ports as WholePorts,
        loaders: await (options.loaders ?? groupLoaders)(server),
      });
    }
    async function serverOf(server: Server): Promise<TestServer> {
      const api = await assembled(server);
      const http = await createServer(api, options.plugins ?? []);
      await http.ready();
      return { api, http };
    }
    const servers = { main: await serverOf('main'), admin: await serverOf('admin') };

    function page(server: Server, identityId: string) {
      const client = createApiClient({
        server: server as 'main',
        baseUrl: servers[server].api.config.apiOrigin,
        fetch: fetchOf(servers[server], sessionOf(identityId)),
        newKey: () => ids.next(),
      });
      return calls((name, input, { key, confirm }) =>
        client
          .call(name as MainOperationName, input as never, {
            ...(key === undefined ? {} : { idempotencyKey: key }),
            ...(confirm === undefined ? {} : { confirm }),
          })
          .catch((error: unknown) => {
            if (error instanceof ApiFault && error.status === 500) throw watch.fault();
            throw error;
          }),
      );
    }
    const inside = (server: Server, find: () => Promise<ApiCaller>) =>
      calls(async (operation, input, { key, confirm }) =>
        servers[server].api.pipeline.call({
          operation,
          input,
          caller: await find(),
          confirm,
          idempotencyKey: key ?? ids.next(),
        }),
      );
    const agent = (server: Server, identityId: string, level: AgentLevel) =>
      inside(server, () =>
        servers[server].api.identify({ kind: 'token', value: tokenOf(identityId, level) }),
      );
    const runs = new Map<string, Promise<unknown>>();
    /** What an agent writes names its run, so there is one. */
    function runOf(type: AgentTypeKey, id: string, productId: string | null): Promise<unknown> {
      let made = runs.get(id);
      if (made === undefined) {
        made = build.row('runs', {
          id,
          org_id: codonic.id,
          agent_type: type,
          product_id: productId,
          trigger: 'event',
          state: 'running',
          budget_micros: 1_000_000,
          max_steps: 40,
        });
        runs.set(id, made);
      }
      return made;
    }
    const look = <Result>(work: (trx: Trx) => Promise<Result>): Promise<Result> =>
      database.owner.transaction({ kind: 'job', app: 'app' }, work, { readOnly: true });
    const main = (made: ReturnType<typeof calls>) => made as unknown as MainCalls;
    const admin = (made: ReturnType<typeof calls>) => made as unknown as AdminCalls;
    const { dana, omar, lin, sam, ravi } = people;

    return {
      database,
      owner: database.owner,
      build,
      clock,
      fakes,
      main: servers.main,
      admin: servers.admin,
      as: {
        owner: main(page('main', dana.identityId)),
        admin: main(page('main', omar.identityId)),
        member: main(page('main', lin.identityId)),
        viewer: main(page('main', sam.identityId)),
      },
      other: main(page('main', ravi.identityId)),
      agent: {
        read_only: main(agent('main', dana.identityId, 'read_only')),
        operate: main(agent('main', dana.identityId, 'operate')),
        administer: main(agent('main', dana.identityId, 'administer')),
      },
      otherAgent: main(agent('main', ravi.identityId, 'administer')),
      platformAgent(type, { productId = null, runId } = {}) {
        const id = runId ?? fixedId('run', `${type} ${productId}`);
        return main(
          inside('main', async () => {
            if (runId === undefined) await runOf(type, id, productId);
            return {
              kind: 'platform_agent',
              server: 'main',
              channel: null,
              orgId: codonic.id,
              agentType: type,
              runId: id,
              productId,
              operations: new Set<string>(agentOperations(type)),
            };
          }),
        );
      },
      job: (kind) =>
        main(
          inside('main', async () => ({
            kind: 'job',
            server: 'main',
            channel: null,
            orgId: codonic.id,
            jobKind: kind,
          })),
        ),
      staff: {
        owner: admin(page('admin', staff.owner.identityId)),
        admin: admin(page('admin', staff.admin.identityId)),
        scoped: admin(page('admin', staff.scoped.identityId)),
        support: admin(page('admin', staff.support.identityId)),
      },
      staffAgent: {
        read_only: admin(agent('admin', staff.owner.identityId, 'read_only')),
        administer: admin(agent('admin', staff.owner.identityId, 'administer')),
      },
      caller: (caller) => main(inside('main', async () => caller)),
      adminCaller: (caller) => admin(inside('admin', async () => caller)),
      audit: (operation) =>
        look((trx) => trx.selectFrom('audit_log').selectAll().where('operation', '=', operation).execute()),
      events: (orgId = codonic.id) =>
        look((trx) =>
          trx
            .selectFrom('events')
            .selectAll()
            .where('org_id', orgId === null ? 'is' : '=', orgId)
            .orderBy('number')
            .execute(),
        ),
      find: <Name extends keyof DB>(table: Name, id: string) =>
        look(async (trx) => {
          const row = await trx
            .selectFrom(table as 'facts')
            .selectAll()
            .where('id', '=', id)
            .executeTakeFirst();
          return row as unknown as Selectable<DB[Name]> | undefined;
        }),
      async approve(approvalId, server = 'main') {
        const { api } = servers[server];
        const { identityId } = server === 'main' ? people.dana : staff.owner;
        const caller = await api.identify({ kind: 'session', value: sessionOf(identityId) });
        const orgId = server === 'main' ? codonic.id : null;
        if (caller.kind !== 'person') throw new Error('The session is not that of a person');
        const { ports, config } = api;
        await api.database.transaction(databaseCaller(caller, orgId), async (trx) => {
          const jobs = ports.jobs;
          const call: PortCall<Trx> = {
            ...jobCall({ trx, jobKind: 'release.second_reader', orgId, clock, ids, jobs, server }),
            caller,
            operation: 'approval.give',
            emit: (event) => writeEvent({ trx, caller, operation: 'approval.give', orgId, jobs }, event),
          };
          if (server === 'admin') {
            await approvePlatform(call, { approval_id: approvalId });
            return;
          }
          const { payload_hash: fingerprint } = await trx
            .selectFrom('approvals')
            .select('payload_hash')
            .where('id', '=', approvalId)
            .executeTakeFirstOrThrow();
          await giveApproval(deskFor(call, ports.machines, config.hard), {
            approval_id: approvalId,
            fingerprint,
          });
        });
      },
      runApproved: (approvalId, server = 'main') =>
        servers[server].api.pipeline.runApproved(
          {
            kind: 'job',
            server,
            channel: null,
            orgId: server === 'main' ? codonic.id : null,
            jobKind: 'release.second_reader',
          },
          approvalId,
        ),
      another: (parts) => assembled('main', parts),
      async close() {
        await servers.main.http.close();
        await servers.admin.http.close();
        redis.disconnect();
        await database.drop();
      },
    };
  } catch (error) {
    redis.disconnect();
    await database.drop();
    throw error;
  }
}
