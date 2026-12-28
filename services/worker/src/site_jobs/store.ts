/**
 * What the crawl of a site found, page by page, and where the crawl under way stands. Chapter 09 section 4. The
 * table `site_pages` has a row for each page that stands. What the checks need besides, such as the status, the
 * links and the structured data of every address, is in the file store, at one place for each site, and the next
 * whole crawl takes its place.
 */
import { type FileStore, orgFileKey } from '@superseo/api-contract/ports';
import { z } from 'zod';
import { markupFactsSchema } from './markup.ts';

export const crawledPageSchema = z.object({
  /** The address that was asked. */
  url: z.string(),
  fetched_at: z.string(),
  /** Null: it was not fetched, or the site gave no answer. */
  status: z.int().nullable(),
  /** Why there is no page. `robots`: the robots.txt closes it. `blocked`: the site asks whether a person is there. */
  fault: z.enum(['robots', 'blocked', 'unreachable', 'timeout', 'not_allowed']).nullable(),
  /** Where the redirects ended, and how many there were. */
  final_url: z.string(),
  redirects: z.int(),
  content_type: z.string().nullable(),
  bytes: z.int(),
  /** A sitemap names it, and when that says it was last changed. */
  in_sitemap: z.boolean(),
  lastmod: z.string().nullable(),
  /** What `site_pages` held before this reading, for honest-date checks. */
  previous_content_hash: z.string().nullable().optional(),
  previous_lastmod: z.string().nullable().optional(),
  /** What its first HTML says. Null for a redirect, an error and what is no HTML. */
  markup: markupFactsSchema.nullable(),
});
export type CrawledPage = z.infer<typeof crawledPageSchema>;

export const crawlSummarySchema = z.object({
  pages: z.int().nonnegative(),
  size: z.int().nonnegative(),
  redirects: z.int().nonnegative(),
  server_rendered: z.int().nonnegative(),
  internal_links: z.int().nonnegative(),
  dates_honest: z.int().nonnegative(),
});
export type CrawlSummary = z.infer<typeof crawlSummarySchema>;

const waitingSchema = z.object({
  url: z.string(),
  in_sitemap: z.boolean(),
  lastmod: z.string().nullable(),
});
export type Waiting = z.infer<typeof waitingSchema>;

const sitemapSchema = z.object({ url: z.string(), pages: z.int(), error: z.string().nullable() });
const siteSchema = z.object({ hosts: z.array(z.string()).readonly(), folder: z.string() });
const robotsSchema = z.record(z.string(), z.string().nullable());
const renderedSchema = z.object({
  template: z.string(),
  url: z.string(),
  /** Characters of the page as a browser has it. Null: it was not opened, and `error` says why. */
  characters: z.int().nullable(),
  text: z.string().nullable(),
  screenshot_key: z.string().nullable(),
  error: z.string().nullable(),
});
export type Rendered = z.infer<typeof renderedSchema>;

const runningSchema = z.object({
  is_whole: z.boolean(),
  started_at: z.string(),
  phase: z.enum(['pages', 'confirm', 'render']),
  site: siteSchema,
  /** The robots.txt of each origin as it was read. Null: the site cannot say what it closes. */
  robots: robotsSchema,
  sitemaps_left: z.array(z.string()),
  sitemaps: z.array(sitemapSchema),
  waiting: z.array(waitingSchema),
  /** Every address that was ever put in line, so that none is read twice. */
  seen: z.array(z.string()),
  parts: z.array(z.string()),
  /** Known pages that were not there, or that lead to another page. */
  gone: z.array(z.object({ url: z.string(), why: z.string() })),
  /** How often the site asked for less, one after the other. */
  pauses: z.int(),
  changed: z.int(),
  /** There were more addresses than a crawl reads. */
  is_cut: z.boolean(),
  to_render: z.array(z.object({ template: z.string(), url: z.string() })),
});
export type Running = z.infer<typeof runningSchema>;

const keptSchema = z.object({
  /** The last whole crawl. */
  started_at: z.string(),
  ended_at: z.string(),
  /** Of the crawl that was read last, whole or not. */
  last_started_at: z.string(),
  site: siteSchema,
  robots: robotsSchema,
  sitemaps: z.array(sitemapSchema),
  seen: z.array(z.string()),
  /** The files of the pages, the oldest first. */
  parts: z.array(z.string()),
  is_cut: z.boolean(),
  /** Known pages that were not there. */
  gone: z.array(z.string()),
  rendered: z.array(renderedSchema),
  /** Deterministic crawl health counts computed by `crawlFindings`. */
  summary: crawlSummarySchema.optional(),
});
export type Kept = z.infer<typeof keptSchema>;

const stateSchema = z.object({ running: runningSchema.nullable(), kept: keptSchema.nullable() });
export type CrawlState = z.infer<typeof stateSchema>;

const nameOf = (sourceId: string, name: string) => `customer_site/${sourceId}/${name}.json`;
const stateKey = (orgId: string, sourceId: string) => orgFileKey(orgId, 'raw', nameOf(sourceId, 'crawl'));

export async function readJson<Value>(
  files: FileStore,
  key: string,
  shape: z.ZodType<Value>,
): Promise<Value | null> {
  const file = await files.get(key);
  if (file === null) return null;
  const parts: Uint8Array[] = [];
  for await (const part of file.body) parts.push(part);
  const read = shape.safeParse(JSON.parse(Buffer.concat(parts).toString('utf8')));
  // A file in an older form is as good as none: the next crawl is a whole one.
  return read.success ? read.data : null;
}
export const writeJson = (files: FileStore, key: string, value: unknown) =>
  files.put({ key, body: Buffer.from(JSON.stringify(value)), content_type: 'application/json' });

export const readState = async (files: FileStore, orgId: string, sourceId: string): Promise<CrawlState> =>
  (await readJson(files, stateKey(orgId, sourceId), stateSchema)) ?? { running: null, kept: null };

export const writeState = (files: FileStore, orgId: string, sourceId: string, state: CrawlState) =>
  writeJson(files, stateKey(orgId, sourceId), state);

const partKey = (orgId: string, sourceId: string, started_at: string, n: number): string => {
  const name = `${started_at.replace(/\D/g, '')}-${String(n).padStart(4, '0')}`;
  return orgFileKey(orgId, 'raw', nameOf(sourceId, name));
};

/** A slice that was cut writes the same file when it comes again. */
export async function writePart(
  files: FileStore,
  orgId: string,
  sourceId: string,
  at: { readonly started_at: string; readonly n: number },
  pages: readonly CrawledPage[],
): Promise<string> {
  const key = partKey(orgId, sourceId, at.started_at, at.n);
  await writeJson(files, key, pages);
  return key;
}

/** The files of a crawl that nobody goes on with. The last slice may have been cut before its place was written. */
export async function removeParts(
  files: FileStore,
  orgId: string,
  sourceId: string,
  { started_at, parts }: Pick<Running, 'started_at' | 'parts'>,
): Promise<void> {
  for (const key of [...parts, partKey(orgId, sourceId, started_at, parts.length)]) await files.remove(key);
}

export interface Crawl extends Omit<Kept, 'seen' | 'parts' | 'last_started_at'> {
  /** The last reading of each address, by the address. */
  readonly pages: ReadonlyMap<string, CrawledPage>;
}

/** What the last crawls of a site found, for the audit. Null: it was never read to its end. */
export async function readCrawl(files: FileStore, orgId: string, sourceId: string): Promise<Crawl | null> {
  const { kept } = await readState(files, orgId, sourceId);
  if (kept === null) return null;
  const { seen: _seen, parts, last_started_at: _last, ...crawl } = kept;
  const pages = new Map<string, CrawledPage>();
  for (const key of parts) {
    for (const page of (await readJson(files, key, z.array(crawledPageSchema))) ?? []) {
      pages.set(page.url, page);
    }
  }
  return { ...crawl, pages };
}
