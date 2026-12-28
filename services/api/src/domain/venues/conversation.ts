/**
 * Which conversation an address is, and in which place. One conversation is one row for a product however its
 * address was written (27 section 6), so its key leaves out what is no part of it: the comment it was opened at, the
 * words in the address, and where the link was found.
 */
import { refuse } from '@superseo/api-contract/ops';

export interface Address {
  /** `opportunities.conversation_key`. */
  readonly key: string;
  /** Null: the address is of no network that the platform knows by its host. */
  readonly network: string | null;
  /** As the rulebook writes it: r/webdev, owner/repository. Null: the network has none, or the address does not say. */
  readonly community: string | null;
}

interface Known {
  readonly network: string;
  readonly hosts: readonly string[];
  /** What names the conversation, and the community that it is in. Null: this is no conversation of the network. */
  read(url: URL): { readonly id: string; readonly community?: string } | null;
}

const path = (url: URL): string[] => url.pathname.split('/').filter((part) => part !== '');
const after = (parts: readonly string[], word: string): string | undefined => {
  const at = parts.indexOf(word);
  return at === -1 ? undefined : parts[at + 1];
};
const only = (id: string | null | undefined, valid: RegExp) => (id != null && valid.test(id) ? { id } : null);

const known: readonly Known[] = [
  {
    network: 'reddit',
    hosts: ['reddit.com', 'redd.it'],
    read(url) {
      const parts = path(url);
      const id = url.hostname === 'redd.it' ? parts[0] : after(parts, 'comments');
      const found = only(id?.toLowerCase(), /^[a-z0-9]+$/);
      const community = after(parts, 'r');
      return found === null || community === undefined ? found : { ...found, community: `r/${community}` };
    },
  },
  {
    network: 'hacker_news',
    hosts: ['news.ycombinator.com'],
    read: (url) => only(url.searchParams.get('id'), /^\d+$/),
  },
  { network: 'x', hosts: ['x.com', 'twitter.com'], read: (url) => only(after(path(url), 'status'), /^\d+$/) },
  {
    network: 'github',
    hosts: ['github.com'],
    read(url) {
      const [owner, name, kind = '', number = ''] = path(url);
      if (!['issues', 'discussions', 'pull'].includes(kind) || !/^\d+$/.test(number)) return null;
      const community = `${owner}/${name}`;
      return { id: `${community.toLowerCase()}/${kind}/${number}`, community };
    },
  },
  {
    network: 'youtube',
    hosts: ['youtube.com', 'youtu.be'],
    read(url) {
      const parts = path(url);
      const id =
        url.hostname === 'youtu.be' ? parts[0] : (url.searchParams.get('v') ?? after(parts, 'shorts'));
      return only(id, /^[\w-]+$/);
    },
  },
  {
    network: 'product_hunt',
    hosts: ['producthunt.com'],
    read: (url) => only(after(path(url), 'posts') ?? after(path(url), 'products'), /^[\w-]+$/),
  },
  { network: 'lobsters', hosts: ['lobste.rs'], read: (url) => only(after(path(url), 's'), /^\w+$/) },
  {
    network: 'bluesky',
    hosts: ['bsky.app'],
    read(url) {
      const parts = path(url);
      const [who, id] = [after(parts, 'profile'), after(parts, 'post')];
      return who === undefined || id === undefined ? null : { id: `${who.toLowerCase()}/${id}` };
    },
  },
  {
    network: 'stack_exchange',
    hosts: ['stackoverflow.com', 'stackexchange.com', 'superuser.com', 'serverfault.com', 'askubuntu.com'],
    read(url) {
      const site = url.hostname.replace(/\.(stackexchange\.)?com$/, '');
      const found = only(after(path(url), 'questions') ?? after(path(url), 'q'), /^\d+$/);
      return found === null ? null : { id: `${site}/${found.id}`, community: site };
    },
  },
  {
    network: 'dev_to',
    hosts: ['dev.to'],
    read(url) {
      const [who, words] = path(url);
      return who === undefined || words === undefined ? null : { id: `${who}/${words}`.toLowerCase() };
    },
  },
];

/** Whether every conversation of a network is known by its address. */
export const isKnownNetwork = (network: string): boolean => known.some((site) => site.network === network);

/** What a link carries to say where it was found. It names no other page. */
const isTrail = (name: string): boolean =>
  /^(utm_\w+|ref|ref_src|fbclid|gclid|si|share_id|context)$/.test(name);

export const hostOf = (address: string): string =>
  new URL(address).hostname.toLowerCase().replace(/^www\./, '');

export function readAddress(address: string): Address {
  const url = new URL(address);
  url.hostname = hostOf(address);
  const host = url.hostname;
  const site = known.find(({ hosts }) => hosts.some((one) => host === one || host.endsWith(`.${one}`)));
  if (site !== undefined) {
    // `old.reddit.com` and `m.youtube.com` show the same page.
    const found = site.read(url);
    if (found === null)
      throw refuse.invalid(
        'url',
        'Give the address of one conversation there, and not of a page that lists them.',
      );
    return { key: `${site.network}:${found.id}`, network: site.network, community: found.community ?? null };
  }
  const query = [...url.searchParams]
    .filter(([name]) => !isTrail(name))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}=${value}`)
    .join('&');
  const page = `${host}${url.pathname.replace(/\/+$/, '')}${query === '' ? '' : `?${query}`}`;
  return { key: `url:${page}`, network: null, community: null };
}
