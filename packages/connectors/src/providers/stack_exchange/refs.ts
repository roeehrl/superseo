/**
 * What names a question, an answer or a comment of Stack Exchange. A number is one only within its site, so
 * every reference that is handed out carries the site: `superuser:900`, `superuser:answer:901`,
 * `superuser:comment:77`.
 *
 * The names of sites are those of https://api.stackexchange.com/docs/sites (`api_site_parameter`): the host
 * without `.stackexchange.com`, or without `.com` for a site with a host of its own.
 */
import { z } from 'zod';

export interface Place {
  readonly site: string;
  readonly kind: 'question' | 'answer' | 'comment';
  readonly id: string;
}

const defaultSite = 'stackoverflow';
const ownHosts =
  /^(?:[a-z-]+\.)*(?:stackoverflow|superuser|serverfault|askubuntu|stackapps)\.com$|^(?:meta\.)?mathoverflow\.net$/;

/** The site at a host, or null when that is none of Stack Exchange. */
export function siteOfHost(given: string): string | null {
  const host = given.toLowerCase().replace(/^www\./, '');
  if (ownHosts.test(host)) return host.replace(/\.com$/, '');
  const name = /^((?:[a-z0-9-]+\.)*[a-z0-9-]+)\.stackexchange\.com$/.exec(host)?.[1];
  // `meta.photo` is the older address of `photo.meta`.
  return name?.replace(/^meta\.(.+)$/, '$1.meta') ?? null;
}

export function originOf(site: string): string {
  if (site.endsWith('mathoverflow.net')) return `https://${site}`;
  return `https://${ownHosts.test(`${site}.com`) ? `${site}.com` : `${site}.stackexchange.com`}`;
}

/** `stackoverflow`, `superuser`, `photo.meta`, or the host of the site. */
export const siteName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9.-]{2,80}$/, 'This is no site of Stack Exchange')
  .transform((given) => (given === 'mathoverflow' ? 'mathoverflow.net' : (siteOfHost(given) ?? given)));

export const refOf = ({ site, kind, id }: Place): string =>
  kind === 'question' ? `${site}:${id}` : `${site}:${kind}:${id}`;

type Found = Pick<Place, 'kind' | 'id'>;

function ofAddress(url: URL): Found | null {
  const { pathname, hash } = url;
  const comment =
    /^#comment(\d+)(?:_\d+)?$/.exec(hash)?.[1] ?? /^\/posts\/comments\/(\d+)/.exec(pathname)?.[1];
  if (comment !== undefined) return { kind: 'comment', id: comment };
  // `/a/901/7`: the last number is the person who shared it.
  const short = /^\/(a|q)\/(\d+)(?:\/|$)/.exec(pathname);
  if (short !== null) return { kind: short[1] === 'a' ? 'answer' : 'question', id: short[2] ?? '' };
  // `/questions/900/its-title/901#901` is an answer.
  const long = /^\/questions\/(\d+)(?:\/[^/]*(?:\/(\d+))?)?\/?$/.exec(pathname);
  if (long === null) return null;
  const answer = long[2] ?? /^#(?:answer-)?(\d+)$/.exec(hash)?.[1];
  return answer === undefined || answer === long[1]
    ? { kind: 'question', id: long[1] ?? '' }
    : { kind: 'answer', id: answer };
}

/** The site that `given` names, where it names one, and what is meant there. */
function read(given: string): (Found & { readonly site: string | null }) | null {
  if (URL.canParse(given) && /^https?:\/\//i.test(given)) {
    const url = new URL(given);
    const site = siteOfHost(url.hostname);
    const found = ofAddress(url);
    return site === null || found === null ? null : { site, ...found };
  }
  const parts = /^(?:([a-z0-9.-]+):)?(?:(answer|comment):)?(\d{1,12})$/.exec(given);
  if (parts === null) return null;
  const [, first = null, second, id = ''] = parts;
  // Without a site: `answer:901`.
  if (second === undefined && (first === 'answer' || first === 'comment'))
    return { site: null, kind: first, id };
  return { site: first, kind: (second as 'answer' | 'comment' | undefined) ?? 'question', id };
}

/** The arguments `site` and `ref` of a read, as the one place they name. */
export function placeOf(
  given: { readonly site?: string | undefined; readonly ref: string },
  check: z.RefinementCtx,
): Place {
  const found = read(given.ref.trim());
  const no = (message: string) => {
    check.addIssue({ code: 'custom', message, path: ['ref'] });
    return z.NEVER;
  };
  if (found === null) return no('This is no question, answer or comment of Stack Exchange');
  const parsed = found.site === null ? null : siteName.safeParse(found.site);
  if (parsed?.success === false) return no('This is no site of Stack Exchange');
  const named = parsed?.data ?? null;
  if (named !== null && given.site !== undefined && named !== given.site) {
    return no(`This is on ${named}, and the site that was given is ${given.site}`);
  }
  return { site: named ?? given.site ?? defaultSite, kind: found.kind, id: found.id };
}
