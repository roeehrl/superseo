/**
 * A Lighthouse lab run of one page of each template, on a simulated phone. Chapter 09 sections 4 and 5.1, chapter 15
 * section 7.2. It says what a page can do and not what visitors felt. The page that stands for a template stays the
 * same from week to week, so that two readings are of one thing.
 */
import { type ConnectorError, isConnectorError } from '@superseo/connectors';
import { z } from 'zod';
import { collectNumbers, type Point } from '../collecting/index.ts';
import { oneOfEach } from '../site_jobs/address.ts';
import { readSites } from '../site_jobs/speed.ts';

/** A run takes up to two minutes, so a site with more templates is measured by its largest ones. */
const templatesMost = 40;
const atOnce = 4;

const labShape = z.object({
  fetched_at: z.iso.datetime({ offset: true }),
  performance_score: z.number().nullable(),
  lcp_ms: z.number().nullable(),
  cls: z.number().nullable(),
  total_blocking_time_ms: z.number().nullable(),
  fcp_ms: z.number().nullable(),
  speed_index_ms: z.number().nullable(),
});
interface Measured {
  readonly page: string;
  readonly template: string;
  readonly lab: z.infer<typeof labShape>;
}

/** Of the page or of one run, and not of the provider: the others are measured all the same. */
const isOfOnePage = (error: unknown): error is ConnectorError =>
  isConnectorError(error) &&
  ['invalid', 'unavailable', 'timeout'].includes(error.kind) &&
  error.retry_at === null;

export default collectNumbers<readonly Measured[]>({
  kind: 'collect.pagespeed',
  async read(run) {
    const { ctx, ask } = run;
    const { origins, pages } = await readSites(run);
    const found = oneOfEach(pages, templatesMost).map(({ template, page }) => ({ template, page: page.url }));
    // Before the first crawl the home page is all that is known.
    const targets =
      found.length > 0 ? found : origins.map((origin) => ({ template: 'home /', page: `${origin}/` }));
    const measured: Measured[] = [];
    let fault: ConnectorError | null = null;
    let next = 0;
    const work = async () => {
      for (let target = targets[next]; target !== undefined; target = targets[next]) {
        next += 1;
        try {
          const lab = await ask('lab_run', { url: target.page, strategy: 'mobile' }, labShape);
          measured.push({ ...target, lab });
        } catch (error) {
          if (!isOfOnePage(error)) {
            next = targets.length;
            throw error;
          }
          fault ??= error;
          ctx.log.warn({ code: error.code, product_id: run.product_id }, 'A page could not be measured');
        }
      }
    };
    // All of them end before the run does: none may ask on after it was closed.
    const ends = await Promise.allSettled(Array.from({ length: atOnce }, work));
    const broken = ends.find((end) => end.status === 'rejected');
    if (broken !== undefined) throw broken.reason;
    if (measured.length === 0 && fault !== null) throw fault;
    return measured;
  },
  points: (measured) =>
    measured.flatMap(({ page, template, lab }) => {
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
});
