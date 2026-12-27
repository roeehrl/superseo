/**
 * The worker's own small server, inside the private network. `/healthz` and `/readyz` are for the container and
 * the deploy script, `/version` for the deploy script, and `/metrics` for the metrics store on the `data` network.
 */
import { createServer, type Server } from 'node:http';
import type { Log } from '@superseo/api';
import type { Clock } from '@superseo/api-contract/primitives';
import type { HardSwitches } from '../api.ts';
import type { FileStoreCounter } from './external.ts';
import { type Monitor, renderNumbers } from './monitor.ts';

export interface HealthServerParts {
  readonly monitor: Monitor;
  readonly clock: Clock;
  readonly log: Log;
  readonly release: string;
  /** False once it was told to stop. */
  readonly working: () => boolean;
  /** Whether this listener also serves `/metrics` (true on loopback / single-socket mode). */
  readonly includeMetrics?: boolean | undefined;
  readonly hard?: HardSwitches | undefined;
  readonly fileStore?: FileStoreCounter | undefined;
}

export interface MetricsServerParts {
  readonly monitor: Monitor;
  readonly clock: Clock;
  readonly log: Log;
  readonly release: string;
  readonly hard?: HardSwitches | undefined;
  readonly fileStore?: FileStoreCounter | undefined;
}

function serveGet(
  answer: (path: string) => Promise<{ code: number; type: string; body: string }>,
  log: Log,
  label: string,
): Server {
  return createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://worker').pathname;
    const send = ({ code, type, body }: { code: number; type: string; body: string }) =>
      response.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
    if (request.method !== 'GET') {
      send({ code: 405, type: 'application/json', body: '{"ok":false}' });
      return;
    }
    answer(path).then(send, (error: unknown) => {
      log.error({ error, path }, label);
      send({ code: 503, type: 'application/json', body: '{"ok":false}' });
    });
  });
}

function renderMetricsBody(
  parts: Pick<MetricsServerParts, 'monitor' | 'clock' | 'release' | 'hard' | 'fileStore'>,
) {
  return parts.monitor.numbers().then((numbers) => ({
    code: 200,
    type: 'text/plain; version=0.0.4',
    body: renderNumbers(numbers, parts.clock.now(), parts.release, {
      hard: parts.hard,
      fileStore: parts.fileStore?.snapshot(),
    }),
  }));
}

export function createHealthServer(parts: HealthServerParts): Server {
  const { monitor, log, release, working, includeMetrics = true } = parts;
  async function answer(path: string): Promise<{ code: number; type: string; body: string }> {
    const json = (code: number, value: unknown) => ({
      code,
      type: 'application/json',
      body: JSON.stringify(value),
    });
    if (path === '/version') return json(200, { release });
    if (path === '/healthz' || path === '/readyz') {
      const status = await monitor.ready();
      const taking = path === '/healthz' || working();
      const ok = status.database && status.redis && taking;
      return json(ok ? 200 : 503, { ok, ...status, working: working() });
    }
    if (path === '/metrics' && includeMetrics) return renderMetricsBody(parts);
    return json(404, { ok: false });
  }
  return serveGet(answer, log, 'The health server');
}

/** Dedicated internal HTTP server serving only `GET /metrics` on the `data` network interface. */
export function createMetricsServer(parts: MetricsServerParts): Server {
  return serveGet(
    async (path) =>
      path === '/metrics'
        ? renderMetricsBody(parts)
        : { code: 404, type: 'application/json', body: '{"ok":false}' },
    parts.log,
    'The metrics server',
  );
}
