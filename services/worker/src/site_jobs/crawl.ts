/**
 * The crawl of a product's own site. Chapter 09 sections 3 and 4. Once a week it reads every page, from the sitemap,
 * the home page and the links between them. On the days between it reads the pages that are new or that the sitemap
 * calls changed.
 *
 * A site of any size is read in slices: the fetcher gives an organization 60 pages a minute, a slice takes three
 * quarters of them, and the job comes back for the next. Where it stands is a file (src/site_jobs/store.ts), which is
 * written last. So a slice that was cut is read once more and changes nothing twice.
 *
 * What a site does not say is never held against its pages: one that is down, slow or closed to the platform ends the
 * crawl, and no page is marked. A page is retired only by a whole crawl that found it gone twice, an hour apart.
 */

import type { FetchedPage } from '@superseo/api/domain/browser/fetcher';
import { isMarkup } from '@superseo/api/domain/browser/page-text';
import { markRead } from '@superseo/api/sources';
import type { JobContext } from '../context.ts';
import { GiveUpError, type Later, later } from '../define.ts';
import { isLater, mayCrawl, readWhole, rulesFor, withSession } from '../reading/index.ts';
import { isOfSite, isPageLike, oneOfEach, pageAddress, samePage, siteOf } from './address.ts';
import { fetchPlain, type NoAnswer } from './fetch.ts';
import { recordCrawlFindings } from './findings.ts';
import {
  closeInventory,
  countPages,
  type KnownRow,
  keepPages,
  type OwnSource,
  readKnown,
  readPrior,
} from './inventory.ts';
import { readMarkup } from './markup.ts';
import { readSitemap, sitemapsIn } from './sitemap.ts';
import {
  type CrawledPage,
  type CrawlState,
  type Kept,
  type Rendered,
  type Running,
  readState,
  removeParts,
  type Waiting,
  writePart,
  writeState,
} from './store.ts';

const minute = 60_000;
const hour = 60 * minute;
/** Leaves a quarter of the organization's minute to whoever else reads for it. */
const pagesOfSlice = 45;
/** A slow site ends a slice before its pages do. */
const sliceLastsMs = 5 * minute;
/** A week between two whole crawls, less the hours by which a night can be earlier than the last. */
const wholeAgainAfterMs = 7 * 24 * hour - 6 * hour;
/** The job of one night that runs twice finds its work done. */
const sameNightMs = 12 * hour;
/** A crawl that was left standing is not taken up any more: what it knows is old. */
const abandonedAfterMs = 20 * hour;
/** Beyond this a site makes its addresses up, as a calendar or a filter does. */
const addressesMost = 10_000;
const variantsMost = 50;
const sitemapsMost = 50;
const templatesMost = 40;
/** After so many addresses in a row without an answer the site is down, and not its pages. */
const silentMost = 5;
const pausesMost = 6;
const siteAsksPauseMs = 10 * minute;
const goneAgainAfterMs = hour;
/** A day ends twelve hours later in the last place on earth than it does in UTC. */
const dayEndsAfterMs = 36 * hour;
const renderedTextMost = 50_000;

class SiteDownError extends Error {
  override name = 'SiteDownError';
}
/** The site does not let the platform in, or is not where its source says. Trying again today changes nothing. */
const closed = (why: string): GiveUpError => new GiveUpError(why);

export interface SiteSource extends OwnSource {
  readonly url: string;
}

interface Crawling {
  readonly ctx: JobContext;
  readonly source: SiteSource;
  readonly kept: Kept | null;
  running: Running;
  readonly known: readonly KnownRow[];
  readonly knownPages: ReadonlyMap<string, KnownRow>;
  readonly seen: Set<string>;
  readonly variants: Map<string, number>;
  /** What this slice fetched, sitemaps and robots.txt among them. */
  fetches: number;
  readonly from: number;
}

const inMs = (ctx: JobContext, ms: number) => new Date(ctx.clock.now().getTime() + ms);
const bareHost = (host: string): string => host.toLowerCase().replace(/^www\./, '');
const isOwnHost = (hosts: readonly string[], address: string): boolean => {
  const host = new URL(address).host.toLowerCase();
  const bare = bareHost(host);
  return hosts.some((known) => {
    const knownBare = bareHost(known);
    return bare === knownBare || host.endsWith(`.${knownBare}`) || known.toLowerCase().endsWith(`.${bare}`);
  });
};

/** The robots.txt of an address's origin, read once in a crawl. Null: the site closes everything (RFC 9309). */
async function robotsOf(at: Crawling, address: string): Promise<string | null | Later> {
  const { origin } = new URL(address);
  const known = at.running.robots[origin];
  if (known !== undefined) return known;
  at.fetches += 1;
  const page = await fetchPlain(at.ctx, at.source.org_id, `${origin}/robots.txt`);
  if (isLater(page)) return page;
  const text =
    'fault' in page
      ? null
      : page.status >= 500 || page.status === 429
        ? null
        : page.status < 300
          ? page.text
          : '';
  at.running.robots[origin] = text;
  return text;
}

async function isOpen(at: Crawling, address: string): Promise<boolean | Later> {
  const robots = await robotsOf(at, address);
  if (typeof robots !== 'string') return robots === null ? false : robots;
  return mayCrawl(rulesFor(robots), address);
}

/** Puts an address in line. Answers whether it is new to this crawl. */
function put(at: Crawling, waiting: Waiting, isFirst = false): boolean {
  const { running, seen, variants } = at;
  const { url } = waiting;
  if (seen.has(url)) return false;
  if (!isOfSite(running.site, url) || !isPageLike(url)) return false;
  const { origin, pathname, search } = new URL(url);
  const path = `${origin}${pathname}`;
  const count = variants.get(path) ?? 0;
  if (seen.size >= addressesMost || (search !== '' && count >= variantsMost)) {
    running.is_cut = true;
    return false;
  }
  seen.add(url);
  variants.set(path, count + 1);
  if (isFirst) running.waiting.unshift(waiting);
  else running.waiting.push(waiting);
  return true;
}

/**
 * The last moment at which the page may have changed by what its sitemap says. Most sitemaps give a day and no time, in
 * a zone that they do not name, so a page that was read on that day can have changed after it.
 */
const lastChangeOf = (lastmod: string): number =>
  Date.parse(lastmod) + (/T00:00:00(?:\.0+)?Z$/.test(lastmod) ? dayEndsAfterMs : 0);

/** An address that a link or a sitemap names. In a daily crawl only what no crawl has seen is read. */
function offer(at: Crawling, url: string, from: Partial<Waiting> = {}): void {
  const { running, kept, ctx } = at;
  if (!running.is_whole) {
    const row = at.knownPages.get(samePage(url));
    const wasSeen = row !== undefined || (keptSeen(kept).has(url) ?? false);
    const { lastmod = null } = from;
    const isNewer =
      lastmod !== null &&
      row?.state !== 'retired' &&
      Date.parse(lastmod) <= ctx.clock.now().getTime() + 24 * hour &&
      lastChangeOf(lastmod) > (row?.last_fetched_at ?? new Date(kept?.last_started_at ?? 0)).getTime();
    if (wasSeen && !isNewer) return;
  }
  put(at, { url, in_sitemap: false, lastmod: null, ...from });
}
const seenOf = new WeakMap<Kept, ReadonlySet<string>>();
function keptSeen(kept: Kept | null): ReadonlySet<string> {
  if (kept === null) return new Set();
  const known = seenOf.get(kept) ?? new Set(kept.seen);
  seenOf.set(kept, known);
  return known;
}

/** The titles of the pages that ask whether a person is there. */
const botCheck = /^\s*(?:just a moment|attention required|verify(?:ing)? (?:that )?you are|security check)/i;
const signInPath = /(?:^|[/_-])(?:log-?in|sign-?in|sso)(?:[/_.-]|$)/i;

const isTurnedAway = (status: number): boolean => [401, 403, 451].includes(status);
const asksForLess = (status: number): boolean => status === 429 || status === 503;

function pageOf(waiting: Waiting, fetched_at: Date, answer: FetchedPage | NoAnswer | 'robots'): CrawledPage {
  const { url, in_sitemap, lastmod } = waiting;
  const plain = { url, fetched_at: fetched_at.toISOString(), in_sitemap, lastmod };
  if (answer === 'robots' || 'fault' in answer) {
    const fault = answer === 'robots' ? answer : answer.fault;
    return {
      ...plain,
      status: null,
      fault,
      final_url: url,
      redirects: 0,
      content_type: null,
      bytes: 0,
      markup: null,
    };
  }
  const final_url = pageAddress(answer.url) ?? url;
  const read =
    answer.status === 200 && isMarkup(answer.content_type) ? readMarkup(answer.text, final_url) : null;
  const isChecked = botCheck.test(read?.title ?? '');
  return {
    ...plain,
    status: answer.status,
    fault: isChecked ? 'blocked' : null,
    final_url,
    redirects: answer.redirects,
    content_type: answer.content_type,
    bytes: answer.bytes,
    markup: isChecked ? null : read,
  };
}

/** A page that another address led to is a page of its own, and is read once. */
const targetOf = (page: CrawledPage): CrawledPage => ({
  ...page,
  url: page.final_url,
  redirects: 0,
  in_sitemap: false,
  lastmod: null,
});
const isLed = (page: CrawledPage): boolean => page.redirects > 0 && page.final_url !== page.url;

/** The home page says where the site is, and whether it lets the platform in at all. */
async function begin(
  ctx: JobContext,
  source: SiteSource,
  kept: Kept | null,
  known: readonly KnownRow[],
): Promise<{ at: Crawling; pages: CrawledPage[] } | Later> {
  const now = ctx.clock.now();
  const home = pageAddress(source.url);
  if (home === null) throw closed('The address of the site cannot be read.');
  const is_whole = kept === null || now.getTime() - Date.parse(kept.started_at) >= wholeAgainAfterMs;
  const running: Running = {
    is_whole,
    started_at: now.toISOString(),
    phase: 'pages',
    site: siteOf(home, home),
    robots: {},
    sitemaps_left: [],
    sitemaps: [],
    waiting: [],
    seen: [],
    parts: [],
    gone: [],
    pauses: 0,
    changed: 0,
    is_cut: false,
    to_render: [],
  };
  const at = crawling(ctx, source, kept, running, known);
  const robots = await robotsOf(at, home);
  if (isLater(robots)) return robots;
  if (robots === null) throw new SiteDownError('The site does not say what may be read of it.');
  const pages: CrawledPage[] = [];
  const waiting = { url: home, in_sitemap: false, lastmod: null };
  at.seen.add(home);
  if (mayCrawl(rulesFor(robots), home)) {
    at.fetches += 1;
    const answer = await fetchPlain(ctx, source.org_id, home);
    if (isLater(answer)) return answer;
    if ('fault' in answer) {
      if (answer.fault === 'not_allowed') throw closed(answer.detail);
      throw new SiteDownError(answer.detail);
    }
    if (isTurnedAway(answer.status)) {
      throw closed(`The site turned the platform away with ${answer.status}.`);
    }
    if (answer.status >= 400) throw new SiteDownError(`The site answered ${answer.status}.`);
    const landed = new URL(answer.url).host;
    const own = new URL(home).host;
    if (!isOwnHost([own], answer.url)) throw closed(`The site leads to another one, ${landed}.`);
    running.site = siteOf(home, answer.url);
    const page = pageOf(waiting, ctx.clock.now(), answer);
    if (page.fault === 'blocked') throw closed('The site asks whether a person is there.');
    at.seen.add(page.final_url);
    if (isLed(page)) pages.push({ ...page, markup: null }, targetOf(page));
    else pages.push(page);
  }
  // What is known comes first: a page that is gone is named by no sitemap and by no link.
  if (is_whole) {
    for (const { url, state } of known) {
      if (state === 'retired' || !URL.canParse(url)) continue;
      const isHome = pages.some((page) => samePage(page.final_url) === samePage(url));
      if (!isHome) put(at, { url, in_sitemap: false, lastmod: null });
    }
  }
  const { origin } = new URL(home);
  const named = sitemapsIn(robots);
  running.sitemaps_left = named.length > 0 ? named : [`${origin}/sitemap.xml`];
  for (const page of pages) follow(at, page);
  return { at, pages };
}

function crawling(
  ctx: JobContext,
  source: SiteSource,
  kept: Kept | null,
  running: Running,
  known: readonly KnownRow[],
): Crawling {
  const variants = new Map<string, number>();
  for (const url of running.seen) {
    const { origin, pathname } = new URL(url);
    variants.set(`${origin}${pathname}`, (variants.get(`${origin}${pathname}`) ?? 0) + 1);
  }
  return {
    ctx,
    source,
    kept,
    running,
    known,
    knownPages: new Map(
      known.flatMap((row) => (URL.canParse(row.url) ? [[samePage(row.url), row] as const] : [])),
    ),
    seen: new Set(running.seen),
    variants,
    fetches: 0,
    from: ctx.clock.now().getTime(),
  };
}

function follow(at: Crawling, { markup }: CrawledPage): void {
  if (markup === null) return;
  for (const { url } of markup.links) offer(at, url);
  for (const url of [...markup.canonicals.slice(0, 1), ...markup.hreflang.map((one) => one.url)]) {
    offer(at, url);
  }
}

async function readOneSitemap(at: Crawling, pages: CrawledPage[]): Promise<Later | undefined> {
  const { running, ctx, source } = at;
  const [url] = running.sitemaps_left;
  if (url === undefined) return undefined;
  at.fetches += 1;
  const answer = await fetchPlain(ctx, source.org_id, url);
  if (isLater(answer)) return answer;
  running.sitemaps_left.shift();
  if ('fault' in answer || answer.status !== 200) {
    const error = 'fault' in answer ? answer.detail : `The site answered ${answer.status}`;
    running.sitemaps.push({ url, pages: 0, error });
    return undefined;
  }
  const { sitemaps, pages: listed, error } = readSitemap(answer.text);
  running.sitemaps.push({ url, pages: listed.length, error });
  const known = new Set([...running.sitemaps.map((one) => one.url), ...running.sitemaps_left]);
  for (const more of sitemaps) {
    const parsed = URL.parse(more, url);
    if (parsed === null || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) continue;
    if (!isOwnHost(running.site.hosts, parsed.href)) continue;
    const address = parsed.href;
    if (known.has(address)) continue;
    if (known.size >= sitemapsMost) {
      running.is_cut = true;
      break;
    }
    known.add(address);
    running.sitemaps_left.push(address);
  }
  const waiting = new Map(running.waiting.map((one) => [one.url, one]));
  const read = new Map(pages.map((page) => [page.url, page]));
  for (const { url: named, lastmod } of listed) {
    const address = pageAddress(named);
    if (address === null) continue;
    const inLine = waiting.get(address) ?? read.get(address);
    // A known page or a link put it in line before its sitemap was read.
    if (inLine !== undefined) Object.assign(inLine, { in_sitemap: true, lastmod });
    else offer(at, address, { in_sitemap: true, lastmod });
  }
  return undefined;
}

/** Why a known page is no page any more, or null. The home page is where a visitor is sent, and stays. */
function goneBecause(row: KnownRow, { site }: Running, page: CrawledPage): string | null {
  if (page.status === 404 || page.status === 410) return `The site answered ${page.status}`;
  if (row.kind === 'home' || page.redirects === 0 || page.status !== 200) return null;
  if (!isOfSite(site, page.final_url) || samePage(page.final_url) === samePage(row.url)) return null;
  if (signInPath.test(new URL(page.final_url).pathname)) return null;
  return `It leads to ${page.final_url}`;
}

/** Reads until the slice is full, the line is empty, or the site or the fetcher asks to wait. */
async function readSlice(at: Crawling, pages: CrawledPage[]): Promise<Later | undefined> {
  const { ctx, source, running } = at;
  const silent: Waiting[] = [];
  while (running.sitemaps_left.length > 0 || running.waiting.length > 0) {
    const isLong = ctx.clock.now().getTime() - at.from >= sliceLastsMs;
    if (at.fetches >= pagesOfSlice || isLong || ctx.signal.aborted) {
      return later(inMs(ctx, minute), 'The rest of the site is read in the next minutes');
    }
    if (running.sitemaps_left.length > 0) {
      const wait = await readOneSitemap(at, pages);
      if (wait !== undefined) return wait;
      continue;
    }
    const [waiting] = running.waiting;
    if (waiting === undefined) break;
    const open = await isOpen(at, waiting.url);
    if (isLater(open)) return open;
    if (!open) {
      running.waiting.shift();
      pages.push(pageOf(waiting, ctx.clock.now(), 'robots'));
      continue;
    }
    at.fetches += 1;
    const answer = await fetchPlain(ctx, source.org_id, waiting.url);
    if (isLater(answer)) return answer;
    if (!('fault' in answer) && asksForLess(answer.status)) {
      running.pauses += 1;
      if (running.pauses > pausesMost) throw closed('The site asks the platform to read less.');
      return later(inMs(ctx, siteAsksPauseMs), `The site answered ${answer.status} and is left alone`);
    }
    const page = pageOf(waiting, ctx.clock.now(), answer);
    if (page.fault === 'unreachable' || page.fault === 'timeout') {
      if (silent.length + 1 >= silentMost) {
        at.fetches += 1;
        const home = await fetchPlain(ctx, source.org_id, source.url);
        if (isLater(home)) return home;
        if ('fault' in home || home.status >= 500) {
          // They go back in line: it is the site that is down, and not they.
          const asked = new Set(silent.map(({ url }) => url));
          pages.splice(0, pages.length, ...pages.filter(({ url }) => !asked.has(url)));
          running.waiting.push(...silent);
          throw new SiteDownError('The site stopped answering.');
        }
        silent.length = 0;
      }
      running.waiting.shift();
      silent.push(waiting);
      pages.push(page);
      continue;
    }
    const mayRead =
      isLed(page) && isOfSite(running.site, page.final_url) ? await isOpen(at, page.final_url) : false;
    if (isLater(mayRead)) return mayRead;
    running.waiting.shift();
    silent.length = 0;
    running.pauses = 0;
    const row = at.knownPages.get(samePage(waiting.url));
    if (row !== undefined && row.url === waiting.url && row.state !== 'retired') {
      const why = goneBecause(row, running, page);
      if (why !== null) running.gone.push({ url: row.url, why });
    }
    if (isLed(page)) {
      const isRead = at.seen.has(page.final_url);
      pages.push({ ...page, markup: null });
      at.seen.add(page.final_url);
      if (isRead || !mayRead) continue;
      const target = targetOf(page);
      pages.push(target);
      follow(at, target);
      continue;
    }
    pages.push(page);
    follow(at, page);
  }
  return undefined;
}

/** Files, rows and then the place: whatever is cut between them is done again to the same end. */
async function keepSlice(at: Crawling, pages: readonly CrawledPage[]): Promise<void> {
  const { ctx, source, running, kept } = at;
  const { org_id, source_id } = source;
  if (pages.length > 0) {
    const prior = await readPrior(ctx, source);
    const stamped = pages.map((page) => {
      if (page.previous_content_hash !== undefined) return page;
      const before = prior.get(samePage(page.url));
      return before === undefined
        ? page
        : {
            ...page,
            previous_content_hash: before.content_hash,
            previous_lastmod: before.lastmod_declared,
          };
    });
    const n = running.parts.length;
    const key = await writePart(
      ctx.ports.files,
      org_id,
      source_id,
      { started_at: running.started_at, n },
      stamped,
    );
    running.changed += await keepPages(ctx, source, stamped, {
      site: running.site,
      started_at: new Date(running.started_at),
      is_first: kept === null,
    });
    running.parts.push(key);
  }
  running.seen = [...at.seen];
  await writeState(ctx.ports.files, org_id, source_id, { running, kept });
}

/**
 * A site that sends every visitor to one notice loses all its pages for a day. So where most of them are gone at once,
 * a page is retired when the whole crawl of the week before missed it too. The pages of another site of the product
 * say nothing about this one.
 */
function toRetire({ running: { gone, site }, known, kept }: Crawling): Running['gone'] {
  const standing = known.filter(
    ({ url, state }) => state !== 'retired' && URL.canParse(url) && isOfSite(site, url),
  ).length;
  if (gone.length < 10 || gone.length * 2 <= standing) return gone;
  const before = new Set(kept?.gone);
  return gone.filter(({ url }) => before.has(url));
}

/** One page of each template, and the templates of a site that has more than are opened. */
async function whatToRender(ctx: JobContext, source: SiteSource, site: Running['site']) {
  const standing = (await readKnown(ctx, source)).filter(
    ({ url, state }) => state !== 'retired' && URL.canParse(url) && isOfSite(site, url),
  );
  const all = oneOfEach(standing, standing.length).map(({ template, page }) => ({ template, url: page.url }));
  const leftOut = all.slice(templatesMost).map(
    (one): Rendered => ({
      ...one,
      characters: null,
      text: null,
      screenshot_key: null,
      error: `Only the ${templatesMost} templates with the most pages are opened in a browser`,
    }),
  );
  return { to_render: all.slice(0, templatesMost), leftOut };
}

/** The crawl was read to its end: what it found stands from now on. */
async function finish(at: Crawling): Promise<Kept> {
  const { ctx, source, running, kept } = at;
  const { org_id, source_id } = source;
  const now = ctx.clock.now();
  await ctx.inOrg(org_id, async (call) => {
    if (running.is_whole) await closeInventory(ctx, call, source, toRetire(at));
    const pages = await countPages(call, source);
    // The facts of the pages that changed are marked page by page, and not those of the whole site.
    await markRead({ trx: call.trx, orgId: org_id, now }, source_id, { state: 'read', learned: { pages } });
  });
  const { started_at, site, robots, sitemaps, seen, parts, is_cut } = running;
  const isBetween = !running.is_whole && kept !== null;
  const { to_render, leftOut } = running.is_whole
    ? await whatToRender(ctx, source, site)
    : { to_render: [], leftOut: [] };
  const next: Kept = isBetween
    ? {
        ...kept,
        last_started_at: started_at,
        robots: { ...kept.robots, ...robots },
        sitemaps: sitemaps.length > 0 ? sitemaps : kept.sitemaps,
        seen: [...new Set([...kept.seen, ...seen])],
        parts: [...kept.parts, ...parts],
      }
    : {
        started_at,
        ended_at: now.toISOString(),
        last_started_at: started_at,
        site,
        robots,
        sitemaps,
        seen,
        parts,
        is_cut,
        gone: running.gone.map(({ url }) => url),
        rendered: leftOut,
      };
  const left: Running | null = running.is_whole
    ? { ...running, phase: 'render', to_render, waiting: [], seen: [], parts: [], gone: [] }
    : null;
  await writeState(ctx.ports.files, org_id, source_id, { running: left, kept: next });
  if (!isBetween) {
    const pictures = (kept?.rendered ?? []).flatMap(({ screenshot_key: key }) => (key === null ? [] : [key]));
    for (const key of [...(kept?.parts ?? []), ...pictures]) {
      if (!parts.includes(key)) await ctx.ports.files.remove(key);
    }
  }
  const summary = await recordCrawlFindings(ctx, source, {
    isWhole: running.is_whole,
    auditStartedAt: new Date(started_at),
  });
  const keptWithSummary: Kept = summary === null ? next : { ...next, summary };
  if (summary !== null) {
    await writeState(ctx.ports.files, org_id, source_id, { running: left, kept: keptWithSummary });
  }
  ctx.log.info(
    {
      source_id,
      is_whole: running.is_whole,
      addresses: seen.length,
      changed: running.changed,
      gone: running.gone.length,
      is_cut,
      ...(summary === null ? {} : { summary }),
    },
    'The site was read',
  );
  return keptWithSummary;
}

/** One page of each template as a browser has it, beside its first HTML. */
async function render(
  ctx: JobContext,
  source: SiteSource,
  state: { running: Running; kept: Kept },
): Promise<Later | undefined> {
  const { org_id, product_id, source_id } = source;
  let { running, kept } = state;
  for (let one = running.to_render[0]; one !== undefined; one = running.to_render[0]) {
    const { template, url } = one;
    const read = await withSession(
      ctx,
      {
        org_id,
        product_id,
        account_id: null,
        goal: `Read ${url} as a visitor has it`.slice(0, 500),
        key: `${ctx.kind}:${source_id}:${running.started_at}:${kept.rendered.length}`,
      },
      async (session) => {
        const first = await session.read({ kind: 'open', address: url });
        if (first.wall !== null) return { text: null, screenshot_key: null, wall: first.wall };
        const screenshot_key = await session.capture(`rendered-${source_id}`);
        const { text } = await readWhole(session, first);
        return { text, screenshot_key, wall: null };
      },
    );
    if (isLater(read)) return read;
    const nothing = { template, url, characters: null, text: null, screenshot_key: null };
    let rendered: Rendered[];
    let isClosed = false;
    if ('ended' in read) {
      // What closes one page of the site to a session closes them all.
      isClosed = read.ended.reason === 'not_allowed';
      const asked = isClosed ? running.to_render : [one];
      rendered = asked.map((each) => ({ ...nothing, ...each, error: read.ended.detail }));
    } else {
      const { text, screenshot_key, wall } = read.done;
      rendered = [
        text === null
          ? { ...nothing, error: `The page asks for a person first: ${wall}` }
          : {
              template,
              url,
              characters: text.length,
              text: text.slice(0, renderedTextMost),
              screenshot_key,
              error: null,
            },
      ];
    }
    kept = { ...kept, rendered: [...kept.rendered, ...rendered] };
    running = { ...running, to_render: isClosed ? [] : running.to_render.slice(1) };
    if (isClosed) ctx.log.warn({ source_id }, 'No browser may open the pages of this site');
    await writeState(ctx.ports.files, org_id, source_id, { running, kept });
  }
  await writeState(ctx.ports.files, org_id, source_id, { running: null, kept });
  const summary = await recordCrawlFindings(ctx, source, {
    isWhole: true,
    auditStartedAt: new Date(running.started_at),
  });
  if (summary !== null) {
    await writeState(ctx.ports.files, org_id, source_id, { running: null, kept: { ...kept, summary } });
  }
  return undefined;
}

function takeUp({ running, kept }: CrawlState, now: Date): 'done' | Running | null {
  const age = (moment: string) => now.getTime() - Date.parse(moment);
  if (running !== null && age(running.started_at) < abandonedAfterMs) return running;
  if (kept !== null && age(kept.last_started_at) < sameNightMs) return 'done';
  return null;
}

/** One run of the job: a slice of the crawl, and what follows its last one. */
export async function crawlSite(ctx: JobContext, source: SiteSource): Promise<Later | undefined> {
  const { org_id, source_id } = source;
  const state = await readState(ctx.ports.files, org_id, source_id);
  const { kept } = state;
  const running = takeUp(state, ctx.clock.now());
  if (running === 'done') return undefined;
  if (running?.phase === 'render') {
    return kept === null ? undefined : render(ctx, source, { running, kept });
  }
  const known = await readKnown(ctx, source);
  let at: Crawling;
  const pages: CrawledPage[] = [];
  if (running === null) {
    const begun = await begin(ctx, source, kept, known);
    if (isLater(begun)) return begun;
    // The one before was left standing. Its pages are named by nothing once this one has its place.
    if (state.running !== null) await removeParts(ctx.ports.files, org_id, source_id, state.running);
    at = begun.at;
    pages.push(...begun.pages);
  } else at = crawling(ctx, source, kept, running, known);

  let wait: Later | undefined;
  try {
    wait = await readSlice(at, pages);
  } catch (error) {
    // What was read before the site fell silent is kept, and the next try goes on after it.
    await keepSlice(at, pages);
    throw error;
  }
  await keepSlice(at, pages);
  if (wait !== undefined) return wait;
  if (!at.kept && !(await hasPages(at))) {
    throw closed('Nothing of the site can be read. Its robots.txt closes it, or it has no page.');
  }

  const { gone, phase, is_whole } = at.running;
  if (is_whole && phase === 'pages' && gone.length > 0) {
    // A site that is being put up anew has nothing for a moment, and a retired page has no way back.
    at.running = {
      ...at.running,
      phase: 'confirm',
      waiting: gone.map(({ url }) => ({ url, in_sitemap: false, lastmod: null })),
      gone: [],
    };
    await writeState(ctx.ports.files, org_id, source_id, { running: at.running, kept });
    return later(inMs(ctx, goneAgainAfterMs), 'Pages that were not there are looked for once more');
  }
  const next = await finish(at);
  if (!is_whole) return undefined;
  const after = await readState(ctx.ports.files, org_id, source_id);
  return after.running === null ? undefined : render(ctx, source, { running: after.running, kept: next });
}

const hasPages = async ({ ctx, source }: Crawling): Promise<boolean> =>
  (await readKnown(ctx, source)).some(({ last_fetched_at }) => last_fetched_at !== null);
