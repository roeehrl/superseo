/** The worker: jobs, schedules, the sweep of stored times and the event dispatcher. Chapter 25 section 2. */
import { ConfigError } from '@superseo/api';
import { compose } from './compose.ts';
import { readWorkerConfig } from './config.ts';
import { resolveMetricsBind } from './health/bind.ts';
import { createHealthServer, createMetricsServer } from './health/server.ts';

/** The port inside the container: health probes on loopback, `/metrics` on the `data` network interface. */
const port = 8080;
const loopback = '127.0.0.1';

try {
  const config = readWorkerConfig(process.env);
  const { worker, close } = await compose(config);
  const { clock, log, fileStore } = worker.services;
  const release = config.api.values.RELEASE;

  const metricsBind = await resolveMetricsBind({
    configured: config.metricsBind,
    databaseUrl: config.api.secret('DATABASE_URL_FILE'),
  });
  if (metricsBind.fallbackReason !== null) {
    log.warn(
      { reason: metricsBind.fallbackReason, host: metricsBind.host },
      'Worker metrics bound to loopback fallback',
    );
  }

  const working = await worker.start();
  const health = createHealthServer({
    monitor: worker.monitor,
    clock,
    log,
    release,
    working: working.working,
    includeMetrics: metricsBind.sharedWithHealth,
    hard: config.api.hard,
    fileStore,
  });
  const metrics = metricsBind.sharedWithHealth
    ? null
    : createMetricsServer({
        monitor: worker.monitor,
        clock,
        log,
        release,
        hard: config.api.hard,
        fileStore,
      });
  const stop = async (reason: string) => {
    log.info({ reason }, 'Stopping');
    await working.stop();
    health.close();
    metrics?.close();
    await close();
  };
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void stop(signal));
  working.ended.catch(async (error: unknown) => {
    log.error({ error }, 'The queue broke');
    process.exitCode = 1;
    await stop('error').catch(() => process.exit(1));
  });
  const listen = (server: ReturnType<typeof createHealthServer>, host: string) =>
    new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => {
        server.off('error', reject);
        resolve();
      });
    });
  try {
    await listen(health, loopback);
    if (metrics !== null) await listen(metrics, metricsBind.host);
  } catch (error) {
    await stop('error').catch(() => undefined);
    throw error;
  }
  log.info(
    {
      port,
      healthHost: loopback,
      metricsHost: metricsBind.host,
      release,
      jobs: config.jobs,
      kinds: worker.definitions.size,
      trials: config.trials.engine,
    },
    'Working',
  );
} catch (error) {
  process.stderr.write(`${error instanceof ConfigError ? error.message : String((error as Error).stack)}\n`);
  process.exit(1);
}
