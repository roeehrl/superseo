/**
 * OpenTelemetry request & operation tracing tests:
 * - Local mock OTLP/HTTP `/v1/traces` collector
 * - Incoming `traceparent` continuity across HTTP request -> operation spans
 * - `superseo.org_id` attribution on operation and request spans
 * - Strict privacy allowlist and status/secret redaction
 * - Non-throwing handling of 503 and connection refused
 * - Config validation for optional `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_SERVICE_NAME`
 */
import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { codonic, createTestApp, people, type TestApp, testEnvironment } from '@superseo/api/testing';
import { operation } from '@superseo/api-contract/ops';
import {
  createOtelTracer,
  formatTraceparent,
  OTEL_ALLOWED_ATTRIBUTES,
  parseTraceparent,
  redactStatusMessage,
  SPAN_KIND_INTERNAL,
  SPAN_STATUS_ERROR,
} from '@superseo/api-contract/primitives';
import { sessionOf } from '@superseo/testing/world';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { ConfigError, readConfig } from '../../src/config.ts';
import type { WriteContext } from '../../src/context.ts';
import type { Log, LogFields } from '../../src/log.ts';
import { createRouteTable } from '../../src/pipeline/routes.ts';
import { createPipeline } from '../../src/pipeline/run.ts';
import { createServer } from '../../src/server/create.ts';
import { attachPipelineTracer } from '../../src/telemetry/index.ts';

interface OtlpAttr {
  readonly key: string;
  readonly value: {
    readonly stringValue?: string;
    readonly intValue?: string;
    readonly doubleValue?: number;
    readonly boolValue?: boolean;
  };
}

interface OtlpSpan {
  readonly traceId: string;
  readonly spanId: string;
  readonly parentSpanId?: string;
  readonly name: string;
  readonly kind: number;
  readonly startTimeUnixNano: string;
  readonly endTimeUnixNano: string;
  readonly attributes: readonly OtlpAttr[];
  readonly status: { readonly code: number; readonly message?: string };
}

interface OtlpBatch {
  readonly resourceSpans: readonly {
    readonly resource: { readonly attributes: readonly OtlpAttr[] };
    readonly scopeSpans: readonly {
      readonly scope: { readonly name: string };
      readonly spans: readonly OtlpSpan[];
    }[];
  }[];
}

const attrMap = (attrs: readonly OtlpAttr[]): Record<string, string | number | boolean | undefined> =>
  Object.fromEntries(
    attrs.map(({ key, value }) => [
      key,
      value.stringValue ??
        (value.intValue !== undefined ? Number(value.intValue) : (value.doubleValue ?? value.boolValue)),
    ]),
  );

function captureLog(): { log: Log; entries: { level: string; fields: LogFields; message: string }[] } {
  const entries: { level: string; fields: LogFields; message: string }[] = [];
  const push = (level: string) => (fields: LogFields, message: string) => {
    entries.push({ level, fields, message });
  };
  return {
    log: { debug: push('debug'), info: push('info'), warn: push('warn'), error: push('error') },
    entries,
  };
}

async function startMockCollector(mode: () => number = () => 200) {
  const batches: OtlpBatch[] = [];
  const paths: string[] = [];
  const server = createHttpServer((req: IncomingMessage, res: ServerResponse) => {
    paths.push(req.url ?? '');
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const code = mode();
      if (code >= 200 && code < 300) {
        batches.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as OtlpBatch);
      }
      res.writeHead(code, { 'content-type': 'application/json' }).end('{}');
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    endpoint: `http://127.0.0.1:${port}`,
    port,
    batches,
    paths,
    spans: () =>
      batches.flatMap((batch) => batch.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans))),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('api OTEL config validation', () => {
  const read = (path: string) => `secret-${path}`;

  test('accepts unset, empty, and valid http/https endpoints with optional service name', () => {
    const base = testEnvironment('main');
    expect(readConfig(base, read).values.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
    expect(
      readConfig({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: '', OTEL_SERVICE_NAME: '' }, read).values
        .OTEL_EXPORTER_OTLP_ENDPOINT,
    ).toBeUndefined();
    const configured = readConfig(
      {
        ...base,
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://tracing:4318',
        OTEL_SERVICE_NAME: 'custom-api',
      },
      read,
    );
    expect(configured.values.OTEL_EXPORTER_OTLP_ENDPOINT).toBe('http://tracing:4318');
    expect(configured.values.OTEL_SERVICE_NAME).toBe('custom-api');
  });

  test('rejects invalid schemes, userinfo, queries, and fragments in OTEL_EXPORTER_OTLP_ENDPOINT', () => {
    const base = testEnvironment('main');
    for (const bad of [
      'ftp://tracing:4318',
      'http://user:pass@tracing:4318',
      'https://token@tracing:4318',
      'http://tracing:4318?key=abc',
      'http://tracing:4318#frag',
      'not-a-url',
    ]) {
      expect(() => readConfig({ ...base, OTEL_EXPORTER_OTLP_ENDPOINT: bad }, read)).toThrow(ConfigError);
    }
  });
});

describe('api request & operation tracing', () => {
  let collector: Awaited<ReturnType<typeof startMockCollector>>;
  let testApp: TestApp;
  let http: FastifyInstance;
  let tracer: ReturnType<typeof createOtelTracer>;
  const captured = captureLog();

  beforeAll(async () => {
    collector = await startMockCollector();
    testApp = await createTestApp({ environment: { OTEL_EXPORTER_OTLP_ENDPOINT: collector.endpoint } });
    tracer = createOtelTracer({
      endpoint: collector.endpoint,
      serviceName: 'superseo-api',
      serviceVersion: '1.2.3-test',
      clock: testApp.clock,
      scopeName: 'superseo.api',
      onError(error) {
        captured.log.warn({ error: error.message, status: error.status }, 'OTLP trace export failed');
      },
    });
    http = await createServer(testApp.main.api, [], { tracer });
    await http.ready();
  });

  afterAll(async () => {
    await http?.close();
    await testApp?.close();
    await collector?.close();
  });

  test('propagates incoming traceparent across HTTP request -> operation spans with org attribution', async () => {
    const traceId = '4bf92f3577b34da6a3ce929d0e0e4736';
    const parentSpanId = '00f067aa0ba902b7';
    const incomingTraceparent = `00-${traceId}-${parentSpanId}-01`;
    const cookie = `__Host-superseo_session=${sessionOf(people.dana.identityId)}`;
    const plantedSecret = 'sk-ant-secretvalue1234567890abcdef';
    const plantedEmail = 'private-user@example.com';

    const response = await http.inject({
      method: 'GET',
      url: `/v1/settings/get?token=${plantedSecret}&email=${plantedEmail}`,
      headers: {
        cookie,
        traceparent: incomingTraceparent,
        authorization: `Bearer ${plantedSecret}`,
      },
    });
    expect([200, 400, 401]).toContain(response.statusCode);
    await http.inject({
      method: 'GET',
      url: '/v1/settings/get',
      headers: { cookie, traceparent: incomingTraceparent },
    });
    // Health endpoint stays untraced to avoid noise.
    await http.inject({ method: 'GET', url: '/healthz', headers: { traceparent: incomingTraceparent } });

    await tracer.flush();
    expect(collector.paths.every((path) => path === '/v1/traces')).toBe(true);

    const firstBatch = collector.batches[0];
    expect(firstBatch).toBeDefined();
    const resourceAttrs = attrMap(firstBatch?.resourceSpans[0]?.resource.attributes ?? []);
    expect(resourceAttrs['service.name']).toBe('superseo-api');
    expect(resourceAttrs['service.version']).toBe('1.2.3-test');

    const spans = collector.spans();
    expect(spans.some((span) => span.name.includes('/healthz'))).toBe(false);

    const reqSpan = spans.find(
      (span) => span.kind === 2 && attrMap(span.attributes)['http.response.status_code'] === 200,
    );
    const opSpan = spans.find(
      (span) =>
        span.kind === 1 &&
        attrMap(span.attributes)['superseo.operation'] === 'settings.get' &&
        attrMap(span.attributes)['superseo.outcome'] === 'ok',
    );
    expect(reqSpan).toBeDefined();
    expect(opSpan).toBeDefined();
    expect(reqSpan?.traceId).toBe(traceId);
    expect(reqSpan?.parentSpanId).toBe(parentSpanId);
    expect(opSpan?.traceId).toBe(traceId);
    expect(opSpan?.parentSpanId).toBe(reqSpan?.spanId);

    const reqAttrs = attrMap(reqSpan?.attributes ?? []);
    expect(reqAttrs['http.request.method']).toBe('GET');
    expect(reqAttrs['http.route']).toBe('/v1/settings/get');
    expect(reqAttrs['superseo.request_id']).toBeTruthy();
    expect(reqAttrs['superseo.org_id']).toBe(codonic.id);

    const opAttrs = attrMap(opSpan?.attributes ?? []);
    expect(opAttrs['superseo.org_id']).toBe(codonic.id);
    expect(opAttrs['superseo.caller_kind']).toBe('person');
    expect(opAttrs['superseo.effect']).toBe('READ');
    expect(opAttrs['superseo.outcome']).toBe('ok');
    expect(opAttrs['superseo.request_id']).toBe(reqAttrs['superseo.request_id']);
    expect(typeof opAttrs['db.duration_ms']).toBe('number');

    const serialized = JSON.stringify(collector.batches);
    expect(serialized).not.toContain(plantedSecret);
    expect(serialized).not.toContain(plantedEmail);
    expect(serialized).not.toContain('token=');
    for (const span of spans) {
      for (const attr of span.attributes) {
        expect(OTEL_ALLOWED_ATTRIBUTES.has(attr.key), `unexpected attr ${attr.key}`).toBe(true);
      }
    }
  });

  test('drops non-allowlisted attributes and redacts secrets/emails/URLs from status messages', async () => {
    const rawSecret = 'sk-ant-supersecretkey9876543210';
    const rawEmail = 'leak@customer.example';
    const rawUrl = 'https://api.example.com/v1/resource?api_key=abc123&foo=bar';
    const span = tracer.startSpan('operation secret.check', {
      kind: SPAN_KIND_INTERNAL,
      attributes: {
        'superseo.operation': 'settings.get',
        'superseo.org_id': codonic.id,
        'http.request.body': `{"secret":"${rawSecret}"}`,
        'db.statement': 'SELECT * FROM users WHERE email = $1',
        'enduser.email': rawEmail,
        'url.full': rawUrl,
      },
    });
    span.setAttribute('http.header.authorization', `Bearer ${rawSecret}`);
    span.setStatus(
      SPAN_STATUS_ERROR,
      `Failed for ${rawEmail} calling ${rawUrl} with Bearer ${rawSecret} ${'x'.repeat(250)}`,
    );
    span.end();
    await tracer.flush();

    const found = collector.spans().find((item) => item.name === 'operation secret.check');
    expect(found).toBeDefined();
    expect(found?.attributes.map((a) => a.key).sort()).toEqual(['superseo.operation', 'superseo.org_id']);
    expect(found?.status.code).toBe(SPAN_STATUS_ERROR);
    expect(found?.status.message).toBeDefined();
    expect((found?.status.message ?? '').length).toBeLessThanOrEqual(200);
    expect(found?.status.message).not.toContain(rawSecret);
    expect(found?.status.message).not.toContain(rawEmail);
    expect(found?.status.message).not.toContain('api_key=abc123');
    expect(found?.status.message).not.toContain('https://');

    const brevoApi = ['xkeysib', `${'0'.repeat(16)}.${'Z'.repeat(6)}`].join('-');
    const brevoSmtp = ['xsmtpsib', `${'a'.repeat(16)}.${'M'.repeat(6)}`].join('-');
    const ageUpper = ['AGE', 'SECRET', 'KEY', '1QQQQQQQQQQQQQQQQQQQQQQQQ'].join('-');
    const ageLower = ['age', 'secret', 'key', '1rrrrrrrrrrrrrrrrrrrrrrrr'].join('-');
    const redacted = redactStatusMessage(
      `brevo=${brevoApi} smtp=${brevoSmtp} age=${ageUpper} age2=${ageLower} token: abcdef123 password: xyz987 api_key: superkey999 token: "quotedval"`,
    );
    for (const leaked of [
      brevoApi,
      brevoSmtp,
      ageUpper,
      ageLower,
      'abcdef123',
      'xyz987',
      'superkey999',
      'quotedval',
    ]) {
      expect(redacted).not.toContain(leaked);
    }
    expect(redacted).toContain('token: [redacted]');
    expect(redacted).toContain('password: [redacted]');
    expect(redacted).toContain('api_key: [redacted]');
    expect(redacted).toContain('token: "[redacted]');
  });

  test('logs API-initiated root trace_id when no incoming traceparent header is sent', async () => {
    const cookie = `__Host-superseo_session=${sessionOf(people.dana.identityId)}`;
    const infoSpy = vi.spyOn(testApp.main.api.log, 'info');
    try {
      const response = await http.inject({
        method: 'GET',
        url: '/v1/settings/get',
        headers: { cookie },
      });
      expect(response.statusCode).toBe(200);
      await tracer.flush();
      const requestId = response.headers['x-request-id'];
      const logEntry = infoSpy.mock.calls.find(
        ([fields, message]) => message === 'request' && fields.request_id === requestId,
      );
      expect(logEntry).toBeDefined();
      const loggedTraceId = logEntry?.[0].trace_id;
      const reqSpan = collector
        .spans()
        .find((span) => span.kind === 2 && attrMap(span.attributes)['superseo.request_id'] === requestId);
      expect(reqSpan).toBeDefined();
      expect(loggedTraceId).toBe(reqSpan?.traceId);
      expect(loggedTraceId).toMatch(/^[\da-f]{32}$/);
    } finally {
      infoSpy.mockRestore();
    }
  });

  test('uses unknown for unregistered operations and strips PostgreSQL details from span status', async () => {
    const api = testApp.main.api;
    const localCollector = await startMockCollector();
    const localTracer = createOtelTracer({
      endpoint: localCollector.endpoint,
      serviceName: 'superseo-api',
      serviceVersion: '1',
      clock: testApp.clock,
      flushIntervalMs: 60_000,
    });
    const pgRoutes = createRouteTable('main', {
      settings: async () => ({
        default: {
          server: 'main',
          group: 'settings',
          contracts: {
            'settings.update': operation({
              input: z.strictObject({}),
              output: z.strictObject({ ok: z.boolean() }),
            }),
          },
          handlers: {
            'settings.update': {
              async run() {
                const dbError = Object.assign(
                  new Error('duplicate key value violates unique constraint "users_email_key"'),
                  {
                    code: '23505',
                    table: 'users',
                    constraint: 'users_email_key',
                    detail: 'Key (email)=(private-row@example.com) already exists.',
                  },
                );
                throw dbError;
              },
            },
          },
        },
      }),
    });
    const pipeline = createPipeline({
      server: 'main',
      origin: api.config.appOrigin,
      routes: pgRoutes,
      database: api.database,
      ports: api.ports,
      clock: api.clock,
      ids: api.ids,
      hard: api.config.hard,
      log: captured.log,
    });
    attachPipelineTracer(pipeline, localTracer);
    const caller = {
      kind: 'person' as const,
      server: 'main' as const,
      name: 'Dana',
      identityId: people.dana.identityId,
      membershipId: people.dana.membershipId,
      orgId: codonic.id,
      role: 'owner' as const,
      channel: 'app' as const,
      sessionId: null,
      scopeOrgIds: null,
      signedInAt: testApp.clock.now(),
    };
    try {
      const untrustedOp = 'evil.unregistered/../../secret';
      const unknownAnswer = await pipeline.call({
        operation: untrustedOp,
        input: {},
        caller,
      });
      expect(unknownAnswer.status).toBe('refused');

      await expect(
        pipeline.call({
          operation: 'settings.update',
          input: {},
          idempotencyKey: 'trace-err-1',
          caller,
        }),
      ).rejects.toThrow();

      await localTracer.flush();
      const spans = localCollector.spans();
      const unknownSpan = spans.find((span) => span.name === 'operation unknown');
      expect(unknownSpan).toBeDefined();
      expect(attrMap(unknownSpan?.attributes ?? [])['superseo.operation']).toBe('unknown');
      expect(JSON.stringify(spans)).not.toContain(untrustedOp);

      const dbErrSpan = spans.find(
        (span) => attrMap(span.attributes)['superseo.operation'] === 'settings.update',
      );
      expect(dbErrSpan?.status.code).toBe(SPAN_STATUS_ERROR);
      expect(dbErrSpan?.status.message).toBe('PostgreSQL 23505 users users_email_key');
    } finally {
      await localTracer.close();
      await localCollector.close();
    }
  });

  test('enforces bounded ring buffer and drops oldest spans without blocking', async () => {
    let releaseFirst: (() => void) | undefined;
    let firstBlocked = true;
    const held: string[] = [];
    const bounded = createOtelTracer({
      endpoint: 'http://127.0.0.1:1',
      serviceName: 'superseo-api',
      serviceVersion: '1',
      maxQueueSize: 3,
      maxBatchSize: 3,
      flushIntervalMs: 60_000,
      fetchImpl: async (_url, init) => {
        held.push(String(init?.body ?? ''));
        if (firstBlocked) {
          firstBlocked = false;
          await new Promise<void>((resolve) => {
            releaseFirst = resolve;
          });
        }
        return new Response('{}', { status: 200 });
      },
    });
    // First 3 spans trigger an in-flight batch; the next 5 overflow capacity=3, dropping span-3 and span-4.
    for (let i = 0; i < 8; i += 1) {
      bounded.startSpan(`span-${i}`).end();
    }
    expect(bounded.queuedCount).toBe(3);
    expect(bounded.droppedCount).toBe(2);
    releaseFirst?.();
    await bounded.close();
    const exportedNames = held.flatMap((raw) => {
      const parsed = JSON.parse(raw) as OtlpBatch;
      return parsed.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans.map((sp) => sp.name)));
    });
    expect(exportedNames).toEqual(['span-0', 'span-1', 'span-2', 'span-5', 'span-6', 'span-7']);
  });

  test('handles 503 and connection refused without throwing and logs a single warning per outage', async () => {
    const errLog = captureLog();
    let status = 503;
    const flaky = await startMockCollector(() => status);
    try {
      const flakyTracer = createOtelTracer({
        endpoint: flaky.endpoint,
        serviceName: 'superseo-api',
        serviceVersion: '1',
        exportTimeoutMs: 500,
        flushIntervalMs: 60_000,
        onError(error) {
          errLog.log.warn({ error: error.message, status: error.status }, 'export failed');
        },
      });
      flakyTracer.startSpan('first').end();
      await expect(flakyTracer.flush()).resolves.toBeUndefined();
      flakyTracer.startSpan('second').end();
      await expect(flakyTracer.flush()).resolves.toBeUndefined();
      expect(errLog.entries).toHaveLength(1);
      expect(errLog.entries[0]?.fields.status).toBe(503);

      // Recovery resets error latch.
      status = 200;
      flakyTracer.startSpan('recovered').end();
      await flakyTracer.flush();
      status = 503;
      flakyTracer.startSpan('second-outage').end();
      await flakyTracer.flush();
      expect(errLog.entries).toHaveLength(2);
      await flakyTracer.close();
    } finally {
      await flaky.close();
    }

    const deadPort = flaky.port;
    const deadTracer = createOtelTracer({
      endpoint: `http://127.0.0.1:${deadPort}`,
      serviceName: 'superseo-api',
      serviceVersion: '1',
      exportTimeoutMs: 500,
      flushIntervalMs: 60_000,
    });
    deadTracer.startSpan('refused').end();
    await expect(deadTracer.flush()).resolves.toBeUndefined();
    await expect(deadTracer.close()).resolves.toBeUndefined();
  });

  test('noop tracer has zero overhead when endpoint is unset', async () => {
    const noop = createOtelTracer({
      endpoint: undefined,
      serviceName: 'superseo-api',
      serviceVersion: '1',
    });
    expect(noop.enabled).toBe(false);
    const span = noop.startSpan('noop', {
      parent: parseTraceparent('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01'),
    });
    expect(span.traceparent).toBeNull();
    expect(span.context).toBeNull();
    span.setAttribute('superseo.org_id', codonic.id);
    span.end();
    await expect(noop.flush()).resolves.toBeUndefined();
    await expect(noop.close()).resolves.toBeUndefined();
  });

  test('propagates _traceparent when pipeline enqueues a job with tracing enabled', async () => {
    const api = testApp.main.api;
    const traceId = '11111111222222223333333344444444';
    const parentSpanId = '5555555566666666';
    const incoming = `00-${traceId}-${parentSpanId}-01`;
    const enqueued: { kind: string; payload: Readonly<Record<string, unknown>> }[] = [];
    const localCollector = await startMockCollector();
    const localTracer = createOtelTracer({
      endpoint: localCollector.endpoint,
      serviceName: 'superseo-api',
      serviceVersion: '1',
      clock: testApp.clock,
      flushIntervalMs: 60_000,
    });
    const customRoutes = createRouteTable('main', {
      settings: async () => ({
        default: {
          server: 'main',
          group: 'settings',
          contracts: {
            'settings.update': operation({
              input: z.strictObject({}),
              output: z.strictObject({ ok: z.boolean() }),
            }),
          },
          handlers: {
            'settings.update': {
              async run(ctx: WriteContext) {
                await ctx.enqueue({ kind: 'data.export', payload: { file_id: 'f-trace' } });
                ctx.unchanged();
                return { ok: true };
              },
            },
          },
        },
      }),
    });
    const pipeline = createPipeline({
      server: 'main',
      origin: api.config.appOrigin,
      routes: customRoutes,
      database: api.database,
      ports: {
        ...api.ports,
        jobs: {
          async add(_trx, job) {
            enqueued.push({ kind: job.kind, payload: job.payload });
          },
        },
      },
      clock: api.clock,
      ids: api.ids,
      hard: api.config.hard,
      log: captured.log,
    });
    attachPipelineTracer(pipeline, localTracer);
    try {
      const answer = await pipeline.call({
        operation: 'settings.update',
        input: {},
        idempotencyKey: 'trace-prop-key-001',
        caller: {
          kind: 'person',
          server: 'main',
          name: 'Dana',
          identityId: people.dana.identityId,
          membershipId: people.dana.membershipId,
          orgId: codonic.id,
          role: 'owner',
          channel: 'app',
          sessionId: null,
          scopeOrgIds: null,
          signedInAt: testApp.clock.now(),
        },
        traceContext: incoming,
      });
      expect(answer.status).toBe('ok');
      await localTracer.flush();
      const opSpan = localCollector.spans()[0];
      expect(opSpan?.traceId).toBe(traceId);
      expect(opSpan?.parentSpanId).toBe(parentSpanId);
      expect(enqueued).toHaveLength(1);
      expect(enqueued[0]?.payload).toEqual({
        org_id: codonic.id,
        file_id: 'f-trace',
        _traceparent: incoming,
      });
      // When no incoming traceparent exists, the active operation span's traceparent is propagated.
      const secondAnswer = await pipeline.call({
        operation: 'settings.update',
        input: {},
        idempotencyKey: 'trace-prop-key-002',
        caller: {
          kind: 'person',
          server: 'main',
          name: 'Dana',
          identityId: people.dana.identityId,
          membershipId: people.dana.membershipId,
          orgId: codonic.id,
          role: 'owner',
          channel: 'app',
          sessionId: null,
          scopeOrgIds: null,
          signedInAt: testApp.clock.now(),
        },
      });
      expect(secondAnswer.status).toBe('ok');
      await localTracer.flush();
      const secondSpan = localCollector.spans()[1];
      expect(secondSpan).toBeDefined();
      expect(enqueued[1]?.payload._traceparent).toBe(
        formatTraceparent({
          version: '00',
          traceId: secondSpan?.traceId ?? '',
          spanId: secondSpan?.spanId ?? '',
          traceFlags: '01',
        }),
      );
    } finally {
      await localTracer.close();
      await localCollector.close();
    }
  });
});

describe('traceContext validation and persistence without OTLP', () => {
  let noOtelApp: TestApp;
  let http: FastifyInstance;

  beforeAll(async () => {
    noOtelApp = await createTestApp();
    http = await createServer(noOtelApp.main.api, []);
    await http.ready();
  });

  afterAll(async () => {
    await http?.close();
    await noOtelApp?.close();
  });

  test('persists valid normalized traceparent and drops invalid traceContext when OTLP is unset', async () => {
    const runStartRoute = noOtelApp.main.api.routes.routes.find((r) => r.entry.name === 'run.start');
    if (runStartRoute === undefined) throw new Error('run.start route not found');
    const cookie = `__Host-superseo_session=${sessionOf(people.dana.identityId)}`;
    const validUpper = '00-4BF92F3577B34DA6A3CE929D0E0E4736-00F067AA0BA902B7-01';
    const validLower = validUpper.toLowerCase();
    const versionFf = 'ff-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    const zeroTrace = '00-00000000000000000000000000000000-00f067aa0ba902b7-01';

    const startHttp = async (traceparent: string | undefined, key: string) => {
      const response = await http.inject({
        method: runStartRoute.method,
        url: runStartRoute.path,
        headers: {
          cookie,
          origin: noOtelApp.main.api.config.appOrigin,
          'x-superseo-app': '1',
          ...(traceparent === undefined ? {} : { traceparent }),
        },
        payload: {
          input: { agent_type: 'researcher', brief: { question: 'trace persistence' } },
          idempotency_key: key,
        },
      });
      expect(response.statusCode, response.payload).toBe(200);
      const runId = response.json()?.data?.run_id as string | undefined;
      expect(runId).toBeTruthy();
      return noOtelApp.find('runs', runId ?? '');
    };

    expect(await startHttp(validUpper, 'http-trace-valid-001')).toMatchObject({
      trace_context: validLower,
    });
    expect(await startHttp(versionFf, 'http-trace-ff-001')).toMatchObject({ trace_context: null });
    expect(await startHttp(zeroTrace, 'http-trace-zero-001')).toMatchObject({ trace_context: null });
    expect(await startHttp('not-a-valid-traceparent', 'http-trace-bad-001')).toMatchObject({
      trace_context: null,
    });

    const caller = {
      kind: 'person' as const,
      server: 'main' as const,
      name: 'Dana',
      identityId: people.dana.identityId,
      membershipId: people.dana.membershipId,
      orgId: codonic.id,
      role: 'owner' as const,
      channel: 'app' as const,
      sessionId: null,
      scopeOrgIds: null,
      signedInAt: noOtelApp.clock.now(),
    };
    const startDirect = async (traceContext: string, key: string) => {
      const answer = await noOtelApp.main.api.pipeline.call({
        operation: 'run.start',
        input: { agent_type: 'researcher', brief: { question: 'direct trace test' } },
        idempotencyKey: key,
        caller,
        traceContext,
      });
      expect(answer.status).toBe('ok');
      const runId =
        answer.status === 'ok' ? (answer.data as { run_id?: string } | undefined)?.run_id : undefined;
      expect(runId).toBeTruthy();
      return noOtelApp.find('runs', runId ?? '');
    };

    expect(await startDirect(versionFf, 'direct-trace-ff-001')).toMatchObject({ trace_context: null });
    expect(await startDirect('garbage', 'direct-trace-bad-001')).toMatchObject({ trace_context: null });
    expect(await startDirect(validUpper, 'direct-trace-ok-001')).toMatchObject({
      trace_context: validLower,
    });
  });
});
