/**
 * The API: the main server or the admin server, by ROUTE_TABLE. Each has its own route table, its own
 * database role and its own sessions, and nothing of the other. Chapter 25 sections 1 and 5.
 */
import type { FileStore } from '@superseo/api-contract/ports';
import { compose, serve } from './compose.ts';
import { ConfigError, readConfig } from './config.ts';
import {
  attachApiMetrics,
  checkReady,
  createApiMetrics,
  createMetricsServer,
  instrumentFileStore,
  resolveMetricsHost,
} from './server/metrics.ts';

/** The port inside the container. Caddy is the only one that reaches it. */
const port = 8080;
/** Internal Prometheus scrape port, never routed by Caddy. */
const metricsPort = 8081;

try {
  const program = await compose(readConfig(process.env));
  const release = program.api.config.values.RELEASE;
  const metrics = createApiMetrics({ release });
  attachApiMetrics(program.api, metrics);
  (program.api.ports as { files: FileStore }).files = instrumentFileStore(program.api.ports.files, metrics);
  const app = await serve(program);
  const metricsServer = createMetricsServer({
    metrics,
    ready: () => checkReady(program.api),
    log: program.api.log,
  });
  const closeMetrics = () =>
    new Promise<void>((resolve) => {
      if (!metricsServer.listening) {
        resolve();
        return;
      }
      metricsServer.close(() => resolve());
    });
  const stop = async (signal: string) => {
    program.api.log.info({ signal }, 'Stopping');
    // Requests that are running finish first.
    await Promise.all([app.close(), closeMetrics()]);
    await program.close();
  };
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void stop(signal));
  const metricsBind = await resolveMetricsHost(program.api.config.secret('DATABASE_URL_FILE'));
  if (metricsBind.fallbackReason !== null) {
    program.api.log.warn(
      { reason: metricsBind.fallbackReason, host: metricsBind.host },
      'API metrics listener fell back to loopback',
    );
  }
  try {
    await new Promise<void>((resolve, reject) => {
      metricsServer.once('error', reject);
      metricsServer.listen(metricsPort, metricsBind.host, () => {
        metricsServer.off('error', reject);
        resolve();
      });
    });
    await app.listen({ host: '0.0.0.0', port });
  } catch (error) {
    await Promise.all([app.close(), closeMetrics()]);
    await program.close();
    throw error;
  }
  program.api.log.info({ port, release }, 'Listening');
  program.api.log.info({ host: metricsBind.host, port: metricsPort, release }, 'Metrics listening');
} catch (error) {
  process.stderr.write(`${error instanceof ConfigError ? error.message : String((error as Error).stack)}\n`);
  process.exit(1);
}
