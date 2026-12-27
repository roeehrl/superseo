/** What is read from Bing. Chapter 09 section 4: query, page, rank, crawl and link data, the index, volumes. */
import { z } from 'zod';
import { type ConnectorContext, read } from '../../core/adapter.ts';
import { isConnectorError } from '../../core/errors.ts';
import { nextPageCursor, pageCursor } from '../../core/fields.ts';
import { readPages } from '../../core/pages.ts';
import { ask, bingDay, bingTime, dayMs, listOf, nothingFound, quoted } from './client.ts';

const count = z.int().nonnegative();
const address = z.url({ protocol: /^https?$/ });
/** The address of a site as the connection was given it: the `ref` of a granted resource. */
const site = address;

/** The API takes no dates and gives all it holds. Both days are included. */
const days = { from: z.iso.date().optional(), to: z.iso.date().optional() };
interface Days {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}
const within = <Row extends { readonly date: string }>(rows: readonly Row[], { from, to }: Days): Row[] =>
  rows
    .filter(({ date }) => (from === undefined || date >= from) && (to === undefined || date <= to))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

/**
 * Bing marks a week with one day, and its documentation does not say which: the weeks that others compared with
 * the screen are the seven days before it. So a week is kept when it may share a day with the range, whichever
 * end of it the day is. One week too many does no harm, since `date` tells it from the others.
 */
const weeksWithin = <Row extends { readonly date: string }>(
  rows: readonly Row[],
  { from, to }: Days,
): Row[] => within(rows, { from: moved(from, -6), to: moved(to, 7) });
const moved = (day: string | undefined, by: number): string | undefined =>
  day === undefined ? undefined : new Date(Date.parse(day) + by * dayMs).toISOString().slice(0, 10);

/** A place begins at 1. Bing writes -1, and at times 0, where nobody clicked or saw anything. */
const place = z.number().transform((value) => (value < 1 ? null : value));

// ------------------------------------------------------------------------------------------------- traffic

const statsSchema = listOf(
  z.object({
    /** The query, or the address of the page where pages are listed. */
    Query: z.string(),
    Date: bingDay,
    Clicks: count,
    Impressions: count,
    AvgImpressionPosition: place,
    AvgClickPosition: place,
  }),
);

const trafficSchema = listOf(z.object({ Date: bingDay, Clicks: count, Impressions: count }));

export interface TrafficDay {
  /** The day in Bing's own zone, `America/Los_Angeles`. */
  readonly date: string;
  readonly clicks: number;
  readonly impressions: number;
}

/** A whole week in one row. It is not the row of a day, and weeks of top rows do not add up to a site. */
export interface TrafficWeek {
  readonly period: 'week';
  /** The day that Bing gives the week. The same week has the same day at every read. */
  readonly date: string;
  readonly clicks: number;
  readonly impressions: number;
}

/** Bing gives only the top ones of each week, about 100, and says nothing of the others. */
export interface SearchRow extends TrafficWeek {
  readonly query: string | null;
  readonly page: string | null;
  /** The average place where it was shown. Null where Bing gives none. */
  readonly position: number | null;
  readonly click_position: number | null;
}

async function traffic(
  context: ConnectorContext,
  method: string,
  query: Record<string, string>,
  range: Days,
): Promise<TrafficDay[]> {
  const rows = await ask(context, method, query, trafficSchema);
  return within(
    rows.map(({ Date: date, Clicks: clicks, Impressions: impressions }) => ({ date, clicks, impressions })),
    range,
  );
}

async function stats(
  context: ConnectorContext,
  method: string,
  query: Record<string, string>,
  range: Days,
  dimensions: (named: string) => Pick<SearchRow, 'query' | 'page'>,
): Promise<SearchRow[]> {
  const rows = await ask(context, method, query, statsSchema);
  return weeksWithin(
    rows.map((row) => ({
      period: 'week' as const,
      date: row.Date,
      ...dimensions(row.Query),
      clicks: row.Clicks,
      impressions: row.Impressions,
      position: row.AvgImpressionPosition,
      click_position: row.AvgClickPosition,
    })),
    range,
  );
}

const capability = 'search.read';
const words = z.string().trim().min(1);

const trafficReads = {
  /** Bing names no other way to learn which addresses the key covers. */
  sites: read({
    args: z.strictObject({}),
    capability,
    run: async (context) =>
      (await sitesOf(context)).map(({ Url: url, IsVerified: is_verified }) => ({ url, is_verified })),
  }),
  daily_totals: read({
    args: z.strictObject({ site, ...days }),
    capability,
    run: (context, { site: siteUrl, ...range }) =>
      traffic(context, 'GetRankAndTrafficStats', { siteUrl }, range),
  }),
  /** This one and the four after it are by the week. */
  queries: read({
    args: z.strictObject({ site, ...days }),
    capability,
    run: (context, { site: siteUrl, ...range }) =>
      stats(context, 'GetQueryStats', { siteUrl }, range, (query) => ({ query, page: null })),
  }),
  pages: read({
    args: z.strictObject({ site, ...days }),
    capability,
    run: (context, { site: siteUrl, ...range }) =>
      stats(context, 'GetPageStats', { siteUrl }, range, (page) => ({ query: null, page })),
  }),
  page_queries: read({
    args: z.strictObject({ site, page: address, ...days }),
    capability,
    run: (context, { site: siteUrl, page, ...range }) =>
      stats(context, 'GetPageQueryStats', { siteUrl, page: quoted(page) }, range, (query) => ({
        query,
        page,
      })),
  }),
  query_pages: read({
    args: z.strictObject({ site, query: words, ...days }),
    capability,
    run: (context, { site: siteUrl, query, ...range }) =>
      stats(context, 'GetQueryPageStats', { siteUrl, query: quoted(query) }, range, (page) => ({
        query,
        page,
      })),
  }),
  query_page_history: read({
    args: z.strictObject({ site, query: words, page: address, ...days }),
    capability,
    async run(context, { site: siteUrl, query, page, ...range }) {
      const rows = await ask(
        context,
        'GetQueryPageDetailStats',
        { siteUrl, query: quoted(query), page: quoted(page) },
        listOf(z.object({ Date: bingDay, Clicks: count, Impressions: count, Position: place })),
      );
      return weeksWithin(
        rows.map(({ Date: date, Clicks: clicks, Impressions: impressions, Position: position }) => ({
          period: 'week' as const,
          date,
          clicks,
          impressions,
          position,
        })),
        range,
      );
    },
  }),
  query_daily: read({
    args: z.strictObject({ site, query: words, ...days }),
    capability,
    run: (context, { site: siteUrl, query, ...range }) =>
      traffic(context, 'GetQueryTrafficStats', { siteUrl, query: quoted(query) }, range),
  }),
};

const sitesSchema = listOf(
  z.object({
    Url: address,
    IsVerified: z.boolean(),
    /** The same for every site of one account: it is what a person puts on a site to prove it is theirs. */
    AuthenticationCode: z.string().min(1),
  }),
);
export const sitesOf = (context: ConnectorContext) => ask(context, 'GetUserSites', {}, sitesSchema);

// ---------------------------------------------------------------------------------------- crawl and index

/** `UrlWithCrawlIssues.CrawlIssues`: one bit each. */
const issues = [
  [1, 'redirect_301'],
  [2, 'redirect_302'],
  [4, 'error_4xx'],
  [8, 'error_5xx'],
  [16, 'blocked_by_robots_txt'],
  [32, 'contains_malware'],
  [64, 'important_url_blocked_by_robots_txt'],
  [128, 'dns_error'],
  [256, 'timeout'],
] as const;

const urlInfoSchema = z.object({
  HttpStatus: z.int(),
  IsPage: z.boolean(),
  DocumentSize: count,
  AnchorCount: count,
  DiscoveryDate: bingTime,
  LastCrawledDate: bingTime,
});

export interface IndexState {
  /** Bing has fetched the page, and it answered: the check `bing_index` of chapter 09 section 5.1. */
  readonly has_page: boolean;
  /** Null for all of these: Bing has never heard of the address. */
  readonly http_status: number | null;
  readonly discovered_at: string | null;
  readonly last_crawled_at: string | null;
  readonly document_bytes: number | null;
  /** Links to it with their words, as Bing counts them. */
  readonly anchor_count: number | null;
}
const unknownPage: IndexState = {
  has_page: false,
  http_status: null,
  discovered_at: null,
  last_crawled_at: null,
  document_bytes: null,
  anchor_count: null,
};

const crawlReads = {
  crawl_stats: read({
    args: z.strictObject({ site, ...days }),
    capability,
    async run(context, { site: siteUrl, ...range }) {
      const rows = await ask(
        context,
        'GetCrawlStats',
        { siteUrl },
        listOf(
          z.object({
            Date: bingDay,
            CrawledPages: count,
            CrawlErrors: count,
            InIndex: count,
            InLinks: count,
            Code2xx: count,
            Code301: count,
            Code302: count,
            Code4xx: count,
            Code5xx: count,
            AllOtherCodes: count,
            BlockedByRobotsTxt: count,
            ContainsMalware: count,
            // These two are fields of the type, and not of the documented answer.
            ConnectionTimeout: count.nullish(),
            DnsFailures: count.nullish(),
          }),
        ),
      );
      return within(
        rows.map((row) => ({
          date: row.Date,
          crawled_pages: row.CrawledPages,
          crawl_errors: row.CrawlErrors,
          in_index: row.InIndex,
          in_links: row.InLinks,
          code_2xx: row.Code2xx,
          code_301: row.Code301,
          code_302: row.Code302,
          code_4xx: row.Code4xx,
          code_5xx: row.Code5xx,
          other_codes: row.AllOtherCodes,
          blocked_by_robots_txt: row.BlockedByRobotsTxt,
          contains_malware: row.ContainsMalware,
          connection_timeouts: row.ConnectionTimeout ?? null,
          dns_failures: row.DnsFailures ?? null,
        })),
        range,
      );
    },
  }),
  crawl_issues: read({
    args: z.strictObject({ site }),
    capability,
    async run(context, { site: siteUrl }) {
      const rows = await ask(
        context,
        'GetCrawlIssues',
        { siteUrl },
        listOf(z.object({ Url: z.string(), HttpCode: z.int(), Issues: count, InLinks: count })),
      );
      return rows.map((row) => ({
        url: row.Url,
        http_status: row.HttpCode,
        issues: issues.filter(([bit]) => (row.Issues & bit) !== 0).map(([, name]) => name),
        in_links: row.InLinks,
      }));
    },
  }),
  url_info: read({
    args: z.strictObject({ site, url: address }),
    capability,
    async run(context, { site: siteUrl, url }): Promise<IndexState> {
      try {
        const info = await ask(
          context,
          'GetUrlInfo',
          { siteUrl, url: quoted(url) },
          urlInfoSchema.nullable(),
        );
        if (info === null) return unknownPage;
        const { HttpStatus: status, LastCrawledDate: last_crawled_at } = info;
        return {
          has_page: info.IsPage && last_crawled_at !== null && status >= 200 && status < 300,
          http_status: status === 0 ? null : status,
          discovered_at: info.DiscoveryDate,
          last_crawled_at,
          document_bytes: info.DocumentSize,
          anchor_count: info.AnchorCount,
        };
      } catch (error) {
        if (isConnectorError(error, 'not_found') && error.code === nothingFound) return unknownPage;
        throw error;
      }
    },
  }),
};

// --------------------------------------------------------------------------------------------------- links

const pageOfLinks = {
  cursor: pageCursor,
  most_pages: z.int().min(1).max(100).default(20),
};

/** Bing counts its pages from 0. */
async function links<Item>(
  { cursor, most_pages }: { cursor: number | null; most_pages: number },
  one: (page: number) => Promise<{ items: Item[]; pages: number }>,
): Promise<{ items: Item[]; next_cursor: string | null }> {
  const { items, next } = await readPages<Item, number>({
    provider: 'bing_webmaster',
    from: cursor,
    most_pages,
    async page(from) {
      const page = from ?? 0;
      const { items: found, pages } = await one(page);
      return { items: found, next: page + 1 < pages ? page + 1 : null };
    },
  });
  return { items, next_cursor: nextPageCursor(next) };
}

const linkReads = {
  linked_pages: read({
    args: z.strictObject({ site, ...pageOfLinks }),
    capability,
    run: (context, { site: siteUrl, ...pages }) =>
      links(pages, async (page) => {
        const answer = await ask(
          context,
          'GetLinkCounts',
          { siteUrl, page },
          z
            .object({ Links: listOf(z.object({ Url: z.string(), Count: count })), TotalPages: count })
            .nullable(),
        );
        const { Links, TotalPages } = answer ?? { Links: [], TotalPages: 0 };
        return {
          items: Links.map(({ Url: url, Count: links }) => ({ url, links })),
          pages: TotalPages,
        };
      }),
  }),
  links_to: read({
    args: z.strictObject({ site, url: address, ...pageOfLinks }),
    capability,
    run: (context, { site: siteUrl, url, ...pages }) =>
      links(pages, async (page) => {
        const answer = await ask(
          context,
          'GetUrlLinks',
          { siteUrl, link: quoted(url), page },
          z
            .object({
              Details: listOf(z.object({ Url: z.string(), AnchorText: z.string().nullable() })),
              TotalPages: count,
            })
            .nullable(),
        );
        const { Details, TotalPages } = answer ?? { Details: [], TotalPages: 0 };
        return {
          items: Details.map(({ Url: from_url, AnchorText: anchor_text }) => ({ from_url, anchor_text })),
          pages: TotalPages,
        };
      }),
  }),
};

// ------------------------------------------------------------------------------------------------ keywords

const market = {
  /** ISO 3166, such as `us`. */
  country: z
    .string()
    .regex(/^[a-z]{2}$/i)
    .transform((given) => given.toLowerCase()),
  /** A language with its country, such as `en-US`. */
  language: z.string().regex(/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i),
};

const volume = { Impressions: count, BroadImpressions: count };

/** Weeks, oldest first. Empty when Bing has too little of it. */
async function weeksOf(
  context: ConnectorContext,
  keyword: string,
  { country, language }: { country: string; language: string },
) {
  const rows = await ask(
    context,
    'GetKeywordStats',
    { q: keyword, country, language },
    listOf(z.object({ Date: bingDay, ...volume })),
  );
  return within(
    rows.map((row) => ({
      date: row.Date,
      impressions: row.Impressions,
      broad_impressions: row.BroadImpressions,
    })),
    {},
  );
}

/** The cheapest call that shows whether the keyword methods work for this key. */
export const tryKeywords = (context: ConnectorContext) =>
  weeksOf(context, 'search', { country: 'us', language: 'en-US' });

const keywordReads = {
  /** Bing takes one keyword at a time, so a batch is as many calls. */
  keyword_volumes: read({
    args: z.strictObject({ keywords: z.array(words).min(1).max(100), ...market }),
    capability: 'keywords.read',
    async run(context, { keywords, ...of }) {
      const found = [];
      for (const keyword of new Set(keywords)) {
        found.push({ keyword, weeks: await weeksOf(context, keyword, of) });
      }
      return found;
    },
  }),
  related_keywords: read({
    args: z.strictObject({ keyword: words, ...market, from: z.iso.date(), to: z.iso.date() }),
    capability: 'keywords.read',
    async run(context, { keyword, country, language, from, to }) {
      const rows = await ask(
        context,
        'GetRelatedKeywords',
        { q: keyword, country, language, startDate: from, endDate: to },
        listOf(z.object({ Query: z.string(), ...volume })),
      );
      return rows.map((row) => ({
        keyword: row.Query,
        impressions: row.Impressions,
        broad_impressions: row.BroadImpressions,
      }));
    },
  }),
};

export const reads = { ...trafficReads, ...crawlReads, ...linkReads, ...keywordReads };
