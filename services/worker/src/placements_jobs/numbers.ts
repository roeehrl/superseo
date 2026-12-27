/** What the place counts under a placement: points, likes and comments. Chapter 15 section 7.6. */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { type Point, writePoints } from '../collecting/index.ts';
import type { Numbers } from './networks.ts';

export const reactionsOf = (placement: string, numbers: Numbers): Omit<Point, 'day'>[] =>
  Object.entries(numbers).map(([kind, value]) => ({
    metric: 'placement.reactions',
    value,
    dimensions: { placement, kind },
  }));

/** They are as read, so the day is that of the reading. */
export async function writeNumbers(
  call: PortCall<Trx>,
  { product_id }: { readonly product_id: string | null },
  points: readonly Omit<Point, 'day'>[],
): Promise<void> {
  if (points.length === 0) return;
  const day = call.clock.now().toISOString().slice(0, 10);
  // The metric has this collector in the manifest, whichever job reads it.
  const from = { product_id, kind: 'placement.check_live', time_zone: 'UTC' } as const;
  await writePoints(
    call,
    from,
    points.map((point) => ({ ...point, day })),
  );
}
