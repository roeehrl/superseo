/** Helpers and word key maps for ProductAssets. */
import type { DataOf } from '@superseo/screens/define';

export type Asset = DataOf<'main', 'asset.list'>['items'][number];
export type CapturePlan = DataOf<'main', 'asset.capture_plan_get'>;
export type StoreExperiment = DataOf<'main', 'store.experiment_list'>['items'][number];

export const assetStateKeys = {
  current: 'productAssets.state.current',
  needs_update: 'productAssets.state.needs_update',
  missing: 'productAssets.state.missing',
} as const;

export const assetStateChip = {
  current: 'fair',
  needs_update: 'watch',
  missing: 'foul',
} as const;

export const checkLabelKeys = {
  pending: 'productAssets.check.pending',
  pass: 'productAssets.check.pass',
  warn: 'productAssets.check.warn',
  fail: 'productAssets.check.fail',
  not_run: 'productAssets.check.not_run',
  stale: 'productAssets.check.stale',
} as const;

export const checkChip = {
  pending: 'plain',
  pass: 'fair',
  warn: 'watch',
  fail: 'foul',
  not_run: 'watch',
  stale: 'watch',
} as const;

export const assetKindKeys = {
  screenshot: 'productAssets.kind.screenshot',
  preview_video: 'productAssets.kind.preview_video',
  icon: 'productAssets.kind.icon',
  feature_graphic: 'productAssets.kind.feature_graphic',
  promo_tile: 'productAssets.kind.promo_tile',
  social_preview: 'productAssets.kind.social_preview',
  press_kit: 'productAssets.kind.press_kit',
  demo_recording: 'productAssets.kind.demo_recording',
} as const;

export const runStateKeys = {
  queued: 'productAssets.capture.run_state.queued',
  running: 'productAssets.capture.run_state.running',
  waiting: 'productAssets.capture.run_state.waiting',
  done: 'productAssets.capture.run_state.done',
  failed: 'productAssets.capture.run_state.failed',
  stopped: 'productAssets.capture.run_state.stopped',
  stopped_budget: 'productAssets.capture.run_state.stopped_budget',
} as const;

export function storeGroupLabel(
  store: string | null,
  t: (
    key:
      | 'productAssets.group.app_store'
      | 'productAssets.group.google_play'
      | 'productAssets.group.chrome_web_store'
      | 'productAssets.group.none',
  ) => string,
): string {
  if (store === 'app_store') return t('productAssets.group.app_store');
  if (store === 'google_play') return t('productAssets.group.google_play');
  if (store === 'chrome_web_store') return t('productAssets.group.chrome_web_store');
  return t('productAssets.group.none');
}
