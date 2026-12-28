/** The composition root of both servers: the one place where the real adapters are made. */
import { isBuiltContract, type Server } from '@superseo/api-contract/ops';
import type { Ports } from '@superseo/api-contract/ports';
import { type Clock, type IdSource, randomIds, systemClock } from '@superseo/api-contract/primitives';
import { loadConnectors, missingAdapters } from '@superseo/connectors';
import { createDatabase, type Database, type Trx } from '@superseo/db';
import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { createJobs } from './adapters/jobs.ts';
import { createRates } from './adapters/rates.ts';
import type { Config } from './config.ts';
import type { Log } from './log.ts';
import { createLog } from './log-writer.ts';
import { createIdentify } from './pipeline/identify.ts';
import { createRouteTable, type GroupLoaders } from './pipeline/routes.ts';
import { createPipeline } from './pipeline/run.ts';
import type { WholePorts } from './ports.ts';
import { createSecurityNotes } from './security-notes.ts';
import { createServer } from './server/create.ts';
import { registerUnbuilt } from './server/operations.ts';
import type { Api, JoinedPort, Plugin } from './wiring/define.ts';
import { loadPlugins, loadPorts, refuseUnbuilt, startsUnbuilt, unservedRoutes } from './wiring/load.ts';

/** Only the route table of this server is read. */
export const groupLoaders = async (server: Server): Promise<GroupLoaders> =>
  server === 'main'
    ? (await import('./routes/main/index.generated.ts')).mainRouteLoaders
    : (await import('./routes/admin/index.generated.ts')).adminRouteLoaders;

export interface AssembleOptions {
  readonly config: Config;
  readonly database: Database;
  readonly redis: Redis;
  readonly clock: Clock;
  readonly ids: IdSource;
  readonly log: Log;
  readonly fetch: typeof fetch;
  readonly loaders: GroupLoaders;
  readonly ports: WholePorts;
}

/** Puts a server together from parts. The programs give it real ones, and a test gives it fakes. */
export function assemble(options: AssembleOptions): Api {
  const { config, database, clock, ids, log, ports, loaders } = options;
  const { server } = config;
  const routes = createRouteTable(server, loaders);
  const pipeline = createPipeline({
    server,
    origin: config.appOrigin,
    routes,
    database,
    ports,
    clock,
    ids,
    hard: config.hard,
    log,
  });
  return {
    server,
    config,
    database,
    redis: options.redis,
    clock,
    ids,
    log,
    fetch: options.fetch,
    ports,
    routes,
    pipeline,
    identify: createIdentify({ server, database, clock }),
  };
}

export interface Program {
  readonly api: Api;
  readonly plugins: readonly Plugin[];
  close(): Promise<void>;
}

/** Everything but the listening. It throws when a part is missing, so that a server that starts is whole. */
export async function compose(config: Config): Promise<Program> {
  const clock = systemClock;
  const ids = randomIds;
  const { server } = config;
  let database: Database | undefined;
  const notes = createSecurityNotes({ server, clock, database: () => database, log: () => log });
  const log: Log = createLog({
    level: config.values.LOG_LEVEL,
    clock,
    fields: {
      server,
      service: config.values.OTEL_SERVICE_NAME ?? (server === 'main' ? 'superseo-api' : 'superseo-admin-api'),
      release: config.values.RELEASE,
    },
    onSecret: () => void notes.note('secret_in_log'),
  });
  if (server === 'main') {
    const missing = missingAdapters(await loadConnectors());
    refuseUnbuilt({ config, log }, 'The main server', 'the provider adapters', missing);
  }
  const opened = createDatabase({
    connectionString: config.secret('DATABASE_URL_FILE'),
    role: server === 'main' ? 'superseo_api' : 'superseo_admin',
    clock,
  });
  database = opened;
  const redis = new Redis(config.secret('REDIS_URL_FILE'), { lazyConnect: true, maxRetriesPerRequest: 3 });
  redis.on('error', (error) => log.error({ error }, 'Redis'));
  const close = async () => {
    redis.disconnect();
    await opened.close();
  };
  try {
    const ports: { -readonly [Name in keyof Ports<Trx>]?: Ports<Trx>[Name] } = {
      jobs: createJobs(),
      rates: createRates({ redis, clock }),
    };
    const parts = {
      server,
      config,
      database: opened,
      redis,
      clock,
      ids,
      log,
      fetch,
      ports: ports as Ports<Trx>,
    };
    const joined: Pick<Ports<Trx>, JoinedPort> = await loadPorts(parts);
    Object.assign(ports, joined);
    const api = assemble({ ...parts, ports: ports as WholePorts, loaders: await groupLoaders(server) });
    const found = await loadPlugins(server);
    return { api, plugins: found.map(({ plugin }) => plugin), close };
  } catch (error) {
    await close();
    throw error;
  }
}

/** The HTTP server of a program, ready to listen. It throws when an operation or an address is unbuilt. */
export async function serve(program: Program): Promise<FastifyInstance> {
  const { api, plugins } = program;
  const unserved = unservedRoutes(
    api.server,
    plugins.map((plugin) => ({ plugin })),
  );
  if (unserved.length > 0 && !startsUnbuilt(api.config)) {
    throw new Error(`Nothing serves ${unserved.join(', ')}`);
  }
  const unbuilt = (await api.routes.loadAll())
    .filter(({ contract, handler }) => 'unbuilt' in handler || !isBuiltContract(contract))
    .map(({ entry }) => entry.name);
  refuseUnbuilt(api, `The ${api.server} server`, 'the operations', unbuilt);
  const app = await createServer(api, plugins);
  if (unserved.length > 0) {
    api.log.warn({ routes: unserved }, 'The server starts without routes that nobody has built');
    registerUnbuilt(app, unserved);
  }
  await app.ready();
  return app;
}
