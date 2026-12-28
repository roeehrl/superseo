/** Which addresses belong to a property, and which sites are the product's own. Chapter 09 sections 3 and 7. */
import type { PortCall } from '@superseo/api-contract/ports';
import type { Trx } from '@superseo/db';
import { getDomain } from 'tldts';

const ofDomain = 'sc-domain:';

export const isAddress = (text: string): boolean => /^https?:\/\//i.test(text) && URL.canParse(text);

/** Whether an address is one of the property: of the domain with its subdomains, or under the prefix. */
export function isOfProperty(property: string, address: string): boolean {
  if (!isAddress(address)) return false;
  if (!property.startsWith(ofDomain)) return address.startsWith(property);
  const { host } = new URL(address);
  const domain = property.slice(ofDomain.length);
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * The name that somebody registered, `shop.example` of `docs.shop.example`. A host that gives each of its customers
 * a name, such as `github.io`, counts as the end of one: `one.github.io` and `two.github.io` are two sites.
 */
const domainOf = (host: string): string => getDomain(host, { allowPrivateDomains: true }) ?? host;
const bare = (host: string): string => host.replace(/^www\./, '');
const firstWordOf = ({ pathname }: URL): string => pathname.split('/')[1] ?? '';

/**
 * Says of an address whether it is on a site of the product: of the property and of its sites and documents. A link
 * from there is not earned. A source at the root of its host stands for the whole domain. One that is a place on a
 * host, such as `github.com/acme`, stands for that place alone, or every link of that host would be the product's.
 */
export async function ownSites(
  { trx, orgId }: PortCall<Trx>,
  productId: string,
  property: string,
): Promise<(address: string) => boolean> {
  const sources = await trx
    .selectFrom('product_sources')
    .select('url')
    .where('org_id', '=', orgId)
    .where('product_id', '=', productId)
    .where('kind', 'in', ['site', 'documents'])
    .where('removed_at', 'is', null)
    .execute();
  const domains = new Set<string>();
  const hosts = new Set<string>();
  const places = new Set<string>();
  if (property.startsWith(ofDomain)) domains.add(domainOf(property.slice(ofDomain.length)));
  else if (isAddress(property)) {
    const url = new URL(property);
    hosts.add(bare(url.hostname));
    if (firstWordOf(url) === '') domains.add(domainOf(url.hostname));
  }
  for (const { url: address } of sources) {
    if (address === null || !isAddress(address)) continue;
    const url = new URL(address);
    if (firstWordOf(url) === '') domains.add(domainOf(url.hostname));
    else places.add(`${bare(url.hostname)}/${firstWordOf(url)}`.toLowerCase());
  }
  return (address) => {
    if (!isAddress(address)) return false;
    const url = new URL(address);
    const host = bare(url.hostname);
    return (
      hosts.has(host) ||
      domains.has(domainOf(host)) ||
      places.has(`${host}/${firstWordOf(url)}`.toLowerCase())
    );
  };
}
