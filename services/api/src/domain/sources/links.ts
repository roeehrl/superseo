/**
 * What a pasted link is, from its address alone: nothing here reaches out. Chapter 18a section 7.2, chapter 04
 * section 2, chapter 11 section 3, chapter 12 section 4.
 */
import type { RecognizedLink, SourceStore } from '@superseo/api-contract/ops/main/source';

/** What names the visit and not the page. */
const tracking = /^(?:utm_.+|gclid|fbclid|msclkid|mc_[ce]id|igsh|ref|ref_src|referrer)$/i;

/** The first path of a github.com address that is GitHub's own and nobody's account. */
const gitHubsOwn = new Set(
  (
    'about apps collections contact customer-stories enterprise events explore features issues login marketplace ' +
    'new notifications orgs organizations pricing pulls search security settings signup site sponsors stars team topics trending'
  ).split(' '),
);

const registries: Readonly<Record<string, string>> = {
  'npmjs.com': 'Package on npm',
  'pypi.org': 'Package on PyPI',
  'crates.io': 'Package on crates.io',
  'formulae.brew.sh': 'Homebrew formula',
  'rubygems.org': 'Package on RubyGems',
  'packagist.org': 'Package on Packagist',
  'hub.docker.com': 'Image on Docker Hub',
  'pkg.go.dev': 'Go package',
};
const docsHosts =
  /^(?:docs?|documentation|help|support|wiki|developers?)\.|(?:\.readthedocs\.io|\.gitbook\.io|^docs\.rs)$/;
const docsPaths = /^\/(?:docs?|documentation|manual|wiki)(?:\/|$)/i;
const otherGitHosts = new Set([
  'gitlab.com',
  'codeberg.org',
  'bitbucket.org',
  'git.sr.ht',
  'gist.github.com',
]);

const storeWords: Readonly<Record<SourceStore, string>> = {
  app_store: 'the App Store',
  google_play: 'Google Play',
  chrome_web_store: 'the Chrome Web Store',
};

/** The address in the one form in which it is kept, or null for text that is no address of the public web. */
export function plainAddress(text: string): string | null {
  const given = text.trim();
  const whole = /^[a-z][a-z0-9+.-]*:/i.test(given) && !/^[^/:]+:\d/.test(given) ? given : `https://${given}`;
  if (/\s/.test(whole) || !URL.canParse(whole)) return null;
  const url = new URL(whole);
  if (!['http:', 'https:'].includes(url.protocol) || url.username !== '' || url.password !== '') return null;
  // A name with a top level that is letters: no machine of a private network, and no number of one.
  if (!/^(?:[a-z0-9_-]+\.)+(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(url.hostname)) return null;
  if (/\.(?:local|localhost|internal|lan|home|arpa)$/.test(url.hostname)) return null;
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) if (tracking.test(name)) url.searchParams.delete(name);
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path}${url.search}`;
}

const nothing = { repository: null, store: null, store_item_id: null, storefront: null } as const;

/** `homebrew-tap` and `scoop-bucket` are what the package managers look for by name. */
function whatRepository(repository: string): string {
  const name = repository.split('/')[1]?.toLowerCase() ?? '';
  if (name.startsWith('homebrew-')) return 'Homebrew tap';
  if (/^scoop(?:-|$)|-scoop$|-bucket$/.test(name)) return 'Scoop bucket';
  return 'Repository';
}

export const repositoryAddress = (repository: string): string => `https://github.com/${repository}`;

export const repositoryPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\/(?!\.{1,2}$)[A-Za-z0-9._-]+$/;

const repositoryLink = (repository: string): RecognizedLink => ({
  ...nothing,
  kind: 'repository',
  what: whatRepository(repository),
  url: repositoryAddress(repository),
  read_route: 'fetch',
  repository,
});

/** The page of an item in its store, from what a source keeps of it. */
export function listingAddress(store: string, itemId: string, storefront: string | null): string | null {
  const id = encodeURIComponent(itemId);
  if (store === 'app_store') return `https://apps.apple.com/${storefront ?? 'us'}/app/id${id}`;
  if (store === 'google_play') {
    return `https://play.google.com/store/apps/details?id=${id}${storefront === null ? '' : `&gl=${storefront}`}`;
  }
  return store === 'chrome_web_store' ? `https://chromewebstore.google.com/detail/${id}` : null;
}

function listingLink(store: SourceStore, itemId: string, storefront: string | null): RecognizedLink {
  return {
    ...nothing,
    kind: 'store_listing',
    what: `Listing in ${storeWords[store]}`,
    url: listingAddress(store, itemId, storefront) ?? '',
    read_route: 'fetch',
    store,
    store_item_id: itemId,
    storefront,
  };
}

function listingOf(host: string, url: URL): RecognizedLink | null {
  if (host === 'apps.apple.com' || host === 'itunes.apple.com') {
    const [, country = null, id] = /^\/(?:([a-z]{2})\/)?app\/(?:[^/]+\/)?id(\d+)$/i.exec(url.pathname) ?? [];
    return id === undefined ? null : listingLink('app_store', id, country?.toLowerCase() ?? null);
  }
  if (host === 'play.google.com') {
    const id = url.searchParams.get('id');
    const country = url.searchParams.get('gl');
    if (url.pathname !== '/store/apps/details' || id === null || !/^[A-Za-z0-9_.]+$/.test(id)) return null;
    return listingLink(
      'google_play',
      id,
      /^[a-z]{2}$/i.test(country ?? '') ? (country?.toLowerCase() ?? null) : null,
    );
  }
  if (host === 'chromewebstore.google.com' || host === 'chrome.google.com') {
    const [, id] = /\/detail\/(?:[^/]+\/)?([a-p]{32})(?:\/|$)/.exec(url.pathname) ?? [];
    return id === undefined ? null : listingLink('chrome_web_store', id, null);
  }
  return null;
}

/** Null for text that is no address. `kind` is what a person says where the address cannot. */
export function recognizeLink(text: string): RecognizedLink | null {
  const address = plainAddress(text);
  if (address === null) return null;
  const url = new URL(address);
  const host = url.hostname.replace(/^www\./, '');
  const listing = listingOf(host, url);
  if (listing !== null) return listing;
  if (host === 'github.com' || host === 'raw.githubusercontent.com') {
    const [owner = '', name = ''] = url.pathname.slice(1).split('/');
    const repository = `${owner}/${name.replace(/\.git$/, '')}`;
    if (!gitHubsOwn.has(owner.toLowerCase()) && repositoryPattern.test(repository)) {
      return repositoryLink(repository);
    }
  }
  const page = (kind: 'site' | 'documents', what: string): RecognizedLink => ({
    ...nothing,
    kind,
    what,
    url: address,
    read_route: 'fetch',
  });
  const registry = registries[host];
  if (registry !== undefined) return page('documents', registry);
  if (host === 'github.com') return page('documents', 'Page on GitHub');
  if (otherGitHosts.has(host)) return page('documents', 'Repository on another host');
  if (docsHosts.test(host) || docsPaths.test(url.pathname)) return page('documents', 'Documentation');
  return page('site', 'Site');
}

export interface NamedSource {
  readonly kind: string;
  readonly url: string | null;
  readonly repository: string | null;
  readonly store: string | null;
}

/** The words of `recognizeLink` for a source that is stored. */
export function whatIs({ kind, url, repository, store }: NamedSource): string {
  if (kind === 'repository') return repository === null ? 'Repository' : whatRepository(repository);
  if (kind === 'store_listing') {
    return store !== null && store in storeWords
      ? `Listing in ${storeWords[store as SourceStore]}`
      : 'Store listing';
  }
  if (url === null) return 'Uploaded documents';
  if (kind === 'site') return 'Site';
  const link = recognizeLink(url);
  return link?.kind === 'documents' ? link.what : 'Documentation';
}
