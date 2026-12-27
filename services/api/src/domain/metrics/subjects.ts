/** Which metrics of which products a question is about, in the order of the screens: product, then catalog. */
import { metrics as catalog, metricOfKey } from '@superseo/api-contract/manifest/metrics';
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { answerRows, isOfAnswers } from './answers.ts';
import { definitionKey, definitionsOf, sourcesOf } from './catalog.ts';
import { componentsOf } from './figures.ts';
import { isOfOrganization, recordRows } from './records.ts';
import { type Subject, subjectKey } from './rows.ts';
import { daysBefore, timeZoneOf, type Window } from './window.ts';
import { sourcesOfProducts } from './world.ts';

const places = new Map<string, number>(catalog.map(({ key }, at) => [key, at]));
/** The place of a metric in the catalog of chapter 15 section 7. */
export const placeOf = (metric: string): number => places.get(definitionKey(metric)) ?? catalog.length;

const byPlace = (a: string, b: string): number => placeOf(a) - placeOf(b) || (a < b ? -1 : 1);

/** Refuses a key that the catalog does not have. */
export async function checkMetrics(ctx: ReadContext, metrics: readonly string[]): Promise<void> {
  const known = await definitionsOf(ctx.trx, metrics);
  const unknown = metrics.find((metric) => !known.has(definitionKey(metric)));
  if (unknown !== undefined || metrics.some((metric) => metricOfKey(metric) === undefined)) {
    throw refuse.invalid('metrics', `${unknown ?? 'One of them'} is no metric. metric.list has them all.`);
  }
}

interface Asked {
  readonly productId: string | null;
  readonly metrics?: readonly string[] | undefined;
  readonly surface?: string | undefined;
}

/** What there is of the metrics that nobody named: rows in the window or the one before, or a source. */
async function present(
  ctx: ReadContext,
  products: readonly string[],
  keys: readonly string[],
  window: Window,
) {
  const days = { from: daysBefore(window.days).from, to: window.read_to };
  const { rows } = await sql<Subject>`
    select distinct metric_key as metric, product_id from metric_snapshots
    where org_id = ${ctx.orgId} and day between ${days.from}::date and ${days.to}::date`.execute(ctx.trx);
  const timeZone = await timeZoneOf(ctx);
  const records = await recordRows(
    ctx.trx,
    { orgId: ctx.orgId, now: ctx.now, today: window.today, timeZone, days },
    keys,
  );
  const found = new Map<string, Subject>();
  for (const { metric, product_id } of [...rows, ...records]) {
    found.set(subjectKey({ metric, product_id }), { metric, product_id });
    // The number of the organization is that of all its products together.
    if (isOfOrganization(metric) && metric !== 'ops.runway_days') {
      found.set(subjectKey({ metric, product_id: null }), { metric, product_id: null });
    }
  }
  const sources = await sourcesOfProducts(ctx, products);
  const answers = await answerRows(ctx.trx, { orgId: ctx.orgId, timeZone, days, productIds: products });
  const answered = new Set(answers.map(({ product_id }) => product_id));
  return {
    outcomes: [...found.values()].filter(({ metric }) => metric.startsWith('outcome.')),
    has: ({ metric, product_id }: Subject): boolean =>
      isOfAnswers(metric)
        ? product_id !== null && answered.has(product_id)
        : componentsOf(metric).some(
            (one) =>
              found.has(subjectKey({ metric: one, product_id })) ||
              sources.some((row) => row.product_id === product_id && sourcesOf(one).includes(row.source)),
          ),
  };
}

/**
 * The subjects of a question. A metric that is named is always among them, for each product. Of the others only
 * those that have something to show, or a source that would bring it.
 */
export async function subjectsOf(ctx: ReadContext, asked: Asked, window: Window): Promise<Subject[]> {
  const products = await ctx.trx
    .selectFrom('products')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .$if(asked.productId !== null, (query) => query.where('id', '=', asked.productId ?? ''))
    .$if(asked.productId === null, (query) => query.where('state', '<>', 'archived'))
    .orderBy('name')
    .orderBy('id')
    .execute();
  if (asked.productId !== null && products.length === 0) throw refuse.notFound('product');
  if (asked.metrics !== undefined) await checkMetrics(ctx, asked.metrics);
  const defined = await ctx.trx
    .selectFrom('metric_defs')
    .select(['key', 'surface'])
    .$if(asked.surface !== undefined, (query) => query.where('surface', '=', asked.surface ?? ''))
    .execute();
  const known = new Set(defined.map(({ key }) => key));
  const keys = [
    ...new Set((asked.metrics ?? [...known]).filter((metric) => known.has(definitionKey(metric)))),
  ].sort(byPlace);
  const ids = products.map(({ id }) => id);
  // The organization's own numbers stand after those of its products.
  const owners: (string | null)[] = asked.productId === null ? [...ids, null] : ids;
  const isOwned = (metric: string, owner: string | null) => owner !== null || isOfOrganization(metric);
  const all = owners.flatMap((product_id) =>
    keys.filter((metric) => isOwned(metric, product_id)).map((metric) => ({ metric, product_id })),
  );
  if (asked.metrics !== undefined && !asked.metrics.includes('outcome.*')) return all;
  const { has, outcomes } = await present(ctx, ids, keys, window);
  return all.flatMap((subject) => {
    if (subject.metric === 'outcome.*') {
      // Each type of outcome that was recorded is a metric of its own.
      return outcomes
        .filter((one) => one.product_id === subject.product_id)
        .toSorted((a, b) => byPlace(a.metric, b.metric));
    }
    return asked.metrics !== undefined || has(subject) ? [subject] : [];
  });
}
