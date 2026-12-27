/**
 * The Core Web Vitals of real visitors, for the site and for each of its pages, on phones and on desktops, with their
 * history. Chapter 09 sections 4 and 5.1, chapter 15 section 7.2. A page with too few visitors has no record at
 * Google: its values are withheld, which is no fault, and never a zero.
 *
 * A run asks up to some 800 questions, of the 150 a minute that all organizations share. When the minute is used up for
 * longer than a moment, it keeps what it has and comes back for the rest.
 */
import { isConnectorError } from '@superseo/connectors';
import { sql } from 'kysely';
import { z } from 'zod';
import { type CollectorRun, collectNumbers, type Point } from '../collecting/index.ts';
import { type Reading, takeUp } from '../site_jobs/reading.ts';
import { pagesThatMatter, readSites } from '../site_jobs/speed.ts';

const pagesMost = 200;
/** All that Google gives back, a reading a week. */
const historyWeeks = 40;
/** A run that is later than its week by more than a day has left out a reading. */
const readsAgainAfterMs = 8 * 24 * 3_600_000;
/** How long a run stands still for its share of the minute in all, before it makes room and comes back. */
const patienceMs = 2 * 60_000;

const vital = z.object({ p75: z.number().nullable() }).nullable();
const spanShape = z.object({
  last_date: z.iso.date(),
  metrics: z.object({ lcp: vital, inp: vital, cls: vital }),
});
const none = z.object({ found: z.literal(false) });
const recordShape = z.union([none, spanShape.extend({ found: z.literal(true) })]);
const historyShape = z.union([none, z.object({ found: z.literal(true), periods: z.array(spanShape) })]);

const devices = { phone: 'PHONE', desktop: 'DESKTOP' } as const;
const measures = ['lcp', 'inp', 'cls'] as const;

type Of = { readonly site: string } | { readonly page: string };
const answeredShape = z.object({
  dimensions: z.record(z.string(), z.string()),
  now: recordShape,
  /** Null: its history was read before. */
  past: historyShape.nullable(),
});
type Answered = z.infer<typeof answeredShape>;

const keyOf = (dimensions: Record<string, string>): string =>
  JSON.stringify([dimensions.site ?? '', dimensions.page ?? '', dimensions.device]);

/** The sites and pages, by device, that something was read of already. */
function readBefore({ ctx, org_id, product_id }: CollectorRun): Promise<ReadonlySet<string>> {
  return ctx.inOrg(org_id, async ({ trx }) => {
    const { rows } = await sql<{ dimensions: Record<string, string> }>`
      select distinct dimensions - 'measure' as dimensions from metric_snapshots
      where org_id = ${org_id} and product_id = ${product_id} and metric_key = 'site.speed_field'`.execute(
      trx,
    );
    return new Set(rows.map(({ dimensions }) => keyOf(dimensions)));
  });
}

/** Waits for the next minute of the quota inside the run, where it is soon. */
function patiently({ ctx: { clock, signal } }: CollectorRun, reading: Reading<Answered>) {
  let waited = 0;
  return async function ask<Answer>(
    method: string,
    args: unknown,
    shape: z.ZodType<Answer>,
  ): Promise<Answer> {
    for (;;) {
      try {
        return await reading.ask(method, args, shape);
      } catch (error) {
        if (!isConnectorError(error, 'rate_limited') || error.retry_at === null) throw error;
        const wait = Math.max(1_000, error.retry_at.getTime() - clock.now().getTime());
        waited += wait;
        if (waited > patienceMs) throw error;
        await clock.wait(wait, signal);
      }
    }
  };
}

const pointsOf = (
  { dimensions }: Answered,
  day: string,
  metrics: z.infer<typeof spanShape>['metrics'] | null,
  isNow: boolean,
): Point[] =>
  measures.flatMap((measure): Point[] => {
    const value = metrics?.[measure]?.p75 ?? null;
    const about = { metric: 'site.speed_field', day, dimensions: { ...dimensions, measure } };
    if (value !== null) return [{ ...about, value }];
    return isNow ? [{ ...about, withheld: true }] : [];
  });

export default collectNumbers<readonly Answered[]>({
  kind: 'collect.crux',
  async read(run) {
    const { origins, pages } = await readSites(run);
    const targets: Of[] = [
      ...origins.map((site) => ({ site })),
      ...pagesThatMatter(pages, pagesMost).map((page) => ({ page })),
    ];
    const known = await readBefore(run);
    const { last_ok_at } = run.source;
    const isLate = last_ok_at === null || run.ctx.now.getTime() - last_ok_at.getTime() > readsAgainAfterMs;
    const reading = await takeUp(run, 'crux', answeredShape);
    const ask = patiently(run, reading);
    const has = new Set(reading.items.map(({ dimensions }) => keyOf(dimensions)));
    return reading.end(async () => {
      for (const of of targets) {
        const target = 'site' in of ? { origin: of.site } : { url: of.page };
        for (const [device, form_factor] of Object.entries(devices)) {
          const dimensions = { ...of, device };
          if (has.has(keyOf(dimensions))) continue;
          const args = { target, form_factor };
          const now = await ask('record', args, recordShape);
          const hasPast = isLate || !known.has(keyOf(dimensions));
          const past = hasPast
            ? await ask('history', { ...args, periods: historyWeeks }, historyShape)
            : null;
          reading.items.push({ dimensions, now, past });
        }
      }
      return reading.items;
    });
  },
  points: (answers, run) =>
    answers.flatMap((answered) => {
      const { now, past } = answered;
      const points = now.found
        ? pointsOf(answered, now.last_date, now.metrics, true)
        : pointsOf(answered, run.days.to, null, true);
      const spans = past?.found ? past.periods : [];
      // The reading of today can close the history too.
      const days = new Set(points.map(({ day }) => day));
      return [
        ...points,
        ...spans
          .filter(({ last_date }) => !days.has(last_date))
          .flatMap(({ last_date, metrics }) => pointsOf(answered, last_date, metrics, false)),
      ];
    }),
});
