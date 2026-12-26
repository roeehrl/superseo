/** The worker: jobs, schedules, the sweep of stored times and the event dispatcher. Chapter 25 section 2. */
import { ConfigError } from '@superseo/api';
import { compose } from './compose.ts';
import { readWorkerConfig } from './config.ts';
import { createHealthServer } from './health/server.ts';

/** The port inside the container, on the private networks alone. */
const port = 8080;

try {
  const config = readWorkerConfig(process.env);
  const { worker, close } = await compose(config);
  const { clock, log } = worker.services;
  const release = config.api.values.RELEASE;
  const working = await worker.start();
  const health = createHealthServer({
    monitor: worker.monitor,
    clock,
    log,
    release,
    working: working.working,
  });
  const stop = async (reason: string) => {
    log.info({ reason }, 'Stopping');
    await working.stop();
    health.close();
    await close();
  };
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void stop(signal));
  working.ended.catch(async (error: unknown) => {
    log.error({ error }, 'The queue broke');
    process.exitCode = 1;
    await stop('error').catch(() => process.exit(1));
  });
  health.listen(port, '0.0.0.0', () =>
    log.info({ port, release, jobs: config.jobs, kinds: worker.definitions.size }, 'Working'),
  );
} catch (error) {
  process.stderr.write(`${error instanceof ConfigError ? error.message : String((error as Error).stack)}\n`);
  process.exit(1);
}
