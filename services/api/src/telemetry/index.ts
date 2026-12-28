/**
 * OpenTelemetry request and operation span wiring for the API servers.
 * Uses `AsyncLocalStorage` so HTTP request spans flow into the pipeline without changing route adapters.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createOtelTracer, type OtelSpan, type OtelTracer } from '@superseo/api-contract/primitives';
import type { Pipeline } from '../pipeline/run.ts';
import type { Api } from '../wiring/define.ts';

interface ApiSpanContext {
  readonly span: OtelSpan;
  readonly requestId: string;
}

const spanStorage = new AsyncLocalStorage<ApiSpanContext>();
const apiTracers = new WeakMap<Api, OtelTracer>();
const pipelineTracers = new WeakMap<Pipeline, OtelTracer>();

export function defaultServiceName(server: 'main' | 'admin'): string {
  return server === 'main' ? 'superseo-api' : 'superseo-admin-api';
}

export function createApiTracer(api: Api): OtelTracer {
  const values = api.config.values;
  return createOtelTracer({
    endpoint: values.OTEL_EXPORTER_OTLP_ENDPOINT,
    serviceName: values.OTEL_SERVICE_NAME ?? defaultServiceName(api.server),
    serviceVersion: values.RELEASE,
    clock: api.clock,
    fetchImpl: api.fetch,
    scopeName: 'superseo.api',
    onError(error) {
      api.log.warn({ error: error.message, status: error.status }, 'OTLP trace export failed');
    },
  });
}

export function attachApiTracer(api: Api, tracer: OtelTracer): void {
  apiTracers.set(api, tracer);
  pipelineTracers.set(api.pipeline, tracer);
}

export function apiTracerOf(api: Api): OtelTracer | undefined {
  return apiTracers.get(api);
}

export function attachPipelineTracer(pipeline: Pipeline, tracer: OtelTracer): void {
  pipelineTracers.set(pipeline, tracer);
}

export function pipelineTracerOf(pipeline: Pipeline): OtelTracer | undefined {
  return pipelineTracers.get(pipeline);
}

export function runWithApiSpan<Result>(span: OtelSpan, requestId: string, fn: () => Result): Result {
  return spanStorage.run({ span, requestId }, fn);
}

export function currentApiSpan(): OtelSpan | undefined {
  return spanStorage.getStore()?.span;
}

export function currentApiRequestId(): string | undefined {
  return spanStorage.getStore()?.requestId;
}

export function elapsedDurationMs(startPerf: number, startClockMs: number, endClockMs: number): number {
  const clockDelta = Math.max(0, endClockMs - startClockMs);
  const perfDelta =
    typeof globalThis.performance?.now === 'function'
      ? Math.max(0, globalThis.performance.now() - startPerf)
      : 0;
  return Math.max(clockDelta, perfDelta);
}

export function nowPerf(): number {
  return typeof globalThis.performance?.now === 'function' ? globalThis.performance.now() : 0;
}

/** Wraps an async-method port object with a timing Proxy to accumulate duration in milliseconds. */
export function timeAsyncPort<Port extends object>(
  port: Port,
  clock: { now(): Date },
  addMs: (ms: number) => void,
): Port {
  return new Proxy(port, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const startPerf = nowPerf();
        const startClockMs = clock.now().getTime();
        const record = () => addMs(elapsedDurationMs(startPerf, startClockMs, clock.now().getTime()));
        let result: unknown;
        try {
          result = (value as (...inner: unknown[]) => unknown).apply(target, args);
        } catch (error) {
          record();
          throw error;
        }
        if (result instanceof Promise) {
          return result.finally(record);
        }
        record();
        return result;
      };
    },
  });
}
