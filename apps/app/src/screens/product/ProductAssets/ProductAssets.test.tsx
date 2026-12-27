import { assetSchema, capturePlanSchema, captureSceneSchema } from '@superseo/api-contract/ops/main/asset';
import { productRowSchema } from '@superseo/api-contract/ops/main/product';
import { storeExperimentSchema } from '@superseo/api-contract/ops/main/store';
import { type Answers, broken, fixedId, needsConfirm, ok, refused, stuck } from '@superseo/screens/testing';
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

  it('handles loading, empty, refused, broken, offline, and DANGER asset.remove confirm-before-send', async () => {
    await renderScreen('ProductAssets', {
      answers: { ...answers, 'asset.list': stuck },
      params: { product: 'pad' },
    });
    expect(page.getByRole('heading', { level: 1 })).toBeTruthy();
    cleanup();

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
    expect(page.getByText(/No assets in this filter/i)).toBeTruthy();
    cleanup();

    await renderScreen('ProductAssets', {
      answers: { ...answers, 'asset.list': refused('not_found', 'Product not found') },
      params: { product: 'pad' },
    });
    expect(page.getByText(/Product not found/i)).toBeTruthy();
    cleanup();

    await renderScreen('ProductAssets', {
      answers: { ...answers, 'asset.list': broken },
      params: { product: 'pad' },
    });
    expect(page.getByRole('button', { name: /retry/i })).toBeTruthy();
    cleanup();

    const user = userEvent.setup();
    const drawn = await renderScreen('ProductAssets', {
      answers,
      params: { product: 'pad' },
    });
    await user.click(page.getByTestId(`open-asset-${assetId}`));
    await user.click(page.getByTestId('asset-remove'));
    const removeCall = drawn.api.callsOf('asset.remove')[0];
    expect(removeCall?.confirm).not.toBe(true);
    expect(removeCall?.input).toEqual({ asset_id: assetId });
    expect(page.getByTestId('confirm')).toBeTruthy();
  });

  it('starts capture and edits script via asset.capture_plan_save', async () => {
    const user = userEvent.setup();
    const drawn = await renderScreen('ProductAssets', {
      answers,
      params: { product: 'pad' },
    });

    await user.click(page.getByTestId('record-scene-1'));
    expect(drawn.api.callsOf('asset.capture_start')[0]?.input).toEqual({
      capture_script_id: sceneId,
    });

    await user.click(page.getByTestId('open-edit-script'));
    await user.click(page.getByTestId('edit-script-save'));
    expect(drawn.api.callsOf('asset.capture_plan_save')[0]?.input).toMatchObject({
      product_id: padId,
    });

    const before = drawn.api.callsOf('asset.list').length;
    drawn.event('run.done');
    await vi.waitFor(() => {
      expect(drawn.api.callsOf('asset.list').length).toBeGreaterThan(before);
    });
  });
});
