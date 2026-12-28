/**
 * A Lighthouse lab run of one page of each template, on a simulated phone. Chapter 09 sections 4 and 5.1, chapter 15
 * section 7.2. It says what a page can do and not what visitors felt. The page that stands for a template stays the
 * same from week to week, so that two readings are of one thing.
 *
 * A run of one page can fail while the others do not. What passes by itself is tried again some minutes later. A
 * template that has no reading in the end leaves a gap on its number, which says why (15 section 6).
 */
import type { PortCall } from '@superseo/api-contract/ports';
import { type ConnectorError, isConnectorError } from '@superseo/connectors';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import { annotate, type CollectorRun, collectNumbers, type Point } from '../collecting/index.ts';
import { later } from '../define.ts';
import { oneOfEach } from '../site_jobs/address.ts';
import { takeUp } from '../site_jobs/reading.ts';
import { readSites } from '../site_jobs/speed.ts';

const kind = 'collect.pagespeed';
const atOnce = 4;
const minute = 60_000;
/** A run of a page takes up to two minutes. A site with many templates makes room for others in between. */
const sliceLastsMs = 10 * minute;
const triesMost = 3;
const againAfterMs = 10 * minute;

const labShape = z.object({
  fetched_at: z.iso.datetime({ offset: true }),
  performance_score: z.number().nullable(),
  lcp_ms: z.number().nullable(),
  cls: z.number().nullable(),
  total_blocking_time_ms: z.number().nullable(),
  fcp_ms: z.number().nullable(),
  speed_index_ms: z.number().nullable(),
});
const triedShape = z.object({
  page: z.string(),
  template: z.string(),
  /** Null: it has no reading, and `fault` says why. */
  lab: labShape.nullable(),
  fault: z.string().nullable(),
  /** Another run can end better. */
  passes: z.boolean(),
  tries: z.int(),
});
type Tried = z.infer<typeof triedShape>;

/** Of the page or of one run, and not of the provider: the others are measured all the same. */
const isOfOnePage = (error: unknown): error is ConnectorError =>
  isConnectorError(error) &&
  ['invalid', 'unavailable', 'timeout'].includes(error.kind) &&
  error.retry_at === null;

const isOver = ({ lab, passes, tries }: Tried): boolean => lab !== null || !passes || tries >= triesMost;

/** A gap on the number of each template that was not measured. It goes when a later run of the day measured it. */
async function sayWhy(call: PortCall<Trx>, tried: readonly Tried[], run: CollectorRun): Promise<void> {
  const { product_id } = run;
  const day = run.days.to;
  const read = tried.filter(({ lab }) => lab !== null).map(({ template }) => template);
  if (read.length > 0) {
    await call.trx
      .deleteFrom('annotations')
      .where('org_id', '=', run.org_id)
      .where('product_id', '=', product_id)
      .where('kind', '=', 'gap')
      .where('source', '=', kind)
      .where('starts_on', '=', day)
      .where('subject', 'in', read)
      .execute();
  }
  for (const { template, page, fault } of tried) {
    if (fault === null) continue;
    const note = `${page} could not be measured. ${fault}`.slice(0, 1_000);
    await annotate(call, {
      product_id,
      kind: 'gap',
      subject: template,
      starts_on: day,
      ends_on: day,
      source: kind,
      note,
    });
  }
}

export default collectNumbers<readonly Tried[]>({
  kind,
  async read(run) {
    const { ctx } = run;
    const { origins, pages } = await readSites(run);
    const found = oneOfEach(pages, pages.length).map(({ template, page }) => ({ template, page: page.url }));
    // Before the first crawl the home page is all that is known.
    const targets =
      found.length > 0 ? found : origins.map((origin) => ({ template: 'home /', page: `${origin}/` }));
    const reading = await takeUp(run, 'pagespeed_insights', triedShape);
    const { items } = reading;
    const from = ctx.clock.now().getTime();
    const comesBack = (ms: number, why: string) => later(new Date(ctx.clock.now().getTime() + ms), why);

    return reading.end(async () => {
      let fault: ConnectorError | null = null;
      let isCut = false;
      const left = targets.filter(({ page }) => !items.some((one) => one.page === page && isOver(one)));
      const work = async () => {
        for (let target = left.shift(); target !== undefined; target = left.shift()) {
          if (ctx.clock.now().getTime() - from >= sliceLastsMs) {
            left.length = 0;
            isCut = true;
            return;
          }
          const { page } = target;
          const tries = (items.find((one) => one.page === page)?.tries ?? 0) + 1;
          let tried: Tried;
          try {
            const lab = await reading.ask('lab_run', { url: page, strategy: 'mobile' }, labShape);
            tried = { ...target, lab, fault: null, passes: false, tries };
          } catch (error) {
            if (!isOfOnePage(error)) {
              left.length = 0;
              throw error;
            }
            fault ??= error;
            ctx.log.warn({ code: error.code, product_id: run.product_id }, 'A page could not be measured');
            const passes = error.kind !== 'invalid';
            tried = { ...target, lab: null, fault: error.message, passes, tries };
          }
          const now = items.findIndex((one) => one.page === page);
          if (now === -1) items.push(tried);
          else items[now] = tried;
        }
      };
      // All of them end before the run does: none may ask on after it was closed.
      const ends = await Promise.allSettled(Array.from({ length: atOnce }, work));
      const broken = ends.find((end) => end.status === 'rejected');
      if (broken !== undefined) throw broken.reason;
      if (isCut) return comesBack(minute, 'The other templates are measured in the next minutes');
      if (fault !== null && items.every(({ lab }) => lab === null)) throw fault;
      if (items.some((one) => !isOver(one))) {
        return comesBack(againAfterMs, 'Pages whose run broke off are measured once more');
      }
      return items;
    });
  },
  points: (tried) =>
    tried.flatMap(({ page, template, lab }) => {
      if (lab === null) return [];
      const values = {
        lcp: lab.lcp_ms,
        cls: lab.cls,
        tbt: lab.total_blocking_time_ms,
        fcp: lab.fcp_ms,
        speed_index: lab.speed_index_ms,
        score: lab.performance_score,
      };
      const day = new Date(lab.fetched_at).toISOString().slice(0, 10);
      return Object.entries(values).flatMap(([measure, value]): Point[] =>
        value === null
          ? []
          : [
              {
                metric: 'site.speed_lab',
                day,
                value,
                dimensions: { page, template, device: 'phone', measure },
              },
            ],
      );
    }),
  also: sayWhy,
});
