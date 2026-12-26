/**
 * The API: the main server or the admin server, by ROUTE_TABLE. Each has its own route table, its own
 * database role and its own sessions, and nothing of the other. Chapter 25 sections 1 and 5.
 */
import { compose, serve } from './compose.ts';
import { ConfigError, readConfig } from './config.ts';

/** The port inside the container. Caddy is the only one that reaches it. */
const port = 8080;

try {
  const program = await compose(readConfig(process.env));
  const app = await serve(program);
  const stop = async (signal: string) => {
    program.api.log.info({ signal }, 'Stopping');
    // Requests that are running finish first.
    await app.close();
    await program.close();
  };
  for (const signal of ['SIGTERM', 'SIGINT'] as const) process.once(signal, () => void stop(signal));
  await app.listen({ host: '0.0.0.0', port });
  program.api.log.info({ port, release: program.api.config.values.RELEASE }, 'Listening');
} catch (error) {
  process.stderr.write(`${error instanceof ConfigError ? error.message : String((error as Error).stack)}\n`);
  process.exit(1);
}
