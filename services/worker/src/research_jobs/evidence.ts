/**
 * Which pages can say what holds in a place. Chapter 16 section 12: "the place's own rules pages and, for an API
 * route, the provider's documents". A page that somebody else wrote is read too, and what it says waits for a person.
 *
 * On most of these sites everybody can write a page, so that a page stands on the host of the place proves nothing.
 * One counts where the entry names its address, or where the address is one that a site keeps for its rules.
 */
import type { Entry } from '@superseo/api/venues';
import type { Trx } from '@superseo/db';
import { z } from 'zod';

/** Two spellings of one address: no scheme, no `www`, no mark behind the path, no last slash. */
const spelled = (url: string): string => {
  const read = URL.parse(url);
  if (read === null) return url;
  return `${read.hostname.replace(/^www\./, '')}${read.pathname.replace(/\/+$/, '')}${read.search}`;
};
export const isSameAddress = (a: string, b: string): boolean => spelled(a) === spelled(b);

/** The documents of the providers that a place is reached through, by the network. From the adapters' own sources. */
const documents: Readonly<Record<string, readonly string[]>> = {
  app_store: [
    'developer.apple.com/app-store',
    'developer.apple.com/documentation',
    'developer.apple.com/help',
    'developer.apple.com/design',
  ],
  bluesky: ['docs.bsky.app', 'atproto.com', 'bsky.social/about'],
  chrome_web_store: ['developer.chrome.com/docs'],
  dev_to: ['developers.forem.com'],
  email: [
    'developers.google.com/workspace/gmail',
    'support.google.com/mail/answer',
    'support.google.com/a/answer',
  ],
  github: ['docs.github.com'],
  google_play: [
    'developers.google.com/android-publisher',
    'support.google.com/googleplay/android-developer/answer',
  ],
  hacker_news: ['github.com/HackerNews/API/blob/master', 'hn.algolia.com/api'],
  linkedin: ['learn.microsoft.com/en-us/linkedin', 'linkedin.com/help'],
  mastodon: ['docs.joinmastodon.org'],
  product_hunt: ['api.producthunt.com/v2/docs', 'help.producthunt.com'],
  stack_exchange: ['api.stackexchange.com/docs'],
  threads: ['developers.facebook.com/docs/threads', 'developers.facebook.com/documentation/threads'],
  x: ['docs.x.com', 'help.x.com'],
  youtube: ['developers.google.com/youtube', 'support.google.com/youtube/answer'],
};
/** Mail has no page of its own, so a check of it begins at what the largest mail service asks of a sender. */
const firstDocuments: Readonly<Record<string, readonly string[]>> = {
  email: ['https://support.google.com/mail/answer/81126'],
};

/** Here the first word of an address is the name of whoever took it, and `/rules` may be anybody's page. */
const namesFirst: ReadonlySet<string> = new Set([
  'dev_to',
  'facebook_groups',
  'github',
  'instagram',
  'medium',
  'telegram',
  'threads',
  'tiktok',
  'x',
  'youtube',
]);
/** What a site calls the pages that are its own. */
const rulesWords: ReadonlySet<string> = new Set([
  'about',
  'code-of-conduct',
  'community-guidelines',
  'conduct',
  'content-policy',
  'faq',
  'forum-rules',
  'guidelines',
  'help',
  'legal',
  'newsguidelines',
  'policies',
  'policy',
  'posting-rules',
  'rules',
  'showhn',
  'submission-guidelines',
  'terms',
  'tos',
]);
const officialParts: ReadonlySet<string> = new Set([
  'about',
  'developer',
  'developers',
  'docs',
  'help',
  'legal',
  'policies',
  'policy',
  'support',
]);

export const ruleUrls = (entry: Pick<Entry, 'rules'>): string[] =>
  z
    .array(z.unknown())
    .parse(entry.rules)
    .flatMap((rule) => z.looseObject({ source_url: z.url() }).safeParse(rule).data?.source_url ?? []);

/** Where a community stands that the entry gives no address of: `r/name`, `owner/repository`, or a server's own host. */
function communityUrls({ url, community }: Entry, networkHosts: readonly string[]): string[] {
  if (url !== null || community === null) return [];
  if (/^[\w-]+(\.[\w-]+)+$/.test(community) && networkHosts.length === 0)
    return [`https://${community}/about`];
  const [host] = networkHosts;
  if (host === undefined || !/^[\w.-]+\/[\w.-]+$/.test(community)) return [];
  const home = `https://${host}/${community}`;
  return community.startsWith('r/') ? [`${home}/about/rules`, home] : [home];
}

export interface PagesOfPlace {
  /** The addresses that a check begins with. */
  readonly own: readonly string[];
  /** Whether what a page says can change the entry, or show that it still holds. */
  counts(url: string): boolean;
}

export function pagesOfPlace(entry: Entry, networkHosts: readonly string[]): PagesOfPlace {
  const named = [
    ...(entry.url === null ? [] : [entry.url]),
    ...ruleUrls(entry),
    ...communityUrls(entry, networkHosts),
  ];
  const isApi = [entry.listen_route, entry.post_route, entry.reply_route].includes('api');
  const provider = isApi ? (documents[entry.network] ?? []) : [];
  const own = [...new Set(named.length > 0 || !isApi ? named : (firstDocuments[entry.network] ?? []))];
  const known = new Set(own.map(spelled));
  // Below its own address, for a community. The hosts of the network are everybody's there.
  const [home] = [entry.url, ...communityUrls(entry, networkHosts)].filter((url) => url !== null);
  const base =
    home === undefined || entry.community === null ? null : spelled(home).replace(/\/about\/rules$/, '');
  const hosts =
    entry.community === null
      ? [...entry.hosts, ...(entry.url === null ? [] : [URL.parse(entry.url)?.hostname ?? ''])]
          .map((host) => host.replace(/^www\./, ''))
          .filter((host) => host !== '')
      : [];

  const isRulesPage = (address: string): boolean => {
    const at = address.replace(/\?.*$/, '');
    if (base !== null) {
      if (!at.startsWith(`${base}/`)) return false;
      const below = at.slice(base.length + 1);
      // Of a repository its owner writes what stands on the main branch, and everybody writes the rest.
      if (entry.network === 'github') return /^blob\/(?:main|master|HEAD)\//.test(below);
      return isOneOf(below.split('/')[0] ?? '', rulesWords);
    }
    const [host = '', first = ''] = at.split('/');
    // help.example.com is the site's, and somebody.example.com may be a customer's of it.
    const isTheirs = hosts.some(
      (one) => host.endsWith(`.${one}`) && officialParts.has(host.slice(0, -one.length - 1)),
    );
    return isTheirs || (hosts.includes(host) && !namesFirst.has(entry.network) && isOneOf(first, rulesWords));
  };
  return {
    own,
    counts(url) {
      const address = spelled(url);
      return (
        known.has(address) ||
        isRulesPage(address) ||
        provider.some((under) => address === under || address.startsWith(`${under}/`))
      );
    },
  };
}
const isOneOf = (word: string, words: ReadonlySet<string>): boolean =>
  words.has(word.toLowerCase().replace(/\.html?$/, ''));

/** The hosts of the network that a community belongs to. */
export async function networkHostsOf(trx: Trx, { network, community }: Entry): Promise<readonly string[]> {
  if (community === null) return [];
  const row = await trx
    .selectFrom('venues')
    .select('hosts')
    .where('network', '=', network)
    .where('is_network', '=', true)
    .limit(1)
    .executeTakeFirst();
  return row?.hosts ?? [];
}
