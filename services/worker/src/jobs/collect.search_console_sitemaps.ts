/**
 * When Google last read each sitemap, how many errors and warnings it found there and how many addresses it lists.
 * Chapter 09 section 4. No number of the catalog comes from it: the raw answer is on the run, and what the newest
 * reading said is beside the settings of the source.
 */
import { z } from 'zod';
import { collectNumbers } from '../collecting/index.ts';
import { putSettings } from '../search_numbers_jobs/rows.ts';

/** An index can list thousands. Those with something wrong are kept first. */
const mostKept = 100;

const sitemapsShape = z.object({
  sitemaps: z.array(
    z.object({
      url: z.string(),
      index_url: z.string().nullable(),
      is_index: z.boolean(),
      is_pending: z.boolean(),
      last_submitted_at: z.string().nullable(),
      last_downloaded_at: z.string().nullable(),
      errors: z.number(),
      warnings: z.number(),
      contents: z.array(z.object({ type: z.string(), submitted: z.number() })),
    }),
  ),
});

export default collectNumbers<z.infer<typeof sitemapsShape>>({
  kind: 'collect.search_console_sitemaps',
  zone: 'America/Los_Angeles',
  read: (run) => run.ask('sitemaps', { site_url: run.source.target }, sitemapsShape),
  points: () => [],
  async also(call, { sitemaps }, { source }) {
    const read = sitemaps
      .map(({ contents, ...sitemap }) => ({
        ...sitemap,
        // A sitemap of an index counts sitemaps and no addresses, and images are listed beside their page.
        addresses: sitemap.is_index
          ? null
          : contents.reduce((sum, { type, submitted }) => (type === 'web' ? sum + submitted : sum), 0),
      }))
      .sort((a, b) => b.errors - a.errors || b.warnings - a.warnings || (a.url < b.url ? -1 : 1));
    const sum = (of: (sitemap: (typeof read)[number]) => number) =>
      read.reduce((total, sitemap) => total + of(sitemap), 0);
    await putSettings(call, source.id, {
      sitemaps: {
        read_at: call.clock.now().toISOString(),
        count: read.length,
        errors: sum(({ errors }) => errors),
        warnings: sum(({ warnings }) => warnings),
        addresses: sum(({ addresses }) => addresses ?? 0),
        items: read.slice(0, mostKept),
      },
    });
  },
});
