/** The configuration, the health server, the worker's record and the heartbeat. */
import type { AddressInfo } from 'node:net';
import { ConfigError, type Log, silentLog } from '@superseo/api';
import { codonic, createTestApp, type TestApp, testEnvironment } from '@superseo/api/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assembleWorker } from '../src/compose.ts';
import { readWorkerConfig } from '../src/config.ts';
import { createHeartbeatChecker } from '../src/health/heartbeat.ts';
import { readWorkers } from '../src/health/record.ts';
import { createHealthServer } from '../src/health/server.ts';
import { schedules } from '../src/schedule/table.ts';
import { createTestWorker, type TestWorker, workerEnvironment } from '../src/testing.ts';

let app: TestApp;
let worker: TestWorker;
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app);
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});

describe('the configuration', () => {
  const { ROUTE_TABLE: _, ...main } = testEnvironment('main');
  const whole = workerEnvironment(main);
  const read = (path: string) => `the text of ${path}`;

  it('is that of the main server with the worker’s own beside it', () => {
    const config = readWorkerConfig({ ...whole, WORKER_JOBS: '12', AGENTS: 'off' }, read);
    expect(config).toMatchObject({ jobs: 12, backupBucket: 'backups', api: { server: 'main' } });
    expect(config.api.hard.agents).toBe(false);
    expect(config.secret('HEARTBEAT_URL_FILE')).toBe('the text of /run/secrets/heartbeat_url');
    expect(readWorkerConfig(whole, read).jobs).toBe(6);
  });

  it('names what is missing, wrong or not for a worker, and never a secret', () => {
    const { HEARTBEAT_URL_FILE: _none, ...rest } = whole;
    const problems = (environment: Record<string, string>, readFile = read) => {
      try {
        readWorkerConfig(environment, readFile);
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigError);
        return (error as Error).message;
      }
      return '';
    };
    expect(problems(rest)).toContain('HEARTBEAT_URL_FILE: missing');
    expect(problems({ ...whole, WORKER_JOBS: '0' })).toContain('WORKER_JOBS');
    expect(problems({ ...whole, ROUTE_TABLE: 'admin' })).toContain('ROUTE_TABLE');
    expect(problems({ ...whole, NOBODY_KNOWS: 'x' })).toContain('NOBODY_KNOWS');
    expect(problems(whole, () => ' ')).toContain('is empty');
  });
});

describe('the health server', () => {
  async function serve(working = true) {
    const server = createHealthServer({
      monitor: worker.worker.monitor,
      clock: app.clock,
      log: silentLog,
      release: '1.2.3',
      working: () => working,
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    return {
      get: (path: string, method = 'GET') => fetch(`http://127.0.0.1:${port}${path}`, { method }),
      close: () => new Promise((done) => server.close(done)),
    };
  }

  it('answers for the container, the deploy script and the metrics store', async () => {
    const { get, close } = await serve();
    try {
      const health = await get('/healthz');
      expect(health.status).toBe(200);
      expect(await health.json()).toEqual({ ok: true, database: true, redis: true, working: true });
      expect(await (await get('/version')).json()).toEqual({ release: '1.2.3' });
      expect((await get('/nothing')).status).toBe(404);
      expect((await get('/healthz', 'POST')).status).toBe(405);

      await worker.tick();
      const file_id = '7b0c6f5e-0f5d-4c57-9a43-1f0f3a4d2c11';
      await worker.add('data.export', { org_id: codonic.id, file_id });
      app.clock.advance(90_000);
      const text = await (await get('/metrics')).text();
      expect(text).toContain('superseo_worker_oldest_waiting_job_seconds{class="other"} 90');
      expect(text).toContain('superseo_worker_oldest_waiting_job_seconds{class="agents"} 0');
      expect(text).toContain('superseo_worker_sweep_age_seconds 90');
      expect(text).toContain('superseo_worker_partitions_missing 0');
      // The notifier's numbers are by organization (25 section 9.1), and no job's payload is in any.
      expect(text).not.toContain(file_id);
      const named = text.split('\n').filter((line) => line.includes(codonic.id));
      expect(named.length).toBeGreaterThan(0);
      for (const line of named) expect(line).toContain(`{organization="${codonic.id}"`);
      await worker.work();
    } finally {
      await close();
    }
  });

  it('is alive and not ready once it was told to stop', async () => {
    const { get, close } = await serve(false);
    try {
      expect((await get('/healthz')).status).toBe(200);
      expect((await get('/readyz')).status).toBe(503);
    } finally {
      await close();
    }
  });
});

it('sees the jobs that it cannot run, and says once which schedules stand still', async () => {
  const said: unknown[] = [];
  const log: Log = { ...silentLog, warn: (fields) => said.push(fields) };
  const parts = { ...worker.worker.services, log };
  const bare = await assembleWorker(parts, { pool: worker.pool, definitions: new Map(), consumers: [] });
  await worker.add('data.export', { org_id: codonic.id, file_id: codonic.id });
  try {
    const { queue } = await bare.monitor.numbers();
    expect(queue.find((row) => row.class === 'other')).toMatchObject({ waiting: 1 });
    expect(bare.word.record().kinds).toEqual([]);
  } finally {
    await worker.pool.query('delete from graphile_worker._private_jobs');
  }
  const { scheduler } = bare.services;
  expect(await scheduler.queueDue(null)).toEqual({ runs: new Map(), queued: 0 });
  await scheduler.queueDue(null);
  expect(said).toEqual(schedules.map(({ kind }) => ({ kind })));
});

it('says what it serves, what it runs and what failed, for as long as it is heard', async () => {
  const { redis } = worker.worker.services;
  const { word } = worker.worker;
  word.started({ kind: 'data.export', job_id: '7', org_id: codonic.id });
  await word.tell();
  const { id } = word.record();
  const mine = async () => (await readWorkers(redis)).find((record) => record.id === id);
  expect(await mine()).toMatchObject({
    release: 'test',
    concurrency: 6,
    running: [{ job_id: '7', kind: 'data.export' }],
    kinds: expect.arrayContaining(['sweep.timers', 'data.export']),
  });
  const listed = await app.staff.owner.ok('worker.list', {});
  expect(listed.workers.find((one) => one.id === id)).toMatchObject({
    id,
    release: 'test',
    concurrency: 6,
    running: [{ job_id: '7', kind: 'data.export' }],
  });
  word.ended({ kind: 'data.export', job_id: '7', org_id: codonic.id, outcome: 'failed', next: null });
  await word.tell();
  expect(await mine()).toMatchObject({ running: [], jobs_failed: 1 });
  expect(await redis.pttl(`worker:record:${id}`)).toBeGreaterThan(0);
  const stop = new AbortController();
  const loop = word.run(stop.signal);
  stop.abort();
  await loop;
  expect(await mine()).toBeUndefined();
  expect((await app.staff.owner.ok('worker.list', {})).workers.find((one) => one.id === id)).toBeUndefined();
});

describe('the heartbeat', () => {
  const address = 'https://checker.example/secret-of-the-address';
  it('is one POST, and an error that does not name the address', async () => {
    const asked: [string, string | undefined][] = [];
    const answering =
      (status: number): typeof fetch =>
      async (url, init) => {
        asked.push([String(url), init?.method]);
        return new Response(null, { status });
      };
    await createHeartbeatChecker(address, answering(200)).beat();
    expect(asked).toEqual([[address, 'POST']]);
    await expect(createHeartbeatChecker(address, answering(500)).beat()).rejects.toThrow(/answered 500$/);
    const broken = createHeartbeatChecker(address, () => Promise.reject(new Error(address)));
    await expect(broken.beat()).rejects.toThrow('The heartbeat checker did not answer');
    expect(() => createHeartbeatChecker('http://checker.example', fetch)).toThrow(/https/);
  });
});
