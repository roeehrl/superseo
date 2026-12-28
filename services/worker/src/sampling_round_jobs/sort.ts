/**
 * What kind of page a cited source is, which place of the rulebook it belongs to, and the way into it. Chapter 10
 * section 5.3. It goes by the address, the title and the rulebook. What none of them tells stays `other`, with no way
 * in, and is not guessed at.
 */
import { sql } from 'kysely';
import { plain } from './names.ts';
import { type OrgCall, orgOf } from './rounds.ts';

export type SourceKind =
  | 'own_page'
  | 'review_directory'
  | 'community_thread'
  | 'comparison_article'
  | 'list_article'
  | 'news'
  | 'documentation'
  | 'video'
  | 'store_page'
  | 'other_product'
  | 'other';
export type WayIn = 'form' | 'author' | 'thread' | 'pull_request' | 'ours' | 'none';
export interface Sorted {
  readonly kind: SourceKind;
  readonly way_in: WayIn;
  readonly venue_id: string | null;
}

interface Place {
  readonly id: string;
  readonly network: string;
  readonly community: string | null;
  readonly directory_kind: string | null;
  readonly url: string | null;
  readonly hosts: readonly string[];
  readonly post_route: string;
  readonly reply_route: string;
}
/** What the pages of one product are sorted by. */
export interface SortingWorld {
  readonly sites: readonly string[];
  readonly others: readonly string[];
  readonly places: readonly Place[];
}

export const bareHost = (address: string): string =>
  (URL.parse(address)?.hostname ?? address).toLowerCase().replace(/^www\./, '');
const isUnder = (host: string, of: string): boolean => of !== '' && (host === of || host.endsWith(`.${of}`));
const isOneOf = (host: string, all: readonly string[]): boolean => all.some((one) => isUnder(host, one));

const videos = ['youtube.com', 'youtu.be', 'vimeo.com', 'tiktok.com', 'dailymotion.com'];
const stores = [
  'apps.apple.com',
  'play.google.com',
  'chromewebstore.google.com',
  'addons.mozilla.org',
  'apps.microsoft.com',
  'microsoftedge.microsoft.com',
];
const directories = [
  'g2.com',
  'capterra.com',
  'getapp.com',
  'softwareadvice.com',
  'trustradius.com',
  'trustpilot.com',
  'producthunt.com',
  'alternativeto.net',
  'sourceforge.net',
];
const communities = [
  'reddit.com',
  'news.ycombinator.com',
  'stackoverflow.com',
  'stackexchange.com',
  'superuser.com',
  'quora.com',
  'lobste.rs',
  'indiehackers.com',
];
const newsrooms = [
  'reuters.com',
  'apnews.com',
  'bbc.com',
  'bbc.co.uk',
  'techcrunch.com',
  'theverge.com',
  'zdnet.com',
];

const comparison =
  /(?:^|[^\p{L}])(?:vs|versus|alternatives?|compared?|comparisons?|vergleich|alternativen|comparatif)(?:[^\p{L}]|$)/iu;
const list =
  /(?:^|[^\p{L}])(?:best|top[\s-]?\d+|\d+[\s-](?:best|top|great|free)|round-?up|die besten|meilleurs?|mejores|migliori|awesome)(?:[^\p{L}]|$)/iu;

function kindOf(url: string, title: string, world: SortingWorld, place: Place | null): [SourceKind, WayIn] {
  const host = bareHost(url);
  const path = URL.parse(url)?.pathname.toLowerCase() ?? '/';
  if (isOneOf(host, world.sites)) return ['own_page', 'ours'];
  if (isOneOf(host, videos)) return ['video', 'none'];
  if (isOneOf(host, stores)) return ['store_page', 'none'];
  if ((place !== null && place.directory_kind !== null) || isOneOf(host, directories)) {
    return ['review_directory', 'form'];
  }
  if (host === 'github.com' && /^\/[^/]+\/awesome[-\w]*/.test(path)) return ['list_article', 'pull_request'];
  if (isOneOf(host, communities) || (place !== null && place.community !== null)) {
    // Where the rulebook closes the place, there is no thread to answer in.
    return ['community_thread', place?.reply_route === 'none' ? 'none' : 'thread'];
  }
  const isDocs =
    /^(?:docs?|help|support|developers?|learn|wiki)\./.test(host) ||
    /\/(?:docs?|documentation|help|manual)(?:\/|$)/.test(path);
  const label = host.split('.').at(-2) ?? '';
  const isProduct = world.others.some(
    (name) => plain(name).replace(/[^\p{L}\p{N}]+/gu, '') === label && label !== '',
  );
  if (isDocs) return ['documentation', 'none'];
  const said = `${title} ${path.replace(/[-_/]+/g, ' ')}`;
  // A page that a product writes about itself and others has nobody to ask for a place in it.
  if (isProduct) return ['other_product', 'none'];
  if (comparison.test(said)) return ['comparison_article', 'author'];
  if (list.test(said)) return ['list_article', 'author'];
  if (isOneOf(host, newsrooms) || /^\/(?:[a-z]{2}\/)?news\//.test(path)) return ['news', 'none'];
  return ['other', 'none'];
}

/** The place of an address: the community whose page it is under, or else the network that has its host. */
function placeOf(url: string, places: readonly Place[]): Place | null {
  const host = bareHost(url);
  const own = places.filter(
    (place) =>
      isOneOf(host, place.hosts.map(bareHost)) || (place.url !== null && isUnder(host, bareHost(place.url))),
  );
  const path = `${URL.parse(url)?.pathname.toLowerCase() ?? ''}/`;
  const under = own.filter((place) => {
    if (place.community === null || place.url === null) return false;
    const at = URL.parse(place.url)?.pathname.toLowerCase().replace(/\/+$/, '') ?? '';
    return at !== '' && path.startsWith(`${at}/`);
  });
  return under[0] ?? own.find(({ community }) => community === null) ?? null;
}

export function sortSource({ url, title }: { url: string; title: string }, world: SortingWorld): Sorted {
  const place = placeOf(url, world.places);
  const [kind, way_in] = kindOf(url, title, world, place);
  return { kind, way_in, venue_id: kind === 'own_page' ? null : (place?.id ?? null) };
}

/** Every host above one, itself included: `old.reddit.com` and `reddit.com`. */
const above = (host: string): string[] => {
  const parts = host.split('.');
  return parts.slice(0, -1).map((_, at) => parts.slice(at).join('.'));
};

export async function readSortingWorld(
  call: OrgCall,
  productId: string,
  urls: readonly string[],
): Promise<SortingWorld> {
  const org_id = orgOf(call);
  const sites = await call.trx
    .selectFrom('product_sources')
    .select('url')
    .where('org_id', '=', org_id)
    .where('product_id', '=', productId)
    .where('kind', '=', 'site')
    .where('removed_at', 'is', null)
    .where('url', 'is not', null)
    .execute();
  const others = await call.trx
    .selectFrom('named_products')
    .select(['name', 'aliases'])
    .where('org_id', '=', org_id)
    .where('product_id', '=', productId)
    .where('is_ours', '=', false)
    .execute();
  const bare = [...new Set(urls.flatMap((url) => above(bareHost(url))))];
  const hosts = [...bare, ...bare.map((host) => `www.${host}`)];
  const { rows: places } = await sql<Place>`
    select id, network, community, directory_kind, url, hosts, post_route, reply_route from venues
    where hosts && ${hosts}::text[]
      or lower(split_part(split_part(coalesce(url, ''), '://', 2), '/', 1)) = any(${hosts}::text[])
    order by created_at, id`.execute(call.trx);
  return {
    sites: sites.flatMap(({ url }) => (url === null ? [] : [bareHost(url)])),
    others: others.flatMap(({ name, aliases }) => [name, ...aliases]),
    places,
  };
}
