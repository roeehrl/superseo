/**
 * The first page of Google's web results, read from the accessibility tree of the open-web browser. Chapter 09
 * sections 4 and 7. A vendor of results data that is plugged in behind the collector answers the same `ResultsPage`.
 *
 * A result is a link to another site whose name ends with the address of that site: Google writes it under each title.
 * The links beside the results, such as those of an answer box, carry a title or the name of a site alone.
 */

export interface ResultsPage {
  /** The results in their order, each address once. No advertisement is among them. */
  readonly results: readonly { readonly url: string; readonly title: string }[];
  /** Null: the page is in a language in which the heading of an AI Overview is not known. */
  readonly ai_overview_shown: boolean | null;
}

/** What changes when the way of reading does. */
export const resultsPageVersion = 'google-tree-1';
const host = 'www.google.com';

export function resultsAddress(asked: { text: string; language: string; country: string }): string {
  const url = new URL(`https://${host}/search`);
  url.searchParams.set('q', asked.text);
  url.searchParams.set('hl', asked.language);
  url.searchParams.set('gl', asked.country.toLowerCase());
  // No results that are made for whoever used this browser before.
  url.searchParams.set('pws', '0');
  return url.href;
}

/** The page still asks what was asked. A redirect to a consent or to another country does not. */
export function isAsAsked(address: string, asked: { text: string; country: string }): boolean {
  const url = URL.parse(address);
  return (
    url !== null &&
    url.hostname === host &&
    url.pathname === '/search' &&
    url.searchParams.get('q') === asked.text &&
    url.searchParams.get('gl') === asked.country.toLowerCase()
  );
}

/** The headings over an advertisement and over an AI Overview, and the words where nothing was found. */
const headings: Readonly<Record<string, { ads: RegExp; overview: RegExp; nothing: RegExp }>> = {
  en: { ads: /^(?:sponsored|ads?)\b/i, overview: /^AI overview/i, nothing: /did not match any documents/i },
  de: {
    ads: /^(?:gesponsert|anzeigen?)\b/i,
    overview: /^übersicht mit KI/i,
    nothing: /keine mit deiner suchanfrage/i,
  },
  fr: {
    ads: /^(?:sponsorisé|annonces?)/i,
    overview: /^aperçu (?:IA|généré par IA)/i,
    nothing: /aucun document ne correspond/i,
  },
  es: {
    ads: /^(?:patrocinado|anuncios?)/i,
    overview: /^(?:visión general creada por IA|resumen de IA)/i,
    nothing: /no se han encontrado resultados/i,
  },
  it: {
    ads: /^(?:sponsorizzat|annunc)/i,
    overview: /^(?:AI overview|panoramica AI)/i,
    nothing: /non ha prodotto risultati/i,
  },
  pt: {
    ads: /^(?:patrocinado|anúncios?)/i,
    overview: /^(?:visão geral criada por IA|visão geral de IA)/i,
    nothing: /não encontrou nenhum documento/i,
  },
  nl: {
    ads: /^(?:gesponsord|advertenties?)/i,
    overview: /^AI-overzicht/i,
    nothing: /geen .{0,40}documenten gevonden/i,
  },
};
const anyAds = Object.values(headings).map(({ ads }) => ads);

interface TreeLine {
  readonly depth: number;
  readonly role: string;
  readonly level: number | null;
  readonly name: string;
  readonly url: string | null;
}
/** `  link e12 "The title example.com › path" -> https://example.com/path`, as the broker writes a tree. */
function lineOf(line: string): TreeLine {
  const [, indent = '', rest = ''] = /^( *)(.*)$/.exec(line) ?? [];
  const [, role = '', level] = /^(\S+)(?: e\d+)?(?: (\d))?/.exec(rest) ?? [];
  const quoted = /"(?:[^"\\]|\\.)*"/.exec(rest)?.[0];
  let name = rest;
  try {
    name = quoted === undefined ? rest : String(JSON.parse(quoted));
  } catch {
    // A name that was cut in the middle is still its text.
  }
  return {
    depth: indent.length,
    role,
    level: level === undefined ? null : Number(level),
    name,
    url: role === 'link' ? (/ -> (\S+)/.exec(rest)?.[1] ?? null) : null,
  };
}

/** Null: the page has neither results nor the words that there are none, so it is not the page that is known here. */
export function readResults(page: string, language: string): ResultsPage | null {
  const words = headings[language.toLowerCase().split('-')[0] ?? ''];
  const results = new Map<string, { url: string; title: string }>();
  let overview = false;
  /** The heading that stands over the lines that follow, down to the next one of its rank. */
  let adsUnder: number | null = null;
  for (const line of page.split('\n').map(lineOf)) {
    if (line.role === 'heading') {
      const rank = line.level ?? 6;
      if (words?.overview.test(line.name)) overview = true;
      const isAds = anyAds.some((ads) => ads.test(line.name.trim()));
      if (isAds) adsUnder = rank;
      else if (adsUnder !== null && rank <= adsUnder) adsUnder = null;
    }
    const url = line.url === null ? null : URL.parse(line.url);
    if (url === null || adsUnder !== null || !/^https?:$/.test(url.protocol)) continue;
    const site = url.hostname.replace(/^www\./, '');
    if (/(?:^|\.)google\.[a-z.]+$|googleadservices\.com$/.test(url.hostname)) continue;
    if (!line.name.toLowerCase().includes(site)) continue;
    // The part of a page that Google points to is still that page.
    url.hash = '';
    const title = line.name
      .slice(0, line.name.toLowerCase().indexOf(site))
      .replace(/https?:\/\/(?:www\.)?$/i, '');
    if (!results.has(url.href)) results.set(url.href, { url: url.href, title: title.trim() });
  }
  if (results.size === 0 && !words?.nothing.test(page)) return null;
  return {
    results: [...results.values()],
    // Without the words of the language only a heading in another one could be missed, and that is no "no".
    ai_overview_shown: words === undefined ? null : overview,
  };
}

/** Whether an address is one of the product's own: on the site, and below its path where it has one. */
export function isOwn(address: string, sites: readonly string[]): boolean {
  const url = URL.parse(address);
  if (url === null) return false;
  const plain = (name: string) => name.toLowerCase().replace(/^www\./, '');
  return sites.some((site) => {
    const own = URL.parse(site);
    if (own === null || plain(own.hostname) !== plain(url.hostname)) return false;
    const below = own.pathname.replace(/\/+$/, '');
    return url.pathname === below || url.pathname.startsWith(`${below}/`);
  });
}
