/** Reading numbers: the catalog, one value, many values, and what is behind them. Chapter 15 sections 5 to 11. */
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/metric';
import { z } from 'zod';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { cursorOf, readPlace } from '../../../domain/metrics/cursor.ts';
import {
  checkMetrics,
  daysBefore,
  dimensionKey,
  lineageOf,
  markPlaceSchema,
  marksPage,
  placeOf,
  type Read,
  type Reference,
  readOne,
  readReference,
  readValues,
  showDefinition,
  showMarks,
  subjectsOf,
  windowOf,
} from '../../../domain/metrics/index.ts';
import { findProduct } from '../../../domain/products/find.ts';

interface OneValue {
  readonly lineage?: string | undefined;
  readonly metric?: string | undefined;
  readonly product_id?: string | undefined;
  readonly dimensions?: Readonly<Record<string, string>> | undefined;
  readonly window?: string | undefined;
}

/**
 * The value that is asked for, by its reference or by its parts. An agent of one product has its `product_id`
 * filled in, so a reference may come with the product that it names itself.
 */
async function referenceOf(ctx: ReadContext, input: OneValue): Promise<Reference> {
  const reference = await askedFor(ctx, input);
  const { metric, dimensions, window } = reference;
  const by = Object.entries(dimensions).map(([key, value]) => `${key}=${value}`);
  ctx.show({
    metric,
    window: `${window.from}..${window.to}`,
    ...(by.length === 0 ? {} : { by: by.join(',') }),
  });
  return reference;
}

async function askedFor(ctx: ReadContext, input: OneValue): Promise<Reference> {
  let reference: Reference;
  if (input.lineage === undefined) {
    if (input.metric === undefined) throw refuse.invalid('metric', 'Give a lineage reference or a metric.');
    const { days, read_to } = await windowOf(ctx, input.window);
    reference = {
      metric: input.metric,
      product_id: input.product_id ?? null,
      dimensions: input.dimensions ?? {},
      window: days,
      read_to,
    };
  } else {
    if (input.metric !== undefined || input.dimensions !== undefined || input.window !== undefined) {
      throw refuse.invalid('lineage', 'A lineage reference names the metric, the dimensions and the window.');
    }
    reference = readReference(input.lineage);
    if (input.product_id !== undefined && input.product_id !== reference.product_id) {
      throw refuse.notFound('value');
    }
  }
  await checkMetrics(ctx, [reference.metric]);
  if (reference.product_id === null) {
    ctx.inScope(null);
    if (!reference.metric.startsWith('ops.')) {
      throw refuse.invalid('product_id', 'This number is one of a product. Give its product_id.');
    }
    return reference;
  }
  await findProduct(ctx, reference.product_id);
  return reference;
}

const placeSchema = z.tuple([z.string().nullable(), z.string(), z.string()]);
type ValuePlace = z.infer<typeof placeSchema>;
const placeOfRead = ({ value }: Read): ValuePlace => [
  value.product_id,
  value.metric,
  dimensionKey(value.dimensions),
];
/** The subjects that are read at once, until a page is full. */
const atOnce = 40;

export default mainPart(contracts, {
  'metric.list': {
    async run(ctx, input) {
      const after = readPlace(z.string(), input.cursor);
      if (input.metrics !== undefined) await checkMetrics(ctx, input.metrics);
      const wanted = input.metrics?.map((metric) => (metric.startsWith('outcome.') ? 'outcome.*' : metric));
      const rows = await ctx.trx
        .selectFrom('metric_defs')
        .selectAll()
        .$if(wanted !== undefined, (query) => query.where('key', 'in', wanted ?? []))
        .$if(input.surface !== undefined, (query) => query.where('surface', '=', input.surface ?? ''))
        .execute();
      const sorted = rows.toSorted((a, b) => placeOf(a.key) - placeOf(b.key) || (a.key < b.key ? -1 : 1));
      const start = after === undefined ? 0 : sorted.findIndex(({ key }) => key === after) + 1;
      const shown = sorted.slice(start, start + input.limit);
      const last = shown.at(-1);
      const isMore = start + input.limit < sorted.length;
      return {
        items: shown.map(showDefinition),
        next_cursor: isMore && last !== undefined ? cursorOf(last.key) : null,
      };
    },
  },

  'metric.get': {
    async run(ctx, input) {
      return (await readOne(ctx, await referenceOf(ctx, input))).value;
    },
  },

  'metric.query': {
    async run(ctx, input) {
      const after = readPlace(placeSchema, input.cursor);
      const window = await windowOf(ctx, input.window);
      const productId = input.product_id ?? ctx.productId;
      if (productId !== null) await findProduct(ctx, productId);
      ctx.show({
        window: input.window.replace('_', '..'),
      });
      const all = await subjectsOf(
        ctx,
        { productId, metrics: input.metrics, surface: input.surface },
        window,
      );
      const start =
        after === undefined
          ? 0
          : all.findIndex(({ product_id, metric }) => product_id === after[0] && metric === after[1]);
      const found: Read[] = [];
      if (start >= 0) {
        for (let at = start; at < all.length && found.length <= input.limit; at += atOnce) {
          const reads = await readValues(ctx, {
            window,
            compare: input.compare === 'previous',
            subjects: all.slice(at, at + atOnce),
            by: input.by,
            dimensions: input.dimensions,
            series: input.series,
          });
          found.push(
            ...reads.filter((read) => {
              const [product, metric, dimensions] = placeOfRead(read);
              // The page before ended inside this metric.
              return (
                after === undefined || product !== after[0] || metric !== after[1] || dimensions > after[2]
              );
            }),
          );
        }
      }
      const shown = found.slice(0, input.limit);
      const last = shown.at(-1);
      return {
        items: shown.map(({ value, series }) => ({ ...value, series })),
        next_cursor: found.length > input.limit && last !== undefined ? cursorOf(placeOfRead(last)) : null,
        window: window.days,
        previous_window: input.compare === 'previous' ? daysBefore(window.days) : null,
      };
    },
  },

  'metric.lineage': {
    async run(ctx, input) {
      return lineageOf(ctx, await referenceOf(ctx, input));
    },
  },

  'metric.annotation_list': {
    async run(ctx, input) {
      if (input.from !== undefined && input.to !== undefined && input.from > input.to) {
        throw refuse.invalid('to', 'The period ends before it begins.');
      }
      const after = readPlace(markPlaceSchema, input.cursor);
      if (input.product_id !== undefined) await findProduct(ctx, input.product_id);
      const rows = await marksPage(ctx, { ...input, product_id: input.product_id ?? ctx.productId, after });
      const shown = rows.slice(0, input.limit);
      const last = shown.at(-1);
      return {
        items: await showMarks(ctx, shown),
        next_cursor:
          rows.length > input.limit && last !== undefined ? cursorOf([last.starts_on, last.id]) : null,
      };
    },
  },
});
