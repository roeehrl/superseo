/**
 * Google Search Console: what Google's own search says of a site. Chapter 09 sections 4 and 7, chapter 10
 * section 4.4, chapter 15 section 4.2. It is only read: `webmasters.readonly` is the one scope for data.
 *
 * Days are those of California, as Google counts them. The screen-only numbers (query groups, manual
 * actions, the links report) have no method in this API, and `collect.console_screen` reads them.
 *
 * https://developers.google.com/webmaster-tools/v1/searchanalytics/query
 * https://developers.google.com/webmaster-tools/v1/urlInspection.index/inspect
 * https://developers.google.com/webmaster-tools/v1/sitemaps
 */
import { z } from 'zod';
import { type ConnectorContext, defineConnector, type GrantedResource, read } from '../../core/adapter.ts';
import { ConnectorError } from '../../core/errors.ts';
import { readPages } from '../../core/pages.ts';
import { googleApp, googleDay } from '../google/app.ts';
import { nextPacificMidnight, readGoogleError } from '../google/errors.ts';
import { accountHost, createGoogle, type Opened, tokenHost, tried, withToken } from '../google/sign-in.ts';

const provider = 'google_search_console';
const api = 'https://searchconsole.googleapis.com';
const siteUrlOf = (site: string, path: string) =>
  `${api}/webmasters/v3/sites/${encodeURIComponent(site)}/${path}`;

const rowsOfRequest = 25_000;
/** Google keeps 50,000 rows of a day and a search type, those with the most clicks first. */
const mostPages = 2;
const scopeStarts = { generative_ai: '2026-05-18', branded: '2026-02-21' } as const;

// ------------------------------------------------------------------------------------------------ properties

const sitesSchema = z.object({
  siteEntry: z.array(z.object({ siteUrl: z.string().min(1), permissionLevel: z.string() })).default([]),
});

export interface Site {
  /** `sc-domain:example.com`, `https://example.com/`: what every other read is asked with. */
  readonly site_url: string;
  readonly name: string;
  readonly kind: 'domain' | 'url_prefix';
  readonly permission: string;
}

/** `siteFullUser` in one part of the documentation, and `SITE_FULL_USER` in another. */
const permissionOf = (level: string) =>
  level
    .replace(/^site_?/i, '')
    .replace(/_?user$/i, '')
    .toLowerCase();

const nameOfSite = (url: string) => url.replace(/^[a-z-]+:(?:\/\/)?/, '').replace(/\/$/, '');

async function readSites(context: ConnectorContext, token: string | null): Promise<Site[]> {
  const { body } = await context.http.send({
    url: `${api}/webmasters/v3/sites`,
    ...withToken(token),
    answer: sitesSchema,
  });
  return (
    body.siteEntry
      // An account at another network that the person verified is no site.
      .filter(({ siteUrl }) => !siteUrl.startsWith('sc-creator-profile:'))
      .map(
        ({ siteUrl, permissionLevel }): Site => ({
          site_url: siteUrl,
          name: nameOfSite(siteUrl),
          kind: siteUrl.startsWith('sc-domain:') ? 'domain' : 'url_prefix',
          permission: permissionOf(permissionLevel),
        }),
      )
      .filter(({ permission }) => permission !== 'unverified')
      .sort((a, b) => (a.site_url < b.site_url ? -1 : 1))
  );
}

const resourcesOf = (sites: readonly Site[]): GrantedResource[] =>
  sites.map(({ site_url, name, kind }) => ({ ref: site_url, name, kind }));

async function open(context: ConnectorContext, token: string): Promise<Opened> {
  const sites = await readSites(context, token);
  const first = sites.find(({ permission }) => permission === 'owner') ?? sites[0];
  if (first === undefined) {
    throw new ConnectorError('forbidden', 'This Google account has no site in Search Console', {
      provider,
    });
  }
  const others = sites.length - 1;
  return {
    external_id: null,
    external_name: others === 0 ? first.name : `${first.name} and ${others} more`,
    resources: resourcesOf(sites),
  };
}

const google = createGoogle({ provider, scope: 'webmasters.readonly', open, by_account: true });

/** The other way of chapter 09 section 4, for the internal phase: an account that was added as a viewer. */
export const { serviceAccount } = google;

// ------------------------------------------------------------------------------------------- search analytics

const searchTypes = {
  web: 'web',
  image: 'image',
  video: 'video',
  news: 'news',
  discover: 'discover',
  google_news: 'googleNews',
  web_multimodal: 'webMultimodal',
} as const;
type SearchType = keyof typeof searchTypes;
const searchTypeSchema = z.enum(Object.keys(searchTypes) as [SearchType, ...SearchType[]]);

const scopeSchema = z.enum(['overall', 'generative_ai']);
type Scope = z.infer<typeof scopeSchema>;

const dimensionSchema = z.enum(['query', 'page', 'country', 'device']);
type Dimension = z.infer<typeof dimensionSchema>;

const day = z.iso.date();
const siteUrl = z.string().min(1);

const hasQueries = (type: SearchType, scope: Scope) =>
  scope === 'overall' && type !== 'discover' && type !== 'google_news';
const hasPosition = hasQueries;

const finest = (type: SearchType, scope: Scope): Dimension[] => [
  ...(hasQueries(type, scope) ? (['query'] as const) : []),
  'page',
  'country',
  // Discover is a feed of the phone, and its report has no devices.
  ...(type === 'discover' ? [] : (['device'] as const)),
];

const isScopeOfType = ({ search_type, scope }: { search_type: SearchType; scope: Scope }) =>
  scope === 'overall' || ['web', 'web_multimodal', 'discover'].includes(search_type);
const wrongScope = {
  error: 'The generative AI scope is there for web, web_multimodal and discover',
  path: ['scope'],
};
const inOrder = ({ from, to }: { from: string; to: string }) => from <= to;
const wrongOrder = { error: 'It ends before it begins', path: ['to'] };

/** The reference names these two in the case of the web, and the description of the API in the other. */
const metadataSchema = z
  .object({ first_incomplete_date: day.optional(), firstIncompleteDate: day.optional() })
  .optional();

const answerSchema = (keys: number, needsPosition: boolean, needsClicks: boolean) =>
  z.object({
    rows: z
      .array(
        z.object({
          keys: z.array(z.string()).length(keys),
          clicks: needsClicks ? z.int().nonnegative() : z.int().nonnegative().optional(),
          impressions: z.int().nonnegative(),
          position: needsPosition ? z.number().nonnegative() : z.number().nonnegative().optional(),
        }),
      )
      .default([]),
    metadata: metadataSchema,
  });

interface Query {
  readonly site_url: string;
  readonly from: string;
  readonly to: string;
  readonly search_type: SearchType;
  readonly scope: Scope;
  readonly dimensions: readonly string[];
  readonly start?: number;
}

async function query(context: ConnectorContext, asked: Query) {
  const { search_type, scope, dimensions, start = 0 } = asked;
  const { body } = await context.http.send({
    method: 'POST',
    url: siteUrlOf(asked.site_url, 'searchAnalytics/query'),
    json: {
      startDate: asked.from,
      endDate: asked.to,
      type: searchTypes[search_type],
      scope: scope === 'overall' ? 'overall' : 'generativeAi',
      dimensions,
      dataState: 'all',
      rowLimit: rowsOfRequest,
      startRow: start,
    },
    // It only asks.
    repeat: 'safe',
    // The reference does not say whether the generative AI scope has clicks (chapter 26 section 12.6).
    answer: answerSchema(dimensions.length, hasPosition(search_type, scope), scope === 'overall'),
  });
  return body;
}

const figures = (row: {
  clicks?: number | undefined;
  impressions: number;
  position?: number | undefined;
}) => ({
  clicks: row.clicks ?? null,
  impressions: row.impressions,
  position: row.position ?? null,
});
export type Figures = ReturnType<typeof figures>;

/** `fresh`: Google still changes it. */
type DataState = 'fresh' | 'final';
const stateOf = (date: string, metadata: z.infer<typeof metadataSchema>): DataState => {
  const open = metadata?.first_incomplete_date ?? metadata?.firstIncompleteDate;
  return open !== undefined && date >= open ? 'fresh' : 'final';
};

const later = (a: string, b: string) => (a > b ? a : b);

const totalsSchema = z
  .strictObject({
    site_url: siteUrl,
    from: day,
    to: day,
    search_type: searchTypeSchema.default('web'),
    scope: scopeSchema.default('overall'),
  })
  .refine(inOrder, wrongOrder)
  .refine(isScopeOfType, wrongScope);

async function totals(context: ConnectorContext, args: z.infer<typeof totalsSchema>) {
  const from = args.scope === 'generative_ai' ? later(args.from, scopeStarts.generative_ai) : args.from;
  if (from > args.to) return { days: [] };
  const { rows, metadata } = await query(context, { ...args, from, dimensions: ['date'] });
  return {
    days: rows.map((row) => {
      const date = day.parse(row.keys[0]);
      return { date, ...figures(row), data_state: stateOf(date, metadata) };
    }),
  };
}

const splitSchema = z
  .strictObject({ site_url: siteUrl, from: day, to: day, search_type: searchTypeSchema.default('web') })
  .refine(inOrder, wrongOrder);

async function brandedSplit(context: ConnectorContext, args: z.infer<typeof splitSchema>) {
  const from = later(args.from, scopeStarts.branded);
  if (from > args.to) return { is_available: false, days: [] };
  let found: Awaited<ReturnType<typeof query>>;
  try {
    const dimensions = ['date', 'brandedClassification'];
    found = await query(context, { ...args, from, scope: 'overall', dimensions });
  } catch (error) {
    // A property that is no top-level one, or has too few queries, has no split.
    if (error instanceof ConnectorError && error.kind === 'invalid' && /brand/i.test(error.message)) {
      return { is_available: false, days: [] };
    }
    throw error;
  }
  const days = new Map<
    string,
    { date: string; data_state: DataState; branded: Figures | null; non_branded: Figures | null }
  >();
  for (const row of found.rows) {
    const [date = '', kind] = row.keys;
    const held = days.get(date) ?? {
      date,
      data_state: stateOf(date, found.metadata),
      branded: null,
      non_branded: null,
    };
    if (kind === 'BRANDED') held.branded = figures(row);
    else if (kind === 'NON_BRANDED') held.non_branded = figures(row);
    days.set(date, held);
  }
  return { is_available: days.size > 0, days: [...days.values()] };
}

const rowsSchema = z
  .strictObject({
    site_url: siteUrl,
    day,
    search_type: searchTypeSchema.default('web'),
    scope: scopeSchema.default('overall'),
    /** Left out: as fine as Google has it for this type and scope. */
    breakdown: z
      .array(dimensionSchema)
      .min(1)
      .refine((given) => new Set(given).size === given.length, 'A dimension is there twice')
      .optional(),
  })
  .refine(isScopeOfType, wrongScope)
  .refine(
    ({ breakdown = [], search_type, scope }) =>
      breakdown.every((dimension) => finest(search_type, scope).includes(dimension)),
    { error: 'Google does not give this dimension for this type and scope', path: ['breakdown'] },
  );

async function rowsOfDay(context: ConnectorContext, args: z.infer<typeof rowsSchema>) {
  const { site_url, day: date, search_type, scope } = args;
  const breakdown = args.breakdown ?? finest(search_type, scope);
  const about = { day: date, search_type, scope, breakdown };
  const asked = { site_url, from: date, to: date, search_type, scope };
  // Whether the day is final is only said when the days are asked for, and rows that are grouped by the day
  // do not come with the most clicks first. So the day is asked for by itself.
  const known = await totals(context, asked);
  const [total] = known.days;
  if (total === undefined) return { ...about, data_state: null, rows: [], cut_off: false };
  const { items, next } = await readPages<z.infer<ReturnType<typeof answerSchema>>['rows'][number], number>({
    provider: 'google_search_console',
    most_pages: mostPages,
    async page(from) {
      const start = from ?? 0;
      const { rows } = await query(context, { ...asked, dimensions: breakdown, start });
      return { items: rows, next: rows.length < rowsOfRequest ? null : start + rowsOfRequest };
    },
  });
  const value = (keys: readonly string[], dimension: Dimension) => keys[breakdown.indexOf(dimension)] ?? null;
  return {
    ...about,
    data_state: total.data_state,
    rows: items.map((row) => ({
      query: value(row.keys, 'query'),
      page: value(row.keys, 'page'),
      country: value(row.keys, 'country'),
      device: value(row.keys, 'device')?.toLowerCase() ?? null,
      ...figures(row),
    })),
    cut_off: next !== null,
  };
}

// ------------------------------------------------------------------------------------------------ inspection

const absentWhen = (none: string) =>
  z
    .string()
    .optional()
    .transform((value) => (value === undefined || value === none ? null : value.toLowerCase()));

const inspectionSchema = z.object({
  inspectionResult: z.object({
    inspectionResultLink: z.string().optional(),
    indexStatusResult: z.object({
      verdict: z.string(),
      coverageState: z.string(),
      robotsTxtState: absentWhen('ROBOTS_TXT_STATE_UNSPECIFIED'),
      indexingState: absentWhen('INDEXING_STATE_UNSPECIFIED'),
      pageFetchState: absentWhen('PAGE_FETCH_STATE_UNSPECIFIED'),
      crawledAs: absentWhen('CRAWLING_USER_AGENT_UNSPECIFIED'),
      lastCrawlTime: z.iso.datetime({ offset: true }).optional(),
      googleCanonical: z.string().optional(),
      userCanonical: z.string().optional(),
      sitemap: z.array(z.string()).default([]),
      referringUrls: z.array(z.string()).default([]),
    }),
  }),
});

async function inspectOne(context: ConnectorContext, site_url: string, url: string) {
  const { body } = await context.http.send({
    method: 'POST',
    url: `${api}/v1/urlInspection/index:inspect`,
    json: { inspectionUrl: url, siteUrl: site_url, languageCode: 'en-US' },
    repeat: 'safe',
    answer: inspectionSchema,
  });
  const { inspectionResultLink, indexStatusResult: found } = body.inspectionResult;
  return {
    url,
    is_indexed: found.verdict === 'PASS',
    /** Google's words, such as "Submitted and indexed" and "Crawled - currently not indexed". */
    index_state: found.coverageState,
    verdict: found.verdict.toLowerCase(),
    google_canonical_url: found.googleCanonical ?? null,
    declared_canonical_url: found.userCanonical ?? null,
    last_crawled_at: found.lastCrawlTime === undefined ? null : new Date(found.lastCrawlTime).toISOString(),
    robots_txt: found.robotsTxtState,
    indexing: found.indexingState,
    page_fetch: found.pageFetchState,
    crawled_as: found.crawledAs,
    sitemaps: found.sitemap,
    referring_urls: found.referringUrls,
    report_url: inspectionResultLink ?? null,
  };
}

const isInSite = (site_url: string, address: string): boolean => {
  const { host } = new URL(address);
  if (!site_url.startsWith('sc-domain:')) return address.startsWith(site_url);
  const domain = site_url.slice('sc-domain:'.length);
  return host === domain || host.endsWith(`.${domain}`);
};

const inspectSchema = z
  .strictObject({
    site_url: siteUrl,
    /** In the order that matters: what is new comes first, because a day has 2,000 for a site. */
    urls: z
      .array(z.url({ protocol: /^https?$/ }))
      .min(1)
      .max(100),
  })
  .refine(({ site_url, urls }) => urls.every((url) => isInSite(site_url, url)), {
    error: 'An address is not one of this property',
    path: ['urls'],
  });

/** Google refused this one address, or answered it in a form that nobody can read. */
const aboutOne: ReadonlySet<string> = new Set(['invalid', 'not_found', 'unexpected_answer']);

/**
 * One address after the other. When the day's quota is used up, what was read is the answer, with the rest
 * and the time to go on: a failure would stop the other reads of the connection until then. So it is when
 * Google stops answering halfway, because what was read has cost a part of the quota. An address that Google
 * refuses is named with the reason, and the next ones are read: it would stop them again every day.
 */
async function inspect(context: ConnectorContext, { site_url, urls }: z.infer<typeof inspectSchema>) {
  const pages: Awaited<ReturnType<typeof inspectOne>>[] = [];
  const failed: { url: string; kind: string; reason: string }[] = [];
  let unreadable: ConnectorError | null = null;
  for (const [index, url] of urls.entries()) {
    try {
      pages.push(await inspectOne(context, site_url, url));
    } catch (error) {
      if (!(error instanceof ConnectorError)) throw error;
      if (aboutOne.has(error.kind)) {
        failed.push({ url, kind: error.kind, reason: error.message });
        if (error.kind === 'unexpected_answer') unreadable ??= error;
        continue;
      }
      const isSpent = error.kind === 'quota_spent';
      if (!isSpent && !(error.may_pass && index > 0)) throw error;
      const now = context.clock.now();
      const at = isSpent ? nextPacificMidnight(now) : (error.retry_at ?? now);
      return { pages, failed, left: urls.slice(index), continue_at: at.toISOString() };
    }
  }
  // Not one answer could be read, so it is the form of the answers and no single address.
  if (unreadable !== null && pages.length === 0) throw unreadable;
  return { pages, failed, left: [], continue_at: null };
}

// -------------------------------------------------------------------------------------------------- sitemaps

/** A number of 64 bits is written as text. */
const count = z.coerce.number().int().nonnegative();

const sitemapsSchema = z.object({
  sitemap: z
    .array(
      z.object({
        path: z.string().min(1),
        type: z.string().optional(),
        isPending: z.boolean().default(false),
        isSitemapsIndex: z.boolean().default(false),
        lastSubmitted: z.iso.datetime({ offset: true }).optional(),
        lastDownloaded: z.iso.datetime({ offset: true }).optional(),
        errors: count,
        warnings: count,
        contents: z.array(z.object({ type: z.string(), submitted: count.default(0) })).default([]),
      }),
    )
    .default([]),
});

async function readSitemaps(context: ConnectorContext, site_url: string, index: string | null) {
  const { body } = await context.http.send({
    url: siteUrlOf(site_url, 'sitemaps'),
    query: { sitemapIndex: index },
    answer: sitemapsSchema,
  });
  const when = (time: string | undefined) => (time === undefined ? null : new Date(time).toISOString());
  return body.sitemap.map((found) => ({
    url: found.path,
    /** The index that lists it. */
    index_url: index,
    is_index: found.isSitemapsIndex,
    type: found.type ?? null,
    is_pending: found.isPending,
    last_submitted_at: when(found.lastSubmitted),
    last_downloaded_at: when(found.lastDownloaded),
    errors: found.errors,
    warnings: found.warnings,
    contents: found.contents,
  }));
}

/** Those that were submitted, and those that an index among them lists. */
async function sitemaps(context: ConnectorContext, { site_url }: { site_url: string }) {
  const all = new Map((await readSitemaps(context, site_url, null)).map((found) => [found.url, found]));
  for (const { url, is_index } of [...all.values()]) {
    if (!is_index) continue;
    for (const inside of await readSitemaps(context, site_url, url)) {
      if (!all.has(inside.url)) all.set(inside.url, inside);
    }
  }
  return { sitemaps: [...all.values()] };
}

// ------------------------------------------------------------------------------------------------- connector

/** An address that every property has. A property for the whole domain is named without one. */
const homeOf = (site_url: string) =>
  site_url.startsWith('sc-domain:') ? `https://${site_url.slice('sc-domain:'.length)}/` : site_url;

/** Three days ago is there for every property, whatever the hour is in California. */
const recentDay = (now: Date) => new Date(now.getTime() - 3 * 86_400_000).toISOString().slice(0, 10);

export default defineConnector({
  provider,
  app: 'google',
  platform_app: googleApp,
  app_quotas: [
    // https://developers.google.com/webmaster-tools/limits
    googleDay('Search Console, search numbers', {
      limit: 30_000_000,
      weigh: ({ url }) => (url.pathname.endsWith('/searchAnalytics/query') ? 1 : 0),
    }),
    googleDay('Search Console, inspections', {
      limit: 10_000_000,
      weigh: ({ url }) => (url.pathname.includes('/urlInspection/') ? 1 : 0),
    }),
  ],
  resources: { arg: 'site_url', none: ['sites'] },
  hosts: ['searchconsole.googleapis.com', accountHost, tokenHost],
  capabilities: ['search.read', 'inspection.read', 'sitemaps.read'],
  // One pace for all methods. Google allows 1,200 a minute for search analytics, 600 for inspections of a
  // site, and 200 for everything else, and no more than 20 a second.
  limits: [
    { name: 'calls', scope: 'connection', amount: 200, per_ms: 60_000, burst: 20 },
    { name: 'app', scope: 'app', amount: 15_000, per_ms: 60_000 },
  ],
  public_fields: ['client_email', 'private_key_id'],
  connect: google.connect,
  authorize: google.authorize,
  readError: readGoogleError,
  renew: google.renew,

  async check(context) {
    const sites = await readSites(context, null);
    const resources = resourcesOf(sites);
    const has = (ref: string) => sites.some(({ site_url }) => site_url === ref);
    const { connection } = context;
    const chosen = connection?.selected_resources ?? [];
    const gone = chosen.filter((ref) => !has(ref));
    const site = chosen.find(has) ?? sites[0]?.site_url;
    if (site === undefined || gone.length > 0) {
      const reason =
        gone.length > 0
          ? `This Google account cannot open ${gone.map(nameOfSite).join(', ')} in Search Console any more`
          : 'This Google account has no site in Search Console';
      const refused = { state: 'refused', reason } as const;
      return {
        capabilities: { 'search.read': refused, 'inspection.read': refused, 'sitemaps.read': refused },
        quota_used: null,
        resources,
      };
    }
    const date = recentDay(context.clock.now());
    const asked = { site_url: site, search_type: 'web', scope: 'overall' } as const;
    return {
      capabilities: {
        'search.read': await tried(() => totals(context, { ...asked, from: date, to: date })),
        'inspection.read': await tried(() => inspectOne(context, site, homeOf(site))),
        'sitemaps.read': await tried(() => readSitemaps(context, site, null)),
      },
      quota_used: null,
      resources,
    };
  },

  reads: {
    sites: read({
      args: z.strictObject({}),
      capability: 'search.read',
      run: async (context) => ({ sites: await readSites(context, null) }),
    }),
    totals: read({ args: totalsSchema, capability: 'search.read', run: totals }),
    branded_split: read({ args: splitSchema, capability: 'search.read', run: brandedSplit }),
    rows: read({ args: rowsSchema, capability: 'search.read', run: rowsOfDay }),
    inspect: read({ args: inspectSchema, capability: 'inspection.read', run: inspect }),
    sitemaps: read({
      args: z.strictObject({ site_url: siteUrl }),
      capability: 'sitemaps.read',
      run: sitemaps,
    }),
  },
  writes: {},
});
