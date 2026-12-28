/**
 * What the DNS of a domain says about its mail: who may send for it (SPF, RFC 7208), what receivers do with mail that
 * is not proved (DMARC, RFC 7489), and the key that signs it (DKIM, RFC 6376).
 */
import { createPublicKey } from 'node:crypto';
import type { DnsReader } from './dns.ts';

/** The name under which Google lists its own servers, as its help tells a customer to add them. */
export const googleSpf = '_spf.google.com';
/** An SPF record that asks for more is broken for every receiver (RFC 7208 section 4.6.4). */
const mostLookups = 10;

/** The domain itself and each one above it, down to two words: a record above holds below it. */
export function domainsUp(domain: string): string[] {
  const words = domain.split('.');
  return words.slice(0, Math.max(1, words.length - 1)).map((_, index) => words.slice(index).join('.'));
}

/** One domain is the other or lies under it (relaxed alignment, RFC 7489 section 3.1). */
export const isAligned = (one: string, other: string): boolean =>
  one === other || one.endsWith(`.${other}`) || other.endsWith(`.${one}`);

export interface Spf {
  readonly record: string | null;
  readonly problem: null | 'none' | 'several' | 'too_long' | 'not_google';
  /** Every name that it takes in, its own record among them. */
  readonly names: readonly string[];
}

const isSpf = (text: string) => /^v=spf1(?:\s|$)/i.test(text);

export async function readSpf(dns: DnsReader, domain: string): Promise<Spf> {
  const own = (await dns.texts(domain)).filter(isSpf);
  const [record] = own;
  if (record === undefined) return { record: null, problem: 'none', names: [] };
  if (own.length > 1) return { record: own.join('\n'), problem: 'several', names: [] };
  const names = new Set([domain]);
  let lookups = 0;
  /** Whether Google's servers pass under this record. */
  const allows = async (text: string): Promise<boolean> => {
    let isAllowed = false;
    let redirect: string | null = null;
    for (const term of text.trim().split(/\s+/).slice(1)) {
      if (lookups > mostLookups) return false;
      const [, sign = '+', name = '', target = ''] =
        /^([+?~-]?)([a-z0-9]+)(?:[:=]([^/\s]+))?/i.exec(term.toLowerCase()) ?? [];
      const passes = sign === '' || sign === '+';
      if (name === 'redirect') redirect = target;
      if (['a', 'mx', 'ptr', 'exists', 'include'].includes(name)) lookups += 1;
      // What stands after the word for everybody is read by no receiver.
      if (name === 'all') return isAllowed || passes;
      if (name !== 'include' || names.has(target)) continue;
      names.add(target);
      if (target === googleSpf) {
        // Google's own list, which it may split. Its parts count as Google says they do: none.
        isAllowed ||= passes;
        continue;
      }
      const [inner] = lookups > mostLookups ? [] : (await dns.texts(target)).filter(isSpf);
      if (inner !== undefined && (await allows(inner))) isAllowed ||= passes;
    }
    if (redirect === null || names.has(redirect)) return isAllowed;
    names.add(redirect);
    lookups += 1;
    if (redirect === googleSpf) return true;
    const [inner] = (await dns.texts(redirect)).filter(isSpf);
    return (inner !== undefined && (await allows(inner))) || isAllowed;
  };
  const isAllowed = await allows(record);
  const problem = lookups > mostLookups ? 'too_long' : isAllowed ? null : 'not_google';
  return { record, problem, names: [...names] };
}

/** The record with Google's servers in it, for the person to put in its place. */
export const withGoogle = (record: string): string =>
  record.replace(/^v=spf1/i, (start) => `${start} include:${googleSpf}`);

export interface Dmarc {
  readonly record: string | null;
  /** The name at which it stands: the domain's own, or that of a domain above it. */
  readonly name: string;
  readonly problem: null | 'none' | 'several' | 'no_policy' | 'no_address';
  /** Only a signature of the very same domain counts. */
  readonly is_strict: boolean;
}

const tagsOf = (record: string): ReadonlyMap<string, string> =>
  new Map(
    record.split(';').flatMap((part) => {
      const at = part.indexOf('=');
      return at < 0 ? [] : [[part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim()] as const];
    }),
  );

export async function readDmarc(dns: DnsReader, domain: string): Promise<Dmarc> {
  const nothing = { record: null, name: `_dmarc.${domain}`, problem: 'none', is_strict: false } as const;
  for (const above of domainsUp(domain)) {
    const name = `_dmarc.${above}`;
    const found = (await dns.texts(name))
      .filter((text) => /^v=DMARC1\s*(?:;|$)/i.test(text))
      // The record of a registry, such as that of all names under one ending, is nobody's own.
      .filter((text) => above === domain || tagsOf(text).get('psd')?.toLowerCase() !== 'y');
    const [record] = found;
    if (record === undefined) continue;
    if (found.length > 1) return { ...nothing, name, record: found.join('\n'), problem: 'several' };
    const tags = tagsOf(record);
    const policy = (above === domain ? tags.get('p') : (tags.get('sp') ?? tags.get('p')))?.toLowerCase();
    const hasAddress = /(?:^|,)\s*mailto:[^\s@,]+@[^\s@,]+/i.test(tags.get('rua') ?? '');
    const isPolicy = policy !== undefined && ['none', 'quarantine', 'reject'].includes(policy);
    return {
      record,
      name,
      problem: isPolicy ? (hasAddress ? null : 'no_address') : 'no_policy',
      is_strict: tags.get('adkim')?.toLowerCase() === 's',
    };
  }
  return nothing;
}

/** The record as it has to be: what stands there, with the policy and the address that it lacks. */
export function withReports({ record, problem }: Dmarc, address: string): string {
  const reports = `rua=mailto:${address}`;
  if (record === null || problem === 'several' || problem === 'no_policy') {
    return `v=DMARC1; p=none; ${reports}`;
  }
  const kept = record
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part !== '' && !/^rua\s*=/i.test(part));
  return [...kept, reports].join('; ');
}

/** The length of the key in bits. Null: there is none, or none that can be read. */
export function keyBits(texts: readonly string[]): number | null {
  for (const text of texts) {
    const tags = tagsOf(text);
    const key = tags.get('p')?.replaceAll(/\s/g, '') ?? '';
    // An empty key was withdrawn (RFC 6376 section 3.6.1). Google signs with RSA alone.
    if (key === '' || (tags.get('k') ?? 'rsa').toLowerCase() !== 'rsa') continue;
    try {
      const read = createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' });
      return read.asymmetricKeyDetails?.modulusLength ?? null;
    } catch {
      // It is no key. A receiver takes it for none too.
    }
  }
  return null;
}

/** Services that send newsletters or a product's own mail, by the name that their customers take into SPF. */
const mailServices: readonly (readonly [end: string, name: string])[] = [
  ['servers.mcsv.net', 'Mailchimp'],
  ['spf.mandrillapp.com', 'Mailchimp Transactional'],
  ['sendgrid.net', 'SendGrid'],
  ['amazonses.com', 'Amazon SES'],
  ['mailgun.org', 'Mailgun'],
  ['spf.mtasv.net', 'Postmark'],
  ['spf.sendinblue.com', 'Brevo'],
  ['spf.brevo.com', 'Brevo'],
  ['createsend.com', 'Campaign Monitor'],
  ['spf.mailjet.com', 'Mailjet'],
  ['sparkpostmail.com', 'SparkPost'],
  ['_spf.mlsend.com', 'MailerLite'],
];

export const servicesIn = (names: readonly string[]): string[] => [
  ...new Set(
    names.flatMap((name) =>
      mailServices.filter(([end]) => name === end || name.endsWith(`.${end}`)).map(([, service]) => service),
    ),
  ),
];
