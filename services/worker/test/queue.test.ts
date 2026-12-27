/** The queue's own schema and functions, and what becomes of a job: done, tried again, held, failed, cut short. */

import { silentLog } from '@superseo/api';
import { codonic, createTestApp, staff, type TestApp } from '@superseo/api/testing';
import type { JobKind } from '@superseo/api-contract/manifest/jobs';
import { createDatabase } from '@superseo/db';
import { createTestDatabase } from '@superseo/db/testing';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createJobs } from '../src/api.ts';
import type { JobContext } from '../src/context.ts';
import { defineJob, GiveUpError, type Later, later } from '../src/define.ts';
import { createQueue } from '../src/queue/queue.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';

const minute = 60_000;
type Behaviour = (ctx: JobContext, payload: Record<string, unknown>) => Promise<Later | undefined>;
let app: TestApp;
let worker: TestWorker;
let behave: Behaviour = async () => undefined;
let gaveUp: string[] = [];

const probe = (kind: JobKind) =>
  defineJob({
    kind,
    payload: z.looseObject({ org_id: z.uuid().optional(), wanted: z.string().optional() }),
    run: (ctx, payload) => behave(ctx, payload),
    async gaveUp(_ctx, payload, error) {
      gaveUp.push(`${payload.wanted ?? kind}: ${(error as Error).message}`);
    },
  });

beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app, {
    jobs: [probe('run.step'), probe('send.approved'), probe('collect.site_crawl'), probe('mail.sync')],
    drainMs: 50,
  });
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});
afterEach(async () => {
  behave = async () => undefined;
  gaveUp = [];
  await worker.pool.query('delete from graphile_worker._private_jobs');
  await worker.pool.query('delete from feature_switches');
  await worker.pool.query(`update org_settings set agents_paused = false, agents_paused_at = null,
     outbound_paused = false, outbound_paused_at = null`);
  await worker.pool.query('delete from job_acks');
});

const switchOn = (key: string, orgId: string | null = null) =>
  app.build.row('feature_switches', { key, is_on: true, org_id: orgId, reason: 'A test' });

describe('the functions of the queue', () => {
  it('can be made again and again, by workers that start together', async () => {
    const { queue } = worker.worker.services;
    await Promise.all([queue.prepare(), queue.prepare()]);
  });

  it('writes a job with the transaction, on the clock of the program, and one job for one key', async () => {
    const { app: database, jobs } = worker.worker.services;
    const add = (trx: Parameters<typeof jobs.add>[0], n: number) =>
      jobs.add(trx, {
        kind: 'mail.sync',
        payload: { org_id: codonic.id, n },
        run_at: null,
        key: 'mail.sync:one',
        queue: 'mailbox:one',
      });
    const caller = { kind: 'job', app: 'app', orgId: codonic.id } as const;
    await expect(
      database.transaction(caller, async (trx) => {
        await add(trx, 1);
        throw new Error('undone');
      }),
    ).rejects.toThrow('undone');
    expect(await worker.queued()).toEqual([]);
    await database.transaction(caller, (trx) => add(trx, 2));
    await database.transaction(caller, (trx) => add(trx, 3));
    const jobsNow = await worker.queued();
    expect(jobsNow).toHaveLength(1);
    expect(jobsNow[0]).toMatchObject({ payload: { n: 3 }, queue: 'mailbox:one', run_at: app.clock.now() });
  });

  it('does not pull a waiting job with the same payload forward when re-enqueued earlier', async () => {
    const { app: database, jobs } = worker.worker.services;
    const caller = { kind: 'job', app: 'app', orgId: codonic.id } as const;
    const laterAt = new Date(app.clock.now().getTime() + 10 * minute);
    await database.transaction(caller, (trx) =>
      jobs.add(trx, {
        kind: 'send.approved',
        payload: { org_id: codonic.id, approval_id: '00000000-0000-4000-8000-000000000001' },
        run_at: laterAt,
        key: 'send.approved:one',
        queue: null,
      }),
    );
    await database.transaction(caller, (trx) =>
      jobs.add(trx, {
        kind: 'send.approved',
        payload: { org_id: codonic.id, approval_id: '00000000-0000-4000-8000-000000000001' },
        run_at: app.clock.now(),
        key: 'send.approved:one',
        queue: null,
        keep_later: true,
      }),
    );
    expect(await worker.queued('send.approved')).toMatchObject([{ attempts: 0, run_at: laterAt }]);
    await database.transaction(caller, (trx) =>
      jobs.add(trx, {
        kind: 'send.approved',
        payload: { org_id: codonic.id, approval_id: '00000000-0000-4000-8000-000000000001' },
        run_at: app.clock.now(),
        key: 'send.approved:one',
        queue: null,
      }),
    );
    expect(await worker.queued('send.approved')).toMatchObject([{ attempts: 0, run_at: app.clock.now() }]);
  });

  it('puts what waits for a clock before what nobody waits for', async () => {
    await worker.add('collect.site_crawl');
    await worker.add('mail.sync');
    await worker.add('standing.expire');
    const rows = await worker.queued();
    const byKind = Object.fromEntries(rows.map(({ kind, priority }) => [kind, priority]));
    expect(byKind).toEqual({ 'collect.site_crawl': 10, 'mail.sync': 0, 'standing.expire': -10 });
  });

  it('lets the admin app look, queue again and cancel, and nobody else', async () => {
    behave = async () => {
      throw new GiveUpError('It is broken');
    };
    await worker.add('mail.sync', { org_id: codonic.id, secret_of_the_job: 'x' });
    await worker.work();
    const rows = () =>
      app.database.admin.transaction({ kind: 'job', app: 'admin' }, (trx) =>
        sql<Record<string, unknown>>`select * from app.queue_rows()`.execute(trx),
      );
    const [row] = (await rows()).rows;
    expect(row).toMatchObject({ kind: 'mail.sync', state: 'failed', org_id: codonic.id, attempts: 1 });
    expect(JSON.stringify(row)).not.toContain('secret_of_the_job');
    const ask = (name: string) =>
      app.database.admin.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
        const answer = await sql<{ done: boolean }>`
          select ${sql.raw(name)}(${String(row?.id)}::bigint) as done`.execute(trx);
        return answer.rows[0]?.done;
      });
    expect(await ask('app.queue_retry')).toBe(true);
    expect((await worker.queued())[0]).toMatchObject({ attempts: 0 });
    expect(await ask('app.queue_cancel')).toBe(true);
    expect(await ask('app.queue_cancel')).toBe(false);
    for (const database of [app.database.api, app.database.system]) {
      await expect(
        database.transaction({ kind: 'job', app: 'app' }, (trx) =>
          sql`select * from app.queue_rows()`.execute(trx),
        ),
      ).rejects.toThrow(/permission denied/);
    }
  });
});

describe('a job that fails', () => {
  it('is tried again after growing waits, then fails for good and says so once', async () => {
    behave = async () => {
      throw new Error('The place did not answer');
    };
    await worker.add('mail.sync', { org_id: codonic.id, wanted: 'mail' });
    for (const wait of [1, 5, 30, 120]) {
      const [end] = await worker.work();
      const next = new Date(app.clock.now().getTime() + wait * minute);
      expect(end).toMatchObject({ outcome: 'tried_again', next });
      expect((await worker.queued())[0]?.run_at).toEqual(next);
      app.clock.advance(wait * minute - 1000);
      expect(await worker.work()).toEqual([]);
      app.clock.advance(1000);
    }
    expect(gaveUp).toEqual([]);
    expect(await worker.work()).toMatchObject([{ outcome: 'failed', next: null }]);
    expect(gaveUp).toEqual(['mail: The place did not answer']);
    app.clock.advance(1000 * minute);
    expect(await worker.work()).toEqual([]);
    expect(await worker.queued()).toMatchObject([
      { attempts: 5, max_attempts: 5, last_error: 'Error: The place did not answer' },
    ]);
  });

  it('gives a collector five tries inside a day', async () => {
    behave = async () => {
      throw new Error('No');
    };
    const began = app.clock.now().getTime();
    await worker.add('collect.site_crawl', { org_id: codonic.id });
    let tries = 0;
    for (;;) {
      const [end] = await worker.work();
      tries += 1;
      if (end?.next == null) break;
      app.clock.advanceTo(end.next);
    }
    expect(tries).toBe(5);
    expect(app.clock.now().getTime() - began).toBeLessThan(24 * 60 * minute);
  });

  it('is not tried again when the payload is wrong or the job gives up', async () => {
    await worker.add('mail.sync', { org_id: 'no id' });
    expect(await worker.work()).toMatchObject([{ outcome: 'failed' }]);
    expect((await worker.queued())[0]?.last_error).toBe('GiveUpError: The payload is wrong: org_id');
    behave = async () => {
      throw new GiveUpError('Nothing helps');
    };
    await worker.add('mail.sync', { org_id: codonic.id });
    expect(await worker.work()).toMatchObject([{ outcome: 'failed' }]);
  });

  it('loses the mark that somebody looked at it when it fails for good again', async () => {
    behave = async () => {
      throw new GiveUpError('Broken');
    };
    await worker.add('mail.sync', { org_id: codonic.id });
    await worker.work();
    const [failed] = await worker.queued();
    const id = Number(failed?.id);
    await app.build.row('job_acks', { job_id: id, note: 'Seen', acked_by: staff.owner.identityId });
    expect(await worker.worker.monitor.numbers()).toMatchObject({ failed: 0 });
    await worker.pool.query('update graphile_worker._private_jobs set attempts = 0');
    await worker.work();
    expect(await worker.worker.monitor.numbers()).toMatchObject({ failed: 1 });
  });

  it('keeps nothing of a database error but the rule that it broke', async () => {
    behave = async (ctx) => {
      await ctx.inOrg(codonic.id, ({ trx }) =>
        sql`insert into never_say (org_id, phrase) values (${codonic.id}, null)`.execute(trx),
      );
      return undefined;
    };
    await worker.add('mail.sync', { org_id: codonic.id });
    await worker.work();
    expect((await worker.queued())[0]?.last_error).toMatch(/^PostgreSQL [0-9A-Z]{5}( [a-z_]+)*$/);
  });

  it('goes with its organization', async () => {
    await worker.add('mail.sync', { org_id: '00000000-0000-7000-8000-000000000000' });
    expect(await worker.work()).toMatchObject([{ outcome: 'no_organization' }]);
    expect(await worker.queued()).toEqual([]);
  });
});

describe('a job that waits', () => {
  it('is queued again with its key and its queue, and the try does not count', async () => {
    const at = new Date(app.clock.now().getTime() + 90 * minute);
    behave = async () => later(at, 'It is night there');
    await worker.add('mail.sync', { org_id: codonic.id }, { key: 'k', queue: 'mailbox:a' });
    expect(await worker.work()).toMatchObject([{ outcome: 'waits', next: at }]);
    expect(await worker.queued()).toMatchObject([
      { key: 'k', queue: 'mailbox:a', run_at: at, attempts: 0, payload: { org_id: codonic.id } },
    ]);
  });

  it('gives way to the same work that was asked for while it ran', async () => {
    behave = async (ctx) => {
      await ctx.inOrg(codonic.id, (call) =>
        call.enqueue({ kind: 'mail.sync', key: 'k', payload: { wanted: 'new' } }),
      );
      behave = async () => undefined;
      return later(new Date(app.clock.now().getTime() + minute), 'Later');
    };
    await worker.add('mail.sync', { org_id: codonic.id, wanted: 'old' }, { key: 'k' });
    expect((await worker.work()).map(({ outcome }) => outcome)).toEqual(['waits', 'done']);
    expect(await worker.queued()).toEqual([]);
  });
});

describe('the kill switches', () => {
  const holds = async (kind: JobKind, set: () => Promise<unknown>) => {
    let ran = false;
    behave = async () => {
      ran = true;
      return undefined;
    };
    await set();
    await worker.add(kind, { org_id: codonic.id });
    const [end] = await worker.work();
    expect(ran).toBe(end?.outcome === 'done');
    return end?.outcome;
  };

  it('hold an agent’s run where it starts, and let it go on when they are off', async () => {
    expect(await holds('run.step', () => switchOn('kill.org_agents', codonic.id))).toBe('waits');
    expect((await worker.queued())[0]?.run_at).toEqual(new Date(app.clock.now().getTime() + minute));
    await worker.pool.query('delete from feature_switches');
    app.clock.advance(minute);
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
  });

  it('hold only what they are for', async () => {
    expect(await holds('send.approved', () => switchOn('kill.org_agents', codonic.id))).toBe('done');
    expect(await holds('mail.sync', () => switchOn('kill.outbound'))).toBe('done');
    expect(await holds('send.approved', async () => undefined)).toBe('waits');
  });

  it('are also the organization’s own pauses', async () => {
    const pause = (column: string) => () =>
      worker.pool.query(`update org_settings set ${column} = true, ${column}_at = now() where org_id = $1`, [
        codonic.id,
      ]);
    expect(await holds('run.step', pause('agents_paused'))).toBe('waits');
    expect(await holds('send.approved', pause('outbound_paused'))).toBe('waits');
    expect(await holds('collect.site_crawl', async () => undefined)).toBe('done');
  });

  it('hold a send again as it leaves', async () => {
    let left = false;
    behave = async (ctx) => {
      // Somebody turns sending off after the job began.
      await switchOn('kill.outbound');
      await ctx.inOrg(codonic.id, async (call) => {
        await ctx.checkLeaving(call, { route: 'api' });
        left = true;
      });
      return undefined;
    };
    await worker.add('send.approved', { org_id: codonic.id });
    expect(await worker.work()).toMatchObject([{ outcome: 'waits' }]);
    expect(left).toBe(false);
  });

  it('have a hard form in the environment', async () => {
    const off = await createTestWorker(app, {
      jobs: [probe('run.step'), probe('send.approved'), probe('mail.sync')],
      environment: { AGENTS: 'off', OUTBOUND: 'off' },
    });
    try {
      for (const kind of ['run.step', 'send.approved', 'mail.sync'] as const) {
        await off.add(kind, { org_id: codonic.id });
      }
      const ends = await off.work();
      expect(Object.fromEntries(ends.map(({ kind, outcome }) => [kind, outcome]))).toEqual({
        'run.step': 'waits',
        'send.approved': 'waits',
        'mail.sync': 'done',
      });
    } finally {
      await off.close();
    }
  });
});

/** A promise that somebody else settles. */
function signalOf() {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('a worker that runs by itself', () => {
  it('takes jobs, and gives back the one that does not end in time', async () => {
    const started = signalOf();
    const done = signalOf();
    behave = async (_ctx, { wanted }) => {
      if (wanted === 'quick') {
        done.resolve();
        return undefined;
      }
      started.resolve();
      return new Promise<never>(() => undefined);
    };
    await worker.add('mail.sync', { org_id: codonic.id, wanted: 'quick' });
    await worker.add('mail.sync', { org_id: codonic.id, wanted: 'endless' });
    await worker.makeDue();
    const working = await worker.worker.start();
    await Promise.all([started.promise, done.promise]);
    expect(working.working()).toBe(true);
    await working.stop();
    expect(working.working()).toBe(false);
    const [left, ...others] = await worker.queued('mail.sync');
    expect(others).toEqual([]);
    expect(left).toMatchObject({ payload: { wanted: 'endless' }, attempts: 0 });
    expect(gaveUp).toEqual([]);
  });
});

it('needs no superuser: a login that may create in the database and in the schema app is enough', async () => {
  const name = `worker_login_${process.pid}`;
  const database = await createTestDatabase({ clock: app.clock });
  const owner = new pg.Pool({ connectionString: database.url, max: 1 });
  const url = new URL(database.url);
  url.username = name;
  url.password = 'dev';
  const pool = new pg.Pool({ connectionString: url.href, max: 3 });
  const login = createDatabase({ connectionString: url.href, role: 'superseo_api', clock: app.clock });
  try {
    await owner.query(
      `create role ${name} login password 'dev' in role superseo_api, superseo_admin, superseo_system;
       grant create on database "${database.name}" to ${name};
       grant create on schema app to ${name}`,
    );
    const queue = createQueue({ pool, log: silentLog });
    await queue.prepare();
    await login.transaction({ kind: 'job', app: 'app' }, (trx) =>
      createJobs().add(trx, { kind: 'mail.sync', payload: {}, run_at: null, key: null, queue: null }),
    );
    const waiting = await queue.waiting(app.clock.now(), ['mail.sync']);
    expect(waiting.find((row) => row.class === 'mail')).toMatchObject({
      waiting: 1,
      oldest: app.clock.now(),
    });
  } finally {
    await login.close();
    await pool.end();
    await owner.query(`drop owned by ${name} cascade; drop role ${name}`);
    await owner.end();
    await database.drop();
  }
});
