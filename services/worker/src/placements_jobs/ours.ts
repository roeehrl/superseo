/**
 * What makes a post promotional. Chapter 13 section 5.5: "A placement is promotional when its text names the product
 * or carries its link."
 */
import { recognizeLink } from '@superseo/api/domain/sources/links';
import { sql } from 'kysely';
import type { WriteContext } from '../api.ts';
import type { Post } from './networks.ts';

export interface Ours {
  readonly names: readonly RegExp[];
  /** Each in the words of `placeOf`. */
  readonly places: ReadonlySet<string>;
  /** Hosts where everybody has a page. */
  readonly shared: ReadonlySet<string>;
}

/**
 * Hosts where everybody has a page and which are no place of the rulebook and no address that a source can be: there
 * an address says whose it is only with its path.
 */
const alsoShared = [
  'marketplace.visualstudio.com',
  'open-vsx.org',
  'huggingface.co',
  'plugins.jetbrains.com',
];
/** What is under these has a name of its own for each customer. `pad.notion.site` is ours and `notion.site` is not. */
const givesNames = /^(?:notion\.site|github\.io|readthedocs\.io|gitbook\.io|vercel\.app|netlify\.app)$/;
/** The part of a query that names the item: `id` on Google Play, `itemName` on the marketplace of VS Code. */
const itemNames = ['id', 'itemName'] as const;

const bareHost = (host: string): string => host.toLowerCase().replace(/^www\./, '');

/**
 * What an address points at, in one form for every way to write it: an item of a store, a repository, a page of a
 * host that many share, or a whole site. Null: a place that is nobody's, such as the front page of a store.
 */
export function placeOf(address: string, shared: ReadonlySet<string>): string | null {
  const link = recognizeLink(address);
  if (link === null) return null;
  if (link.store !== null) return `${link.store}:${link.store_item_id}`.toLowerCase();
  if (link.repository !== null) return `github.com/${link.repository}`.toLowerCase();
  const url = new URL(link.url);
  const host = bareHost(url.hostname);
  if (givesNames.test(host)) return null;
  const isShared = shared.has(host) || (link.kind === 'documents' && link.what !== 'Documentation');
  if (!isShared) return host;
  const item = itemNames.flatMap((name) => {
    const value = url.searchParams.get(name);
    return value === null ? [] : [`${name}=${value}`];
  });
  const path = url.pathname.replace(/\/+$/, '');
  if (path === '' && item.length === 0) return null;
  return `${host}${path}${item.length === 0 ? '' : `?${item.join('&')}`}`.toLowerCase();
}

export async function oursOf({ trx, orgId }: Pick<WriteContext, 'trx' | 'orgId'>): Promise<Ours> {
  const { rows } = await sql<{ names: string[]; addresses: string[]; short: string[]; hosts: string[] }>`
    select
      array(select name from products where org_id = ${orgId} and state <> 'archived') as names,
      array(
        select url from product_sources where org_id = ${orgId} and removed_at is null and url is not null
        union select 'https://github.com/' || repository from product_sources
          where org_id = ${orgId} and removed_at is null and repository is not null
        union select url from links where org_id = ${orgId} and form <> 'short'
        union select destination from links where org_id = ${orgId}
      ) as addresses,
      array(select url from links where org_id = ${orgId} and form = 'short') as short,
      array(select distinct host from venues, unnest(hosts) as host where network <> 'own_site') as hosts`.execute(
    trx,
  );
  const { names = [], addresses = [], short = [], hosts = [] } = rows[0] ?? {};
  // The short links of every customer are on one host of the platform.
  const redirects = short.flatMap((url) => (URL.canParse(url) ? [bareHost(new URL(url).hostname)] : []));
  const shared = new Set([...alsoShared, ...hosts.map(bareHost), ...redirects]);
  return {
    names: names.map((name) => {
      const said = name.trim().replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
      return new RegExp(String.raw`(?<![\p{L}\p{N}])${said}(?![\p{L}\p{N}])`, 'iu');
    }),
    places: new Set([...addresses, ...short].flatMap((url) => placeOf(url, shared) ?? [])),
    shared,
  };
}

/** An address as a person writes it, with `https://` or without. */
const addressIn =
  /(?:https?:\/\/)?(?:[\p{L}\p{N}_-]+\.)+[\p{L}][\p{L}\p{N}-]+(?::\d+)?(?:[/?#][^\s<>"'`]*)?/giu;

/** Whether an address points at one of ours, or at something under it. */
function isUnder(place: string, places: ReadonlySet<string>): boolean {
  if (places.has(place)) return true;
  if (place.includes('/')) return [...places].some((one) => one.includes('/') && place.startsWith(`${one}/`));
  // A site is ours with every name under it.
  return !place.includes(':') && [...places].some((one) => place.endsWith(`.${one}`));
}

export function isPromotional(post: Pick<Post, 'title' | 'text' | 'links'>, ours: Ours): boolean {
  const said = `${post.title}\n${post.text}`;
  if (ours.names.some((name) => name.test(said))) return true;
  const written = (said.match(addressIn) ?? []).map((one) => one.replace(/[.,;:!?)\]}*_]+$/, ''));
  return [...written, ...post.links].some((address) => {
    const place = placeOf(address, ours.shared);
    return place !== null && isUnder(place, ours.places);
  });
}
