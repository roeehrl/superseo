/** Which addresses are pages of the product's site, and in which form each is kept. Chapter 09 sections 3 and 4. */

/** What names the visit and not the page. */
const tracking = /^(?:utm_.+|gclid|fbclid|msclkid|mc_[ce]id|igsh|ref_src)$/i;
/** Files that are no page of their own. */
const noPage =
  /\.(?:7z|avi|avif|bmp|css|csv|deb|dmg|docx?|eot|exe|gif|gz|ico|iso|jpe?g|js|json|m4a|map|mjs|mov|mp[34]|msi|ogg|otf|pdf|pkg|png|pptx?|rar|rpm|svg|tar|tgz|tiff?|ttf|wasm|wav|webm|webp|woff2?|xlsx?|xml|zip)$/i;

/**
 * The address in the form of `site_pages.url`: as the site and the search engines write it, so with its slash at the
 * end, and without what is after `#` and what counts the visit. Null: it is no page of the web.
 */
export function pageAddress(href: string, base?: string): string | null {
  const url = URL.parse(href.trim(), base);
  if (url === null || !['http:', 'https:'].includes(url.protocol)) return null;
  if (url.username !== '' || url.password !== '') return null;
  url.hash = '';
  for (const name of [...url.searchParams.keys()]) if (tracking.test(name)) url.searchParams.delete(name);
  return url.href;
}

export const isPageLike = (address: string): boolean => !noPage.test(new URL(address).pathname);

/** What belongs to a source: its hosts, and the folder that its address names. */
export interface Site {
  readonly hosts: readonly string[];
  /** `/`, or the path that the source's address ends in: a product can live in a part of a site. */
  readonly folder: string;
}

/** The way in, and no part of the site: `/home`, `/index.html`, `/en`. */
const entrance = /^\/(?:home|index|welcome|[a-z]{2}(?:-[a-z]{2})?|[^/]*\.[a-z]{2,5})$/i;

export function siteOf(address: string, landed: string): Site {
  const { host, pathname } = new URL(address);
  const named = pathname.replace(/\/+$/, '');
  const folder = entrance.test(named) ? '' : named;
  return { hosts: [...new Set([host, new URL(landed).host])], folder: folder === '' ? '/' : folder };
}

export function isOfSite({ hosts, folder }: Site, address: string): boolean {
  const { host, pathname } = new URL(address);
  if (!hosts.includes(host)) return false;
  return folder === '/' || pathname === folder || pathname.startsWith(`${folder}/`);
}

export type PageKind =
  'home' | 'product' | 'guide' | 'comparison' | 'tool' | 'docs' | 'glossary' | 'set_member' | 'other';

const languagePart = /^[a-z]{2}(?:[-_][a-z]{2,4})?$/i;
/** The parts of the path without the language that some sites put before them. */
function partsOf(address: string): string[] {
  const { pathname } = new URL(address);
  const parts = pathname.split('/').filter((part) => part !== '');
  return parts[0] !== undefined && languagePart.test(parts[0]) ? parts.slice(1) : parts;
}

const kinds: readonly (readonly [PageKind, RegExp])[] = [
  ['docs', /^(?:docs?|documentation|manual|api|reference|help|support)$/],
  ['glossary', /^(?:glossary|terms-explained|dictionary)$/],
  ['comparison', /^(?:compare|comparisons?|alternatives?|vs)$|(?:^|-)(?:vs|versus|alternatives?)(?:-|$)/],
  ['tool', /^(?:tools?|calculators?|generators?|converters?)$|-(?:calculator|generator|converter|checker)$/],
  ['guide', /^(?:blog|guides?|learn|tutorials?|how-to|articles?|resources)$|^how-to-/],
  ['product', /^(?:products?|features?|pricing|plans|download|integrations?|use-cases?|solutions?)$/],
];

/** What a page is by its address. `source.page_update` corrects it, and what a person said stands. */
export function kindOf(address: string, site: Site): PageKind {
  const { host } = new URL(address);
  if (/^docs?\./.test(host)) return 'docs';
  const parts = partsOf(address).map((part) => part.toLowerCase());
  const { pathname } = new URL(address);
  if (parts.length === 0 || entrance.test(pathname) || pathname.replace(/\/+$/, '') === site.folder)
    return 'home';
  for (const [kind, pattern] of kinds) if (parts.some((part) => pattern.test(part))) return kind;
  return 'other';
}

export interface PageOfTemplate {
  readonly url: string;
  readonly kind: string;
  readonly page_set_id: string | null;
}

/**
 * The template that a page is built from, by what the platform can see: its set, or its kind with the folder it lies
 * in. `guide /blog/*` stands for every article of a blog.
 */
export function templateOf({ url, kind, page_set_id }: PageOfTemplate): string {
  if (page_set_id !== null) return `set ${page_set_id}`;
  if (kind === 'home') return 'home /';
  const folder = partsOf(url).slice(0, -1).join('/');
  return `${kind} /${folder === '' ? '' : `${folder}/`}*`;
}

/** One page of each template, the templates with the most pages first. The pages are given in a lasting order. */
export function oneOfEach<Page extends PageOfTemplate>(
  pages: readonly Page[],
  most: number,
): { readonly template: string; readonly page: Page }[] {
  const found = new Map<string, { page: Page; count: number }>();
  for (const page of pages) {
    const template = templateOf(page);
    const known = found.get(template);
    if (known === undefined) found.set(template, { page, count: 1 });
    else known.count += 1;
  }
  return [...found]
    .sort(([a, one], [b, two]) => Number(b === 'home /') - Number(a === 'home /') || two.count - one.count)
    .slice(0, most)
    .map(([template, { page }]) => ({ template, page }));
}

/** The same for every way of writing one address: with a slash at its end or without, with `www` or without. */
export function samePage(address: string): string {
  const { host, pathname, search } = new URL(address);
  const path = pathname.replace(/\/index\.(?:html?|php)$/i, '').replace(/\/+$/, '');
  return `${host.replace(/^www\./, '')}${path}${search}`;
}
