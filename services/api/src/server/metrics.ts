/**
 * Prometheus metrics and request metadata for the API servers (25 sections 9 and 10).
 * Served on a dedicated internal listener (`:8081`), never on `:8080` which Caddy forwards to the internet.
 */
import { lookup as dnsLookup } from 'node:dns/promises';
import { createServer, type Server } from 'node:http';
import { isIP } from 'node:net';
import { type NetworkInterfaceInfo, networkInterfaces } from 'node:os';
import type { FileStore } from '@superseo/api-contract/ports';
import type { FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import type { Log } from '../log.ts';
import type { Api } from '../wiring/define.ts';

export type RequestOutcome = 'ok' | 'refused' | 'failed';
export type FileStoreOutcome = 'ok' | 'failed';

/** Bucket upper bounds in seconds, matching `infra/metrics/numbers.ts`. */
export const REQUEST_DURATION_BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5, 10] as const;

/** Health probes excluded from request counters, duration histograms, and info-level access logs. */
export const EXCLUDED_REQUEST_PATHS: ReadonlySet<string> = new Set(['/healthz', '/readyz', '/version']);

/** Long-lived streams, live views, and byte downloads excluded from the duration histogram. */
const excludedDurationRoutes: ReadonlySet<string> = new Set([
  '/v1/stream',
  '/v1/chat-runs/:id/stream',
  '/v1/browser-sessions/:id/live',
  '/v1/files/:id',
]);

const r2NetworkMethods: ReadonlySet<string> = new Set([
  'head',
  'put',
  'get',
  'remove',
  'removeArea',
  'removeOrganization',
]);

const traceparentPattern = /^[\da-f]{2}-([\da-f]{32})-[\da-f]{16}-[\da-f]{2}$/i;
const allZerosTraceId = '00000000000000000000000000000000';

export interface ReadyStatus {
  readonly database: boolean;
  readonly redis: boolean;
}

export interface RequestMeta {
  readonly operation: string;
  readonly callerKind: string | null;
  readonly orgId: string | null;
}

export interface ApiMetrics {
  recordRequest(outcome: RequestOutcome): void;
  recordDuration(seconds: number): void;
  recordFileStore(outcome: FileStoreOutcome): void;
  render(ready: ReadyStatus): string;
}

export function outcomeOf(statusCode: number): RequestOutcome {
  if (statusCode >= 500) return 'failed';
  if (statusCode >= 400) return 'refused';
  return 'ok';
}

export function traceIdOf(traceparent: unknown): string | null {
  if (typeof traceparent !== 'string') return null;
  const id = traceparentPattern.exec(traceparent)?.[1]?.toLowerCase();
  return id === undefined || id === allZerosTraceId ? null : id;
}

function isStreamContentType(header: unknown): boolean {
  const values = Array.isArray(header) ? header : [header];
  return values.some(
    (value) => typeof value === 'string' && value.trim().toLowerCase().startsWith('text/event-stream'),
  );
}

export function shouldMeasureDuration(
  pathname: string,
  routePattern: string | undefined,
  contentType: unknown,
  rawContentType: unknown,
): boolean {
  if (EXCLUDED_REQUEST_PATHS.has(pathname)) return false;
  if (routePattern !== undefined && excludedDurationRoutes.has(routePattern)) return false;
  if (isStreamContentType(contentType) || isStreamContentType(rawContentType)) return false;
  return true;
}

const requestMetadata = new WeakMap<FastifyRequest, RequestMeta>();

export function setRequestMeta(request: FastifyRequest, meta: RequestMeta): void {
  requestMetadata.set(request, meta);
}

export function getRequestMeta(request: FastifyRequest): RequestMeta | undefined {
  return requestMetadata.get(request);
}

const attachedMetrics = new WeakMap<Api, ApiMetrics>();

export function attachApiMetrics(api: Api, metrics: ApiMetrics): void {
  attachedMetrics.set(api, metrics);
}

export function apiMetricsOf(api: Api): ApiMetrics | undefined {
  return attachedMetrics.get(api);
}

const escapeLabel = (value: string): string => value.replace(/["\\\n]/g, '');

export function createApiMetrics(options: { readonly release: string }): ApiMetrics {
  const release = escapeLabel(options.release);
  const requests: Record<RequestOutcome, number> = { ok: 0, refused: 0, failed: 0 };
  const fileStore: Record<FileStoreOutcome, number> = { ok: 0, failed: 0 };
  // Index 0..buckets.length-1 are finite bounds; last index is +Inf.
  const buckets = new Array<number>(REQUEST_DURATION_BUCKETS.length + 1).fill(0);
  let durationSum = 0;
  let durationCount = 0;

  return {
    recordRequest(outcome) {
      requests[outcome] += 1;
    },
    recordDuration(seconds) {
      const elapsed = Number.isFinite(seconds) && seconds >= 0 ? seconds : 0;
      durationSum += elapsed;
      durationCount += 1;
      for (let index = 0; index < REQUEST_DURATION_BUCKETS.length; index += 1) {
        const bound = REQUEST_DURATION_BUCKETS[index];
        if (bound !== undefined && elapsed <= bound) buckets[index] = (buckets[index] ?? 0) + 1;
      }
      const inf = REQUEST_DURATION_BUCKETS.length;
      buckets[inf] = (buckets[inf] ?? 0) + 1;
    },
    recordFileStore(outcome) {
      fileStore[outcome] += 1;
    },
    render(ready) {
      const lines: string[] = [
        '# HELP superseo_api_info The release that runs.',
        '# TYPE superseo_api_info gauge',
        `superseo_api_info{release="${release}"} 1`,
        '# HELP superseo_api_ready Whether the database and Redis answer, tried when asked.',
        '# TYPE superseo_api_ready gauge',
        `superseo_api_ready{part="database"} ${ready.database ? 1 : 0}`,
        `superseo_api_ready{part="redis"} ${ready.redis ? 1 : 0}`,
        '# HELP superseo_api_requests_total Requests answered, excluding /healthz, /readyz and /version.',
        '# TYPE superseo_api_requests_total counter',
        `superseo_api_requests_total{outcome="ok"} ${requests.ok}`,
        `superseo_api_requests_total{outcome="refused"} ${requests.refused}`,
        `superseo_api_requests_total{outcome="failed"} ${requests.failed}`,
        '# HELP superseo_api_request_duration_seconds How long a request took.',
        '# TYPE superseo_api_request_duration_seconds histogram',
      ];
      for (let index = 0; index < REQUEST_DURATION_BUCKETS.length; index += 1) {
        const bound = REQUEST_DURATION_BUCKETS[index];
        lines.push(`superseo_api_request_duration_seconds_bucket{le="${bound}"} ${buckets[index] ?? 0}`);
      }
      lines.push(
        `superseo_api_request_duration_seconds_bucket{le="+Inf"} ${buckets[REQUEST_DURATION_BUCKETS.length] ?? 0}`,
        `superseo_api_request_duration_seconds_sum ${Number(durationSum.toFixed(6))}`,
        `superseo_api_request_duration_seconds_count ${durationCount}`,
        '# HELP superseo_api_file_store_requests_total Requests of the API to R2: ok or failed.',
        '# TYPE superseo_api_file_store_requests_total counter',
        `superseo_api_file_store_requests_total{outcome="ok"} ${fileStore.ok}`,
        `superseo_api_file_store_requests_total{outcome="failed"} ${fileStore.failed}`,
      );
      return `${lines.join('\n')}\n`;
    },
  };
}

/** Wraps R2-facing file store methods so every call increments `superseo_api_file_store_requests_total`. */
export function instrumentFileStore<T extends FileStore>(files: T, metrics: ApiMetrics): T {
  return new Proxy(files, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);
      if (typeof property !== 'string' || !r2NetworkMethods.has(property) || typeof value !== 'function') {
        return value;
      }
      return async (...args: unknown[]) => {
        try {
          const result: unknown = await (value as (...inner: unknown[]) => unknown).apply(target, args);
          metrics.recordFileStore('ok');
          return result;
        } catch (error) {
          metrics.recordFileStore('failed');
          throw error;
        }
      };
    },
  });
}

async function works(check: () => Promise<unknown>): Promise<boolean> {
  try {
    await check();
    return true;
  } catch {
    return false;
  }
}

export async function checkReady(api: Api): Promise<ReadyStatus> {
  const [database, redis] = await Promise.all([
    works(() =>
      api.database.transaction(
        { kind: 'job', app: api.server === 'main' ? 'app' : 'admin' },
        (trx) => sql`select 1`.execute(trx),
        { readOnly: true },
      ),
    ),
    works(() => api.redis.ping()),
  ]);
  return { database, redis };
}

function ipv4ToInt(address: string): number {
  return address.split('.').reduce((acc, octet) => ((acc << 8) | Number(octet)) >>> 0, 0);
}

function ipv6ToBigInt(address: string): bigint | null {
  const stripped = address.split('%')[0] ?? address;
  const halves = stripped.split('::');
  if (halves.length > 2) return null;
  const expand = (part: string): string[] => (part === '' ? [] : part.split(':'));
  const head = expand(halves[0] ?? '');
  const tail = halves.length === 2 ? expand(halves[1] ?? '') : [];
  const missing = 8 - head.length - tail.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  const groups = [...head, ...new Array<string>(missing).fill('0'), ...tail];
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    value = (value << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return value;
}

function sameSubnet(peer: string, local: string, netmask: string, family: 4 | 6): boolean {
  if (family === 4) {
    const mask = ipv4ToInt(netmask);
    return (ipv4ToInt(peer) & mask) === (ipv4ToInt(local) & mask);
  }
  const p = ipv6ToBigInt(peer);
  const l = ipv6ToBigInt(local);
  const m = ipv6ToBigInt(netmask);
  return p !== null && l !== null && m !== null && (p & m) === (l & m);
}

/**
 * Picks the local interface sharing the database's subnet (`data` in Compose) so Prometheus can scrape `:8081`
 * while `broker` on `browse` cannot. Falls back to loopback, never `0.0.0.0`.
 */
export async function resolveMetricsHost(
  databaseUrl: string,
  deps?: {
    readonly lookup?: (host: string) => Promise<{ readonly address: string; readonly family: number }>;
    readonly interfaces?: () => NodeJS.Dict<NetworkInterfaceInfo[]>;
  },
): Promise<{ readonly host: string; readonly fallbackReason: string | null }> {
  let host: string;
  try {
    host = new URL(databaseUrl).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return { host: '127.0.0.1', fallbackReason: 'database_url_invalid' };
  }
  if (host === '' || host === '127.0.0.1' || host === '::1' || host === 'localhost') {
    return { host: '127.0.0.1', fallbackReason: null };
  }
  try {
    const peer =
      isIP(host) !== 0
        ? { address: host, family: isIP(host) }
        : await (deps?.lookup ?? ((name) => dnsLookup(name)))(host);
    if (peer.family !== 4 && peer.family !== 6) {
      return { host: '127.0.0.1', fallbackReason: 'unsupported_address_family' };
    }
    const all = (deps?.interfaces ?? networkInterfaces)();
    for (const entry of Object.values(all).flatMap((entries) => entries ?? [])) {
      const family = entry.family === 'IPv4' ? 4 : entry.family === 'IPv6' ? 6 : 0;
      if (family !== peer.family) continue;
      if (sameSubnet(peer.address, entry.address, entry.netmask, peer.family)) {
        return { host: entry.address, fallbackReason: null };
      }
    }
    return { host: '127.0.0.1', fallbackReason: 'no_matching_interface' };
  } catch {
    return { host: '127.0.0.1', fallbackReason: 'dns_lookup_failed' };
  }
}

/** Internal HTTP server serving only `GET /metrics` in Prometheus text format. */
export function createMetricsServer(parts: {
  readonly metrics: ApiMetrics;
  readonly ready: () => Promise<ReadyStatus>;
  readonly log: Log;
}): Server {
  const { metrics, ready, log } = parts;
  return createServer((request, response) => {
    const send = (code: number, type: string, body: string) => {
      response.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
    };
    const path = new URL(request.url ?? '/', 'http://api').pathname;
    if (path !== '/metrics') {
      send(404, 'application/json', '{"ok":false}');
      return;
    }
    if (request.method !== 'GET') {
      send(405, 'application/json', '{"ok":false}');
      return;
    }
    ready()
      .then((status) => {
        send(200, 'text/plain; version=0.0.4', metrics.render(status));
      })
      .catch((error: unknown) => {
        log.error({ error }, 'The metrics server');
        send(503, 'application/json', '{"ok":false}');
      });
  });
}
