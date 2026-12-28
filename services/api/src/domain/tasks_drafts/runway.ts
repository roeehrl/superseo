/** "Runs alone until", as the job `runway.compute` last wrote it. Chapter 28 section 6, chapter 21 section 28. */
import { type InputOf, refuse, type Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/queue';
import type { firstStopSchema, runwayStreamSchema } from '@superseo/api-contract/ops/main/queue';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { readRunway, type StoredFirstStop, type StoredStream } from '../runway/index.ts';

type ShownStop = Wire<z.output<typeof firstStopSchema>>;
type ShownStream = Wire<z.output<typeof runwayStreamSchema>>;
type Get = (typeof contracts)['operations']['queue.runway_get'];

const showStop = (stop: StoredFirstStop | null): ShownStop | null =>
  stop === null
    ? null
    : {
        product_id: stop.product_id,
        stream: stop.stream,
        name: stop.name,
        why: stop.why as ShownStop['why'],
        at: stop.at,
        move: { words: stop.move, operation: stop.operation, record: stop.record },
      };

/** Since when a stream is low is what the job keeps for its next run, and stands in no answer. */
const showStream = ({ low_since: _, ...stream }: StoredStream): ShownStream => stream as ShownStream;

export async function getRunway(ctx: ReadContext, input: InputOf<Get>) {
  const product_id = input.product_id ?? ctx.productId ?? undefined;
  const { products, first_stop, ...dates } = await readRunway(ctx.trx, ctx.orgId, { product_id });
  if (product_id !== undefined && products.length === 0) throw refuse.notFound('product');
  // What stops first may be of another product, and an agent of one product sees none of it.
  const isAnothers = ctx.productId !== null && first_stop?.product_id !== ctx.productId;
  return {
    ...dates,
    first_stop: isAnothers ? null : showStop(first_stop),
    products: products.map((product) => ({
      ...product,
      first_stop: showStop(product.first_stop),
      streams: product.streams.map(showStream),
    })),
  };
}
