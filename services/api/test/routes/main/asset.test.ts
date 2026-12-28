import { codonic, people, type TestApp } from '@superseo/api/testing';
import type { MainInput } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import { buildDraft, buildPlacement } from '@superseo/testing/builders/draft';
import { buildRun } from '@superseo/testing/builders/knowledge_agents';
import { buildFile } from '@superseo/testing/builders/mcp_events_platform';
import { buildPlan, buildPlanItem } from '@superseo/testing/builders/plans';
import { buildProduct, buildProductSource } from '@superseo/testing/builders/product';
import { buildAsset, buildCaptureScript, buildStoreExperiment } from '@superseo/testing/builders/stores_oss';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { conforms } from '../../conforms.ts';
import { createBrowserApp } from './browser/world.ts';

const org_id = codonic.id;
const day = 86_400_000;
let app: TestApp;
beforeAll(async () => {
  app = await createBrowserApp();
});
afterAll(() => app.close());

const product = async (values = {}) => (await buildProduct(app.build, { org_id, ...values })).id;
const upload = (values: Partial<Parameters<typeof buildFile>[1]> = {}) =>
  buildFile(app.build, {
    org_id,
    kind: 'upload',
    name: `shot-${app.build.next()}.png`,
    content_type: 'image/png',
    size_bytes: 1200 as never,
    ...values,
  });
const stated = { made_how: 'uploaded', shows_demo_data_only: true } as const;
type Save = MainInput<'asset.save'>;
type Content = NonNullable<Save['content']>;
const picture = async (more: Partial<Save> = {}, content: Partial<Content> = {}): Promise<Save> => ({
  product_id: more.product_id ?? (await product()),
  kind: 'screenshot',
  ...more,
  content: { file_id: (await upload()).id, ...stated, ...content },
});
const checksOf = (id: string) =>
  app.fakes.jobs.of('asset.demo_check').filter(({ payload }) => payload.asset_id === id);
const patchDraft = (id: string, values: object) =>
  app.owner.transaction({ kind: 'job', app: 'app' }, (trx) =>
    trx.updateTable('drafts').set(values).where('id', '=', id).execute(),
  );
/** A draft with a passed version that shows the asset. */
async function showing(product_id: string, asset_id: string) {
  const { draft, version } = await buildDraft(app.build, { org_id, product_id });
  const row = await app.build.row('draft_versions', {
    org_id,
    draft_id: draft.id,
    version: 2,
    author_kind: 'platform_agent',
    author_agent_type: 'drafter',
    body: 'With a picture',
    check_state: 'passed',
    asset_ids: [asset_id],
  });
  await app.build.row('guardrail_checks', {
    org_id,
    product_id,
    draft_version_id: row.id,
    check_key: 'mechanical',
    result: 'pass',
  });
  return { draft, version: row, first: version };
}

conforms('main', 'asset', () => app, {
  'asset.list': async () => ({
    product_id: (await buildAsset(app.build, { org_id, product_id: await product() })).product_id,
  }),
  'asset.get': async () => ({
    asset_id: (await buildAsset(app.build, { org_id, product_id: await product() })).id,
  }),
  'asset.save': () => picture(),
  'asset.capture_plan_get': async () => ({
    product_id: (await buildCaptureScript(app.build, { org_id, product_id: await product() })).product_id,
  }),
  'asset.capture_plan_save': async () => ({
    product_id: await product(),
    scenes: [
      { name: 'Draw with pressure', sizes: [{ kind: 'screenshot', width_px: 2752, height_px: 2064 }] },
    ],
  }),
  'asset.capture_start': async () => {
    const product_id = await product();
    const demo = await buildProductSource(app.build, {
      org_id,
      product_id,
      kind: 'site',
      is_demo: true,
      url: `https://demo-${app.build.next()}.pad.dev`,
    });
    const script = await buildCaptureScript(app.build, {
      org_id,
      product_id,
      demo_source_id: demo.id,
      steps: json([{ text: 'Open the canvas' }]) as never,
      sizes: json([{ kind: 'screenshot', width_px: 2752, height_px: 2064 }]) as never,
    });
    return { capture_script_id: script.id };
  },
  'asset.remove': async () => ({
    asset_id: (await buildAsset(app.build, { org_id, product_id: await product() })).id,
  }),
});

describe('asset.get', () => {
  test('shows what it is, how it was made, its check and its plan item', async () => {
    const product_id = await product();
    const plan = await buildPlan(app.build, { org_id, product_id });
    const item = await buildPlanItem(app.build, { org_id, product_id, plan_id: plan.id });
    const file = await upload({ state: 'ready', ready_at: app.build.at() });
    const asset = await buildAsset(app.build, {
      org_id,
      product_id,
      file_id: file.id,
      store: 'app_store',
      store_size: 'iPad 13-inch',
      locale: 'en-US',
      width_px: 2752,
      height_px: 2064,
      place: 1,
      shows_version: 'Pad 2.4',
      plan_item_id: item.id,
      demo_statement_by: people.lin.membershipId,
      demo_check_result: 'fail',
      where_used: json([{ kind: 'page', name: "Pad's own site", url: 'https://pad.dev' }]) as never,
    });
    await app.build.row('guardrail_checks', {
      org_id,
      product_id,
      asset_id: asset.id,
      check_key: 'demo_data',
      result: 'fail',
      flags: json([
        {
          id: 'f1',
          flag: 'demo_data',
          words: 'dana@codonic.dev',
          text: 'This shows the address of a member.',
          rule: { id: 'demo_data', version: '1' },
          level: 'fail',
          can_override: false,
        },
      ]) as never,
    });
    const answer = await app.as.viewer.call('asset.get', { asset_id: asset.id });
    if (answer.status !== 'ok') throw new Error(JSON.stringify(answer));
    expect(answer.show?.result?.screen).toBe('ProductAssets');
    expect(answer.data).toMatchObject({
      name: file.name,
      store: 'app_store',
      place: 1,
      width_px: 2752,
      shows_version: 'Pad 2.4',
      state: 'current',
      state_reason: null,
      file: { id: file.id, content_type: 'image/png', size_bytes: 1200, state: 'ready' },
      check: { result: 'fail', reasons: ['This shows the address of a member.'] },
      can_be_used: false,
      made: { how: 'uploaded', by: { id: people.lin.membershipId }, demo_statement: true, run_id: null },
      plan_item: { id: item.id, title: item.title },
      where_used: [
        { kind: 'page', name: "Pad's own site", url: 'https://pad.dev', record_id: null, waits: false },
      ],
    });
  });

  test('names a capture by its scene and its run, and why a check could not run', async () => {
    const product_id = await product();
    const run = await buildRun(app.build, { org_id, product_id, agent_type: 'operator' });
    const demo = await buildProductSource(app.build, { org_id, product_id, is_demo: true });
    const script = await buildCaptureScript(app.build, { org_id, product_id, name: 'Draw with pressure' });
    const asset = await buildAsset(app.build, {
      org_id,
      product_id,
      made_how: 'captured',
      capture_script_id: script.id,
      captured_by_run_id: run.id,
      source_id: demo.id,
      demo_check_result: 'not_run',
    });
    await app.build.row('guardrail_checks', {
      org_id,
      product_id,
      asset_id: asset.id,
      check_key: 'demo_data',
      result: 'not_run',
      not_run_reason: 'No model answers.',
    });
    expect(await app.as.viewer.ok('asset.get', { asset_id: asset.id })).toMatchObject({
      name: 'Draw with pressure',
      file: null,
      check: { result: 'not_run', reasons: ['No model answers.'] },
      made: {
        how: 'captured',
        by: { id: null, name: 'The operator' },
        demo_statement: false,
        scene: { id: script.id, scene: script.scene },
        run_id: run.id,
        source_id: demo.id,
      },
    });
  });

  test('one that is missing has nothing to check and was never made', async () => {
    const asset = await buildAsset(app.build, {
      org_id,
      product_id: await product(),
      state: 'missing',
      state_reason: 'The plan asks for it',
    });
    expect(await app.as.viewer.ok('asset.get', { asset_id: asset.id })).toMatchObject({
      name: 'Screenshot',
      state: 'missing',
      state_reason: 'The plan asks for it',
      file: null,
      check: null,
      made: null,
      can_be_used: false,
    });
  });

  test('finds the drafts and the experiments that show it', async () => {
    const product_id = await product();
    const asset = await buildAsset(app.build, { org_id, product_id, demo_check_result: 'pass' });
    const { draft: waits } = await showing(product_id, asset.id);
    const { draft: sent, version } = await showing(product_id, asset.id);
    await patchDraft(sent.id, { state: 'sent', sent_at: app.build.at() });
    const placement = await buildPlacement(app.build, {
      org_id,
      product_id,
      venue_id: sent.venue_id ?? '',
      draft_version_id: version.id,
    });
    const { draft: discarded } = await showing(product_id, asset.id);
    await patchDraft(discarded.id, { state: 'discarded', discarded_at: app.build.at() });
    // Its newest version shows it no more.
    const { draft: without } = await showing(product_id, asset.id);
    await app.build.row('draft_versions', {
      org_id,
      draft_id: without.id,
      version: 3,
      author_kind: 'platform_agent',
      author_agent_type: 'drafter',
      body: 'Without it',
    });
    const experiment = await buildStoreExperiment(app.build, {
      org_id,
      product_id,
      element: 'screenshots',
      variants: json([{ name: 'B', asset_ids: [asset.id] }]) as never,
    });
    const shown = await app.as.viewer.ok('asset.get', { asset_id: asset.id });
    expect(shown.can_be_used).toBe(true);
    const byRecord = Object.fromEntries(shown.where_used.map((use) => [use.record_id, use]));
    expect(shown.where_used).toHaveLength(3);
    expect(byRecord[waits.id]).toMatchObject({ kind: 'draft', name: 'A note', waits: true, url: null });
    expect(byRecord[sent.id]).toMatchObject({ kind: 'draft', waits: false, url: placement.url });
    expect(byRecord[experiment.id]).toMatchObject({
      kind: 'experiment',
      name: 'The test of the screenshots in the App Store',
    });
  });

  test('an agent of another product does not find it', async () => {
    const asset = await buildAsset(app.build, { org_id, product_id: await product() });
    const agent = app.platformAgent('supervisor', { productId: await product() });
    expect(await agent.call('asset.get', { asset_id: asset.id })).toMatchObject({ status: 'refused' });
  });
});

describe('asset.list', () => {
  test('filters, counts by state and pages', async () => {
    const product_id = await product();
    const at = (days: number) => ({ org_id, product_id, created_at: app.build.at(-days * day) });
    const a = await buildAsset(app.build, { ...at(1), store: 'app_store', locale: 'en-US' });
    const b = await buildAsset(app.build, { ...at(2), store: 'google_play', state: 'needs_update' });
    const c = await buildAsset(app.build, { ...at(3), kind: 'press_kit', state: 'missing' });
    const list = (more: object = {}) => app.as.viewer.ok('asset.list', { product_id, ...more });
    const ids = async (more: object) => (await list(more)).items.map(({ id }) => id);
    const page = await list({ limit: 2 });
    expect(page.items.map(({ id }) => id)).toEqual([a.id, b.id]);
    expect(page.counts).toEqual({ current: 1, needs_update: 1, missing: 1 });
    expect(await ids({ limit: 2, cursor: page.next_cursor })).toEqual([c.id]);
    expect(await list({ state: 'missing' })).toMatchObject({
      items: [{ id: c.id }],
      next_cursor: null,
      counts: { current: 1, needs_update: 1, missing: 1 },
    });
    expect(await ids({ store: 'app_store' })).toEqual([a.id]);
    expect(await list({ store: 'none' })).toMatchObject({
      items: [{ id: c.id }],
      counts: { current: 0, needs_update: 0, missing: 1 },
    });
    expect(await ids({ kind: 'press_kit' })).toEqual([c.id]);
    expect(await ids({ locale: 'en-US' })).toEqual([a.id]);
  });
});

describe('asset.save', () => {
  test('registers an upload with the statement of the person, and queues its check', async () => {
    const input = await picture({ name: 'Draw with pressure', store: 'app_store', place: 2 });
    const saved = await app.as.member.ok('asset.save', input);
    expect(saved).toMatchObject({
      name: 'Draw with pressure',
      state: 'current',
      place: 2,
      file: { id: input.content?.file_id, state: 'preparing' },
      check: { result: 'pending', checked_at: null, reasons: [] },
      can_be_used: false,
      made: {
        how: 'uploaded',
        by: { id: people.lin.membershipId },
        at: app.clock.now().toISOString(),
        ai_made_or_edited: false,
        demo_statement: true,
      },
    });
    expect(checksOf(saved.id)).toMatchObject([
      { payload: { org_id, asset_id: saved.id }, key: `asset.demo_check:${saved.id}` },
    ]);
    expect((await app.audit('asset.save')).at(-1)).toMatchObject({ outcome: 'ok' });
  });

  test('takes no upload without the statement, and none from an agent of the platform', async () => {
    const input = await picture();
    const unsaid = { ...input, content: { file_id: input.content?.file_id, made_how: 'uploaded' as const } };
    expect(await app.as.member.refused('asset.save', unsaid)).toMatchObject({
      reason: 'invalid',
      field: 'content.shows_demo_data_only',
    });
    const agent = app.platformAgent('supervisor', { productId: input.product_id });
    expect(await agent.call('asset.save', input)).toMatchObject({
      status: 'refused',
      refusal: { field: 'content.shows_demo_data_only' },
    });
    const both = await picture({}, { source_id: org_id });
    expect(await app.as.member.refused('asset.save', both)).toMatchObject({ field: 'content.made_how' });
  });

  test('takes a file that fits, of this product, that did not fail', async () => {
    const product_id = await product();
    const refused = async (file_id: string, kind: Save['kind'] = 'screenshot') =>
      app.as.member.refused('asset.save', await picture({ product_id, kind }, { file_id }));
    const file = async (values: object) => (await upload(values)).id;
    expect(await refused(org_id)).toMatchObject({ reason: 'not_found' });
    expect(await refused(await file({ product_id: await product() }))).toMatchObject({ reason: 'not_found' });
    expect(await refused(await file({ kind: 'export' }))).toMatchObject({ field: 'content.file_id' });
    expect(await refused(await file({ state: 'failed', failed_reason: 'It never arrived' }))).toMatchObject({
      reason: 'state',
      next: { text: expect.stringContaining('It is failed.'), operation: 'file.upload_start' },
    });
    expect(await refused(await file({ content_type: 'video/mp4' }))).toMatchObject({ reason: 'invalid' });
    expect(await refused(await file({}), 'preview_video')).toMatchObject({ reason: 'invalid' });
    const kit = await picture(
      { kind: 'press_kit' },
      { file_id: await file({ content_type: 'application/zip' }) },
    );
    expect(await app.as.member.ok('asset.save', kit)).toMatchObject({ kind: 'press_kit' });
  });

  test('a video can be an address, on Google Play one of YouTube', async () => {
    const product_id = await product();
    const save = (video_url: string, more: Partial<Save> = {}): Save => ({
      product_id,
      kind: 'preview_video',
      store: 'google_play',
      ...more,
      content: { video_url, ...stated },
    });
    const youtube = 'https://www.youtube.com/watch?v=abc';
    expect(await app.as.member.ok('asset.save', save(youtube))).toMatchObject({
      video_url: youtube,
      file: null,
    });
    const elsewhere = save('https://videos.example/1');
    expect(await app.as.member.refused('asset.save', elsewhere)).toMatchObject({
      field: 'content.video_url',
    });
    expect(await app.as.member.ok('asset.save', { ...elsewhere, store: null })).toMatchObject({
      store: null,
    });
    expect(await app.as.member.refused('asset.save', save(youtube, { kind: 'icon' }))).toMatchObject({
      field: 'content.video_url',
    });
    // With its file the check can read the frames of what the store shows by its address.
    const file = await upload({ content_type: 'video/mp4' });
    const both = save(youtube);
    const content = { ...both.content, ...stated, file_id: file.id };
    expect(await app.as.member.ok('asset.save', { ...both, content })).toMatchObject({
      video_url: youtube,
      file: { id: file.id },
    });
    const none = { ...both, content: stated };
    expect(await app.as.member.refused('asset.save', none)).toMatchObject({ field: 'content' });
  });

  test.each(['needs_update', 'missing'] as const)(
    'a new picture makes one that %s current',
    async (state) => {
      const product_id = await product();
      const held = await buildAsset(app.build, {
        org_id,
        product_id,
        kind: 'screenshot',
        state,
        state_reason: 'It shows the old toolbar',
        demo_check_result: state === 'missing' ? 'pending' : 'pass',
        name: 'Shortcuts',
      });
      const input = await picture({ product_id, asset_id: held.id, shows_version: 'Pad 2.4' });
      expect(await app.as.member.ok('asset.save', input)).toMatchObject({
        id: held.id,
        name: 'Shortcuts',
        state: 'current',
        state_reason: null,
        shows_version: 'Pad 2.4',
        video_url: null,
        check: { result: 'pending', checked_at: null },
      });
      expect(checksOf(held.id)).toHaveLength(1);
    },
  );

  test('a new picture of a current one sends the drafts that show it back to their checks', async () => {
    const product_id = await product();
    const held = await buildAsset(app.build, {
      org_id,
      product_id,
      kind: 'screenshot',
      demo_check_result: 'pass',
      shows_version: 'Pad 2.3',
    });
    const { version } = await showing(product_id, held.id);
    const saved = await app.as.member.ok('asset.save', await picture({ product_id, asset_id: held.id }));
    expect(saved, 'the version was that of the picture before').toMatchObject({ shows_version: null });
    expect(await app.find('draft_versions', version.id)).toMatchObject({ check_state: 'checking' });
    expect(
      app.fakes.jobs.of('draft.run_checks').some(({ payload }) => payload.draft_version_id === version.id),
    ).toBe(true);
  });

  test('changes what is known without a new picture, and its check stays', async () => {
    const product_id = await product();
    const held = await buildAsset(app.build, { org_id, product_id, demo_check_result: 'pass', place: 3 });
    const input: Save = {
      product_id,
      asset_id: held.id,
      name: 'The README film',
      place: null,
      where_used: [{ kind: 'readme', name: 'README', url: 'https://github.com/codonic/pad' }],
    };
    expect(await app.as.member.ok('asset.save', input)).toMatchObject({
      name: 'The README film',
      place: null,
      check: { result: 'pass' },
      where_used: [{ kind: 'readme', name: 'README', waits: false }],
    });
    expect(checksOf(held.id)).toEqual([]);
    const events = (await app.events()).length;
    await app.as.member.ok('asset.save', input);
    expect((await app.events()).length, 'all of it was so').toBe(events);
    const refused = (more: object) =>
      app.as.member.refused('asset.save', { product_id, asset_id: held.id, ...more });
    expect(await refused({})).toMatchObject({ field: 'content' });
    expect(await refused({ kind: 'icon' })).toMatchObject({ field: 'kind' });
    expect(await refused({ plan_item_id: org_id })).toMatchObject({ reason: 'not_found' });
    expect(await refused({ product_id: await product(), name: 'x' })).toMatchObject({ reason: 'not_found' });
    expect(await app.as.member.refused('asset.save', { product_id, name: 'x' })).toMatchObject({
      field: 'kind',
    });
    expect(await app.as.member.refused('asset.save', { product_id, kind: 'icon' })).toMatchObject({
      field: 'content',
    });
  });

  test('a listing that an experiment holds takes no new asset', async () => {
    const product_id = await product();
    const at = { product_id, store: 'google_play', locale: 'en-US' };
    await buildStoreExperiment(app.build, { org_id, ...at, state: 'running' });
    expect(await app.as.member.refused('asset.save', await picture(at))).toMatchObject({
      reason: 'state',
      next: {
        text: 'It is frozen. An experiment runs on this listing, and nothing on it changes before it ends. It runs until 2027-02-23 at the latest.',
        operation: 'store.experiment_get',
      },
    });
    const every = await picture({ product_id, store: 'google_play' });
    expect(await app.as.member.refused('asset.save', every), 'it stands in every language').toMatchObject({
      next: { operation: 'store.experiment_get' },
    });
    for (const free of [{ ...at, locale: 'de-DE' }, { ...at, store: 'app_store' }, { product_id }]) {
      await app.as.member.ok('asset.save', await picture(free));
    }
    // It cannot be taken away from there either.
    const held = await buildAsset(app.build, { org_id, ...at, kind: 'screenshot' });
    const moved = await picture({ product_id, asset_id: held.id, store: null });
    expect(await app.as.member.refused('asset.save', moved)).toMatchObject({
      next: { operation: 'store.experiment_get' },
    });
  });

  test('is refused for an archived product', async () => {
    const input = await picture({ product_id: await product({ state: 'archived' }) });
    expect(await app.as.member.refused('asset.save', input)).toMatchObject({
      next: { operation: 'product.restore' },
    });
  });
});

describe('asset.capture_plan_get', () => {
  test('gives the scenes in their order, with their sizes, their last run and what was made of them', async () => {
    const product_id = await product();
    const demo = await buildProductSource(app.build, {
      org_id,
      product_id,
      is_demo: true,
      url: 'https://demo.pad.dev',
    });
    const run = await buildRun(app.build, { org_id, product_id, agent_type: 'operator' });
    const sizes = [{ kind: 'screenshot', store: 'app_store', width_px: 2752, height_px: 2064 }];
    const second = await buildCaptureScript(app.build, {
      org_id,
      product_id,
      scene: 2,
      repository_path: 'demo/pair.ts',
      demo_source_id: demo.id,
      steps: json([{ text: 'Pair' }]) as never,
      sizes: json(sizes) as never,
      duration_seconds: 40,
    });
    const first = await buildCaptureScript(app.build, {
      org_id,
      product_id,
      scene: 1,
      name: 'Draw with pressure',
      demo_source_id: demo.id,
      steps: json([{ text: 'One line, thin to thick', still: true }]) as never,
      sizes: json(sizes) as never,
      languages: ['en-US', 'de-DE'],
      duration_seconds: 30,
      last_run_id: run.id,
      last_run_at: app.build.at(-day),
      last_run_error: 'The pen was not found',
      updated_by: people.lin.membershipId,
    });
    for (const store of ['app_store', 'app_store', null]) {
      await buildAsset(app.build, { org_id, product_id, store, capture_script_id: first.id });
    }
    const plan = await app.as.viewer.ok('asset.capture_plan_get', { product_id });
    expect(plan).toMatchObject({
      product_id,
      duration_seconds: 70,
      demo_sources: [{ id: demo.id, name: 'demo.pad.dev' }],
      scenes: [
        {
          id: first.id,
          scene: 1,
          name: 'Draw with pressure',
          steps: [{ text: 'One line, thin to thick', still: true }],
          sizes,
          languages: ['en-US', 'de-DE'],
          demo_source: { id: demo.id, name: 'demo.pad.dev', is_demo: true },
          can_record: true,
          cannot_record: null,
          last_run: {
            run_id: run.id,
            at: app.build.at(-day).toISOString(),
            state: run.state,
            error: 'The pen was not found',
          },
          used_in: [
            { store: 'app_store', kind: 'preview_video', assets: 2 },
            { store: null, kind: 'preview_video', assets: 1 },
          ],
          updated: { by: { id: people.lin.membershipId } },
        },
        {
          id: second.id,
          scene: 2,
          repository_path: 'demo/pair.ts',
          can_record: false,
          cannot_record: expect.stringContaining('demo/pair.ts'),
          last_run: null,
          used_in: [],
        },
      ],
    });
  });

  test('a scene cannot be recorded while its source is not marked, and no scene is no plan yet', async () => {
    const product_id = await product();
    expect(await app.as.viewer.ok('asset.capture_plan_get', { product_id })).toEqual({
      product_id,
      scenes: [],
      duration_seconds: null,
      demo_sources: [],
    });
    const source = await buildProductSource(app.build, { org_id, product_id });
    await buildCaptureScript(app.build, {
      org_id,
      product_id,
      demo_source_id: source.id,
      steps: json([{ text: 'Open it' }]) as never,
      sizes: json([{ kind: 'icon', width_px: 512, height_px: 512 }]) as never,
    });
    expect(await app.as.viewer.ok('asset.capture_plan_get', { product_id })).toMatchObject({
      scenes: [{ demo_source: { is_demo: false }, can_record: false, duration_seconds: null }],
      duration_seconds: null,
      demo_sources: [],
    });
  });
});
