import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import type { WorkerRecord } from '@superseo/api-contract/ops/admin/worker';
import { buildPlatformSetting } from '@superseo/testing/builders/mcp_events_platform';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { dropWorkerRecord, keepWorkerRecord } from '../../../src/domain/fleet/workers.ts';
import { conforms } from '../../conforms.ts';

const minute = 60_000;
let app: TestApp;
beforeAll(async () => {
  app = await createTestApp();
});
afterAll(() => app.close());
beforeEach(async () => {
  await app.database.pool('superseo_owner').query('delete from platform_settings');
});

const at = (minutes: number) => new Date(app.clock.now().getTime() + minutes * minute).toISOString();
const record = (id: string, more: Partial<WorkerRecord> = {}): WorkerRecord => ({
  id,
  release: '1.2.0',
  started_at: at(-60),
  heartbeat_at: at(0),
  concurrency: 8,
  kinds: ['mail.sync', 'run.step', 'gone.long_ago'],
  running: [],
  jobs_done: 41,
  tries_failed: 3,
  jobs_failed: 1,
  ended: {},
  ...more,
});
/** As a worker does it: with the admin role, as a job. */
const keep = (...records: WorkerRecord[]) =>
  app.database.admin.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
    for (const one of records) await keepWorkerRecord(trx, one, app.clock.now());
  });

describe('worker.list', () => {
  test('has the health, the queues, the work and the failures of each worker', async () => {
    const running = [
      { job_id: '7', kind: 'mail.sync', org_id: tidewater.id, since: at(-1) },
      { job_id: '8', kind: 'run.step', org_id: codonic.id, since: at(-2) },
      { job_id: '9', kind: 'retention.purge', org_id: null, since: at(-3) },
    ];
    await keep(record('w1', { running }));
    const { workers } = await app.staff.support.ok('worker.list', {});
    const { ended: _, ...own } = record('w1');
    expect(workers).toEqual([
      {
        ...own,
        health: 'well',
        queues: ['runs', 'mail', 'other'],
        kinds: ['mail.sync', 'run.step'],
        running: [
          { ...running[0], org_name: 'Tidewater' },
          { ...running[1], org_name: 'Codonic' },
          { ...running[2], org_name: null },
        ],
      },
    ]);
    const scoped = await app.staff.scoped.ok('worker.list', {});
    expect(scoped.workers[0]?.running).toMatchObject([
      { job_id: '7', org_id: null, org_name: null },
      { job_id: '8', org_name: 'Codonic' },
      { job_id: '9', org_id: null },
    ]);
  });

  test('says which fell silent, and leaves out what has been silent for a day', async () => {
    await keep(
      record('well', { heartbeat_at: at(-1), started_at: at(-10) }),
      record('late', { heartbeat_at: at(-2), started_at: at(-20) }),
      record('silent', { heartbeat_at: at(-10), started_at: at(-30) }),
      record('gone', { heartbeat_at: at(-24 * 60) }),
    );
    const health = async () =>
      (await app.staff.support.ok('worker.list', {})).workers.map((one) => [one.id, one.health]);
    expect(await health()).toEqual([
      ['well', 'well'],
      ['late', 'late'],
      ['silent', 'silent'],
    ]);
    // The next one that writes takes the old record away, and one that stops takes its own.
    await keep(record('well', { started_at: at(-10) }));
    const { rows } = await app.database
      .pool('superseo_owner')
      .query("select value from platform_settings where key = 'worker.records'");
    expect(Object.keys(rows[0].value).sort()).toEqual(['late', 'silent', 'well']);
    await app.database.admin.transaction({ kind: 'job', app: 'admin' }, (trx) =>
      dropWorkerRecord(trx, record('late'), app.clock.now()),
    );
    expect(await health()).toEqual([
      ['well', 'well'],
      ['silent', 'silent'],
    ]);
  });

  test('says when a worker last swept, and answers with no worker at all', async () => {
    expect(await app.staff.support.ok('worker.list', {})).toEqual({
      workers: [],
      silence: { late_after_minutes: 2, silent_after_minutes: 10 },
      last_sweep_at: null,
    });
    await buildPlatformSetting(app.build, {
      key: 'worker.schedule',
      value: JSON.stringify({ swept_at: at(-1), runs: {} }),
    });
    expect((await app.staff.support.ok('worker.list', {})).last_sweep_at).toBe(at(-1));
  });
});

conforms('admin', 'worker', () => app, { 'worker.list': () => ({}) });
