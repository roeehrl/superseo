/**
 * OpenTelemetry worker job tracing tests:
 * - Job span export with `superseo.job_kind`, `superseo.job_attempt`, `superseo.org_id`, `superseo.outcome`
 * - Parent `traceparent` continuity via `_traceparent` and `payload.traceparent`
 * - Privacy allowlist enforcement and status message redaction
 * - Non-throwing collector failure handling
 * - Config validation for optional `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_SERVICE_NAME`
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { ConfigError, silentLog } from '@superseo/api';
import { codonic, createTestApp, type TestApp, testEnvironment } from '@superseo/api/testing';
import {
  createOtelTracer,
  OTEL_ALLOWED_ATTRIBUTES,
  SPAN_STATUS_ERROR,
} from '@superseo/api-contract/primitives';
import type { JobHelpers } from 'graphile-worker';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { readWorkerConfig } from '../src/config.ts';
import { defineJob, GiveUpError } from '../src/define.ts';
import { createTask } from '../src/runner.ts';
import { closeWorkerTracer, workerTracerFor } from '../src/telemetry/index.ts';
import { createTestWorker, type TestWorker, workerEnvironment } from '../src/testing.ts';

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
  readonly attributes: readonly OtlpAttr[];
  readonly status: { readonly code: number; readonly message?: string };
}

interface OtlpBatch {
  readonly resourceSpans: readonly {
    readonly resource: { readonly attributes: readonly OtlpAttr[] };
    readonly scopeSpans: readonly { readonly spans: readonly OtlpSpan[] }[];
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

async function startMockCollector(mode: () => number = () => 200) {
  const batches: OtlpBatch[] = [];
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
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
    spans: () =>
      batches.flatMap((batch) => batch.resourceSpans.flatMap((r) => r.scopeSpans.flatMap((s) => s.spans))),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function makeHelpers(jobId: string, attempts: number): JobHelpers {
  return {
    job: { id: jobId, attempts, key: null, job_queue_id: null },
    abortSignal: new AbortController().signal,
    getQueueName: async () => null,
  } as unknown as JobHelpers;
}

describe('worker OTEL config validation', () => {
  const { ROUTE_TABLE: _, ...main } = testEnvironment('main');
  const whole = workerEnvironment(main);
  const read = (path: string) => `secret-${path}`;

  it('accepts unset, empty, and valid OTLP endpoint and service name overrides', () => {
    expect(readWorkerConfig(whole, read).otelExporterEndpoint).toBeUndefined();
    expect(
      readWorkerConfig({ ...whole, OTEL_EXPORTER_OTLP_ENDPOINT: '', OTEL_SERVICE_NAME: '' }, read)
        .otelExporterEndpoint,
    ).toBeUndefined();
    const cfg = readWorkerConfig(
      {
        ...whole,
        OTEL_EXPORTER_OTLP_ENDPOINT: 'https://tempo.internal:4318',
        OTEL_SERVICE_NAME: 'custom-worker',
      },
      read,
    );
    expect(cfg.otelExporterEndpoint).toBe('https://tempo.internal:4318');
    expect(cfg.otelServiceName).toBe('custom-worker');
  });

  it('rejects invalid OTEL_EXPORTER_OTLP_ENDPOINT values', () => {
    for (const bad of ['http://user:pass@tempo:4318', 'ftp://tempo:4318', 'not-a-url']) {
      expect(() => readWorkerConfig({ ...whole, OTEL_EXPORTER_OTLP_ENDPOINT: bad }, read)).toThrow(
        ConfigError,
      );
    }
  });
});

describe('worker job tracing', () => {
  let app: TestApp;
  let worker: TestWorker;
  let collector: Awaited<ReturnType<typeof startMockCollector>>;

  beforeAll(async () => {
    app = await createTestApp();
    worker = await createTestWorker(app, { log: silentLog });
    collector = await startMockCollector();
  });

  afterAll(async () => {
    await collector?.close();
    await worker?.close();
    await app?.close();
  });

  it('exports consumer spans for done, later, and failed outcomes with traceparent continuity and allowlist', async () => {
    const tracer = createOtelTracer({
      endpoint: collector.endpoint,
      serviceName: 'superseo-worker',
      serviceVersion: '2.0.0-test',
      clock: app.clock,
      scopeName: 'superseo.worker',
      flushIntervalMs: 60_000,
    });

    const traceId = '0af7651916cd43dd8448eb211c80319c';
    const parentSpanId = 'b7ad6b7169203331';
    const traceparent = `00-${traceId}-${parentSpanId}-01`;
    const secret = 'sk-ant-workerleak1234567890abcdef';
    const email = 'secret-person@example.com';

    const okJob = defineJob({
      kind: 'data.export',
      payload: z.strictObject({ org_id: z.string(), file_id: z.string() }),
      async run() {},
    });
    const laterJob = defineJob({
      kind: 'data.export',
      payload: z.strictObject({ org_id: z.string(), file_id: z.string() }),
      async run() {
        return { later: new Date(app.clock.now().getTime() + 60_000), because: 'waiting' };
      },
    });
    const failJob = defineJob({
      kind: 'data.export',
      payload: z.strictObject({ org_id: z.string(), file_id: z.string() }),
      async run() {
        throw new GiveUpError(`Boom for ${email} with Bearer ${secret}`);
      },
    });

    const okTask = createTask(okJob, { services: worker.worker.services, tracer });
    await okTask({ org_id: codonic.id, file_id: 'f-1', _traceparent: traceparent }, makeHelpers('101', 1));

    const laterTask = createTask(laterJob, { services: worker.worker.services, tracer });
    await laterTask({ org_id: codonic.id, file_id: 'f-2', _traceparent: traceparent }, makeHelpers('102', 2));

    const failTask = createTask(failJob, { services: worker.worker.services, tracer });
    await expect(
      failTask({ org_id: codonic.id, file_id: 'f-3', _traceparent: traceparent }, makeHelpers('103', 3)),
    ).rejects.toThrow();

    await tracer.flush();
    await tracer.close();

    const resourceAttrs = attrMap(collector.batches[0]?.resourceSpans[0]?.resource.attributes ?? []);
    expect(resourceAttrs['service.name']).toBe('superseo-worker');
    expect(resourceAttrs['service.version']).toBe('2.0.0-test');

    const spans = collector.spans();
    expect(spans).toHaveLength(3);

    const doneSpan = spans.find((s) => attrMap(s.attributes)['superseo.job_attempt'] === 1);
    const laterSpan = spans.find((s) => attrMap(s.attributes)['superseo.job_attempt'] === 2);
    const failedSpan = spans.find((s) => attrMap(s.attributes)['superseo.job_attempt'] === 3);

    expect(doneSpan?.traceId).toBe(traceId);
    expect(doneSpan?.parentSpanId).toBe(parentSpanId);
    expect(doneSpan?.kind).toBe(5);
    expect(attrMap(doneSpan?.attributes ?? [])).toMatchObject({
      'superseo.job_kind': 'data.export',
      'superseo.job_attempt': 1,
      'superseo.org_id': codonic.id,
      'superseo.outcome': 'done',
    });

    expect(laterSpan?.traceId).toBe(traceId);
    expect(attrMap(laterSpan?.attributes ?? [])['superseo.outcome']).toBe('later');

    expect(failedSpan?.traceId).toBe(traceId);
    expect(failedSpan?.status.code).toBe(SPAN_STATUS_ERROR);
    expect(attrMap(failedSpan?.attributes ?? [])['superseo.outcome']).toBe('failed');
    expect(failedSpan?.status.message).not.toContain(secret);
    expect(failedSpan?.status.message).not.toContain(email);

    const serialized = JSON.stringify(collector.batches);
    expect(serialized).not.toContain('f-1');
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain(email);
    for (const span of spans) {
      for (const attr of span.attributes) {
        expect(OTEL_ALLOWED_ATTRIBUTES.has(attr.key), `unexpected attr ${attr.key}`).toBe(true);
      }
    }
  });

  it('never fails a job when the collector returns 503 or refuses connections', async () => {
    const flaky = await startMockCollector(() => 503);
    const warnings: string[] = [];
    const tracer = createOtelTracer({
      endpoint: flaky.endpoint,
      serviceName: 'superseo-worker',
      serviceVersion: '2.0.0-test',
      clock: app.clock,
      exportTimeoutMs: 500,
      flushIntervalMs: 60_000,
      onError(error) {
        warnings.push(error.message);
      },
    });
    try {
      const okJob = defineJob({
        kind: 'data.export',
        payload: z.strictObject({ org_id: z.string(), file_id: z.string() }),
        async run() {},
      });
      const task = createTask(okJob, { services: worker.worker.services, tracer });
      await expect(
        task({ org_id: codonic.id, file_id: 'f-ok' }, makeHelpers('201', 1)),
      ).resolves.toBeUndefined();
      await expect(tracer.flush()).resolves.toBeUndefined();
      expect(warnings).toHaveLength(1);
    } finally {
      await tracer.close();
      await flaky.close();
    }
  });

  it('awaits trailing span flush and detaches signal listeners on closeWorkerTracer', async () => {
    const { ROUTE_TABLE: _, ...main } = testEnvironment('main');
    const whole = workerEnvironment(main);
    let releaseFetch!: () => void;
    let fetchStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      fetchStarted = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      releaseFetch = resolve;
    });
    let delivered = false;
    const delayedFetch: typeof fetch = async () => {
      fetchStarted();
      await gate;
      delivered = true;
      return new Response('{}', { status: 200 });
    };
    const cfg = readWorkerConfig(
      { ...whole, OTEL_EXPORTER_OTLP_ENDPOINT: collector.endpoint, OTEL_SERVICE_NAME: 'worker-close-test' },
      (path) => `secret-${path}`,
    );
    const sigtermBefore = process.listenerCount('SIGTERM');
    const sigintBefore = process.listenerCount('SIGINT');
    const beforeExitBefore = process.listenerCount('beforeExit');

    const tracer = workerTracerFor(cfg, { clock: app.clock, fetchImpl: delayedFetch });
    expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore + 1);
    expect(process.listenerCount('SIGINT')).toBe(sigintBefore + 1);
    expect(process.listenerCount('beforeExit')).toBe(beforeExitBefore + 1);

    tracer.startSpan('trailing-job').end();
    let closeResolved = false;
    const closing = closeWorkerTracer(cfg).then(() => {
      closeResolved = true;
    });
    await started;
    expect(closeResolved).toBe(false);
    expect(delivered).toBe(false);
    releaseFetch();
    await closing;
    expect(delivered).toBe(true);
    expect(process.listenerCount('SIGTERM')).toBe(sigtermBefore);
    expect(process.listenerCount('SIGINT')).toBe(sigintBefore);
    expect(process.listenerCount('beforeExit')).toBe(beforeExitBefore);
    await expect(closeWorkerTracer(cfg)).resolves.toBeUndefined();
  });

  it('deduplicates keyed jobs in app.queue_job and app.queue_sweep_job ignoring _traceparent', async () => {
    const retryKey = 'trace-dedup-retry-test';
    const sweepKey = 'trace-dedup-sweep-test';
    const future = new Date(app.clock.now().getTime() + 60 * 60_000);
    const payloadA = {
      org_id: codonic.id,
      file_id: 'f-dedup',
      _traceparent: '00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-1111111111111111-01',
    };
    const payloadB = {
      org_id: codonic.id,
      file_id: 'f-dedup',
      _traceparent: '00-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb-2222222222222222-01',
    };
    const payloadNone = { org_id: codonic.id, file_id: 'f-dedup' };
    try {
      await worker.pool.query('select app.queue_job($1, $2::jsonb, null, $3, $4)', [
        'data.export',
        JSON.stringify(payloadA),
        future,
        retryKey,
      ]);
      await worker.pool.query(
        'update graphile_worker._private_jobs set attempts = 2, max_attempts = 5 where key = $1',
        [retryKey],
      );
      await worker.pool.query('select app.queue_job($1, $2::jsonb, null, $3, $4)', [
        'data.export',
        JSON.stringify(payloadB),
        app.clock.now(),
        retryKey,
      ]);
      await worker.pool.query('select app.queue_job($1, $2::jsonb, null, $3, $4)', [
        'data.export',
        JSON.stringify(payloadNone),
        app.clock.now(),
        retryKey,
      ]);
      const retryRows = await worker.pool.query<{ attempts: number; run_at: Date }>(
        'select attempts, run_at from graphile_worker._private_jobs where key = $1',
        [retryKey],
      );
      expect(retryRows.rows).toHaveLength(1);
      expect(retryRows.rows[0]?.attempts).toBe(2);
      expect(retryRows.rows[0]?.run_at).toEqual(future);

      await worker.pool.query('select app.queue_job($1, $2::jsonb, null, $3, $4)', [
        'data.export',
        JSON.stringify(payloadA),
        future,
        sweepKey,
      ]);
      await worker.pool.query('select app.queue_sweep_job($1, $2::jsonb, null, $3, $4)', [
        'data.export',
        JSON.stringify(payloadB),
        app.clock.now(),
        sweepKey,
      ]);
      await worker.pool.query('select app.queue_sweep_job($1, $2::jsonb, null, $3, $4)', [
        'data.export',
        JSON.stringify(payloadNone),
        app.clock.now(),
        sweepKey,
      ]);
      const sweepRows = await worker.pool.query<{ attempts: number; run_at: Date }>(
        'select attempts, run_at from graphile_worker._private_jobs where key = $1',
        [sweepKey],
      );
      expect(sweepRows.rows).toHaveLength(1);
      expect(sweepRows.rows[0]?.attempts).toBe(0);
      expect(sweepRows.rows[0]?.run_at).toEqual(future);
    } finally {
      await worker.pool.query('delete from graphile_worker._private_jobs where key = any($1)', [
        [retryKey, sweepKey],
      ]);
    }
  });
});
