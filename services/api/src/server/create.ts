/** The HTTP server of one route table. */
import { openApiDocument } from '@superseo/api-contract/openapi';
import { isClosedAddress } from '@superseo/guardrails/browser';
import fastify, { type FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { createSecurityNotes } from '../security-notes.ts';
import type { Api, Plugin } from '../wiring/define.ts';
import { registerFaults, registerOperations } from './operations.ts';
import { guardResponses } from './security.ts';

/** 2 MB: the longest text that an operation takes. Files go to the file store by their own link. */
const bodyLimit = 2 * 1024 * 1024;

export async function createServer(api: Api, plugins: readonly Plugin[]): Promise<FastifyInstance> {
  const app = fastify({
    logger: false,
    bodyLimit,
    // Caddy stands in front, on the same machine or the same private network.
    trustProxy: ['loopback', 'uniquelocal'],
    genReqId: () => api.ids.next(),
  });
  guardResponses(app, api.config.appOrigin);
  registerFaults(app, api);
  app.addHook('onRequest', async (request, reply) => {
    reply.header('x-request-id', request.id);
  });

  if (api.server === 'admin') {
    // The edge serves the admin names in the private network alone and drops every other caller (25 section 4). One
    // that comes from the internet all the same means that both of its locks are open. It gets nothing here.
    const notes = createSecurityNotes({
      server: api.server,
      clock: api.clock,
      database: () => api.database,
      log: () => api.log,
    });
    app.addHook('onRequest', async (request, reply) => {
      if (isClosedAddress(request.ip)) return;
      await notes.note('admin_name_public');
      return reply.code(404).send();
    });
  }

  app.get('/healthz', async () => ({ status: 'ok' }));
  app.get('/readyz', async (_request, reply) => {
    const [database, redis] = await Promise.all([
      works(() =>
        api.database.transaction(
          { kind: 'job', app: api.server === 'main' ? 'app' : 'admin' },
          (trx) => sql`select 1`.execute(trx),
          { readOnly: true },
        ),
      ),
      works(() => api.redis.ping()),
    ]);
    return reply.code(database && redis ? 200 : 503).send({ database, redis });
  });
  app.get('/version', async () => ({ release: api.config.values.RELEASE, server: api.server }));
  app.get('/v1/openapi.json', async (_request, reply) =>
    reply.type('application/json').send(await openApiDocument(api.server)),
  );

  registerOperations(app, api);
  for (const plugin of plugins) await app.register(async (scope) => plugin.register(scope, api));
  return app;
}

async function works(check: () => Promise<unknown>): Promise<boolean> {
  try {
    await check();
    return true;
  } catch {
    return false;
  }
}
