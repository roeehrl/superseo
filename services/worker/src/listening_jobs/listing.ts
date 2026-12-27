/**
 * What a directory, a registry or a list shows of a product, and how it compares with the fact sheet. Chapter 10
 * section 5.4: the same name, the same one line and the same category everywhere. Only what the page says plainly is
 * held against a fact. A page has many other prices and descriptions on it, so one that is not clearly the product's
 * own is `unknown`, and never a difference.
 */
import type { listingFactsShape } from '@superseo/api/domain/venues/listings';
import type { z } from 'zod';
import { sameValue, type Value, valuesOf } from '../../../../packages/guardrails/src/text/values.ts';

export type ShownFacts = z.output<typeof listingFactsShape>;
type Shown = ShownFacts[string];

export interface ProductToFind {
  readonly name: string;
  /** Its name is an ordinary word too, so a page shows it only where it leads to it as well. */
  readonly is_ambiguous: boolean;
  /** Of its confirmed profile. */
  readonly one_line: string | null;
  /** Its site and its repository. */
  readonly addresses: readonly string[];
  readonly facts: readonly { readonly id: string; readonly statement: string }[];
}
export interface ShownPage {
  readonly url: string;
  readonly text: string;
  readonly markup: string | null;
}

const plain = (text: string): string => text.toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();
const entities: Readonly<Record<string, string>> = {
  amp: '&',
  quot: '"',
  apos: "'",
  '#39': "'",
  lt: '<',
  gt: '>',
};
const decoded = (text: string): string =>
  text.replace(/&(amp|quot|apos|#39|lt|gt);/g, (whole, name: string) => entities[name] ?? whole);
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The whole name, and not a part of a longer word. */
const names = (text: string, name: string): boolean =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escaped(plain(name))}(?![\\p{L}\\p{N}])`, 'u').test(plain(text));

/** An address without what says how somebody came to it. */
const placeOf = (address: string): string | null => {
  const url = URL.parse(address);
  return url === null || !/^https?:$/.test(url.protocol)
    ? null
    : `${url.hostname.toLowerCase().replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}`;
};
const leadsTo = (href: string, addresses: readonly string[]): boolean => {
  const at = placeOf(href);
  return (
    at !== null &&
    addresses.some((address) => {
      const own = placeOf(address);
      return own !== null && (at === own || at.startsWith(`${own}/`));
    })
  );
};

interface Link {
  readonly href: string;
  readonly words: string;
}
export function linksOf({ markup, url }: ShownPage): Link[] {
  if (markup === null) return [];
  return [...markup.matchAll(/<a\b[^>]*\bhref=(?:"([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a\s*>/gi)].flatMap(
    ([, double, single, inner = '']) => {
      const href = URL.parse(decoded(double ?? single ?? ''), url)?.href;
      return href === undefined ? [] : [{ href, words: decoded(inner.replace(/<[^>]*>/g, ' ')).trim() }];
    },
  );
}

/** What the page says of the product in the form for machines (schema.org). */
function entityOf({ markup }: ShownPage, name: string): Record<string, unknown> | null {
  if (markup === null) return null;
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  const find = (value: unknown, depth = 0): Record<string, unknown> | null => {
    if (depth > 6) return null;
    if (Array.isArray(value)) {
      for (const one of value) {
        const found = find(one, depth + 1);
        if (found !== null) return found;
      }
      return null;
    }
    if (!isRecord(value)) return null;
    const type = [value['@type']].flat().join(' ');
    if (
      /Application|Product|SourceCode/.test(type) &&
      typeof value.name === 'string' &&
      plain(value.name) === plain(name)
    )
      return value;
    return find(Object.values(value), depth + 1);
  };
  for (const [, body = ''] of markup.matchAll(
    /<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script\s*>/gi,
  )) {
    try {
      const found = find(JSON.parse(body));
      if (found !== null) return found;
    } catch {
      // A page may hold a block that is no JSON. The others say what they say.
    }
  }
  return null;
}
const textIn = (value: unknown): string | null =>
  typeof value === 'number'
    ? String(value)
    : typeof value === 'string' && value.trim() !== ''
      ? value.trim()
      : null;

/** Whether the page shows the product: by its name, and by a link to it where the name alone says little. */
export function isShown(page: ShownPage, product: ProductToFind): boolean {
  if (linksOf(page).some(({ href }) => leadsTo(href, product.addresses))) return true;
  return !product.is_ambiguous && names(page.text, product.name);
}

/** The entry of the product in a place: a link of the same site with its name. */
export function entryIn(page: ShownPage, { name }: ProductToFind): string | null {
  const host = new URL(page.url).hostname;
  const own = linksOf(page).find(
    ({ href, words }) =>
      plain(words) === plain(name) && new URL(href).hostname === host && placeOf(href) !== placeOf(page.url),
  );
  return own?.href ?? null;
}

type Fact = ProductToFind['facts'][number];
/** Against the facts that give a value of the same kind. None of them does: nobody can say. */
function against(
  text: string,
  said: readonly Value[],
  facts: readonly Fact[],
  of: (value: Value) => boolean,
): Shown {
  const unknown: Shown = { text, against: 'unknown', fact_id: null };
  let differing: Fact | null = null;
  for (const fact of facts) {
    const held = valuesOf(fact.statement).filter(of);
    if (held.length === 0) continue;
    if (said.some((one) => held.some((other) => sameValue(one, other))))
      return { text, against: 'agrees', fact_id: fact.id };
    differing ??= fact;
  }
  return said.length === 0 || differing === null
    ? unknown
    : { text, against: 'differs', fact_id: differing.id };
}

const saysFree = (text: string): boolean =>
  /(?<![\w-])free(?![\w-])/i.test(text) && !/\bfree trial\b/i.test(text);

function priceOf(offers: unknown, facts: readonly Fact[]): Shown | null {
  const [offer] = [offers].flat();
  if (typeof offer !== 'object' || offer === null) return null;
  const { price, lowPrice, priceCurrency } = offer as Record<string, unknown>;
  const amount = textIn(price ?? lowPrice);
  if (amount === null) return null;
  const isFree = Number(amount) === 0;
  const text = isFree ? 'Free' : [amount, textIn(priceCurrency)].filter((part) => part !== null).join(' ');
  if (isFree) {
    const free = facts.find(({ statement }) => saysFree(statement));
    if (free !== undefined) return { text, against: 'agrees', fact_id: free.id };
    const paid = facts.find(({ statement }) => valuesOf(statement).some(({ kind }) => kind === 'money'));
    // "From $9 a month" does not say that nothing of it is free, so nobody calls it wrong.
    return { text, against: 'unknown', fact_id: paid?.id ?? null };
  }
  return against(
    text,
    valuesOf(text).filter(({ kind }) => kind === 'money'),
    facts,
    ({ kind }) => kind === 'money',
  );
}

/** Each thing that the entry says, with how it stands against the fact sheet. */
export function readEntry(page: ShownPage, product: ProductToFind): ShownFacts {
  const { name, one_line, addresses, facts } = product;
  const shown: Record<string, Shown> = {};
  const entity = entityOf(page, name);
  if (names(page.text, name) || entity !== null)
    shown.name = { text: name, against: 'agrees', fact_id: null };

  const described = textIn(entity?.description);
  if (one_line !== null && plain(page.text).includes(plain(one_line).replace(/\.$/, ''))) {
    shown.one_line = { text: one_line, against: 'agrees', fact_id: null };
  } else if (described !== null) {
    const text = decoded(described).slice(0, 500);
    const isSame = one_line !== null && plain(text).includes(plain(one_line).replace(/\.$/, ''));
    shown.one_line = {
      text,
      against: one_line === null ? 'unknown' : isSame ? 'agrees' : 'differs',
      fact_id: null,
    };
  }

  const site = linksOf(page).find(({ href }) => leadsTo(href, addresses))?.href;
  const own = textIn(entity?.url);
  if (site !== undefined) shown.site = { text: site, against: 'agrees', fact_id: null };
  else if (own !== null && placeOf(own) !== placeOf(page.url) && URL.canParse(own)) {
    const isOurs = leadsTo(own, addresses);
    // The entry often names its own address on the place.
    const isOfPlace = new URL(own).hostname === new URL(page.url).hostname;
    if (isOurs || !isOfPlace)
      shown.site = {
        text: own,
        against: isOurs ? 'agrees' : addresses.length === 0 ? 'unknown' : 'differs',
        fact_id: null,
      };
  }

  const price = priceOf(entity?.offers, facts);
  if (price !== null) shown.price = price;
  const version = textIn(entity?.softwareVersion);
  if (version !== null) {
    // "The current version is 2.1" gives it as a plain number.
    const spoken = facts
      .filter(({ statement }) => /\bversion\b/i.test(statement))
      .map(({ id, statement }) => ({ id, statement: statement.replace(/\bversion\s+is\s+/gi, 'version ') }));
    shown.version = against(
      version,
      valuesOf(`version ${version}`).filter(({ kind }) => kind === 'version'),
      spoken,
      ({ kind }) => kind === 'version',
    );
  }
  const category = textIn([entity?.applicationCategory ?? entity?.category].flat()[0]);
  if (category !== null) {
    const fact = facts.find(({ statement }) => names(statement, category));
    shown.category = {
      text: category,
      against: fact === undefined ? 'unknown' : 'agrees',
      fact_id: fact?.id ?? null,
    };
  }
  return shown;
}
