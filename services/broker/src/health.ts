/**
 * What the program measures of itself (25 sections 2, 3 and 10): how many sessions it has, and above all their
 * memory, since a browser is what outgrows the server first. The numbers go out in the beat, and on the small
 * server inside the container's network, which has nothing of a page, a session or a customer.
 */
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { freemem, loadavg, totalmem } from 'node:os';
import type { MachineHealth } from '@superseo/browser-protocol';
import type { Log } from './log.ts';

const numberIn = async (path: string): Promise<number | null> => {
  try {
    const value = Number((await readFile(path, 'utf8')).trim());
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
};

/** Of the container where it has a limit, and else of the machine. */
export async function readMemory(): Promise<{ used: number; most: number }> {
  const [used, most] = await Promise.all([
    numberIn('/sys/fs/cgroup/memory.current'),
    numberIn('/sys/fs/cgroup/memory.max'),
  ]);
  if (used !== null && most !== null) return { used, most };
  return { used: totalmem() - freemem(), most: totalmem() };
}

const mb = (bytes: number) => Math.round(bytes / 1024 / 1024);

export interface Counts {
  sessions_started: number;
  sessions_finished: number;
  sessions_failed: number;
  sessions_not_taken: number;
  connections_refused: number;
  /** The most that one session has held. */
  session_memory_most: number;
}
export const newCounts = (): Counts => ({
  sessions_started: 0,
  sessions_finished: 0,
  sessions_failed: 0,
  sessions_not_taken: 0,
  connections_refused: 0,
  session_memory_most: 0,
});

export interface Vitals {
  readonly is_connected: boolean;
  readonly sessions: number;
  readonly sessions_most: number;
  readonly session_memory: readonly number[];
  readonly memory: { readonly used: number; readonly most: number };
  readonly counts: Readonly<Counts>;
}

export const healthOf = ({
  sessions,
  sessions_most,
  session_memory,
  memory,
  counts,
}: Vitals): MachineHealth => ({
  sessions,
  sessions_most,
  memory_used_mb: mb(memory.used),
  memory_most_mb: mb(memory.most),
  memory_share: Math.round((memory.used / Math.max(1, memory.most)) * 100) / 100,
  session_memory_mb: mb(Math.max(0, ...session_memory)),
  session_memory_most_mb: mb(counts.session_memory_most),
  load: Math.round((loadavg()[0] ?? 0) * 100) / 100,
  sessions_started: counts.sessions_started,
  sessions_failed: counts.sessions_failed,
});

/** The format of the metrics store, as the worker writes it. */
export function renderVitals(vitals: Vitals, release: string): string {
  const { counts, memory } = vitals;
  const lines: string[] = [];
  const add = (name: string, kind: 'gauge' | 'counter', help: string, value: number, labels = '') => {
    lines.push(`# HELP superseo_broker_${name} ${help}`, `# TYPE superseo_broker_${name} ${kind}`);
    lines.push(`superseo_broker_${name}${labels} ${value}`);
  };
  add('info', 'gauge', 'The release that runs.', 1, `{release=${JSON.stringify(release)}}`);
  add('connected', 'gauge', 'Whether the line to the API is up.', vitals.is_connected ? 1 : 0);
  add('sessions', 'gauge', 'Browser sessions now.', vitals.sessions);
  add('sessions_most', 'gauge', 'How many it takes at once.', vitals.sessions_most);
  add('memory_bytes', 'gauge', 'Memory of the container.', memory.used);
  add('memory_limit_bytes', 'gauge', 'Its limit.', memory.most);
  const largest = Math.max(0, ...vitals.session_memory);
  add('session_memory_bytes', 'gauge', 'Memory of the largest session now.', largest);
  add('session_memory_most_bytes', 'gauge', 'The most that one session held.', counts.session_memory_most);
  add('sessions_started_total', 'counter', 'Sessions whose pass was taken.', counts.sessions_started);
  add('sessions_finished_total', 'counter', 'Sessions that closed by the rule.', counts.sessions_finished);
  add('sessions_failed_total', 'counter', 'Sessions that crashed or never came up.', counts.sessions_failed);
  add('sessions_not_taken_total', 'counter', 'Sessions that were refused.', counts.sessions_not_taken);
  add(
    'connections_refused_total',
    'counter',
    'Connections of a page to an address that is never opened.',
    counts.connections_refused,
  );
  return `${lines.join('\n')}\n`;
}

/** `/healthz` for the container, `/version` for the deploy script, `/metrics` for the metrics store. */
export function createHealthServer(parts: {
  readonly vitals: () => Promise<Vitals>;
  readonly release: string;
  readonly log: Log;
}): Server {
  const { vitals, release, log } = parts;
  const json = 'application/json';
  async function answer(path: string): Promise<{ code: number; type: string; body: string }> {
    if (path === '/version') return { code: 200, type: json, body: JSON.stringify({ release }) };
    if (path === '/healthz') {
      const { is_connected, sessions } = await vitals();
      return {
        code: is_connected ? 200 : 503,
        type: json,
        body: JSON.stringify({ ok: is_connected, connected: is_connected, sessions }),
      };
    }
    if (path === '/metrics') {
      return { code: 200, type: 'text/plain; version=0.0.4', body: renderVitals(await vitals(), release) };
    }
    return { code: 404, type: json, body: '{"ok":false}' };
  }
  return createServer((request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://broker');
    const send = ({ code, type, body }: Awaited<ReturnType<typeof answer>>) =>
      response.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }).end(body);
    if (request.method !== 'GET') {
      send({ code: 405, type: json, body: '{"ok":false}' });
      return;
    }
    answer(pathname).then(send, (error: unknown) => {
      log.error({ error }, 'The health server');
      send({ code: 503, type: json, body: '{"ok":false}' });
    });
  });
}
