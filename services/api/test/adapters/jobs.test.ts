import type { QueuedJob } from '@superseo/api-contract/ports';
import { prepareQueue } from '@superseo/db/queue';
import { createTestDatabase, type TestDatabase } from '@superseo/db/testing';
import { makeWorkerUtils, type WorkerUtils } from 'graphile-worker';
import pg from 'pg';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { createJobs } from '../../src/adapters/jobs.ts';

let database: TestDatabase;
let utils: WorkerUtils;
const query = async (text: string) => (await utils.withPgClient((client) => client.query(text))).rows;

beforeAll(async () => {
  database = await createTestDatabase();
  const pool = new pg.Pool({ connectionString: database.url, max: 2 });
  pool.on('error', () => undefined);
  pool.on('connect', (client) => client.on('error', () => undefined));
  await prepareQueue(pool);
  await pool.end();
  utils = await makeWorkerUtils({ connectionString: database.url });
});
afterAll(async () => {
  await utils.release();
  await database.drop();
});

const job: QueuedJob = {
  kind: 'run.step',
  payload: { run_id: 'run-1' },
  run_at: new Date('2027-01-13T09:00:00Z'),
  key: 'run:1',
  queue: 'supervisor:1',
};
const waiting = () => query('select task_identifier, queue_name, key, run_at from graphile_worker.jobs');
const caller = { kind: 'job', app: 'app' } as const;

test('a job is queued with its transaction, and once for one key', async () => {
  const jobs = createJobs();
  const undone = database.api.transaction(caller, async (trx) => {
    await jobs.add(trx, job);
    throw new Error('undo');
  });
  await expect(undone).rejects.toThrow('undo');
  expect(await waiting()).toEqual([]);

  for (const role of [database.api, database.admin]) {
    await role.transaction(caller, (trx) => jobs.add(trx, job));
  }
  expect(await waiting()).toEqual([
    { task_identifier: 'run.step', queue_name: 'supervisor:1', key: 'run:1', run_at: job.run_at },
  ]);
});

test('work that waits for its next try is not begun afresh, and other work under its key is', async () => {
  const jobs = createJobs();
  const at = new Date('2027-01-13T10:00:00Z');
  const tries = async () =>
    (await query("select attempts, run_at from graphile_worker._private_jobs where key = 'run:2'"))[0];
  const add = (more: Partial<QueuedJob>) =>
    database.api.transaction(caller, (trx) => jobs.add(trx, { ...job, key: 'run:2', ...more }));
  await add({});
  await query(`update graphile_worker._private_jobs set attempts = 2, run_at = '${at.toISOString()}'
    where key = 'run:2'`);
  await add({});
  expect(await tries()).toEqual({ attempts: 2, run_at: at });
  await add({ payload: { run_id: 'another' } });
  expect(await tries()).toEqual({ attempts: 0, run_at: job.run_at });
});
