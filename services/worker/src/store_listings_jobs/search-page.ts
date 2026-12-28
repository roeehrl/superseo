/**
 * The search of Google Play and of the Chrome Web Store, read from the accessibility tree of the open-web browser.
 * Chapter 11 section 4.3. A result is a link to the page of an app, and the store may link the same app more than once.
 */
import type { Store } from './source.ts';

/** What changes when the way of reading does. */
export const searchPageVersion = 'store-tree-1';

/** The stores whose search is a public page. The App Store has none. */
export type SearchedStore = Exclude<Store, 'app_store'>;
export const isSearched = (store: Store): store is SearchedStore => store !== 'app_store';

interface Asked {
  readonly text: string;
  readonly language: string;
  readonly country: string;
}

const pages = {
  google_play: {
    host: 'play.google.com',
    address({ text, language, country }: Asked) {
      const url = new URL('https://play.google.com/store/search');
      url.searchParams.set('q', text);
      url.searchParams.set('c', 'apps');
      url.searchParams.set('hl', language);
      url.searchParams.set('gl', country.toUpperCase());
      return url.href;
    },
    isAsked: (url: URL, { text, country }: Asked) =>
      url.pathname === '/store/search' &&
      url.searchParams.get('q') === text &&
      url.searchParams.get('gl')?.toUpperCase() === country.toUpperCase(),
    itemOf: (url: URL) => (url.pathname === '/store/apps/details' ? url.searchParams.get('id') : null),
    nothing: /we couldn['’]t find anything for your search/i,
  },
  chrome_web_store: {
    host: 'chromewebstore.google.com',
    // It has one catalogue for every country, and the words of the page follow the language.
    address({ text, language }: Asked) {
      const url = new URL(`https://chromewebstore.google.com/search/${encodeURIComponent(text)}`);
      url.searchParams.set('hl', language);
      return url.href;
    },
    isAsked(url: URL, { text }: Asked) {
      const [, page, term = ''] = url.pathname.split('/');
      try {
        return page === 'search' && decodeURIComponent(term.replaceAll('+', ' ')) === text;
      } catch {
        return false;
      }
    },
    itemOf: (url: URL) => /^\/detail\/(?:[^/]+\/)?([a-p]{32})$/.exec(url.pathname)?.[1] ?? null,
    nothing: /no (?:search )?results|no items found/i,
  },
} as const;

export const searchAddress = (store: SearchedStore, asked: Asked): string => pages[store].address(asked);

/** The page still asks what was asked. A redirect to a consent or to another country does not. */
export function isSearchAsAsked(store: SearchedStore, address: string, asked: Asked): boolean {
  const url = URL.parse(address);
  return url !== null && url.hostname === pages[store].host && pages[store].isAsked(url, asked);
}

export interface FoundApp {
  readonly item_id: string;
  readonly url: string;
}

/** Over an advertisement. What stands under it is no place in the search. */
const ads = /^\s*heading\s.*"(?:sponsored|ads?)\b/i;
const heading = /^\s*heading\s/;
const linkTo = / -> (https:\/\/\S+)\s*$/;

/** The apps in the order of the page. Null: it is not the page that is known, which is no reading. */
export function readSearch(store: SearchedStore, tree: string): FoundApp[] | null {
  const page = pages[store];
  const found = new Map<string, FoundApp>();
  let isAd = false;
  for (const line of tree.split('\n')) {
    if (heading.test(line)) isAd = ads.test(line);
    if (isAd || !line.trimStart().startsWith('link ')) continue;
    const url = URL.parse(linkTo.exec(line)?.[1] ?? '');
    if (url === null || url.hostname !== page.host) continue;
    const item_id = page.itemOf(url);
    if (item_id !== null && !found.has(item_id)) found.set(item_id, { item_id, url: url.href });
  }
  if (found.size > 0) return [...found.values()];
  return page.nothing.test(tree) ? [] : null;
}
