import { assetSchema, capturePlanSchema, captureSceneSchema } from '@superseo/api-contract/ops/main/asset';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { storeExperimentSchema } from '@superseo/api-contract/ops/main/store';
import {
  type Answers,
  away,
  broken,
  fixedId,
  needsConfirm,
  ok,
  refused,
  stuck,
} from '@superseo/screens/testing';
import { cleanup, screen as page } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { record, sample } from '../../daily/ApprovalDetail/sample.ts';
import { conformsToList, renderScreen } from '../../testing.generated.ts';

const padId = fixedId('product', 'pad');
const assetId = fixedId('asset', 'pressure');
const fileId = fixedId('file', 'pressure');
const sceneId = fixedId('capture_script', 'scene1');
const demoId = fixedId('product_source', 'demo');

const padRow = record(productRowSchema, {
  id: padId,
  key: 'pad',
  name: 'Pad',
  type: 'store_app',
  state: 'planned',
  paused: false,
  created_at: '2026-10-05T09:00:00.000Z',
});

const assetRow = record(assetSchema, {
  id: assetId,
  product_id: padId,
  kind: 'screenshot',
  name: 'Draw with pressure',
  store: 'app_store',
  store_size: 'iPad 13-inch',
  locale: 'en-US',
  width_px: 2752,
  height_px: 2064,
  state: 'current',
  shows_version: '2.4',
  file: {
    id: fileId,
    name: 'pressure.png',
    content_type: 'image/png',
    size_bytes: 12000,
    state: 'ready',
  },
  check: {
    result: 'pass',
    checked_at: '2027-01-11T09:00:00.000Z',
    reasons: [],
    seen: null,
  },
  can_be_used: true,
  where_used: [
    {
      kind: 'listing',
      name: 'App Store product page',
      url: null,
      record_id: null,
      waits: false,
    },
  ],
});

const failedAsset = record(assetSchema, {
  id: fixedId('asset', 'failed'),
  product_id: padId,
  kind: 'screenshot',
  name: 'Outdated toolbar',
  store: 'google_play',
  state: 'needs_update',
  state_reason: 'Shows old toolbar from 2.3',
  check: {
    result: 'fail',
    checked_at: '2027-01-11T09:00:00.000Z',
    reasons: ['Contains real email address'],
    seen: null,
  },
  can_be_used: false,
  where_used: [],
});

const sceneRow = record(captureSceneSchema, {
  id: sceneId,
  scene: 1,
  name: 'Draw with pressure',
  steps: [{ text: 'Load demo drawing' }],
  duration_seconds: 34,
  demo_source: { id: demoId, name: 'Demo workspace', is_demo: true },
  can_record: true,
  cannot_record: null,
  last_run: null,
  used_in: [],
});

const capturePlan = record(capturePlanSchema, {
  product_id: padId,
  scenes: [sceneRow],
  duration_seconds: 34,
  demo_sources: [{ id: demoId, name: 'Demo workspace' }],
});

const answers: Answers<'main'> = {
  'product.list': ok(sample('product.list', { items: [padRow], next_cursor: null })),
  'asset.list': ok(
    sample('asset.list', {
      items: [assetRow, failedAsset],
      counts: { current: 1, needs_update: 1, missing: 0 },
      next_cursor: null,
    }),
  ),
  'asset.get': ok(assetRow),
  'asset.save': ok(assetRow),
  'asset.remove': needsConfirm('Remove asset "Draw with pressure".'),
  'asset.capture_plan_get': ok(capturePlan),
  'asset.capture_plan_save': ok(capturePlan),
  'asset.capture_start': ok(
    sample('asset.capture_start', {
      capture_script_id: sceneId,
      run_id: fixedId('run', 'cap1'),
      session_id: fixedId('browser_session', 'cap1'),
      task_id: fixedId('task', 'cap1'),
    }),
  ),
  'store.experiment_list': ok(
    sample('store.experiment_list', {
      items: [
        record(storeExperimentSchema, {
          id: fixedId('store_experiment', 'a'),
          product_id: padId,
          store: 'google_play',
          element: 'screenshots',
          state: 'running',
          read_after: '2027-01-15',
        }),
      ],
      next_cursor: null,
    }),
  ),
  'plan.get': ok(
    sample('plan.get', {
      product_id: padId,
      items: [],
      counts: {
        by_state: {
          proposed: 0,
          accepted: 0,
          running: 0,
          done: 0,
          disputed: 0,
          withdrawn: 0,
        },
        by_surface: [],
      },
    }),
  ),
  'file.get': ok(
    sample('file.get', {
      file_id: fileId,
      name: 'pressure.png',
      content_type: 'image/png',
      link: 'https://files.example.test/pressure.png',
    }),
  ),
  'file.upload_start': ok(
    sample('file.upload_start', {
      file_id: fixedId('file', 'up1'),
      upload_url: 'https://upload.example.test/up1',
      upload_headers: { 'content-type': 'image/png' },
      max_bytes: 5_000_000,
    }),
  ),
};

describe('ProductAssets', () => {
  conformsToList('ProductAssets', {
    answers,
    params: { product: 'pad' },
  });

  it('renders sets, frozen experiment banner, demo check fail warning, and capture plan', async () => {
    await renderScreen('ProductAssets', { answers, params: { product: 'pad' } });
    expect(page.getByRole('heading', { level: 1 }).textContent).toMatch(
      /1 current, 1 need an update, 0 missing/i,
    );
    expect(page.getByTestId(`asset-${assetId}`)).toBeTruthy();
    expect(page.getByTestId('set-app_store')).toBeTruthy();
    expect(page.getByTestId('scene-1')).toBeTruthy();
    expect(page.getByTestId('frozen-google_play')).toBeTruthy();
    expect(page.getAllByText(/Cannot be used by a draft/i).length).toBeGreaterThan(0);
  });

  it('handles loading, empty, filtered-empty, refused, broken, offline, and DANGER asset.remove confirm-before-send', async () => {
    await renderScreen('ProductAssets', {
      answers: { ...answers, 'asset.list': stuck },
      params: { product: 'pad' },
    });
    expect(page.getByRole('heading', { level: 1 }).textContent).toMatch(/Assets for Pad/i);
    expect(page.getByTestId('kpi-current').textContent).not.toMatch(/\b0\b/);
    cleanup();

    // Truly empty (no filter) vs filtered empty
    await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'asset.list': ok(
          sample('asset.list', {
            items: [],
            counts: { current: 0, needs_update: 0, missing: 0 },
            next_cursor: null,
          }),
        ),
      },
      params: { product: 'pad' },
    });
    expect(page.getAllByText(/No assets for this product yet/i).length).toBeGreaterThan(0);
    cleanup();

    await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'asset.list': ok(
          sample('asset.list', {
            items: [],
            counts: { current: 1, needs_update: 0, missing: 0 },
            next_cursor: null,
          }),
        ),
      },
      params: { product: 'pad', state: 'missing' },
    });
    expect(page.getByText(/No assets in this filter/i)).toBeTruthy();
    cleanup();

    // Refused read must NOT show fabricated 0 KPIs or "No assets for Pad yet."
    await renderScreen('ProductAssets', {
      answers: { ...answers, 'asset.list': refused('not_found', 'Product not found') },
      params: { product: 'pad' },
    });
    expect(page.getByText(/Product not found/i)).toBeTruthy();
    expect(page.getByRole('heading', { level: 1 }).textContent).not.toMatch(/No assets for Pad yet/i);
    expect(page.getByTestId('kpi-current').textContent).toMatch(/–/);
    expect(page.getByTestId('kpi-needs-update').textContent).toMatch(/–/);
    expect(page.getByTestId('kpi-missing').textContent).toMatch(/–/);
    cleanup();

    // Broken read must also NOT show fabricated 0 KPIs
    await renderScreen('ProductAssets', {
      answers: { ...answers, 'asset.list': broken },
      params: { product: 'pad' },
    });
    expect(page.getByRole('button', { name: /retry/i })).toBeTruthy();
    expect(page.getByTestId('kpi-current').textContent).toMatch(/–/);
    cleanup();

    // part & away states
    await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'asset.list': ok(
          sample('asset.list', {
            items: [assetRow],
            counts: { current: 1, needs_update: 0, missing: 0 },
            next_cursor: null,
          }),
          { part: { n: 1, of: 5, narrow: 'Filter by state.' } },
        ),
      },
      params: { product: 'pad' },
    });
    expect(page.getByTestId('part')).toBeTruthy();
    cleanup();

    await renderScreen('ProductAssets', {
      answers: { ...answers, 'asset.list': away },
      params: { product: 'pad' },
    });
    expect(page.getByRole('button', { name: /retry/i })).toBeTruthy();
    cleanup();

    // NeedsWorkCard waits for useEveryPage when page 1 has next_cursor
    await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'asset.list': (input) =>
          input.cursor === undefined
            ? ok(
                sample('asset.list', {
                  items: [assetRow],
                  counts: { current: 1, needs_update: 1, missing: 0 },
                  next_cursor: 'page2',
                }),
              )
            : stuck,
      },
      params: { product: 'pad' },
    });
    expect(page.getByTestId('needs-work').textContent).toMatch(/Counting asset uses/i);
    cleanup();

    // Offline disables upload & edit actions
    const off = await renderScreen('ProductAssets', {
      answers,
      params: { product: 'pad' },
    });
    const userOff = userEvent.setup();
    off.platform.setOnline(false);
    await userOff.click(page.getByTestId(`open-asset-${assetId}`));
    expect(
      page.getByTestId('asset-remove').hasAttribute('disabled') ||
        page.getByTestId('asset-remove').getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    cleanup();

    // Full DANGER flow: confirm-yes executes with confirm: true and same idempotency_key
    const user = userEvent.setup();
    const drawn = await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'asset.remove': [
          needsConfirm('Remove asset "Draw with pressure".'),
          ok(sample('asset.remove', { asset_id: assetId, asset: null, file_deleted: false })),
        ],
      },
      params: { product: 'pad' },
    });
    await user.click(page.getByTestId(`open-asset-${assetId}`));
    await user.click(page.getByTestId('asset-remove'));
    const removeCall1 = drawn.api.callsOf('asset.remove')[0];
    expect(removeCall1?.confirm).not.toBe(true);
    expect(removeCall1?.input).toEqual({ asset_id: assetId });
    expect(page.getByTestId('confirm')).toBeTruthy();

    await user.click(page.getByTestId('confirm-yes'));
    await vi.waitFor(() => {
      expect(drawn.api.callsOf('asset.remove').length).toBe(2);
    });
    const removeCall2 = drawn.api.callsOf('asset.remove')[1];
    expect(removeCall2?.confirm).toBe(true);
    expect(removeCall2?.key).toBe(removeCall1?.key);
  });

  it('shows post-confirm refusal for asset.remove', async () => {
    const user = userEvent.setup();
    await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'asset.remove': [
          needsConfirm('Remove asset "Draw with pressure".'),
          refused('state', 'A waiting draft uses this asset.'),
        ],
      },
      params: { product: 'pad' },
    });
    await user.click(page.getByTestId(`open-asset-${assetId}`));
    await user.click(page.getByTestId('asset-remove'));
    await user.click(page.getByTestId('confirm-yes'));
    await vi.waitFor(() => {
      expect(page.getByText(/A waiting draft uses this asset/i)).toBeTruthy();
    });
  });

  it('uploads asset with file_id, shows_demo_data_only, locale, and ai_made_or_edited', async () => {
    const sendSpy = vi.fn(async () => {});
    const user = userEvent.setup();
    const drawn = await renderScreen('ProductAssets', {
      answers,
      params: { product: 'pad' },
    });
    drawn.platform.files.pick = async () => ({
      name: 'hero.png',
      contentType: 'image/png',
      size: 4096,
      send: sendSpy,
    });

    await user.click(page.getByTestId('open-upload'));
    await user.click(page.getByTestId('upload-pick'));
    await user.type(page.getByTestId('upload-locale'), 'en-US');
    await user.click(page.getByTestId('upload-ai-made'));
    await user.click(page.getByTestId('upload-demo-confirm'));
    await user.click(page.getByTestId('upload-submit'));

    await vi.waitFor(() => {
      expect(sendSpy).toHaveBeenCalledWith('https://upload.example.test/up1', {
        'content-type': 'image/png',
      });
      expect(drawn.api.callsOf('asset.save').length).toBe(1);
    });
    expect(drawn.api.callsOf('asset.save')[0]?.input).toMatchObject({
      product_id: padId,
      name: 'hero.png',
      locale: 'en-US',
      content: {
        file_id: fixedId('file', 'up1'),
        made_how: 'uploaded',
        shows_demo_data_only: true,
        ai_made_or_edited: true,
      },
    });
  });

  it('retries file.upload_start with file_id when upload_url is omitted, and fails if omitted twice', async () => {
    const sendSpy = vi.fn(async () => {});
    const user = userEvent.setup();
    const upFileId = fixedId('file', 'replay');
    const drawn = await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'file.upload_start': [
          ok(
            sample('file.upload_start', {
              file_id: upFileId,
              upload_url: undefined,
              upload_headers: {},
              max_bytes: 5_000_000,
            }),
          ),
          ok(
            sample('file.upload_start', {
              file_id: upFileId,
              upload_url: 'https://upload.example.test/replay',
              upload_headers: {},
              max_bytes: 5_000_000,
            }),
          ),
        ],
      },
      params: { product: 'pad' },
    });
    drawn.platform.files.pick = async () => ({
      name: 'retry.png',
      contentType: 'image/png',
      size: 2048,
      send: sendSpy,
    });

    await user.click(page.getByTestId('open-upload'));
    await user.click(page.getByTestId('upload-pick'));
    await user.click(page.getByTestId('upload-demo-confirm'));
    await user.click(page.getByTestId('upload-submit'));

    await vi.waitFor(() => {
      expect(drawn.api.callsOf('file.upload_start').length).toBe(2);
      expect(sendSpy).toHaveBeenCalledWith('https://upload.example.test/replay', {});
      expect(drawn.api.callsOf('asset.save').length).toBe(1);
    });
    expect(drawn.api.callsOf('file.upload_start')[1]?.input).toMatchObject({ file_id: upFileId });
    cleanup();

    // Second empty upload_url fails with upload-error
    const drawn2 = await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'file.upload_start': ok(
          sample('file.upload_start', {
            file_id: upFileId,
            upload_url: undefined,
            upload_headers: {},
            max_bytes: 5_000_000,
          }),
        ),
      },
      params: { product: 'pad' },
    });
    drawn2.platform.files.pick = async () => ({
      name: 'retry2.png',
      contentType: 'image/png',
      size: 2048,
      send: vi.fn(async () => {}),
    });
    await user.click(page.getByTestId('open-upload'));
    await user.click(page.getByTestId('upload-pick'));
    await user.click(page.getByTestId('upload-demo-confirm'));
    await user.click(page.getByTestId('upload-submit'));
    await vi.waitFor(() => {
      expect(page.getByTestId('upload-error')).toBeTruthy();
    });
    cleanup();

    // file.upload_start refusal renders ActAnswer
    const drawn3 = await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'file.upload_start': refused('invalid', 'Unsupported file type'),
      },
      params: { product: 'pad' },
    });
    drawn3.platform.files.pick = async () => ({
      name: 'bad.exe',
      contentType: 'application/octet-stream',
      size: 100,
      send: vi.fn(async () => {}),
    });
    await user.click(page.getByTestId('open-upload'));
    await user.click(page.getByTestId('upload-pick'));
    await user.click(page.getByTestId('upload-demo-confirm'));
    await user.click(page.getByTestId('upload-submit'));
    await vi.waitFor(() => {
      expect(page.getByText(/Unsupported file type/i)).toBeTruthy();
    });
  });

  it('starts capture, links watch-recording to BrowserSession, and preserves sizes/languages/repository_path in EditScriptModal', async () => {
    const richScene = record(captureSceneSchema, {
      id: sceneId,
      scene: 1,
      name: 'Draw with pressure',
      steps: [{ text: 'Load demo drawing' }],
      sizes: [
        {
          kind: 'screenshot',
          store: 'app_store',
          store_size: 'iPad 13-inch',
          width_px: 2752,
          height_px: 2064,
        },
      ],
      languages: ['en-US', 'de-DE'],
      duration_seconds: 34,
      repository_path: 'tests/scene_1.kt',
      demo_source: { id: demoId, name: 'Demo workspace', is_demo: true },
      can_record: true,
      cannot_record: null,
      last_run: null,
      used_in: [],
    });
    const richPlan = record(capturePlanSchema, {
      product_id: padId,
      scenes: [richScene],
      duration_seconds: 34,
      demo_sources: [{ id: demoId, name: 'Demo workspace' }],
    });

    const user = userEvent.setup();
    const drawn = await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'asset.capture_plan_get': ok(richPlan),
      },
      params: { product: 'pad' },
    });

    await user.click(page.getByTestId('record-scene-1'));
    expect(drawn.api.callsOf('asset.capture_start')[0]?.input).toEqual({
      capture_script_id: sceneId,
    });
    await vi.waitFor(() => {
      const watchLink = page.getByTestId('watch-recording');
      expect(watchLink.getAttribute('href')).toContain(`/sessions/${fixedId('browser_session', 'cap1')}`);
    });

    await user.click(page.getByTestId('open-edit-script'));
    await user.type(page.getByTestId('script-name-1'), ' updated');
    await user.click(page.getByTestId('edit-script-save'));
    expect(drawn.api.callsOf('asset.capture_plan_save')[0]?.input).toMatchObject({
      product_id: padId,
      scenes: [
        {
          id: sceneId,
          name: 'Draw with pressure updated',
          sizes: [
            {
              kind: 'screenshot',
              store: 'app_store',
              store_size: 'iPad 13-inch',
              width_px: 2752,
              height_px: 2064,
            },
          ],
          languages: ['en-US', 'de-DE'],
          repository_path: 'tests/scene_1.kt',
        },
      ],
    });

    const before = drawn.api.callsOf('asset.list').length;
    await drawn.event('run.done');
    await vi.waitFor(() => {
      expect(drawn.api.callsOf('asset.list').length).toBeGreaterThan(before);
    });
  });

  it('shows EditScriptModal validation errors for invalid duration and ChangedNote on concurrent edit', async () => {
    const updatedPlan = record(capturePlanSchema, {
      product_id: padId,
      scenes: [
        record(captureSceneSchema, {
          ...sceneRow,
          name: 'Changed on server',
        }),
      ],
      duration_seconds: 34,
      demo_sources: [{ id: demoId, name: 'Demo workspace' }],
    });
    const user = userEvent.setup();
    const drawn = await renderScreen('ProductAssets', {
      answers: {
        ...answers,
        'asset.capture_plan_get': [ok(capturePlan), ok(updatedPlan)],
      },
      params: { product: 'pad' },
    });

    await user.click(page.getByTestId('open-edit-script'));
    await user.clear(page.getByTestId('script-duration-1'));
    await user.type(page.getByTestId('script-duration-1'), 'abc');
    expect(page.getByText(/Enter a whole number of seconds/i)).toBeTruthy();

    await drawn.event('run.done');
    await vi.waitFor(() => {
      expect(page.getByTestId('changed-while-editing')).toBeTruthy();
    });
  });
});
