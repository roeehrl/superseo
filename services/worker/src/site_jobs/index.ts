/**
 * The product's own site: its pages, the speed they are measured at, and what the audit reads of them.
 *
 *   const crawl = await readCrawl(ctx.ports.files, org_id, source_id);
 *   crawl?.pages.get(url)?.markup?.structured_data
 *   templateOf(page)     // the template of a finding, and of `site.speed_lab`
 */
export { templateOf } from './address.ts';
export { type Crawl, type CrawledPage, type Rendered, readCrawl } from './store.ts';
