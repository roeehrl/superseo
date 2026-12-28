/**
 * The lineage reference: a value in one string, made of its metric, product, dimensions and window. Chapter 15
 * section 6. It reads as an address: `search.clicks?product=<id>&from=2026-12-15&to=2027-01-11&by.country=de`.
 */
import { metricOfKey } from '@superseo/api-contract/manifest/metrics';
import { refuse } from '@superseo/api-contract/ops';
import { type Days, dimensionsSchema, metricNameSchema } from '@superseo/api-contract/ops/main/metric';
import { z } from 'zod';
import { addDays } from '../release/zone.ts';

export interface Reference {
  readonly metric: string;
  /** Null: a value of the whole organization. */
  readonly product_id: string | null;
  readonly dimensions: Readonly<Record<string, string>>;
  readonly window: Days;
  /**
   * The last day of which a reading counted, where that is after the window: stars that were read today, in a
   * window that ended yesterday. Without it the same reference would be another number tomorrow.
   */
  readonly read_to?: string | undefined;
}

const partsSchema = z.object({
  metric: metricNameSchema,
  product_id: z.uuid().nullable(),
  dimensions: dimensionsSchema,
  window: z.strictObject({ from: z.iso.date(), to: z.iso.date() }),
  read_to: z.iso.date().optional(),
});
const dimension = 'by.';

export function writeReference({ metric, product_id, dimensions, window, read_to }: Reference): string {
  const params = new URLSearchParams();
  if (product_id !== null) params.set('product', product_id);
  params.set('from', window.from);
  params.set('to', window.to);
  if (read_to !== undefined && read_to !== window.to) params.set('read_to', read_to);
  for (const key of Object.keys(dimensions).sort()) params.set(dimension + key, dimensions[key] ?? '');
  return `${metric}?${params}`;
}

/** Null when it is no reference that `writeReference` made. */
export function parseReference(text: string): Reference | null {
  const at = text.indexOf('?');
  if (at < 0) return null;
  const params = new URLSearchParams(text.slice(at + 1));
  const parsed = partsSchema.safeParse({
    metric: text.slice(0, at),
    product_id: params.get('product'),
    dimensions: Object.fromEntries(
      [...params]
        .filter(([key]) => key.startsWith(dimension))
        .map(([key, value]) => [key.slice(dimension.length), value]),
    ),
    window: { from: params.get('from'), to: params.get('to') },
    read_to: params.get('read_to') ?? undefined,
  });
  if (!parsed.success || parsed.data.window.from > parsed.data.window.to) return null;
  // A reading counts for a window that ended the day before it, and never for an older one.
  const { read_to, window } = parsed.data;
  if (read_to !== undefined && read_to !== addDays(window.to, 1)) return null;
  return metricOfKey(parsed.data.metric) === undefined ? null : parsed.data;
}

export function readReference(text: string, field = 'lineage'): Reference {
  const reference = parseReference(text);
  if (reference === null) {
    throw refuse.invalid(field, 'Give the lineage reference of a value, as metric.query answers it.');
  }
  return reference;
}
