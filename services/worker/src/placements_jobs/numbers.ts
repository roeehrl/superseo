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
  source: {
    readonly product_id: string | null;
    readonly kind: 'collect.post_numbers' | 'placement.check_live';
    readonly provider: string;
  },
  points: readonly Omit<Point, 'day'>[],
): Promise<void> {
  if (points.length === 0) return;
  const day = call.clock.now().toISOString().slice(0, 10);
  const from = {
    product_id: source.product_id,
    kind: source.kind,
    provider: source.provider,
    time_zone: 'UTC',
  };
  await writePoints(
    call,
    from,
    points.map((point) => ({ ...point, day })),
  );
}
