/** Helpers for NumberLineage. */
import type { DataOf, ParamsOf } from '@superseo/screens/define';

export type LineageData = DataOf<'main', 'metric.lineage'>;
export type LineageWindow = ParamsOf<'NumberLineage'>['window'];

export const askedWindow = (window: LineageWindow): string => window.replace('..', '_');

export const byChoices = [
  { value: '', labelKey: 'numberLineage.parts.by_none' },
  { value: 'store', labelKey: 'numberLineage.parts.by_store' },
  { value: 'country', labelKey: 'numberLineage.parts.by_country' },
  { value: 'device', labelKey: 'numberLineage.parts.by_device' },
  { value: 'source', labelKey: 'numberLineage.parts.by_source' },
  { value: 'engine', labelKey: 'numberLineage.parts.by_engine' },
] as const;

export const runStateKeys = {
  queued: 'numberLineage.runs.state.queued',
  running: 'numberLineage.runs.state.running',
  ok: 'numberLineage.runs.state.ok',
  failed: 'numberLineage.runs.state.failed',
} as const;
