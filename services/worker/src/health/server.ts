/**
 * The worker's own small server, inside the private network. `/healthz` is for the container and the deploy
 * script, `/version` for the deploy script, and `/metrics` for the metrics store.
 */
import { createServer, type Server } from 'node:http';
import type { Log } from '@superseo/api';
import type { Clock } from '@superseo/api-contract/primitives';
import { type Monitor, renderNumbers } from './monitor.ts';

export function createHealthServer(parts: {
  readonly monitor: Monitor;
  readonly clock: Clock;
  readonly log: Log;
  readonly release: string;
  /** False once it was told to stop. */
  readonly working: () => boolean;
}): Server {
  const { monitor, clock, log, release, working } = parts;
  async function answer(path: string): Promise<{ code: number; type: string; body: string }> {
    const json = (code: number, value: unknown) => ({
      code,
      type: 'application/json',
      body: JSON.stringify(value),
    });
    if (path === '/version') return json(200, { release });
    if (path === '/healthz' || path === '/readyz') {
      const parts = await monitor.ready();
      const taking = path === '/healthz' || working();
      const ok = parts.database && parts.redis && taking;
      return json(ok ? 200 : 503, { ok, ...parts, working: working() });
    }
    if (path === '/metrics') {
      const body = renderNumbers(await monitor.numbers(), clock.now(), release);
      return { code: 200, type: 'text/plain; version=0.0.4', body };
    }
    return json(404, { ok: false });
  }
  return createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://worker').pathname;
    const send = ({ code, type, body }: Awaited<ReturnType<typeof answer>>) =>
      response.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
    if (request.method !== 'GET') {
      send({ code: 405, type: 'application/json', body: '{"ok":false}' });
      return;
    }
    answer(path).then(send, (error: unknown) => {
      log.error({ error, path }, 'The health server');
      send({ code: 503, type: 'application/json', body: '{"ok":false}' });
    });
  });
}
