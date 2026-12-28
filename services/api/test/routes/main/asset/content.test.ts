/** What an asset shows and who vouches for it: recordings, gaps of the plan, a person's look, and frozen listings. */
import { codonic, people, type TestApp } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import { buildTask } from '@superseo/testing/builders/plans';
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

type Save = MainInput<'asset.save'>;
const product = async () => (await buildProduct(app.build, { org_id })).id;
const patch = (
  table: 'files' | 'assets' | 'product_sources' | 'runs' | 'store_experiments',
  id: string,
  values: object,
) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx
      .updateTable(table)
      .set(values as never)
      .where('id', '=', id)
      .execute(),
  );
const upload = async (values: object = {}) =>
  (
    await buildFile(app.build, {
      org_id,
      kind: 'upload',
      content_type: 'image/png',
      size_bytes: 1200,
      ...values,
    } as never)
  ).id;
const stated = { made_how: 'uploaded', shows_demo_data_only: true } as const;
const refused = (input: object) => app.as.member.refused('asset.save', input as Save);
const listOf = (product_id: string) => app.as.viewer.ok('asset.list', { product_id });

const pad = {
  kind: 'screenshot',
  store: 'app_store',
  store_size: 'iPad 13-inch',
  width_px: 2752,
  height_px: 2064,
} as const;

/** A plan with one scene, and its first recording, whose files the session has stored. */
async function recorded(languages: readonly string[] = ['en-US']) {
  const product_id = await product();
  const demo = await buildProductSource(app.build, {
    org_id,
    product_id,
    kind: 'site',
    is_demo: true,
    url: `https://demo-${app.build.next()}.pad.dev`,
  });
  const scene = {
    name: 'Draw',
    steps: [{ text: 'Draw', still: true }],
    sizes: [pad],
    languages: [...languages],
  };
  const plan = await app.as.member.ok('asset.capture_plan_save', {
    product_id,
    scenes: [{ ...scene, demo_source_id: demo.id }],
  });
  const script_id = plan.scenes[0]?.id ?? '';
  const record = async () => {
    const started = await app.as.member.ok('asset.capture_start', { capture_script_id: script_id });
    for (const { file_id } of started.files) {
      await patch('files', file_id, { state: 'ready', ready_at: app.build.at(), size_bytes: 1200 });
    }
    await patch('runs', started.run_id, { state: 'done', finished_at: app.build.at() });
    return started;
  };
  return { product_id, demo, script_id, scene, record };
}
const captured = (product_id: string, file_id: string, more: object = {}, content: object = {}): Save => ({
  product_id,
  ...more,
  content: { file_id, made_how: 'captured', ...content },
});

describe('a recording', () => {
  test('fills the gap that the plan made for it, with the size and the language of its recording', async () => {
    const { product_id, demo, script_id, record } = await recorded(['en-US', 'de-DE']);
    const [gap] = (await listOf(product_id)).items.filter(({ locale }) => locale === 'en-US');
    const { files, run_id } = await record();
    const file_id = files.find(({ locale }) => locale === 'en-US')?.file_id ?? '';
    const agent = app.platformAgent('supervisor', { productId: product_id });
    const saved = await agent.ok('asset.save', captured(product_id, file_id));
    expect(saved).toMatchObject({
      id: gap?.id,
      ...pad,
      locale: 'en-US',
      state: 'current',
      state_reason: null,
      can_be_used: false,
      made: {
        how: 'captured',
        by: { id: null, name: 'The operator' },
        demo_statement: false,
        scene: { id: script_id },
        run_id,
        source_id: demo.id,
      },
    });
    expect(await listOf(product_id)).toMatchObject({ counts: { current: 1, missing: 1 } });
    const plan = await app.as.viewer.ok('asset.capture_plan_get', { product_id });
    expect(plan.scenes[0]?.used_in).toEqual([{ store: 'app_store', kind: 'screenshot', assets: 1 }]);
  });

  test('made again takes the place of the one before, whose file goes', async () => {
    const { product_id, record } = await recorded();
    const first = (await record()).files[0]?.file_id ?? '';
    const { id } = await app.as.member.ok('asset.save', captured(product_id, first));
    const second = (await record()).files[0]?.file_id ?? '';
    expect(await app.find('files', first), 'its asset keeps it').toMatchObject({ state: 'ready' });
    expect((await app.as.member.ok('asset.save', captured(product_id, second))).id).toBe(id);
    expect(await app.find('files', first)).toMatchObject({ state: 'deleted' });
    expect(await listOf(product_id)).toMatchObject({ counts: { current: 1, missing: 0 } });
  });

  test('is no file that somebody uploaded, no address, and no file that is not stored', async () => {
    const { product_id, script_id, demo, record } = await recorded();
    const claim = { capture_script_id: script_id, source_id: demo.id };
    expect(await refused(captured(product_id, await upload(), {}, claim))).toMatchObject({
      reason: 'invalid',
      field: 'content.file_id',
    });
    const address = {
      product_id,
      kind: 'preview_video',
      content: { video_url: 'https://youtu.be/pad', made_how: 'captured', ...claim },
    };
    expect(await refused(address)).toMatchObject({ field: 'content.file_id' });
    // The kind of the file alone proves nothing: a frame of a check is a capture too.
    const stray = await upload({ kind: 'capture', state: 'ready', ready_at: app.build.at(), product_id });
    expect(await refused(captured(product_id, stray, {}, claim))).toMatchObject({ field: 'content.file_id' });
    expect(
      await refused({ product_id, kind: 'screenshot', content: { file_id: stray, ...stated } }),
    ).toMatchObject({ field: 'content.file_id' });
    const file_id = (await record()).files[0]?.file_id ?? '';
    await patch('files', file_id, { state: 'preparing', ready_at: null });
    expect(await refused(captured(product_id, file_id))).toMatchObject({
      reason: 'state',
      next: { operation: 'asset.capture_plan_get' },
    });
    await patch('files', file_id, { state: 'failed', failed_reason: 'It never came' });
    expect(await refused(captured(product_id, file_id))).toMatchObject({
      reason: 'state',
      next: { operation: 'asset.capture_start' },
    });
  });

  test('is only what it was recorded as, from a source that is marked as demo data', async () => {
    const { product_id, demo, record } = await recorded();
    const file_id = (await record()).files[0]?.file_id ?? '';
    const save = (more: object, content: object = {}) =>
      refused(captured(product_id, file_id, more, content));
    const other = await buildCaptureScript(app.build, { org_id, product_id, scene: 9 });
    const elsewhere = await buildAsset(app.build, {
      org_id,
      product_id,
      kind: 'screenshot',
      capture_script_id: other.id,
    });
    const icon = await buildAsset(app.build, { org_id, product_id, kind: 'icon' });
    for (const [field, more, content] of [
      ['store', { store: 'google_play' }, {}],
      ['locale', { locale: 'de-DE' }, {}],
      ['kind', { kind: 'icon' }, {}],
      ['asset_id', { asset_id: elsewhere.id }, {}],
      ['asset_id', { asset_id: icon.id }, {}],
      ['content.capture_script_id', {}, { capture_script_id: other.id }],
      ['content.source_id', {}, { source_id: other.id }],
    ] as const) {
      expect(await save(more, content), field).toMatchObject({ reason: 'invalid', field });
    }
    expect(await save({}, { capture_script_id: org_id })).toMatchObject({ reason: 'not_found' });
    await patch('product_sources', demo.id, { is_demo: false });
    expect(await save({})).toMatchObject({ reason: 'state', next: { operation: 'source.update' } });
    await patch('product_sources', demo.id, { is_demo: true });
    await app.as.member.ok('asset.save', captured(product_id, file_id));
  });
});

describe('a gap of the plan', () => {
  test('is filled by an upload that names its scene', async () => {
    const { product_id, script_id } = await recorded();
    const [gap] = (await listOf(product_id)).items;
    const { width_px: _, height_px: __, ...slot } = pad;
    const save = async (more: object) => ({
      product_id,
      ...slot,
      locale: 'en-US',
      ...more,
      content: { file_id: await upload(), ...stated, capture_script_id: script_id },
    });
    expect(await refused(await save({ locale: 'fr-FR' }))).toMatchObject({
      reason: 'invalid',
      field: 'content.capture_script_id',
    });
    expect(await app.as.member.ok('asset.save', (await save({ width_px: 2000 })) as Save)).toMatchObject({
      id: gap?.id,
      state: 'current',
      width_px: 2000,
      height_px: null,
      made: { how: 'uploaded', scene: { id: script_id } },
    });
    // The scene shows two of them now, and neither takes the place of the other.
    const second = await app.as.member.ok('asset.save', (await save({})) as Save);
    expect(second.id).not.toBe(gap?.id);
    expect(await listOf(product_id)).toMatchObject({ counts: { current: 2, missing: 0 } });
    expect(
      await app.as.member.ok('asset.remove', { asset_id: second.id }),
      'the first is there',
    ).toMatchObject({
      asset: null,
    });
    expect(await app.as.member.ok('asset.remove', { asset_id: gap?.id ?? '' })).toMatchObject({
      asset: { state: 'missing', width_px: pad.width_px, height_px: pad.height_px },
    });
  });

  test('goes when an asset stands in its place, by the plan or by hand', async () => {
    const { product_id, script_id, scene, demo } = await recorded();
    const beside = async () => {
      const { width_px: _, height_px: __, ...slot } = pad;
      await buildAsset(app.build, {
        org_id,
        product_id,
        ...slot,
        locale: 'en-US',
        capture_script_id: script_id,
      });
    };
    await beside();
    const counts = async () => (await listOf(product_id)).counts;
    expect(await counts()).toMatchObject({ current: 1, missing: 1 });
    const scenes = [{ ...scene, id: script_id, demo_source_id: demo.id, duration_seconds: 20 }];
    await app.as.member.ok('asset.capture_plan_save', { product_id, scenes });
    expect(await counts()).toMatchObject({ current: 1, missing: 0 });

    const other = await recorded();
    const [gap] = (await listOf(other.product_id)).items;
    const { width_px: _, height_px: __, ...slot } = pad;
    await buildAsset(app.build, {
      org_id,
      product_id: other.product_id,
      ...slot,
      locale: 'en-US',
      capture_script_id: other.script_id,
    });
    expect(await app.as.member.ok('asset.remove', { asset_id: gap?.id ?? '' })).toMatchObject({
      asset: null,
    });
  });
});

test('a new picture has none of the sizes of the one before', async () => {
  const product_id = await product();
  const held = await buildAsset(app.build, {
    org_id,
    product_id,
    kind: 'demo_recording',
    width_px: 100,
    height_px: 200,
    duration_seconds: 9,
  });
  const file_id = await upload({ content_type: 'video/mp4' });
  expect(
    await app.as.member.ok('asset.save', {
      product_id,
      asset_id: held.id,
      height_px: 720,
      content: { file_id, ...stated },
    }),
  ).toMatchObject({ width_px: null, height_px: 720, duration_seconds: null });
});

describe('an asset whose check could not run', () => {
  async function unread(result = 'not_run') {
    const product_id = await product();
    const asset = await buildAsset(app.build, {
      org_id,
      product_id,
      kind: 'preview_video',
      demo_check_result: result,
    });
    const check = await app.build.row('guardrail_checks', {
      org_id,
      product_id,
      asset_id: asset.id,
      check_key: 'demo_data',
      result,
      not_run_reason: result === 'not_run' ? 'This video is only an address.' : null,
      not_run_since: app.build.at(),
      retry_at: app.build.at(300_000),
    });
    return { input: { product_id, asset_id: asset.id, demo_data_seen: true } as const, asset, check };
  }

  test('can be used when a person has looked at it, and is checked no more', async () => {
    const { input, asset, check } = await unread();
    const task = await buildTask(app.build, {
      org_id,
      product_id: input.product_id,
      kind: 'stores.asset_capture',
      state: 'needs_person',
      record_kind: 'guardrail_check',
      record_id: check.id,
    });
    const saved = await app.as.member.ok('asset.save', input);
    expect(saved).toMatchObject({
      can_be_used: true,
      check: {
        result: 'pass',
        checked_at: app.clock.now().toISOString(),
        reasons: [],
        seen: { by: { id: people.lin.membershipId }, at: app.clock.now().toISOString() },
      },
    });
    expect(await app.find('guardrail_checks', check.id)).toMatchObject({ retry_at: null });
    expect(await app.find('tasks', task.id)).toMatchObject({ state: 'done' });
    expect((await app.audit('asset.save')).at(-1)?.details).toMatchObject({ demo_data_seen: true });

    // A check that was under way and could not run either changes nothing. One that finds something does.
    await patch('assets', asset.id, { demo_check_result: 'not_run', demo_checked_at: app.build.at(1000) });
    expect(await app.find('assets', asset.id)).toMatchObject({ demo_check_result: 'pass' });
    await patch('assets', asset.id, { demo_check_result: 'fail' });
    expect((await app.as.viewer.ok('asset.get', { asset_id: asset.id })).can_be_used).toBe(false);
    await patch('assets', asset.id, { demo_check_result: 'pass' });

    const again = await app.as.member.ok('asset.save', {
      product_id: input.product_id,
      asset_id: asset.id,
      content: { video_url: 'https://youtu.be/new', ...stated },
    });
    expect(again).toMatchObject({ can_be_used: false, check: { result: 'pending', seen: null } });
  });

  test('is not cleared by an agent, and no other result is cleared by anybody', async () => {
    const { input } = await unread();
    for (const agent of [
      app.agent.administer,
      app.platformAgent('supervisor', { productId: input.product_id }),
    ]) {
      expect(await agent.call('asset.save', input)).toMatchObject({
        status: 'refused',
        refusal: { reason: 'never' },
      });
    }
    for (const result of ['fail', 'pending', 'pass']) {
      const other = await unread(result);
      expect(await refused(other.input), result).toMatchObject({ reason: 'state' });
    }
    const content = { video_url: 'https://youtu.be/new', ...stated };
    expect(await refused({ ...input, content })).toMatchObject({ field: 'demo_data_seen' });
  });
});

test('a listing that an experiment holds takes no asset, also when no file comes with it', async () => {
  const product_id = await product();
  const at = { product_id, store: 'google_play', locale: 'en-US' };
  const free = await buildAsset(app.build, { org_id, product_id, kind: 'screenshot', place: 1 });
  const on = await buildAsset(app.build, { org_id, ...at, kind: 'screenshot', place: 1 });
  const test_ = await buildStoreExperiment(app.build, { org_id, ...at, state: 'running' });
  const frozen = { reason: 'state', next: { operation: 'store.experiment_get' } };
  expect(await refused({ ...at, asset_id: free.id }), 'moved in').toMatchObject(frozen);
  expect(await refused({ ...at, asset_id: free.id, locale: 'en-us' }), 'as another writes it').toMatchObject(
    frozen,
  );
  expect(await refused({ product_id, asset_id: on.id, place: 5 }), 'another place').toMatchObject(frozen);
  expect(await refused({ product_id, asset_id: on.id, store: null }), 'taken out').toMatchObject(frozen);
  await app.as.member.ok('asset.save', { product_id, asset_id: on.id, name: 'Only its name' });
  await patch('store_experiments', test_.id, { state: 'stopped', stopped_at: app.build.at() });
  await app.as.member.ok('asset.save', { product_id, asset_id: on.id, place: 5 });
});
