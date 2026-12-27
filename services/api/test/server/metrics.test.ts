/** Metrics listener, structured JSON request logs, requestTimeout, and R2 counter instrumentation. */
import type { AddressInfo } from 'node:net';
import { codonic, createTestApp, people, type TestApp } from '@superseo/api/testing';
import type { FileStore } from '@superseo/api-contract/ports';
import { sessionOf } from '@superseo/testing/world';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { ManagedFileStore } from '../../src/files/store.ts';
import type { Log, LogFields } from '../../src/log.ts';
import { silentLog } from '../../src/log.ts';
import { createServer } from '../../src/server/create.ts';
import {
  createApiMetrics,
  createMetricsServer,
  instrumentFileStore,
  REQUEST_DURATION_BUCKETS,
  shouldMeasureDuration,
  traceIdOf,
} from '../../src/server/metrics.ts';

interface Logged {
  readonly level: string;
  readonly fields: LogFields;
  readonly message: string;
}

function captureLog(): { log: Log; entries: Logged[] } {
  const entries: Logged[] = [];
  const push = (level: string) => (fields: LogFields, message: string) => {
    entries.push({ level, fields, message });
  };
  return {
    log: { debug: push('debug'), info: push('info'), warn: push('warn'), error: push('error') },
    entries,
  };
}

describe('api metrics', () => {
  test('renders all five superseo_api_* metrics initialized at zero', () => {
    const metrics = createApiMetrics({ release: 'abc"123\\n' });
    const text = metrics.render({ database: true, redis: false });
    expect(text).toContain('superseo_api_info{release="abc123n"} 1');
    expect(text).toContain('superseo_api_ready{part="database"} 1');
    expect(text).toContain('superseo_api_ready{part="redis"} 0');
    expect(text).toContain('superseo_api_requests_total{outcome="ok"} 0');
    expect(text).toContain('superseo_api_requests_total{outcome="refused"} 0');
    expect(text).toContain('superseo_api_requests_total{outcome="failed"} 0');
    for (const bound of REQUEST_DURATION_BUCKETS) {
      expect(text).toContain(`superseo_api_request_duration_seconds_bucket{le="${bound}"} 0`);
    }
    expect(text).toContain('superseo_api_request_duration_seconds_bucket{le="+Inf"} 0');
    expect(text).toContain('superseo_api_request_duration_seconds_sum 0');
    expect(text).toContain('superseo_api_request_duration_seconds_count 0');
    expect(text).toContain('superseo_api_file_store_requests_total{outcome="ok"} 0');
    expect(text).toContain('superseo_api_file_store_requests_total{outcome="failed"} 0');
  });

  test('accumulates duration histogram buckets cumulatively', () => {
    const metrics = createApiMetrics({ release: 'r1' });
    metrics.recordDuration(0.04);
    metrics.recordDuration(0.5);
    metrics.recordDuration(15);
    const text = metrics.render({ database: true, redis: true });
    expect(text).toContain('superseo_api_request_duration_seconds_bucket{le="0.05"} 1');
    expect(text).toContain('superseo_api_request_duration_seconds_bucket{le="0.25"} 1');
    expect(text).toContain('superseo_api_request_duration_seconds_bucket{le="0.5"} 2');
    expect(text).toContain('superseo_api_request_duration_seconds_bucket{le="10"} 2');
    expect(text).toContain('superseo_api_request_duration_seconds_bucket{le="+Inf"} 3');
    expect(text).toContain('superseo_api_request_duration_seconds_sum 15.54');
    expect(text).toContain('superseo_api_request_duration_seconds_count 3');
  });

  test('excludes health probes, streams, live views, downloads, and SSE content types from duration', () => {
    expect(shouldMeasureDuration('/healthz', '/healthz', 'application/json', undefined)).toBe(false);
    expect(shouldMeasureDuration('/readyz', '/readyz', 'application/json', undefined)).toBe(false);
    expect(shouldMeasureDuration('/version', '/version', 'application/json', undefined)).toBe(false);
    expect(shouldMeasureDuration('/v1/stream', '/v1/stream', 'text/event-stream', undefined)).toBe(false);
    expect(
      shouldMeasureDuration(
        '/v1/chat-runs/1/stream',
        '/v1/chat-runs/:id/stream',
        'application/json',
        undefined,
      ),
    ).toBe(false);
    expect(
      shouldMeasureDuration(
        '/v1/browser-sessions/1/live',
        '/v1/browser-sessions/:id/live',
        undefined,
        undefined,
      ),
    ).toBe(false);
    expect(shouldMeasureDuration('/v1/files/1', '/v1/files/:id', 'image/png', undefined)).toBe(false);
    expect(shouldMeasureDuration('/mcp', '/mcp', 'text/event-stream; charset=utf-8', undefined)).toBe(false);
    expect(shouldMeasureDuration('/mcp', '/mcp', undefined, 'text/event-stream; charset=utf-8')).toBe(false);
    expect(shouldMeasureDuration('/v1/settings/get', '/v1/settings/get', 'application/json', undefined)).toBe(
      true,
    );
  });

  test('extracts valid W3C trace ids only', () => {
    expect(traceIdOf('00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01')).toBe(
      '4bf92f3577b34da6a3ce929d0e0e4736',
    );
    expect(traceIdOf('00-00000000000000000000000000000000-00f067aa0ba902b7-01')).toBeNull();
    expect(traceIdOf('not-a-traceparent-secret')).toBeNull();
    expect(traceIdOf(undefined)).toBeNull();
  });

  test('instruments R2 file store network calls without counting local link signing', async () => {
    const metrics = createApiMetrics({ release: 'r1' });
    const inner: ManagedFileStore = {
      async head() {
        return null;
      },
      async put({ key, content_type }) {
        return { key, content_type, size_bytes: 3 };
      },
      async get() {
        throw new Error('boom');
      },
      async remove() {},
      async removeArea() {
        return 1;
      },
      async removeOrganization() {
        return 2;
      },
      async uploadLink() {
        return 'https://r2.example/upload';
      },
      async downloadLink() {
        return 'https://r2.example/download';
      },
    };
    const wrapped = instrumentFileStore<FileStore>(inner, metrics) as ManagedFileStore;
    expect(await wrapped.head('k')).toBeNull();
    await wrapped.put({ key: 'k', body: new Uint8Array([1, 2, 3]), content_type: 'text/plain' });
    await expect(wrapped.get('k')).rejects.toThrow('boom');
    await wrapped.remove('k');
    await wrapped.removeArea(codonic.id, 'read', new Date('2027-01-12T09:00:00Z'));
    await wrapped.removeOrganization(codonic.id);
    expect(
      await wrapped.uploadLink('k', { content_type: 'text/plain', size_bytes: 3, lasts_seconds: 60 }),
    ).toBe('https://r2.example/upload');
    expect(await wrapped.downloadLink('k', { name: 'a.txt', lasts_seconds: 60 })).toBe(
      'https://r2.example/download',
    );
    const rendered = metrics.render({ database: true, redis: true });
    expect(rendered).toContain('superseo_api_file_store_requests_total{outcome="ok"} 5');
    expect(rendered).toContain('superseo_api_file_store_requests_total{outcome="failed"} 1');
  });

  test('dedicated metrics HTTP server serves only GET /metrics', async () => {
    const metrics = createApiMetrics({ release: 'r2' });
    let readyState = { database: true, redis: true };
    const server = createMetricsServer({
      metrics,
      ready: async () => readyState,
      log: silentLog,
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const ok = await fetch(`${url}/metrics`);
      expect(ok.status).toBe(200);
      expect(ok.headers.get('content-type')).toBe('text/plain; version=0.0.4');
      expect(ok.headers.get('cache-control')).toBe('no-store');
      expect(await ok.text()).toContain('superseo_api_ready{part="redis"} 1');

      readyState = { database: true, redis: false };
      expect(await (await fetch(`${url}/metrics`)).text()).toContain('superseo_api_ready{part="redis"} 0');

      expect((await fetch(`${url}/metrics`, { method: 'POST' })).status).toBe(405);
      expect((await fetch(`${url}/healthz`)).status).toBe(404);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('request logging, timeout, and metrics hooks on the HTTP server', () => {
  let app: TestApp;
  let captured: ReturnType<typeof captureLog>;
  let metrics: ReturnType<typeof createApiMetrics>;
  let http: Awaited<ReturnType<typeof createServer>>;

  beforeAll(async () => {
    app = await createTestApp();
    captured = captureLog();
    metrics = createApiMetrics({ release: 'rel-test' });
    const api = { ...app.main.api, log: captured.log };
    http = await createServer(
      api,
      [
        {
          routes: ['event_stream'],
          async register(scope) {
            scope.get('/v1/stream', async (_request, reply) =>
              reply.type('text/event-stream; charset=utf-8').send(': ping\n\n'),
            );
            scope.get('/boom', async () => {
              throw new Error('unexpected failure');
            });
          },
        },
      ],
      { metrics },
    );
  });

  afterAll(async () => {
    await http.close();
    await app.close();
  });

  test('sets requestTimeout without disabling request receipt bounds', () => {
    expect(http.server.requestTimeout).toBe(60_000);
  });

  test('counts outcomes, excludes health/SSE from duration, and logs redacted JSON fields', async () => {
    expect((await http.inject({ method: 'GET', url: '/metrics' })).statusCode).toBe(404);
    expect((await http.inject({ method: 'GET', url: '/healthz' })).statusCode).toBe(200);
    expect((await http.inject({ method: 'GET', url: '/readyz' })).statusCode).toBe(200);
    expect((await http.inject({ method: 'GET', url: '/version' })).statusCode).toBe(200);

    const cookie = `__Host-superseo_session=${sessionOf(people.dana.identityId)}`;
    const traceparent = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';
    const okRes = await http.inject({
      method: 'GET',
      url: '/v1/settings/get',
      headers: { cookie, traceparent },
    });
    expect(okRes.statusCode).toBe(200);

    const queryRefused = await http.inject({
      method: 'GET',
      url: '/v1/settings/get?token=secret-query-token',
      headers: { cookie },
    });
    expect(queryRefused.statusCode).toBe(400);

    const refusedRes = await http.inject({ method: 'GET', url: '/v1/settings/get?token=another-secret' });
    expect(refusedRes.statusCode).toBe(401);

    const sseRes = await http.inject({ method: 'GET', url: '/v1/stream' });
    expect(sseRes.statusCode).toBe(200);

    const failRes = await http.inject({ method: 'GET', url: '/boom' });
    expect(failRes.statusCode).toBe(500);

    const rendered = metrics.render({ database: true, redis: true });
    expect(rendered).toContain('superseo_api_requests_total{outcome="ok"} 2');
    // 404 on /metrics + 400 unknown query param + 401 unauthenticated = 3 refused
    expect(rendered).toContain('superseo_api_requests_total{outcome="refused"} 3');
    expect(rendered).toContain('superseo_api_requests_total{outcome="failed"} 1');
    // Duration includes /metrics (404), /v1/settings/get (200, 400, 401), /boom (500); excludes health & SSE.
    expect(rendered).toContain('superseo_api_request_duration_seconds_count 5');

    const healthLog = captured.entries.find((entry) => entry.fields.operation === '/healthz');
    expect(healthLog?.level).toBe('debug');

    const okLog = captured.entries.find(
      (entry) => entry.fields.operation === 'settings.get' && entry.fields.status_code === 200,
    );
    expect(okLog).toMatchObject({
      level: 'info',
      message: 'request',
      fields: {
        service: 'api',
        release: app.main.api.config.values.RELEASE,
        request_id: okRes.headers['x-request-id'],
        trace_id: '4bf92f3577b34da6a3ce929d0e0e4736',
        org_id: codonic.id,
        caller_kind: 'person',
        operation: 'settings.get',
        method: 'GET',
        status_code: 200,
        outcome: 'ok',
        ms: expect.any(Number),
      },
    });

    const failLog = captured.entries.find(
      (entry) => entry.message === 'request' && entry.fields.status_code === 500,
    );
    expect(failLog?.level).toBe('error');
    expect(failLog?.fields.outcome).toBe('failed');

    const serialized = JSON.stringify(captured.entries);
    expect(serialized).not.toContain('secret-query-token');
    expect(serialized).not.toContain('another-secret');
    expect(serialized).not.toContain(sessionOf(people.dana.identityId));
    expect(serialized).not.toContain(people.dana.email);
  });
});
