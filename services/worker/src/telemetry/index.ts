/**
 * OpenTelemetry job span tracer lifecycle for the worker process.
 * One batching tracer is shared per `WorkerConfig` and flushed on graceful shutdown signals.
 */
import type { Log } from '@superseo/api';
import type { Clock } from '@superseo/api-contract/primitives';
import { createOtelTracer, type OtelTracer } from '@superseo/api-contract/primitives';
import type { WorkerConfig } from '../config.ts';

interface ManagedTracer {
  readonly tracer: OtelTracer;
  detach(): void;
}

const workerTracers = new WeakMap<WorkerConfig, ManagedTracer>();

export const DEFAULT_WORKER_SERVICE_NAME = 'superseo-worker';

export function workerTracerFor(
  config: WorkerConfig,
  deps: { readonly clock: Clock; readonly fetchImpl?: typeof fetch; readonly log?: Log },
): OtelTracer {
  const existing = workerTracers.get(config);
  if (existing !== undefined) return existing.tracer;

  const tracer = createOtelTracer({
    endpoint: config.otelExporterEndpoint ?? config.api.values.OTEL_EXPORTER_OTLP_ENDPOINT,
    serviceName: config.otelServiceName ?? config.api.values.OTEL_SERVICE_NAME ?? DEFAULT_WORKER_SERVICE_NAME,
    serviceVersion: config.api.values.RELEASE,
    clock: deps.clock,
    fetchImpl: deps.fetchImpl,
    scopeName: 'superseo.worker',
    onError(error) {
      deps.log?.warn({ error: error.message, status: error.status }, 'OTLP trace export failed');
    },
  });

  if (!tracer.enabled) {
    const noop: ManagedTracer = { tracer, detach() {} };
    workerTracers.set(config, noop);
    return tracer;
  }

  let detached = false;
  const detach = (): void => {
    if (detached) return;
    detached = true;
    process.off('SIGTERM', onSignal);
    process.off('SIGINT', onSignal);
    process.off('beforeExit', onBeforeExit);
  };
  const onSignal = (): void => {
    void tracer.flush();
  };
  const onBeforeExit = (): void => {
    detach();
    if (workerTracers.get(config) === managed) workerTracers.delete(config);
    void tracer.close();
  };
  const managed: ManagedTracer = { tracer, detach };
  process.once('SIGTERM', onSignal);
  process.once('SIGINT', onSignal);
  process.once('beforeExit', onBeforeExit);

  workerTracers.set(config, managed);
  return tracer;
}

export async function flushWorkerTracer(config: WorkerConfig): Promise<void> {
  const managed = workerTracers.get(config);
  if (managed !== undefined) await managed.tracer.flush();
}

export async function closeWorkerTracer(config: WorkerConfig): Promise<void> {
  const managed = workerTracers.get(config);
  if (managed === undefined) return;
  managed.detach();
  if (workerTracers.get(config) === managed) workerTracers.delete(config);
  await managed.tracer.close();
}
