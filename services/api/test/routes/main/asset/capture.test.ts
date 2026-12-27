import { codonic, people, type TestApp } from '@superseo/api/testing';
import { json } from '@superseo/db';
import { buildDraft } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildAsset, buildCaptureScript, buildStoreExperiment } from '@superseo/testing/builders/stores_oss';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createBrowserApp } from '../browser/world.ts';

const org_id = codonic.id;
let app: TestApp;
beforeAll(async () => {
  app = await createBrowserApp();
});
afterAll(() => app.close());

const product = async () => (await buildProduct(app.build, { org_id })).id;
const demoOf = (product_id: string, values: object = {}) =>
  buildProductSource(app.build, {
    org_id,
    product_id,
    kind: 'site',
    is_demo: true,
    url: `https://demo-${app.build.next()}.pad.dev/app`,
    ...values,
  });
const pad = {
  kind: 'screenshot',
  store: 'app_store',
  store_size: 'iPad 13-inch',
  width_px: 2752,
  height_px: 2064,
} as const;
const phone = { kind: 'screenshot', store: 'google_play', width_px: 1080, height_px: 1920 } as const;
const steps = [{ text: 'Open the canvas' }, { text: 'Draw one line', still: true }];
const assetsOf = (product_id: string) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.selectFrom('assets').selectAll().where('product_id', '=', product_id).orderBy('id').execute(),
  );
const savePlan = (product_id: string, scenes: readonly object[]) =>
  app.as.member.ok('asset.capture_plan_save', { product_id, scenes } as never);

describe('asset.capture_plan_save', () => {
  test('writes the scenes in their order, and a gap for each size and language', async () => {
    const product_id = await product();
    const demo = await demoOf(product_id);
    const plan = await savePlan(product_id, [
      {
        name: 'Draw',
        steps,
        sizes: [pad, phone],
        languages: ['en-US', 'de-DE'],
        duration_seconds: 30,
        demo_source_id: demo.id,
      },
      { name: 'Pair', repository_path: 'demo/pair.kt', sizes: [phone] },
    ]);
    expect(plan.scenes).toMatchObject([
      {
        scene: 1,
        name: 'Draw',
        steps,
        used_in: [],
        can_record: true,
        updated: { by: { id: people.lin.membershipId } },
      },
      { scene: 2, name: 'Pair', repository_path: 'demo/pair.kt', used_in: [], can_record: false },
    ]);
    const gaps = await assetsOf(product_id);
    expect(gaps).toHaveLength(5);
    expect(new Set(gaps.map(({ state }) => state))).toEqual(new Set(['missing']));
    expect((await app.audit('asset.capture_plan_save')).at(-1)?.details).toEqual({
      scenes: 2,
      files: 5,
      dropped: 0,
    });
  });

  test('keeps a scene by its id, moves it, and drops the gaps of what is no longer asked for', async () => {
    const product_id = await product();
    const first = await savePlan(product_id, [
      { name: 'One', sizes: [pad, phone] },
      { name: 'Two', sizes: [phone] },
    ]);
    const [one, two] = first.scenes;
    const made = (await assetsOf(product_id)).find(({ capture_script_id }) => capture_script_id === two?.id);
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('assets')
        .set({ state: 'current', state_reason: null, video_url: 'https://youtu.be/pad' })
        .where('id', '=', made?.id ?? '')
        .execute(),
    );
    const next = await savePlan(product_id, [
      { name: 'New', sizes: [] },
      { id: one?.id, name: 'One', sizes: [{ ...pad, width_px: 2800 }] },
    ]);
    expect(next.scenes.map(({ id, name, scene }) => [id === one?.id, name, scene])).toEqual([
      [false, 'New', 1],
      [true, 'One', 2],
    ]);
    const left = await assetsOf(product_id);
    expect(left).toHaveLength(2);
    expect(left.find(({ id }) => id === made?.id)).toMatchObject({
      state: 'current',
      capture_script_id: null,
    });
    expect(left.find(({ state }) => state === 'missing')).toMatchObject({ width_px: 2800 });

    const count = (await app.events()).length;
    const audits = (await app.audit('asset.capture_plan_save')).length;
    await savePlan(
      product_id,
      next.scenes.map(({ id, name, sizes }) => ({ id, name, sizes })),
    );
    expect((await app.events()).length, 'the same plan').toBe(count);
    expect((await app.audit('asset.capture_plan_save')).length).toBe(audits + 1);
  });

  test('refuses a scene twice, one of another product, a size twice, and a source that is no demo', async () => {
    const product_id = await product();
    const other = await buildCaptureScript(app.build, { org_id, product_id: await product() });
    const own = await buildCaptureScript(app.build, { org_id, product_id });
    const live = await demoOf(product_id, { is_demo: false });
    const demo = await demoOf(product_id);
    const refused = (...scenes: object[]) =>
      app.as.member.refused('asset.capture_plan_save', { product_id, scenes } as never);
    expect((await refused({ id: other.id, name: 'A' })).reason).toBe('not_found');
    expect(await refused({ id: own.id, name: 'A' }, { id: own.id, name: 'B' })).toMatchObject({
      field: 'scenes',
    });
    expect(await refused({ name: 'A', sizes: [pad, pad] })).toMatchObject({ field: 'scenes.0.sizes' });
    expect(await refused({ name: 'A', demo_source_id: live.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'source.update' },
    });
    expect(await refused({ name: 'A', repository_path: 'a.ts', demo_source_id: demo.id })).toMatchObject({
      field: 'scenes.0.repository_path',
    });
    expect((await refused({ name: 'A', repository_path: '../a.ts' })).reason).toBe('invalid');
    const wide = Array.from({ length: 40 }, (_, at) => ({ ...pad, store_size: `Size ${at}` }));
    const tongues = Array.from(
      { length: 60 },
      (_, at) => `a${String.fromCharCode(97 + (at % 26), 97 + Math.floor(at / 26))}`,
    );
    expect(await refused({ name: 'A', sizes: wide, languages: tongues })).toMatchObject({ field: 'scenes' });
  });
});

describe('asset.capture_start', () => {
  async function scene(more: object = {}, source: object = {}) {
    const product_id = await product();
    const demo = await demoOf(product_id, source);
    const script = await buildCaptureScript(app.build, {
      org_id,
      product_id,
      name: 'Draw with pressure',
      demo_source_id: demo.id,
      steps: json(steps) as never,
      sizes: json([pad]) as never,
      last_run_error: 'The pen was not found',
      ...more,
    });
    return { product_id, demo, script };
  }

  test('opens a session on the demo alone, and starts the Operator in it', async () => {
    const { script, demo, product_id } = await scene();
    const started = await app.as.member.ok('asset.capture_start', { capture_script_id: script.id });
    const run = await app.find('runs', started.run_id);
    expect(run).toMatchObject({ agent_type: 'operator', product_id });
    expect(await app.find('capture_scripts', script.id)).toMatchObject({
      last_run_id: started.run_id,
      last_run_error: null,
    });
    expect(await app.find('tasks', started.task_id)).toMatchObject({
      kind: 'stores.asset_capture',
      route: 'browser',
      state: 'preparing',
    });
    expect(started.files).toMatchObject([
      { kind: 'screenshot', store: 'app_store', store_size: 'iPad 13-inch', locale: null, width_px: 2752 },
    ]);
    const [made] = started.files;
    expect(await app.find('files', made?.file_id ?? '')).toMatchObject({
      kind: 'capture',
      state: 'preparing',
      product_id,
      run_id: started.run_id,
      content_type: 'image/png',
    });
    expect(await app.find('capture_scripts', script.id)).toMatchObject({
      last_run_files: started.files,
      last_run_source_id: demo.id,
    });
    const session = await app.find('browser_sessions', started.session_id);
    expect(session).toMatchObject({ kind: 'open_web', account_id: null, task_id: started.task_id });
    expect(JSON.stringify(session?.allow_list)).toContain(new URL(demo.url ?? '').hostname);
    expect(app.fakes.jobs.of('run.step').some(({ payload }) => payload.run_id === started.run_id)).toBe(true);

    expect(
      await app.as.member.refused('asset.capture_start', { capture_script_id: script.id }),
    ).toMatchObject({
      reason: 'state',
      next: { operation: 'run.get' },
    });
  });

  test('shows how the last recording ended, and settles its files when the scene is recorded again', async () => {
    const { script, product_id } = await scene({ sizes: json([pad, phone]) });
    const first = await app.as.member.ok('asset.capture_start', { capture_script_id: script.id });
    const lastRun = async () => {
      const plan = await app.as.viewer.ok('asset.capture_plan_get', { product_id });
      return plan.scenes[0]?.last_run;
    };
    const run = (values: object) =>
      app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.updateTable('runs').set(values).where('id', '=', first.run_id).execute(),
      );
    expect(await lastRun()).toMatchObject({ run_id: first.run_id, state: 'queued', error: null });
    await run({ state: 'done', finished_at: app.build.at() });
    expect(await lastRun()).toMatchObject({ state: 'done', error: null });
    await run({ state: 'stopped', state_reason: null });
    expect(await lastRun()).toMatchObject({ state: 'stopped', error: 'The recording was stopped.' });
    await run({ state: 'failed', state_reason: 'The pen was not found' });
    expect(await lastRun()).toMatchObject({
      state: 'failed',
      error: 'The recording failed: The pen was not found',
    });

    const [stored, never] = first.files;
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('files')
        .set({ state: 'ready', ready_at: app.build.at(), size_bytes: 1200 })
        .where('id', '=', stored?.file_id ?? '')
        .execute(),
    );
    const again = await app.as.member.ok('asset.capture_start', { capture_script_id: script.id });
    expect(again.files).toHaveLength(2);
    expect(again.files.map(({ file_id }) => file_id)).not.toContain(stored?.file_id);
    expect(await app.find('files', stored?.file_id ?? ''), 'nobody registered it').toMatchObject({
      state: 'deleted',
    });
    expect(await app.find('files', never?.file_id ?? '')).toMatchObject({
      state: 'failed',
      failed_reason: expect.stringContaining('ended without it'),
    });
  });

  test('refuses a script of the repository, no demo, no steps, no sizes, and what is no site', async () => {
    for (const [more, source, operation] of [
      [{ repository_path: 'demo/a.ts' }, {}, 'asset.save'],
      [{ demo_source_id: null }, {}, 'asset.capture_plan_save'],
      [{ steps: json([]) }, {}, 'asset.capture_plan_save'],
      [{ sizes: json([]) }, {}, 'asset.capture_plan_save'],
      [{}, { is_demo: false }, 'source.update'],
      [{}, { kind: 'repository', url: null, repository: 'codonic/pad' }, 'asset.save'],
    ] as const) {
      const { script, product_id } = await scene(more, source);
      const refusal = await app.as.member.refused('asset.capture_start', { capture_script_id: script.id });
      expect(refusal, JSON.stringify([more, source])).toMatchObject({ reason: 'state', next: { operation } });
      const [shown] = (await app.as.viewer.ok('asset.capture_plan_get', { product_id })).scenes;
      expect(shown, 'the plan says the same').toMatchObject({ can_record: false });
      expect(shown?.cannot_record).not.toBeNull();
      expect(refusal.next?.text).toContain(shown?.cannot_record);
    }
    const { script } = await scene();
    const agent = app.platformAgent('supervisor', { productId: await product() });
    expect((await agent.call('asset.capture_start', { capture_script_id: script.id })).status).toBe(
      'refused',
    );
  });
});

describe('asset.remove', () => {
  const capture = async (product_id: string, more: object = {}) => {
    const run = await buildRun(app.build, { org_id, product_id, agent_type: 'operator' });
    const file = await buildFile(app.build, {
      org_id,
      kind: 'capture',
      content_type: 'image/png',
      state: 'ready',
      ready_at: app.build.at(),
      size_bytes: 1200 as never,
    });
    const asset = await buildAsset(app.build, {
      org_id,
      product_id,
      kind: 'screenshot',
      name: 'The canvas',
      made_how: 'captured',
      captured_by_run_id: run.id,
      file_id: file.id,
      video_url: null,
      ...more,
    });
    return { asset, file };
  };

  test('deletes the row and its recording, and says so before', async () => {
    const { asset, file } = await capture(await product());
    const asked = await app.as.member.call('asset.remove', { asset_id: asset.id });
    expect(asked.status).toBe('needs_confirm');
    expect(JSON.stringify(asked)).toContain('cannot be brought back');
    expect(await app.find('assets', asset.id)).toBeDefined();
    expect(await app.as.member.ok('asset.remove', { asset_id: asset.id })).toEqual({
      asset_id: asset.id,
      asset: null,
      file_deleted: true,
    });
    expect(await app.find('assets', asset.id)).toBeUndefined();
    expect(await app.find('files', file.id)).toMatchObject({ state: 'deleted' });
  });

  test('leaves a gap where the plan asks for it, and keeps an upload', async () => {
    const product_id = await product();
    const plan = await savePlan(product_id, [{ name: 'Draw', sizes: [pad] }]);
    const [gap] = await assetsOf(product_id);
    const file = await buildFile(app.build, { org_id, kind: 'upload', content_type: 'image/png' });
    await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
      trx
        .updateTable('assets')
        .set({
          state: 'current',
          state_reason: null,
          file_id: file.id,
          made_how: 'uploaded',
          demo_statement_at: app.build.at(),
        })
        .where('id', '=', gap?.id ?? '')
        .execute(),
    );
    const asset_id = gap?.id ?? '';
    expect(await app.as.member.ok('asset.remove', { asset_id })).toMatchObject({
      file_deleted: false,
      asset: { id: asset_id, state: 'missing', file: null, can_be_used: false },
    });
    expect(await app.find('files', file.id)).not.toMatchObject({ state: 'deleted' });
    expect(plan.scenes).toHaveLength(1);
    expect(await app.as.member.refused('asset.remove', { asset_id })).toMatchObject({
      reason: 'state',
      next: { operation: 'asset.capture_plan_save' },
    });
  });

  test('is refused while an experiment or a waiting draft shows it', async () => {
    const product_id = await product();
    for (const [state, reason] of [
      ['waiting_release', 'refused'],
      ['running', 'refused'],
      ['planned', 'ok'],
    ] as const) {
      const { asset } = await capture(product_id);
      const row = await buildStoreExperiment(app.build, {
        org_id,
        product_id,
        store: 'google_play',
        state,
        variants: json([{ asset_ids: [asset.id] }]) as never,
      });
      const answer = await app.as.member.call('asset.remove', { asset_id: asset.id }, {
        confirm: true,
      } as never);
      expect(answer.status, state).toBe(reason);
      await app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
        trx.deleteFrom('store_experiments').where('id', '=', row.id).execute(),
      );
    }
  });

  test('is refused while a draft waits with it, and while its listing is frozen', async () => {
    const product_id = await product();
    const { asset } = await capture(product_id);
    const { draft } = await buildDraft(app.build, { org_id, product_id });
    await app.build.row('draft_versions', {
      org_id,
      draft_id: draft.id,
      version: 2,
      author_kind: 'platform_agent',
      author_agent_type: 'drafter',
      body: 'With a picture',
      asset_ids: [asset.id],
    });
    expect(await app.as.member.refused('asset.remove', { asset_id: asset.id })).toMatchObject({
      reason: 'state',
      next: { operation: 'draft.get' },
    });
    const { asset: listed } = await capture(product_id, { store: 'google_play', locale: 'en-US' });
    await buildStoreExperiment(app.build, { org_id, product_id, store: 'google_play', state: 'running' });
    expect((await app.as.member.refused('asset.remove', { asset_id: listed.id })).reason).toBe('state');
  });

  test('keeps a recording that another asset shows too', async () => {
    const product_id = await product();
    const { asset, file } = await capture(product_id);
    await capture(product_id, { file_id: file.id });
    expect(await app.as.member.ok('asset.remove', { asset_id: asset.id })).toMatchObject({
      file_deleted: false,
    });
    expect(await app.find('files', file.id)).toMatchObject({ state: 'ready' });
  });

  test('an agent of one product removes nothing of another', async () => {
    const { asset } = await capture(await product());
    const agent = app.platformAgent('supervisor', { productId: await product() });
    expect((await agent.call('asset.remove', { asset_id: asset.id })).status).toBe('refused');
  });
});
