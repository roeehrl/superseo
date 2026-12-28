/** The minute's job: what fell due is queued once, also after the worker was down. Chapter 21 sections 1 and 22. */
import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { defineJob } from '../src/define.ts';
import { lastDue, nextDue, parseCron } from '../src/schedule/cron.ts';
import { readState, scheduleOverridesKey } from '../src/schedule/state.ts';
import { auditSurfaces, scanPairs } from '../src/schedule/targets.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
let app: TestApp;
let worker: TestWorker;
const ran: { kind: string; payload: unknown }[] = [];
const noted = (kind: 'run.analyst_daily' | 'collect.site_crawl') =>
  defineJob({
    kind,
    payload: z.looseObject({}),
    async run(_ctx, payload) {
      ran.push({ kind, payload });
      return undefined;
    },
  });

beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app, {
    jobs: [noted('run.analyst_daily'), noted('collect.site_crawl')],
  });
});
afterAll(async () => {
  await worker?.close();
  await app?.close();
});
beforeEach(() => {
  ran.length = 0;
});

describe('a cron expression', () => {
  const at = (text: string) => new Date(`2027-01-${text}:00Z`);

  it('is read in UTC, and gives the last time that passed and the next', () => {
    const daily = parseCron('30 4 * * *');
    expect(lastDue(daily, at('10T04:30'), at('12T04:30'))).toEqual(at('12T04:30'));
    expect(lastDue(daily, at('12T04:30'), at('12T23:00'))).toBeNull();
    expect(nextDue(daily, at('12T04:30'))).toEqual(at('13T04:30'));
    expect(lastDue(parseCron('0 2 1 * *'), new Date('2026-12-20T00:00Z'), at('12T00:00'))).toEqual(
      at('01T02:00'),
    );
  });

  it('is refused when it is wrong', () => {
    expect(() => parseCron('61 * * * *')).toThrow();
    expect(() => parseCron('every day')).toThrow();
  });
});

it('scans each pair of product type and surface once in 28 days, about nine a week', () => {
  const start = app.clock.now().getTime();
  const all = Array.from({ length: 28 }, (_, n) => scanPairs(new Date(start + n * day)).map(({ id }) => id));
  expect(new Set(all.flat()).size).toBe(36);
  expect(all.flat()).toHaveLength(36);
});

describe('the sweep', () => {
  it('starts from now, and tells the outside checker every five minutes', async () => {
    await worker.tick();
    expect(await readState(app.database.admin)).toMatchObject({ sweptAt: app.clock.now() });
    const before = worker.heartbeat.beats.length;
    for (let n = 0; n < 10; n += 1) {
      app.clock.advance(minute);
      await worker.tick();
    }
    expect(worker.heartbeat.beats).toHaveLength(before + 2);
  });

  it('queues a daily job for each product of each organization, once, however long it was down', async () => {
    const mine = await buildProduct(app.build, { org_id: codonic.id, name: 'Editor', state: 'planned' });
    await buildProduct(app.build, { org_id: codonic.id, name: 'Old', state: 'archived' });
    const theirs = await buildProduct(app.build, { org_id: tidewater.id, name: 'Tides', state: 'planned' });
    app.clock.advance(3 * day);
    await worker.tick();
    const daily = () => ran.filter(({ kind }) => kind === 'run.analyst_daily').map(({ payload }) => payload);
    expect(daily()).toHaveLength(2);
    expect(daily()).toEqual(
      expect.arrayContaining([
        { org_id: codonic.id, product_id: mine.id },
        { org_id: tidewater.id, product_id: theirs.id },
      ]),
    );
    app.clock.advance(minute);
    await worker.tick();
    expect(daily()).toHaveLength(2);
    app.clock.advance(day);
    await worker.tick();
    expect(daily()).toHaveLength(4);
  });

  it('audits each surface of a product on one day of each 28', async () => {
    const product = await buildProduct(app.build, { org_id: codonic.id, name: 'Site', state: 'planned' });
    await app.build.row('product_sources', {
      org_id: codonic.id,
      product_id: product.id,
      kind: 'site',
      url: 'https://site.example',
    });
    const engines: string[] = [];
    for (let n = 0; n < 28; n += 1) {
      const now = new Date(app.clock.now().getTime() + n * day);
      const found = await app.database.api.transaction(
        { kind: 'job', app: 'app', orgId: codonic.id },
        (trx) => auditSurfaces(trx, { orgId: codonic.id, now }),
      );
      for (const { payload } of found) {
        expect(payload.product_id).toBe(product.id);
        engines.push(String(payload.engine));
      }
    }
    expect(engines.sort()).toEqual(['answers', 'search']);
  });

  it('goes by the time that an admin set, and by its own when that cannot be read', async () => {
    const set = (cron: string) =>
      app.owner.transaction({ kind: 'job', app: 'admin' }, async (trx) => {
        const value = json({ 'worker.heartbeat': cron });
        await trx
          .insertInto('platform_settings')
          .values({ key: scheduleOverridesKey, value })
          .onConflict((conflict) => conflict.column('key').doUpdateSet({ value }))
          .execute();
      });
    const beatsIn = async (minutes: number) => {
      const before = worker.heartbeat.beats.length;
      for (let n = 0; n < minutes; n += 1) {
        app.clock.advance(minute);
        await worker.tick();
      }
      return worker.heartbeat.beats.length - before;
    };
    await set('* * * * *');
    expect(await beatsIn(5)).toBe(5);
    const listed = await worker.worker.services.scheduler.list();
    expect(listed.find(({ kind }) => kind === 'worker.heartbeat')).toMatchObject({
      cron: '* * * * *',
      last: app.clock.now(),
      next: new Date(app.clock.now().getTime() + minute),
    });
    await set('often');
    expect(await beatsIn(5)).toBe(1);
  });

  it('decides nothing for a person while AGENTS is off', async () => {
    const own = await createTestApp();
    const stopped = await createTestWorker(own, { environment: { AGENTS: 'off' } });
    try {
      const product = await buildProduct(own.build, { org_id: codonic.id, name: 'Editor', state: 'planned' });
      const { id } = await own.build.row('audiences', {
        org_id: codonic.id,
        product_id: product.id,
        name: 'Android developers',
        state: 'proposed',
        default_action: 'accept',
        answer_by: new Date(own.clock.now().getTime() - hour),
      });
      await stopped.tick();
      expect(await own.find('audiences', id)).toMatchObject({ state: 'proposed', defaulted_at: null });
    } finally {
      await stopped.close();
      await own.close();
    }
  });

  it('tries the heartbeat again when the checker does not answer, and never says its address', async () => {
    worker.heartbeat.answers(false);
    await worker.add('worker.heartbeat');
    expect(await worker.work()).toMatchObject([{ outcome: 'tried_again' }]);
    worker.heartbeat.answers(true);
    app.clock.advance(minute);
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
  });

  it('acts on the stored times of the platform too: an admin’s login that ran out', async () => {
    const { rows } = await worker.pool.query<{ id: string }>(
      "select id from mcp_logins where server = 'admin' limit 1",
    );
    const id = rows[0]?.id;
    expect(id).toBeDefined();
    await worker.pool.query("update mcp_logins set state = 'active', expires_at = $2 where id = $1", [
      id,
      app.clock.now(),
    ]);
    app.clock.advance(minute);
    await worker.tick();
    const { rows: after } = await worker.pool.query('select state from mcp_logins where id = $1', [id]);
    expect(after[0]?.state).not.toBe('active');
  });

  it('does not mark an archived product source or a 7-day-old weekly crux source as at_risk', async () => {
    const archived = await buildProduct(app.build, { org_id: codonic.id, state: 'archived' });
    const active = await buildProduct(app.build, { org_id: codonic.id, state: 'planned' });
    const oldAt = new Date(app.clock.now().getTime() - 10 * day);
    const weekAgo = new Date(app.clock.now().getTime() - 7 * day);
    const { rows: archivedSrc } = await worker.pool.query<{ id: string }>(
      `insert into metric_sources (org_id, product_id, source, target, is_on, state, last_ok_at, next_run_at, expires_after_days)
       values ($1, $2, 'github_traffic', 'codonic/old', true, 'ok', $3, $3, 14) returning id`,
      [codonic.id, archived.id, oldAt],
    );
    const { rows: cruxSrc } = await worker.pool.query<{ id: string }>(
      `insert into metric_sources (org_id, product_id, source, target, is_on, state, last_ok_at, expires_after_days)
       values ($1, $2, 'crux', 'https://codonic.example/', true, 'ok', $3, 28) returning id`,
      [codonic.id, active.id, weekAgo],
    );
    await worker.tick();
    expect(await app.find('metric_sources', archivedSrc[0]?.id ?? '')).toMatchObject({ state: 'ok' });
    expect(await app.find('metric_sources', cruxSrc[0]?.id ?? '')).toMatchObject({ state: 'ok' });
  });
});
