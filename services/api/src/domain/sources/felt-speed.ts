/** Speed as visitors felt it, beside the audit of a site. Chapter 09 section 5.1, chapter 18a section 10.1. */
import type { OutputOf } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/source';
import type { ReadContext } from '../../context.ts';
import { readValues } from '../metrics/values.ts';
import { windowOf } from '../metrics/window.ts';

type Shown = OutputOf<(typeof contracts)['operations']['source.audit_get']>['speed'][number];

/** The names that `collect.crux` stores them under, and up to where each is good. */
const measures = [
  { key: 'lcp', measure: 'largest_paint', good_up_to: 2_500 },
  { key: 'inp', measure: 'interaction', good_up_to: 200 },
  { key: 'cls', measure: 'layout_shift', good_up_to: 0.1 },
] as const;
const devices = ['phone', 'desktop'] as const;

export async function feltSpeed(ctx: ReadContext, productId: string): Promise<Shown[]> {
  const window = await windowOf(ctx, '28d');
  const speed: Shown[] = [];
  for (const device of devices) {
    for (const { key, measure, good_up_to } of measures) {
      const reads = await readValues(ctx, {
        window,
        compare: false,
        subjects: [{ metric: 'site.speed_field', product_id: productId }],
        by: 'site',
        dimensions: { device, measure: key },
      });
      for (const { value: read } of reads) {
        const { site } = read.dimensions;
        if (site === undefined) continue;
        const { value, source, last_day, lineage } = read;
        const is_good = value === null ? null : value <= good_up_to;
        speed.push({ site, device, measure, value, good_up_to, is_good, source, last_day, lineage });
      }
    }
  }
  return speed;
}
