/** The HTTP server of one route table. */
import { openApiDocument } from '@superseo/api-contract/openapi';
import {
  type OtelSpan,
  type OtelTracer,
  parseTraceparent,
  SPAN_KIND_SERVER,
  SPAN_STATUS_ERROR,
  SPAN_STATUS_OK,
} from '@superseo/api-contract/primitives';
import { isClosedAddress } from '@superseo/guardrails/browser';
import fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { createSecurityNotes } from '../security-notes.ts';
import { apiTracerOf, attachApiTracer, createApiTracer, runWithApiSpan } from '../telemetry/index.ts';
import type { Api, Plugin } from '../wiring/define.ts';
import {
  type ApiMetrics,
  apiMetricsOf,
  checkReady,
  createApiMetrics,
  EXCLUDED_REQUEST_PATHS,
  getRequestMeta,
  outcomeOf,
  shouldMeasureDuration,
  traceIdOf,
} from './metrics.ts';
import { registerFaults, registerOperations } from './operations.ts';
import { createTrustedProxy } from './proxy.ts';
import { guardResponses } from './security.ts';

/** 2 MB: the longest text that an operation takes. Files go to the file store by their own link. */
const bodyLimit = 2 * 1024 * 1024;
/** Matches Caddy's `read_body 60s`. Governs request receipt only, not long-lived SSE/WebSocket responses. */
const requestTimeout = 60_000;

export interface CreateServerOptions {
  readonly metrics?: ApiMetrics;
  readonly tracer?: OtelTracer;
}

export async function createServer(
  api: Api,
  plugins: readonly Plugin[],
  options: CreateServerOptions = {},
): Promise<FastifyInstance> {
  const metrics =
    options.metrics ?? apiMetricsOf(api) ?? createApiMetrics({ release: api.config.values.RELEASE });
  const tracer = options.tracer ?? apiTracerOf(api) ?? createApiTracer(api);
  attachApiTracer(api, tracer);
  const service = api.server === 'main' ? 'api' : 'admin-api';
  const requestSpans = new WeakMap<FastifyRequest, OtelSpan>();
  const proxy = createTrustedProxy({ clock: api.clock });
  await proxy.refresh();
  // Test apps share a controllable TestClock; avoid registering background waiters that pause unawaited advance().
  if (api.config.values.RELEASE !== 'test') proxy.startBackgroundRefresh();
  const app = fastify({
    logger: false,
    bodyLimit,
    requestTimeout,
    trustProxy: proxy.trustProxy,
    genReqId: () => api.ids.next(),
  });
  app.addHook('onClose', async () => {
    proxy.stop();
    await tracer.close();
  });
  guardResponses(app, api.config.appOrigin);
  registerFaults(app, api);
  app.addHook('onRequest', (request, reply, done) => {
    reply.header('x-request-id', request.id);
    const pathname = request.url.split('?', 1)[0] ?? '';
    if (!tracer.enabled || EXCLUDED_REQUEST_PATHS.has(pathname)) {
      done();
      return;
    }
    const span = tracer.startSpan(`HTTP ${request.method}`, {
      kind: SPAN_KIND_SERVER,
      parent: parseTraceparent(request.headers.traceparent),
      attributes: {
        'http.request.method': request.method,
        'superseo.request_id': request.id,
      },
    });
    requestSpans.set(request, span);
    runWithApiSpan(span, request.id, done);
  });
  app.addHook('onResponse', async (request, reply) => {
    const pathname = request.url.split('?', 1)[0] ?? '';
    const isHealth = EXCLUDED_REQUEST_PATHS.has(pathname);
    const outcome = outcomeOf(reply.statusCode);
    const elapsedMs = Math.max(0, reply.elapsedTime);
    if (!isHealth) {
      metrics.recordRequest(outcome);
      if (
        shouldMeasureDuration(
          pathname,
          request.routeOptions.url,
          reply.getHeader('content-type'),
          reply.raw.getHeader('content-type'),
        )
      ) {
        metrics.recordDuration(elapsedMs / 1000);
      }
    }
    const meta = getRequestMeta(request);
    const span = requestSpans.get(request);
    if (span !== undefined) {
      // Matched route pattern only; never raw URLs, query strings, headers, emails, or bodies.
      const route = request.routeOptions.url ?? '/unmatched';
      span.updateName(`${request.method} ${route}`);
      span.setAttributes({
        'http.route': route,
        'http.response.status_code': reply.statusCode,
        'superseo.request_id': request.id,
        'superseo.outcome': outcome,
        ...(meta?.orgId == null ? {} : { 'superseo.org_id': meta.orgId }),
        ...(meta?.callerKind == null ? {} : { 'superseo.caller_kind': meta.callerKind }),
        ...(meta?.operation == null ? {} : { 'superseo.operation': meta.operation }),
      });
      span.setStatus(reply.statusCode >= 500 ? SPAN_STATUS_ERROR : SPAN_STATUS_OK);
      span.end();
    }
    // Log ids, route patterns and outcomes only — never raw URLs, query strings, headers, emails or bodies.
    const fields = {
      service,
      release: api.config.values.RELEASE,
      request_id: request.id,
      trace_id: span?.context?.traceId ?? traceIdOf(request.headers.traceparent),
      org_id: meta?.orgId ?? null,
      caller_kind: meta?.callerKind ?? null,
      operation: meta?.operation ?? request.routeOptions.url ?? null,
      method: request.method,
      status_code: reply.statusCode,
      outcome,
      ms: Math.round(elapsedMs),
    };
    if (isHealth) api.log.debug(fields, 'request');
    else if (outcome === 'failed') api.log.error(fields, 'request');
    else api.log.info(fields, 'request');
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
    const ready = await checkReady(api);
    return reply.code(ready.database && ready.redis ? 200 : 503).send(ready);
  });
  app.get('/version', async () => ({ release: api.config.values.RELEASE, server: api.server }));
  app.get('/v1/openapi.json', async (_request, reply) =>
    reply.type('application/json').send(await openApiDocument(api.server)),
  );

  registerOperations(app, api);
  for (const plugin of plugins) await app.register(async (scope) => plugin.register(scope, api));
  return app;
}
