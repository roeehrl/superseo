/**
 * By which words somebody could know an organization, out of its addresses and handles. Chapter 16 sections 9.2 and
 * 9.3: accounts, handles and communities never leave, and the name of a public network or store may.
 */

/** Sites where everybody has a page: the page names its owner, and the site names nobody. */
const publicSites = [
  'addons.mozilla.org',
  'apps.apple.com',
  'apps.microsoft.com',
  'bitbucket.org',
  'bsky.app',
  'bsky.social',
  'chromewebstore.google.com',
  'codeberg.org',
  'crates.io',
  'dev.to',
  'facebook.com',
  'formulae.brew.sh',
  'fosstodon.org',
  'ghcr.io',
  'github.com',
  'gitlab.com',
  'gmail.com',
  'googlemail.com',
  'hachyderm.io',
  'hotmail.com',
  'hub.docker.com',
  'huggingface.co',
  'icloud.com',
  'instagram.com',
  'itunes.apple.com',
  'linkedin.com',
  'live.com',
  'marketplace.visualstudio.com',
  'mastodon.social',
  'medium.com',
  'microsoftedge.microsoft.com',
  'npmjs.com',
  'nuget.org',
  'outlook.com',
  'packagist.org',
  'pkg.go.dev',
  'play.google.com',
  'producthunt.com',
  'proton.me',
  'pypi.org',
  'reddit.com',
  'rubygems.org',
  'sourceforge.net',
  'substack.com',
  'threads.com',
  'threads.net',
  'tiktok.com',
  'twitter.com',
  'wordpress.org',
  'x.com',
  'yahoo.com',
  'youtube.com',
];
/** Under these each customer has a name of its own in front. */
const sharedHosts = [
  'blogspot.com',
  'firebaseapp.com',
  'fly.dev',
  'github.io',
  'gitlab.io',
  'herokuapp.com',
  'itch.io',
  'myshopify.com',
  'netlify.app',
  'notion.site',
  'onrender.com',
  'pages.dev',
  'readthedocs.io',
  'vercel.app',
  'web.app',
  'webflow.io',
  'wixsite.com',
  'wordpress.com',
  'workers.dev',
];
/** What addresses are built of, and what a repository, a package and a mailbox are often called. They name nobody. */
const ordinary: ReadonlySet<string> = new Set(
  `about account admin android api app apps artifact bin blob channel cli co collection com company contact cookbook
  core crate dataset demo desktop details detail dev developer docs documentation download en extension extensions gem
  gg groups hello help home id in info io ios issues item itemdetails lib library listing m mail main marketing
  master mobile net npm o office old org package packages page posts privacy product products profile project projects
  public r repo repository sales sdk server service show site software source src store support team terms tool tools
  tree u us user users v2 w web website wiki work www`.split(/\s+/),
);

const bare = (word: string): string =>
  word
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
/** Whether a word can name somebody by itself. A single one of an address often says what a thing is. */
const isTelling = (word: string): boolean =>
  bare(word).replaceAll(' ', '').length >= 2 &&
  !ordinary.has(bare(word)) &&
  !/^[a-z]{2}[-_][a-z]{2}$/i.test(word);

const under = (host: string, sites: readonly string[]): string | undefined =>
  sites.filter((site) => host === site || host.endsWith(`.${site}`)).sort((a, b) => b.length - a.length)[0];

/** `www.example.co.uk` is known by `example` too. On a site of everybody it is what stands in front of it. */
function namesOfHost(given: string, publicHosts: readonly string[]): string[] {
  const host = given.toLowerCase().replace(/^www\./, '');
  const shared = under(host, sharedHosts) ?? under(host, [...publicSites, ...publicHosts]);
  if (shared !== undefined) {
    const front = host.slice(0, -shared.length - 1);
    return front === '' ? [] : [host, ...front.split('.')].filter(isTelling);
  }
  const parts = host.split('.');
  const isTwice = parts.length > 2 && /^(?:ac|co|com|edu|gov|net|org)$/.test(parts.at(-2) ?? '');
  const site = parts.at(isTwice ? -3 : -2) ?? '';
  return parts.length < 2 ? [host] : [host, ...(isTelling(site) ? [site] : [])];
}

/** `owner/name`, `@scope/name`, `com.example.app`: the whole and what in it can name somebody by itself. */
export function namesOfPath(path: string): string[] {
  const parts = path
    .split('/')
    .map((part) => part.replace(/^[@~]/, ''))
    .filter((part) => part !== '');
  const telling = parts.flatMap((part) =>
    // The id of an application begins with a domain that is turned round.
    /^[a-z][\w-]*(?:\.[\w-]+){2,}$/i.test(part) ? [part, ...part.split('.')] : [part],
  );
  return [...(parts.length > 1 ? [parts.join('/')] : []), ...telling.filter(isTelling)];
}

function namesOfUrl(url: URL, publicHosts: readonly string[]): string[] {
  const host = url.hostname.replace(/^www\./, '');
  const names = namesOfHost(host, publicHosts);
  if (under(host, [...publicSites, ...publicHosts]) === undefined) return names;
  const parts = decodeURIComponent(url.pathname)
    .split('/')
    .filter((part) => part !== '' && !/^(?:id)?\d+$/.test(part) && isTelling(part.replace(/^[@~]/, '')));
  // Behind the owner and the name stands a file, an issue or a version.
  const own = parts.slice(0, 2).join('/');
  return [...names, ...namesOfPath(own), ...namesOfPath(url.searchParams.get('id') ?? '')];
}

/** Of a name, an address, a handle or a mail address: each word that would give the organization away. */
export function tellingNames(given: string, publicHosts: readonly string[]): string[] {
  const text = given.trim();
  if (/^https?:\/\//i.test(text)) {
    const url = URL.parse(text);
    return url === null ? [text] : [text, ...namesOfUrl(url, publicHosts)];
  }
  const [local = '', domain] = text.replace(/^@/, '').split('@');
  if (domain !== undefined && !/\s/.test(text)) {
    return [text, ...(isTelling(local) ? [local] : []), ...namesOfHost(domain, publicHosts)];
  }
  if (/^[\w-]+(?:\.[\w-]+)+$/.test(text)) return namesOfHost(text, publicHosts);
  // `u/somebody` is somebody.
  if (/^[@~]?[\w.-]+(?:\/[\w.-]+)+$/.test(text)) return namesOfPath(text);
  return [text.replace(/^@/, '')];
}
