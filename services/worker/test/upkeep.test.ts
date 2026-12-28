/** Partitions, what is past its kept-for period, and the hash of the logs. */
import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildProduct } from '@superseo/testing/builders/product';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashKey } from '../src/jobs/audit.hash_day.ts';
import { keptDays } from '../src/retention/organization.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';

const day = 86_400_000;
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
const ago = (days: number) => new Date(app.clock.now().getTime() - days * day);
const put = async (key: string) => {
  await app.fakes.ports.files.put({ key, body: new Uint8Array([1]), content_type: 'text/plain' });
  return key;
};
const there = (key: string) => app.fakes.files.kept.has(key);
const query = async (text: string, values: unknown[] = []) => (await worker.pool.query(text, values)).rows;

describe('the kept-for periods', () => {
  it('are the platform’s, or the shorter ones of the organization', () => {
    expect(keptDays({})).toEqual({ raw_files: 396, recordings: 30, run_content: 90 });
    expect(keptDays({ raw_files: 10, recordings: 400, run_content: null })).toEqual({
      raw_files: 10,
      recordings: 30,
      run_content: 90,
    });
  });

  it('end for the bytes and then for the row, in one organization by its own days', async () => {
    const samples = async (orgId: string, name: string, days: number) => {
      const product = await buildProduct(app.build, { org_id: orgId, name });
      const source = await app.build.row('metric_sources', {
        org_id: orgId,
        product_id: product.id,
        source: 'pagespeed',
        target: name,
      } as never);
      const key = await put(`org/${orgId}/raw/${name}`);
      const run = await app.build.row('collector_runs', {
        org_id: orgId,
        product_id: product.id,
        metric_source_id: source.id,
        raw_file_key: key,
        created_at: ago(days),
      });
      const agentRun = await app.build.row('runs', {
        org_id: orgId,
        agent_type: 'drafter',
        trigger: 'event',
        state: 'done',
        finished_at: app.clock.now(),
        budget_micros: 1,
        max_steps: 1,
      } as never);
      const content = await app.build.row('run_content', {
        org_id: orgId,
        run_id: agentRun.id,
        direction: 'input',
        kind: 'message',
        content: json({}) as never,
        created_at: ago(days),
      });
      return { key, run: run.id, content: content.id };
    };
    await query(
      'update org_settings set raw_files_kept_days = 20, run_content_kept_days = 20 where org_id = $1',
      [codonic.id],
    );
    const old = await samples(codonic.id, 'old', 21);
    const young = await samples(codonic.id, 'young', 19);
    const theirs = await samples(tidewater.id, 'theirs', 21);

    const gone = app.main.api.ids.next();
    const goneKey = await put(`org/${codonic.id}/upload/${gone}`);
    await app.build.row('files', {
      id: gone,
      org_id: codonic.id,
      kind: 'upload',
      name: 'Gone',
      r2_key: goneKey,
      content_type: 'text/plain',
      state: 'deleted',
      deleted_at: ago(1),
    });

    await worker.add('retention.purge');
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
    expect(there(old.key)).toBe(false);
    expect((await app.find('collector_runs', old.run))?.raw_file_deleted_at).toEqual(app.clock.now());
    expect(await app.find('run_content', old.content)).toBeUndefined();
    for (const kept of [young, theirs]) {
      expect(there(kept.key)).toBe(true);
      expect((await app.find('collector_runs', kept.run))?.raw_file_deleted_at).toBeNull();
      expect(await app.find('run_content', kept.content)).toBeDefined();
    }
    expect(there(goneKey)).toBe(false);
  });

  it('end for a recording in the cloud with its file, and for one of a runner without', async () => {
    const recording = async (place: 'cloud' | 'runner', keptUntil: Date) => {
      const key = await put(`org/${codonic.id}/recording/${app.main.api.ids.next()}`);
      const id = app.main.api.ids.next();
      const client = await worker.pool.connect();
      try {
        // The session and the runner it points at are left out.
        await client.query('set session_replication_role = replica');
        await client.query(
          `insert into recordings (id, org_id, session_id, place, runner_id, state, file_key, ended_at, kept_until, action_log)
           values ($1, $2, $3, $4, $5, 'stored', $6, $7, $8, '[{"act": "click"}]')`,
          [
            id,
            codonic.id,
            app.main.api.ids.next(),
            place,
            place === 'runner' ? app.main.api.ids.next() : null,
            key,
            ago(2),
            keptUntil,
          ],
        );
      } finally {
        await client.query('set session_replication_role = origin');
        client.release();
      }
      return { id, key };
    };
    const cloud = await recording('cloud', ago(0));
    const runner = await recording('runner', ago(0));
    const kept = await recording('cloud', ago(-1));
    await worker.add('retention.purge');
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
    for (const { id } of [cloud, runner]) {
      expect(await app.find('recordings', id)).toMatchObject({
        state: 'deleted',
        file_key: null,
        action_log: [],
      });
    }
    expect([there(cloud.key), there(runner.key), there(kept.key)]).toEqual([false, true, true]);
    expect((await app.find('recordings', kept.id))?.state).toBe('stored');
  });

  it('take events away after 14 days', async () => {
    const event = (days: number) =>
      query(
        `insert into events (org_id, number, name, record_kind, record_id, caller_kind, job_kind, at)
         values ($1, $2, 'pause.ended', 'org_settings', $1, 'job', 'sweep.timers', $3) returning id`,
        [codonic.id, 100_000 + days, ago(days)],
      ).then(([row]) => String(row.id));
    const [old, young] = [await event(15), await event(13)];
    await worker.add('retention.purge');
    await worker.work();
    expect(await app.find('events', old)).toBeUndefined();
    expect(await app.find('events', young)).toBeDefined();
  });
});

it('makes the partitions three months ahead, and the alert ends', async () => {
  app.clock.set(new Date('2027-09-20T00:40:00Z'));
  const missing = async () => (await worker.worker.monitor.numbers()).partitions_missing;
  expect(await missing()).toContain('events');
  await worker.add('db.create_partitions');
  expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
  expect(await missing()).toEqual([]);
  const [row] = await query("select to_regclass('public.events_y2027m12') is not null as made");
  expect(row.made).toBe(true);
});

it('writes the hash of each day’s logs once beside the backup, and makes up for a missed night', async () => {
  app.clock.set(new Date('2027-01-20T00:20:00Z'));
  const { kept } = worker.backups;
  await query(
    `insert into audit_log (org_id, operation, effect, caller_kind, job_kind, outcome, at)
     values ($1, 'facts.update', 'WRITE', 'job', 'sweep.timers', 'ok', '2027-01-19T12:00:00Z')`,
    [codonic.id],
  );
  await worker.add('audit.hash_day');
  expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
  expect([...kept.keys()]).toHaveLength(7);
  const text = () => kept.get(hashKey('2027-01-19'))?.body.toString('utf8') ?? '';
  const before = text();
  const { logs } = JSON.parse(before);
  expect(logs.map(({ log }: { log: string }) => log)).toEqual([
    'audit_log',
    'access_log',
    'mcp_calls',
    'security_events',
  ]);
  expect(logs[0].rows).toBe(1);
  expect(logs[0].sha256).toMatch(/^[0-9a-f]{64}$/);

  await query(
    "insert into audit_log (org_id, operation, effect, caller_kind, job_kind, outcome, at) values ($1, 'x.y', 'WRITE', 'job', 'x', 'ok', '2027-01-19T13:00:00Z')",
    [codonic.id],
  );
  await worker.add('audit.hash_day');
  await worker.work();
  expect(text()).toBe(before);
});

it('detects when an audit_log row is mutated by superseo_owner after audit.hash_day', async () => {
  app.clock.set(new Date('2027-01-26T00:20:00Z'));
  const dayStr = '2027-01-25';
  const [inserted] = await query(
    `insert into audit_log (org_id, operation, effect, caller_kind, job_kind, outcome, at)
     values ($1, 'facts.update', 'WRITE', 'job', 'sweep.timers', 'ok', '2027-01-25T12:00:00Z')
     returning id`,
    [codonic.id],
  );
  await worker.add('audit.hash_day');
  expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
  const manifest = JSON.parse(worker.backups.kept.get(hashKey(dayStr))?.body.toString('utf8') ?? '{}') as {
    day: string;
    logs: { log: string; rows: number; sha256: string }[];
  };
  const savedAudit = manifest.logs.find((entry) => entry.log === 'audit_log');
  expect(savedAudit).toMatchObject({ rows: 1, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });

  const hashNow = async () =>
    app.owner.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
      const { rows } = await sql<{ row_count: string | number; hash: string }>`
        select row_count, hash from app.log_day_hash('audit_log', ${dayStr}::date)`.execute(trx);
      if (rows[0] === undefined) throw new Error('audit_log returned no hash');
      return rows[0];
    });
  const beforeTamper = await hashNow();
  expect({ rows: Number(beforeTamper.row_count), sha256: beforeTamper.hash }).toEqual({
    rows: savedAudit?.rows,
    sha256: savedAudit?.sha256,
  });

  await app.owner.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
    await trx
      .updateTable('audit_log')
      .set({ operation: 'facts.tampered' })
      .where('id', '=', String(inserted.id))
      .execute();
  });
  const afterTamper = await hashNow();
  expect(Number(afterTamper.row_count)).toBe(savedAudit?.rows);
  expect(afterTamper.hash).not.toBe(savedAudit?.sha256);
});

describe('upkeep failure handling', () => {
  it('retention.purge purges healthy orgs, reports failure when one org fails, and retries', async () => {
    const { files } = app.fakes.ports;
    const badKey = await put(`org/${codonic.id}/upload/${app.main.api.ids.next()}`);
    const goodKey = await put(`org/${tidewater.id}/upload/${app.main.api.ids.next()}`);
    await app.build.row('files', {
      org_id: codonic.id,
      kind: 'upload',
      name: 'Bad',
      r2_key: badKey,
      content_type: 'text/plain',
      state: 'deleted',
      deleted_at: ago(1),
    });
    await app.build.row('files', {
      org_id: tidewater.id,
      kind: 'upload',
      name: 'Good',
      r2_key: goodKey,
      content_type: 'text/plain',
      state: 'deleted',
      deleted_at: ago(1),
    });
    const originalRemove = files.remove.bind(files);
    files.remove = async (key: string) => {
      if (key === badKey) throw new Error('R2 down for codonic');
      return originalRemove(key);
    };
    try {
      await worker.add('retention.purge');
      const [end] = await worker.work();
      expect(['tried_again', 'failed']).toContain(end?.outcome);
      expect(there(goodKey)).toBe(false);
      expect(there(badKey)).toBe(true);
    } finally {
      files.remove = originalRemove;
    }
  });

  it('db.create_partitions propagates database errors', async () => {
    const { system } = worker.worker.services;
    const original = system.transaction.bind(system);
    system.transaction = (() =>
      Promise.reject(new Error('partition DDL failed'))) as typeof system.transaction;
    try {
      await worker.add('db.create_partitions');
      const [end] = await worker.work();
      expect(['tried_again', 'failed']).toContain(end?.outcome);
    } finally {
      system.transaction = original;
    }
  });

  it('audit.hash_day propagates backup storage failures', async () => {
    app.clock.set(new Date('2027-02-15T00:20:00Z'));
    const { backups } = worker.worker.services;
    const originalPut = backups.put;
    Object.assign(backups, {
      put: async () => {
        throw new Error('backup bucket unreachable');
      },
    });
    try {
      await worker.add('audit.hash_day');
      const ends = await worker.work();
      const end = ends.find((one) => one.kind === 'audit.hash_day');
      expect(['tried_again', 'failed']).toContain(end?.outcome);
    } finally {
      Object.assign(backups, { put: originalPut });
    }
  });
});
