/**
 * The inventory of a product's own site, every night: a whole crawl once a week, and between them the pages that are
 * new or changed. Chapter 09 sections 3 and 4. How it goes is in src/site_jobs/crawl.ts, and what it finds is read
 * with `readCrawl` of src/site_jobs.
 */
import { markRead } from '@superseo/api/sources';
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { z } from 'zod';
import { defineJob } from '../define.ts';
import { crawlSite } from '../site_jobs/crawl.ts';

interface Payload {
  readonly org_id: string;
  readonly product_id: string;
  readonly source_id: string;
}

/** The site, as long as it is one of a product that is worked on. */
const siteToRead = ({ trx }: PortCall<Trx>, { org_id, product_id, source_id }: Payload) =>
  trx
    .selectFrom('product_sources as s')
    .innerJoin('products as p', (join) =>
      join.onRef('p.org_id', '=', 's.org_id').onRef('p.id', '=', 's.product_id'),
    )
    .select('s.url')
    .where('s.org_id', '=', org_id)
    .where('s.id', '=', source_id)
    .where('s.product_id', '=', product_id)
    .where('s.kind', '=', 'site')
    .where('s.removed_at', 'is', null)
    .where('p.state', '!=', 'archived')
    .executeTakeFirst();

export default defineJob<Payload>({
  kind: 'collect.site_crawl',
  payload: z.object({ org_id: z.uuid(), product_id: z.uuid(), source_id: z.uuid() }),
  async run(ctx, payload) {
    const site = await ctx.inOrg(payload.org_id, (call) => siteToRead(call, payload));
    if (site === undefined || site.url === null) {
      ctx.log.info({ source_id: payload.source_id }, 'This site is read no more');
      return undefined;
    }
    return crawlSite(ctx, { ...payload, url: site.url });
  },
  /** No page is marked for what the site did not say. Its source says why there is no reading. */
  gaveUp: (ctx, payload, error) =>
    ctx.inOrg(payload.org_id, async (call) => {
      if ((await siteToRead(call, payload)) === undefined) return;
      await markRead({ trx: call.trx, orgId: payload.org_id, now: call.clock.now() }, payload.source_id, {
        state: 'failed',
        error: error instanceof Error ? error.message : 'The site could not be read.',
      });
    }),
});
