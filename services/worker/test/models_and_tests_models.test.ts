/** The two jobs about the providers of models, and the watch over what was promoted. */

import type { Log } from '@superseo/api';
import { codonic, createTestApp, type TestApp, tidewater } from '@superseo/api/testing';
import { buildDraft } from '@superseo/testing/builders/draft';
import { buildModelCall, buildRun, buildRunStep } from '@superseo/testing/builders/knowledge_agents';
import { buildProduct } from '@superseo/testing/builders/product';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createTestWorker, type TestWorker } from '../src/testing.ts';
import { asPlatform, outcomes, prepare, takeUp } from './models_and_tests/world.ts';

const org_id = codonic.id;
const day = 86_400_000;
const lines: Record<string, unknown>[] = [];
const keep = (fields: unknown) => {
  if (typeof fields === 'object' && fields !== null) lines.push(fields as Record<string, unknown>);
};
const log: Log = { debug: keep, info: keep, warn: keep, error: keep };

let app: TestApp;
let worker: TestWorker;
beforeAll(async () => {
  app = await createTestApp();
  await prepare(app);
  worker = await createTestWorker(app, { log });
}, 60_000);
afterAll(async () => {
  await worker.close();
  await app.close();
});
const run = async (kind: Parameters<TestWorker['add']>[0], payload: Record<string, unknown>) => {
  await worker.add(kind, payload);
  return outcomes(await worker.work(), kind);
};

describe('provider.live_check', () => {
  const stored = () =>
    asPlatform(app, (trx) =>
      trx
        .selectFrom('ai_providers')
        .select(['check_ok', 'check_detail', 'checked_at', 'is_enabled'])
        .where('key', '=', 'anthropic')
        .executeTakeFirstOrThrow(),
    );

  test('keeps what the provider said of a new key', async () => {
    await app.staff.owner.ok('provider.key_set', { provider: 'anthropic', key: 'another-key-1' });
    expect((await stored()).check_ok).toBeNull();
    expect(await takeUp(app, worker, 'provider.live_check')).toEqual(['done']);
    expect(await stored()).toMatchObject({ check_ok: true, checked_at: app.clock.now() });
  });

  test('a key that is rejected is an answer, and asking again corrects it', async () => {
    app.fakes.providers.anthropic.setKeyAccepted(false);
    await app.staff.admin.ok('provider.check', { provider: 'anthropic' });
    expect(await takeUp(app, worker, 'provider.live_check')).toEqual(['done']);
    expect((await stored()).check_ok).toBe(false);
    app.fakes.providers.anthropic.setKeyAccepted(true);
    expect(await takeUp(app, worker, 'provider.live_check')).toEqual(['done']);
    expect((await stored()).check_ok).toBe(true);
    expect(JSON.stringify(lines)).not.toContain('another-key-1');
  });

  test('asks one that is switched off, and leaves it off', async () => {
    await app.staff.owner.ok('provider.disable', { provider: 'anthropic', reason: 'A test of its key' });
    await app.clock.advance(1000);
    expect(await run('provider.live_check', { provider: 'anthropic' })).toEqual(['done']);
    expect(await stored()).toMatchObject({ check_ok: true, checked_at: app.clock.now(), is_enabled: false });
    await app.staff.owner.ok('provider.enable', { provider: 'anthropic' });
  });

  test('a provider that nobody has ends without another try', async () => {
    expect(await run('provider.live_check', { provider: 'nobody' })).toEqual(['failed']);
  });
});

describe('price.recompute', () => {
  test('corrects the calls since that day in every ledger, and what is added up from them', async () => {
    const { models } = await app.staff.support.ok('model.list', {});
    const model = models.find(({ provider }) => provider === 'anthropic')?.model ?? '';
    const now = app.clock.now().getTime();
    const starts_on = new Date(now - 2 * day).toISOString().slice(0, 10);
    const agentRun = await buildRun(app.build, { org_id });
    const step = await buildRunStep(app.build, { org_id, run_id: agentRun.id, cost_micros: 77 });
    const second = await buildRunStep(app.build, { org_id, run_id: agentRun.id, cost_micros: 5000 });
    const of = { provider: 'anthropic', model, input_tokens: 1_000_000, output_tokens: 0, cost_micros: 1 };
    const mine = await buildModelCall(app.build, {
      ...of,
      org_id,
      run_id: agentRun.id,
      run_step_id: step.id,
    });
    // Another step of the same run, on a model whose price stays.
    await buildModelCall(app.build, { org_id, run_id: agentRun.id, run_step_id: second.id });
    const old = await buildModelCall(app.build, { ...of, org_id, created_at: new Date(now - 5 * day) });
    const theirs = await buildModelCall(app.build, {
      ...of,
      org_id: tidewater.id,
      created_at: new Date(now - day),
    });
    const ours = await app.build.row('model_calls', {
      ...of,
      org_id: null,
      task: 'eval.grade',
      outcome: 'ok',
      created_at: app.clock.now(),
    });
    const other = await buildModelCall(app.build, { ...of, org_id, model: 'another-model' });
    await app.staff.owner.ok('price.set', {
      provider: 'anthropic',
      model,
      token_kind: 'input',
      price_per_million_micros: 9_000_000,
      starts_on,
    });
    expect(await takeUp(app, worker, 'price.recompute')).toEqual(['done']);
    const cost = async ({ id }: { id: string }) => Number((await app.find('model_calls', id))?.cost_micros);
    expect(await cost(mine)).toBe(9_000_000);
    expect(await cost(theirs)).toBe(9_000_000);
    expect(await cost(ours)).toBe(9_000_000);
    expect(await cost(old)).toBe(1);
    expect(await cost(other)).toBe(1);
    expect(Number((await app.find('run_steps', step.id))?.cost_micros)).toBe(9_000_000);
    // The run is the sum of its steps.
    expect(Number((await app.find('runs', agentRun.id))?.spent_micros)).toBe(9_005_000);
    lines.length = 0;
    expect(await takeUp(app, worker, 'price.recompute')).toEqual(['done']);
    expect(lines.find((line) => 'difference_micros' in line)).toMatchObject({
      changed: 0,
      difference_micros: 0,
    });
  });

  test('a model that is gone ends without another try', async () => {
    expect(
      await run('price.recompute', { model_id: app.main.api.ids.next(), starts_on: '2027-01-10' }),
    ).toEqual(['failed']);
  });
});

describe('playbook.watch', () => {
  const alerts = () => lines.filter(({ alert }) => alert === 'playbook_worsened');

  test('raises one alert for a version that does worse, and changes no version', async () => {
    const current = await asPlatform(app, (trx) =>
      trx
        .selectFrom('instructions')
        .select(['id', 'current_version_id'])
        .where('org_id', 'is', null)
        .where('layer', '=', 'platform')
        .where('agent_type', '=', 'drafter')
        .where('locked', '=', false)
        .executeTakeFirstOrThrow(),
    );
    const { id: product_id } = await buildProduct(app.build, { org_id });
    const drafts = async (versionId: string, count: number, review_rounds: number) => {
      for (let at = 0; at < count; at += 1) {
        const by = await buildRun(app.build, {
          org_id,
          product_id,
          agent_type: 'drafter',
          instruction_version_ids: [versionId],
        });
        const { draft, version } = await buildDraft(app.build, { org_id, product_id });
        await asPlatform(app, async (trx) => {
          await trx.updateTable('drafts').set({ review_rounds }).where('id', '=', draft.id).execute();
          await trx
            .updateTable('draft_versions')
            .set({ run_id: by.id, created_at: app.clock.now() })
            .where('id', '=', version.id)
            .execute();
        });
      }
    };
    const before = current.current_version_id ?? '';
    await drafts(before, 20, 0);
    await app.clock.advance(day);
    const next = await app.build.row('instruction_versions', {
      org_id: null,
      instruction_id: current.id,
      version: 2,
      author_kind: 'platform_admin',
      items: JSON.stringify([{ id: 'a', version: 1, text: 'Write more.' }]) as never,
    });
    await asPlatform(app, async (trx) => {
      await trx
        .updateTable('instruction_versions')
        .set({ state: 'superseded' })
        .where('id', '=', before)
        .execute();
      await trx
        .updateTable('instruction_versions')
        .set({ state: 'current', made_current_at: app.clock.now() })
        .where('id', '=', next.id)
        .execute();
      await trx
        .updateTable('instructions')
        .set({ current_version_id: next.id })
        .where('id', '=', current.id)
        .execute();
    });
    lines.length = 0;
    expect(await run('playbook.watch', {})).toEqual(['done']);
    expect(alerts()).toEqual([]);

    await app.clock.advance(1000);
    await drafts(next.id, 20, 1);
    await app.clock.advance(1000);
    expect(await run('playbook.watch', {})).toEqual(['done']);
    expect(alerts()).toMatchObject([
      {
        level_of_alert: 'warn',
        version_id: next.id,
        layer: 'base.drafter',
        version: 2,
        risen: [{ signal: 'sent_back' }],
      },
    ]);
    // The next day it is as bad, and nobody is told again.
    expect(await run('playbook.watch', {})).toEqual(['done']);
    expect(alerts()).toHaveLength(1);
    expect((await app.find('instruction_versions', next.id))?.state).toBe('current');
  });

  test('is begun by the clock of the queue, once a day', async () => {
    const { schedules } = await import('../src/schedule/table.ts');
    expect(schedules.find(({ kind }) => kind === 'playbook.watch')?.cron).toBe('30 5 * * *');
  });
});
