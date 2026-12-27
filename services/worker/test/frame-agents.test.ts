/** Jobs that start an agent, the Analyst's daily read as their model, and the lines of the schedule. */
import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { buildBudget } from '@superseo/testing/builders/knowledge_agents';
import { buildProduct } from '@superseo/testing/builders/product';
import { buildStoreExperiment } from '@superseo/testing/builders/stores_oss';
import { type RawBuilder, sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import { eachOrganization, fanOut, startOnce } from '../src/agent_runs/index.ts';
import { scanPairsOf } from '../src/api.ts';
import type { JobContext } from '../src/context.ts';
import { defineJob } from '../src/define.ts';
import { connectors, openExperiments, scanPairs } from '../src/schedule/targets.ts';
import { createTestWorker, type TestWorker } from '../src/testing.ts';

const org_id = codonic.id;
let app: TestApp;
let worker: TestWorker;
let act: (ctx: JobContext) => Promise<void> = async () => {};
beforeAll(async () => {
  app = await createTestApp();
  worker = await createTestWorker(app, {
    jobs: [
      defineJob({ kind: 'trial.run', payload: z.object({}), run: async (ctx) => void (await act(ctx)) }),
    ],
  });
});
afterAll(async () => {
  await worker.close();
  await app.close();
});
beforeEach(() => worker.pool.query('delete from graphile_worker._private_jobs'));

const query = <Row>(asked: RawBuilder<Row>) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, async (trx) => (await asked.execute(trx)).rows);
const runsOf = (product_id: string) =>
  query(
    sql<Record<string, unknown>>`select * from runs where product_id = ${product_id} order by created_at`,
  );
const daily = async (product_id: string, on = org_id) => {
  await worker.add(
    'run.analyst_daily',
    { org_id: on, product_id },
    { key: `run.analyst_daily:${product_id}` },
  );
  return (await worker.work()).filter(({ kind }) => kind === 'run.analyst_daily');
};

describe('run.analyst_daily', () => {
  test('starts one run for a product and a day, over the 28 days to yesterday', async () => {
    const product = await buildProduct(app.build, { org_id, state: 'planned' });
    expect(await daily(product.id)).toMatchObject([{ outcome: 'done' }]);
    expect(await daily(product.id)).toMatchObject([{ outcome: 'done' }]);
    const [run, ...more] = await runsOf(product.id);
    expect(more).toEqual([]);
    expect(run).toMatchObject({
      agent_type: 'analyst',
      trigger: 'schedule',
      trigger_detail: { key: `run.analyst_daily:${product.id}:2027-01-11`, kind: 'job' },
    });
    const pieces = await query(
      sql<{ content: unknown }>`select content from run_content where run_id = ${run?.id as string}`,
    );
    expect(JSON.stringify(pieces)).toContain('2026-12-15');
  });

  test('waits while the product is paused, and leaves an archived one alone', async () => {
    const product = await buildProduct(app.build, {
      org_id,
      state: 'planned',
      paused: true,
      paused_at: app.clock.now(),
    });
    expect(await daily(product.id)).toMatchObject([
      { outcome: 'waits', next: new Date(app.clock.now().getTime() + 600_000) },
    ]);
    const archived = await buildProduct(app.build, { org_id, state: 'archived' });
    expect(await daily(archived.id)).toMatchObject([{ outcome: 'done' }]);
    expect(await runsOf(archived.id)).toEqual([]);
  });

  test('leaves the day out when the budget is used up', async () => {
    const product = await buildProduct(app.build, { org_id, state: 'planned' });
    await buildBudget(app.build, { org_id, product_id: product.id, amount_micros: 0 });
    expect(await daily(product.id)).toMatchObject([{ outcome: 'done' }]);
    expect(await runsOf(product.id)).toEqual([]);
  });
});

describe('the frame of agent runs', () => {
  test('startOnce answers with the run, with the run that was there and with what refuses it', async () => {
    const product = await buildProduct(app.build, { org_id, state: 'planned' });
    const answers: unknown[] = [];
    const asked = {
      agent_type: 'analyst',
      brief: {},
      org_id,
      product_id: product.id,
      trigger: 'schedule',
      key: 'a key of the test',
    } as const;
    act = async (ctx) => {
      answers.push(await startOnce(ctx, asked), await startOnce(ctx, asked));
      answers.push(await startOnce(ctx, { ...asked, key: 'another', brief: { reading_id: 'no id' } }));
    };
    await worker.add('trial.run');
    await worker.work();
    const [run] = await runsOf(product.id);
    expect(answers).toEqual([
      { run_id: run?.id, is_new: true },
      { run_id: run?.id, is_new: false },
      { refused: expect.stringContaining('reading_id') },
    ]);
  });

  test('one organization that fails holds up no other, and the work of each has its own key', async () => {
    const seen: string[] = [];
    act = (ctx) =>
      eachOrganization(ctx, async (_call, orgId) => {
        seen.push(orgId);
        if (orgId === org_id) throw new Error('Its own trouble');
      });
    await worker.add('trial.run');
    expect(await worker.work()).toMatchObject([{ outcome: 'tried_again' }]);
    expect(seen).toEqual(expect.arrayContaining([org_id, tidewater.id]));

    await worker.pool.query('delete from graphile_worker._private_jobs');
    act = (ctx) => fanOut(ctx, 'trial.run', async () => []);
    await worker.add('trial.run');
    expect(await worker.work()).toMatchObject([{ outcome: 'done' }]);
    const at = [{ id: 'a', payload: { product_id: 'a' }, queue: 'one:a' }];
    let queued: unknown[] = [];
    let ids: string[] = [];
    act = async (ctx) => {
      ids = await ctx.organizationIds();
      await fanOut(ctx, 'mail.sync', async () => at);
      await fanOut(ctx, 'mail.sync', async () => at);
      queued = await worker.queued('mail.sync');
      await worker.pool.query("delete from graphile_worker._private_jobs where key like 'mail.sync%'");
    };
    await worker.add('trial.run');
    await worker.work();
    expect(queued).toHaveLength(ids.length);
    expect(queued).toContainEqual(
      expect.objectContaining({
        key: `mail.sync:${tidewater.id}:a`,
        payload: { org_id: tidewater.id, product_id: 'a' },
        queue: 'one:a',
      }),
    );
  });
});

describe('the lines of the schedule', () => {
  test('the applications of the platform that are in use, the pairs of the Scan and the open experiments', async () => {
    const asAdmin = <Result>(work: Parameters<typeof app.owner.transaction<Result>>[1]) =>
      worker.worker.services.admin.transaction({ kind: 'job', app: 'admin' }, work);
    const now = app.clock.now();
    // The search that the platform runs itself needs no credential, and is checked from the first day.
    const [search] = await query(
      sql<{ id: string }>`select id from provider_apps where provider = 'web_search'`,
    );
    const own = { id: search?.id, payload: { connector_id: search?.id } };
    expect(await asAdmin((trx) => connectors(trx, now))).toEqual([own]);
    const [github] = await query(sql<{ id: string }>`select id from provider_apps where provider = 'github'`);
    await app.staff.owner.ok('connector.key_set', {
      connector_id: github?.id ?? '',
      credential: { client_id: 'a', client_secret: 'the-secret', slug: 'the-app', private_key: 'the-key' },
    });
    expect(await asAdmin((trx) => connectors(trx, now))).toEqual(
      [own, { id: github?.id, payload: { connector_id: github?.id } }].sort((a, b) =>
        `${a.id}`.localeCompare(`${b.id}`),
      ),
    );
    await query(
      sql`update provider_apps set is_enabled = false, switched_reason = 'x', switched_at = now() where id = ${github?.id ?? ''}`,
    );
    expect(await asAdmin((trx) => connectors(trx, now))).toEqual([own]);

    const pairs = scanPairsOf(now);
    expect(scanPairs(now).map(({ payload }) => payload)).toEqual(pairs);

    const product = await buildProduct(app.build, { org_id, state: 'planned' });
    const made = await Promise.all(
      (['planned', 'in_review', 'running'] as const).map((state, n) =>
        buildStoreExperiment(app.build, {
          org_id,
          product_id: product.id,
          state,
          locale: ['en', 'de', 'fr'][n],
        } as never),
      ),
    );
    const found = await app.owner.transaction({ kind: 'job', app: 'app', orgId: org_id }, (trx) =>
      openExperiments(trx, { orgId: org_id, now }),
    );
    expect(found.map(({ payload }) => payload.experiment_id).sort()).toEqual(
      made
        .slice(1)
        .map(({ id }) => id)
        .sort(),
    );
  });
});

describe('the next day', () => {
  test('a product is read again', async () => {
    const product = await buildProduct(app.build, { org_id, state: 'planned' });
    await daily(product.id);
    app.clock.advance(24 * 3_600_000);
    await daily(product.id);
    const keys = (await runsOf(product.id)).map(({ trigger_detail }) => trigger_detail);
    for (const day of ['2027-01-11', '2027-01-12']) {
      expect(keys).toContainEqual(expect.objectContaining({ key: `run.analyst_daily:${product.id}:${day}` }));
    }
  });
});
