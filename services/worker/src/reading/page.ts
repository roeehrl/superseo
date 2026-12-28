/**
 * One page of the open web, as a stranger sees it. Chapter 04 section 7.1, chapter 19 section 10 and chapter 24
 * sections 10 and 14. It is fetched plainly first, and opened in a browser only where the fetched page is nothing
 * without one and the caller names the place or the task that lets a session open it.
 *
 * Whose limits a read counts against is said here and nowhere else: a page is one of the 60 a minute of the
 * organization that is named, and a job of the platform, which names none, has 60 a minute of its own. Every host has
 * one request a second, whoever asks.
 */
import { createHash } from 'node:crypto';
import type { FetchedPage, PageFetcher } from '@superseo/api/domain/browser/fetcher';
import { isMarkup, textOfPage } from '@superseo/api/domain/browser/page-text';
import { RefusedError } from '@superseo/api-contract/ops';
import type { JobContext } from '../context.ts';
import { type Later, later } from '../define.ts';
import { mayCrawl, rulesFor } from './robots.ts';
import { isLater, withSession } from './session.ts';

/** Text from outside with where it came from, in the form of `ctx.outside` and of an outside block of a prompt. */
export interface FromOutside {
  readonly from: string;
  readonly source: string;
  readonly read_at: Date;
  readonly text: string;
}

export interface PageToRead {
  /** Null: a job of the platform. It never opens a browser. */
  readonly org_id: string | null;
  readonly url: string;
  /** Lets a session open the page: the place that it belongs to, or the task that names it. */
  readonly browser?: {
    readonly product_id: string | null;
    readonly venue_id?: string;
    readonly task_id?: string;
    /** As `key` of `withSession`. */
    readonly key: string;
  };
}

export interface ReadPage {
  readonly ok: true;
  readonly by: 'fetch' | 'browser';
  /** Where the redirects ended. */
  readonly url: string;
  readonly status: number;
  readonly content_type: string;
  readonly title: string | null;
  /** The address that the page says is its own. */
  readonly canonical: string | null;
  /** What a reader sees. By the browser it is the page as an accessibility tree. */
  readonly text: FromOutside;
  /** As it came, with its markup. Null by the browser. */
  readonly markup: string | null;
  /** Of `text`: two readings with one hash say the same. */
  readonly content_hash: string;
  /** A picture in the file store. Null when no browser was needed. */
  readonly screenshot_key: string | null;
}
export interface UnreadPage {
  readonly ok: false;
  readonly reason: /** The site turns the platform away: a bot check, a refusal, or too many requests. */
    | 'blocked'
    | 'login_wall'
    /** Its robots.txt closes it to the platform's fetcher. */
    | 'robots'
    | 'not_found'
    | 'timeout'
    /** The site did not answer, or answered with a fault of its own. */
    | 'unreachable'
    /** It is nothing without a browser, and no place or task was named that lets one open it. */
    | 'needs_browser'
    /** It is no text, is larger than 10 MB, or its address may not be opened. */
    | 'not_allowed';
  readonly detail: string;
  readonly status: number | null;
}

const perPlatform = 'platform';

function fetcherOf({ ports }: JobContext): PageFetcher {
  const { fetch } = ports.browser as Partial<{ fetch: PageFetcher }>;
  if (fetch === undefined) throw new Error('The port browser has no fetcher');
  return fetch;
}

/** The robots.txt of each site, read once in a run of a job however many of its pages are read. */
const readInThisRun = new WeakMap<JobContext, Map<string, Promise<string | 'closed' | Later>>>();

/** An answer in the 400s closes nothing. A site that cannot say what it closes closes everything (RFC 9309). */
async function robotsOf(ctx: JobContext, who: string, origin: string): Promise<string | 'closed' | Later> {
  const known = readInThisRun.get(ctx) ?? new Map<string, Promise<string | 'closed' | Later>>();
  readInThisRun.set(ctx, known);
  const read = async () => {
    const page = await fetchPage(ctx, who, `${origin}/robots.txt`);
    if ('later' in page) return page;
    if ('reason' in page) return page.reason === 'not_allowed' ? '' : 'closed';
    if (page.status >= 500) return 'closed';
    return page.status < 300 ? page.text : '';
  };
  const asked = known.get(origin) ?? read();
  known.set(origin, asked);
  return asked;
}

async function fetchPage(
  ctx: JobContext,
  who: string,
  url: string,
): Promise<FetchedPage | UnreadPage | Later> {
  try {
    return await fetcherOf(ctx)({ org_id: who, url });
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    const { reason, next } = error.refusal;
    if (next?.retry_at !== undefined) return later(new Date(next.retry_at), error.message);
    const isLarge = reason === 'limit' && error.message.includes('larger than');
    const why =
      reason === 'state' ? 'unreachable' : reason === 'limit' && !isLarge ? 'timeout' : 'not_allowed';
    return { ok: false, reason: why, detail: error.message, status: null };
  }
}

const signInPath = /(?:^|[/_-])(?:log-?in|sign-?in|sso|session\/new|accounts?\/login)(?:[/_.-]|$)/i;
/** The words of the pages that ask whether a person is there. */
const botCheck =
  /just a moment\.\.\.|attention required|verify(?:ing)? (?:that )?you are (?:a )?human|checking your browser|unusual traffic from your|complete the captcha/i;
/** Below this many characters a page of scripts has said nothing yet. */
const littleText = 200;

const attribute = (tag: string, name: string): string | null => {
  const found = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return found === null ? null : (found[1] ?? found[2] ?? found[3] ?? '').trim();
};

function canonicalOf(markup: string, url: string): string | null {
  for (const [tag] of markup.matchAll(/<link\b[^>]*>/gi)) {
    if (!/\bcanonical\b/i.test(attribute(tag, 'rel') ?? '')) continue;
    const href = attribute(tag, 'href');
    if (href) return URL.parse(href.replaceAll('&amp;', '&'), url)?.href ?? null;
  }
  return null;
}

const hashOf = (text: string): string => createHash('sha256').update(text).digest('hex');

/** Reads one page, or says why it could not. A `Later` is for the runner: too many pages were read just now. */
export async function readPage(ctx: JobContext, asked: PageToRead): Promise<ReadPage | UnreadPage | Later> {
  const who = asked.org_id ?? perPlatform;
  const address = URL.parse(asked.url);
  const no = (reason: UnreadPage['reason'], detail: string, status: number | null = null): UnreadPage => ({
    ok: false,
    reason,
    detail,
    status,
  });
  if (address === null) return no('not_allowed', 'This address cannot be read.');
  const robots = await robotsOf(ctx, who, address.origin);
  if (typeof robots !== 'string') return robots;
  if (robots === 'closed') return no('unreachable', 'The site does not say what may be read of it.');
  if (!mayCrawl(rulesFor(robots), address.href)) {
    return no('robots', 'The robots.txt of the site closes this page to the platform.');
  }

  const page = await fetchPage(ctx, who, address.href);
  if ('later' in page) return page;
  if ('reason' in page) return page;
  const { status, url, content_type, text: came } = page;
  if (status === 404 || status === 410) return no('not_found', `The site answered ${status}.`, status);
  const text = isMarkup(content_type) ? textOfPage(came) : came;
  const isShort = text.length < littleText;
  const isSignIn =
    status === 401 ||
    (signInPath.test(new URL(url).pathname) && !signInPath.test(address.pathname)) ||
    (isShort && /<input\b[^>]*type\s*=\s*["']?password/i.test(came));
  if (isSignIn) return no('login_wall', 'The site shows this page to its members alone.', status);
  const isChecked = botCheck.test(text.slice(0, 2_000)) && text.length < 1_500;
  const isTurnedAway = [403, 429, 451].includes(status) || (status === 503 && isChecked) || isChecked;
  if (status >= 400 && !isTurnedAway) return no('unreachable', `The site answered ${status}.`, status);
  const needsScripts = isMarkup(content_type) && isShort && /<script\b/i.test(came);

  if (isTurnedAway || needsScripts) {
    const opened = await openPage(ctx, asked, address.href);
    if (opened !== null) return opened;
    return isTurnedAway
      ? no('blocked', `The site turned the platform away with ${status}.`, status)
      : no('needs_browser', 'The page is made by scripts, and says nothing without a browser.', status);
  }
  const title = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(came)?.[1];
  return {
    ok: true,
    by: 'fetch',
    url,
    status,
    content_type,
    title: title === undefined ? null : textOfPage(title) || null,
    canonical: isMarkup(content_type) ? canonicalOf(came, url) : null,
    text: { from: new URL(url).hostname, source: url, read_at: ctx.clock.now(), text },
    markup: came,
    content_hash: hashOf(text),
    screenshot_key: null,
  };
}

/** The same page in an open-web session. Null where the caller named nothing that lets a session open it. */
async function openPage(
  ctx: JobContext,
  { org_id, browser }: PageToRead,
  address: string,
): Promise<ReadPage | UnreadPage | Later | null> {
  if (org_id === null || browser === undefined) return null;
  const read = await withSession(
    ctx,
    { org_id, account_id: null, goal: `Read ${address}`.slice(0, 500), ...browser },
    async (session) => {
      const page = await session.read({ kind: 'open', address });
      const isOpen = page.wall === null;
      return { page, screenshot_key: isOpen ? await session.capture(hashOf(address).slice(0, 16)) : null };
    },
  );
  if (isLater(read)) return read;
  const no = (reason: UnreadPage['reason'], detail: string): UnreadPage => ({
    ok: false,
    reason,
    detail,
    status: null,
  });
  if ('ended' in read) {
    const { reason, detail } = read.ended;
    return no(
      reason === 'nobody_came' ? 'blocked' : reason === 'not_allowed' ? 'not_allowed' : 'unreachable',
      detail,
    );
  }
  const { page, screenshot_key } = read.done;
  if (page.wall === 'captcha') return no('blocked', 'The site asks whether a person is there.');
  if (page.wall !== null) return no('login_wall', 'The site asks for a sign-in or a consent first.');
  const [title = '', ...tree] = page.text.split('\n');
  return {
    ok: true,
    by: 'browser',
    url: page.url,
    status: 200,
    content_type: 'text/html',
    title: title || null,
    canonical: null,
    text: {
      from: new URL(page.url).hostname,
      source: page.url,
      read_at: ctx.clock.now(),
      text: page.text,
    },
    markup: null,
    content_hash: hashOf(tree.join('\n').trim()),
    screenshot_key,
  };
}
