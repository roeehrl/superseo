/**
 * What a directory, a registry or a list shows of a product, and how it compares with the fact sheet. Chapter 10
 * section 5.4: the same name, the same one line and the same category everywhere. Only what the page says plainly is
 * held against a fact: in the form for machines (schema.org), and on an entry's own page also in its words, where a
 * label names the value. A page has many other prices and descriptions on it, so one that is not clearly the product's
 * own is `unknown`, and never a difference. No more is one that no fact speaks of: a fact of the money that was
 * raised is none of the price, and one of the system that is needed is none of the version.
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
  /** It is about the product alone, and no list with others on it. */
  readonly is_entry?: boolean;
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

/** Money that is no price: what was saved, raised, earned or given back, and what others ask. */
const otherMoney =
  /\b(?:sav(?:e|es|ed|ing|ings)|rais(?:e|es|ed|ing)|fund(?:s|ed|ing)?|invest\w*|revenue|earn\w*|turnover|valu(?:ed|ation)|worth|donat\w*|grants?|awards?|priz\w*|refund\w*|discount\w*|credits?|paid out|fell|dropp?\w*|instead of|compared|competitors?|unlike)\b/i;
const facesPrice =
  /\b(?:costs?|priced?|prices|pricing|plans?|licen[cs]es?|subscriptions?|from|starts? at|starting at|sells|sold)\b/i;
const perTime =
  /\b(?:a|an|per|each|every)\s+(?:month|year|week|user|seat|person|member)\b|\/\s?(?:mo|month|yr|year|user|seat)\b/i;
const startsAsPrice =
  /^(?:it costs?|from|(?:the |its |a |an |one |our )?(?:[\w-]+ ){0,2}(?:prices?|pricing|plans?|licen[cs]es?|subscriptions?)\b)/i;

/** The facts that say what the product itself costs. */
const pricesOf = (facts: readonly Fact[], name: string): Fact[] =>
  facts.filter(
    ({ statement }) =>
      !otherMoney.test(statement) &&
      (startsAsPrice.test(statement.trim()) ||
        (names(statement, name) && (facesPrice.test(statement) || perTime.test(statement)))),
  );
const saysFree = (text: string): boolean =>
  /\b(?:is|are|for|has an?|comes) (?:\w+ )?free\b(?!\s+(?:trial|of [a-bd-z]))|\bfree (?:plan|version|tier|of charge|to use|for|and open)\b|\bcosts nothing\b/i.test(
    text,
  );

/** What a version may be of instead of the product: the system or the tool that it needs. */
const otherVersion =
  /\b(?:mac ?os|os x|ios|ipados|windows|android|linux|ubuntu|debian|chrome|firefox|safari|node(?:\.js)?|python|java|php|ruby|postgres(?:ql)?|requires?|needs?|runs on|works (?:on|with)|supports?|compatible|minimum|at least|or later|or newer|or higher|since|until|before|added in|introduced in)\b/i;
/** The facts that say which version of the product is the current one. */
const versionsOf = (facts: readonly Fact[], name: string): Fact[] =>
  facts
    .filter(
      ({ statement }) =>
        !otherVersion.test(statement) &&
        (/\b(?:current|latest|newest|stable)\b/i.test(statement) || names(statement, name)) &&
        /\bv(?:ersion\b|\.?\s?\d)|\d+\.\d+\.\d+/i.test(statement),
    )
    // "The current version is 2.1" gives it as a plain number.
    .map(({ id, statement }) => ({
      id,
      statement: statement.replace(/\bversion\s+(?:is|of \S+ is)\s+(?:v(?=\d))?/gi, 'version '),
    }));

function priceOf(offers: unknown, facts: readonly Fact[], name: string): Shown | null {
  const [offer] = [offers].flat();
  if (typeof offer !== 'object' || offer === null) return null;
  const { price, lowPrice, priceCurrency } = offer as Record<string, unknown>;
  const amount = textIn(price ?? lowPrice);
  if (amount === null) return null;
  const text =
    Number(amount) === 0 ? 'Free' : [amount, textIn(priceCurrency)].filter((part) => part !== null).join(' ');
  return priceAgainst(text, facts, name);
}

function priceAgainst(text: string, facts: readonly Fact[], name: string): Shown {
  const prices = pricesOf(facts, name);
  if (text === 'Free') {
    const free = facts.find(
      ({ statement }) => saysFree(statement) && (names(statement, name) || startsAsPrice.test(statement)),
    );
    if (free !== undefined) return { text, against: 'agrees', fact_id: free.id };
    const paid = prices.find(({ statement }) => valuesOf(statement).some(({ kind }) => kind === 'money'));
    // "From $9 a month" does not say that nothing of it is free, so nobody calls it wrong.
    return { text, against: 'unknown', fact_id: paid?.id ?? null };
  }
  return against(
    text,
    valuesOf(text).filter(({ kind }) => kind === 'money'),
    prices,
    ({ kind }) => kind === 'money',
  );
}
const versionAgainst = (text: string, facts: readonly Fact[], name: string): Shown =>
  against(
    text,
    valuesOf(`version ${text.replace(/^v(?:ersion)?\.?\s*/i, '')}`).filter(({ kind }) => kind === 'version'),
    versionsOf(facts, name),
    ({ kind }) => kind === 'version',
  );

/* ----------------------------------------------------------------------------- what an entry says in words */

/** Between a label and its value: a colon, the end of a cell, or the marks of the browser's tree. */
const gap = '[\\s:"\'|–-]{1,40}(?:(?:text|cell|gridcell|definition|paragraph|generic|strong)[\\s:"\']+)?';
const money = '(?:(?:us\\$|[$€£¥₹])\\s?\\d[\\d.,]*|\\d[\\d.,]*\\s?(?:€|£|usd|eur|gbp|jpy|inr)\\b)';
const priceLabel = new RegExp(
  `\\b(?:price|pricing|licen[cs]e|costs?(?=\\s*[:\\n])|starting (?:at|from|price)|starts (?:at|from)|subscription|licen[cs]e fee)${gap}(?:from\\s+|is\\s+|starts at\\s+)?(${money}|free\\b(?!\\s+trial))`,
  'giu',
);
const versionLabel = new RegExp(`\\bversion${gap}v?(\\d+(?:\\.\\d+)*)`, 'giu');
const descriptionLabel = new RegExp(
  `(?:^|\\n)[\\s\\w-]*"?(?:description|tagline)\\b${gap}([^"\\n]{10,300})`,
  'iu',
);
const categoryLabel = new RegExp(`\\bcategor(?:y|ies)\\b${gap}([^"\\n:|]{2,60})`, 'iu');

/**
 * Of the values under one label. Several are those of more than one plan, or of other products on the page: one that
 * agrees is the product's own, and otherwise nobody can say which is.
 */
function ofSeveral(all: readonly string[], compare: (text: string) => Shown): Shown | null {
  const each = [...new Set(all)].map(compare);
  const [first] = each;
  if (first === undefined) return null;
  const agreeing = each.find((one) => one.against === 'agrees');
  if (agreeing !== undefined || each.length === 1) return agreeing ?? first;
  return { text: each.map(({ text }) => text).join(', '), against: 'unknown', fact_id: null };
}

/** The price that the words of an entry name. One without a label is there, and nobody can say whose it is. */
function priceInWords(text: string, facts: readonly Fact[], name: string): Shown | null {
  const costs = new RegExp(
    `${escaped(name)}\\s+(?:costs|is priced at|is sold for|sells for|starts at)\\s+(${money})`,
    'giu',
  );
  const labelled = [...text.matchAll(priceLabel), ...text.matchAll(costs)].map(([, value = '']) =>
    /^free$/i.test(value) ? 'Free' : value.replace(/[.,]+$/, ''),
  );
  const own = ofSeveral(labelled, (value) => priceAgainst(value, facts, name));
  if (own !== null) return own;
  const any = valuesOf(text).find(({ kind }) => kind === 'money');
  return any === undefined ? null : { text: any.words, against: 'unknown', fact_id: null };
}

function versionInWords(text: string, facts: readonly Fact[], name: string): Shown | null {
  const said: string[] = [];
  for (const { 0: whole, 1: value = '', index } of text.matchAll(versionLabel)) {
    const line = text.lastIndexOf('\n', index) + 1;
    const end = text.indexOf('\n', index + whole.length);
    // "Requires macOS version 14.0" is the version of something else.
    const sentence =
      text
        .slice(Math.max(line, index - 40), index)
        .split(/[.;]\s/)
        .at(-1) ?? '';
    const after = text.slice(
      index + whole.length,
      Math.min(end === -1 ? text.length : end, index + whole.length + 14),
    );
    const isOfOther = otherVersion.test(sentence) || /^\s+or (?:later|newer|higher|above)\b/i.test(after);
    if (!isOfOther) said.push(value);
  }
  return ofSeveral(said, (value) => versionAgainst(value, facts, name));
}

const metaOf = (markup: string, name: string): string | null => {
  for (const [tag] of markup.matchAll(/<meta\b[^>]*>/gi)) {
    if (!new RegExp(`\\b(?:name|property)\\s*=\\s*["']${name}["']`, 'i').test(tag)) continue;
    const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const text = decoded(content?.[1] ?? content?.[2] ?? '').trim();
    if (text !== '') return text;
  }
  return null;
};

/** The one line of an entry that does not show ours: what it shows in place of it. */
function lineInWords({ markup, text }: ShownPage, { name, one_line }: ProductToFind): Shown | null {
  const compared = (shown: string): Shown => ({
    text: shown.slice(0, 500),
    against: one_line === null ? 'unknown' : 'differs',
    fact_id: null,
  });
  const labelled = descriptionLabel.exec(text)?.[1]?.trim();
  if (labelled !== undefined) return compared(labelled);
  const meta = markup === null ? null : (metaOf(markup, 'og:description') ?? metaOf(markup, 'description'));
  if (meta !== null) {
    // Many a place writes this for each entry out of a form. What a reader sees on the page too is the entry's own.
    const isSeen = plain(text).includes(plain(meta).replace(/(?:\.{3}|…)$/, ''));
    return isSeen ? compared(meta) : { text: meta.slice(0, 500), against: 'unknown', fact_id: null };
  }
  // The first sentence under the name is most likely its description, and nothing says so.
  const lines = text
    .split('\n')
    // The tree of the browser has the words of each element in quotes, behind what the element is.
    .map((line) => ((markup === null ? /"((?:[^"\\]|\\.)+)"/.exec(line)?.[1] : null) ?? line).trim());
  const at = lines.findIndex((line) => plain(line) === plain(name));
  const under =
    at === -1
      ? undefined
      : lines
          .slice(at + 1, at + 6)
          .find((line) => line.split(/\s+/).length >= 3 && valuesOf(line).length === 0);
  if (under === undefined) return null;
  return { text: under.slice(0, 500), against: 'unknown', fact_id: null };
}

const categoryAgainst = (text: string, facts: readonly Fact[]): Shown => {
  const fact = facts.find(({ statement }) => names(statement, text));
  return { text, against: fact === undefined ? 'unknown' : 'agrees', fact_id: fact?.id ?? null };
};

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
  } else if (page.is_entry === true) {
    const line = lineInWords(page, product);
    if (line !== null) shown.one_line = line;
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

  const words = page.is_entry === true ? page.text : null;
  const price =
    priceOf(entity?.offers, facts, name) ?? (words === null ? null : priceInWords(words, facts, name));
  if (price !== null) shown.price = price;
  const stated = textIn(entity?.softwareVersion);
  const version =
    stated !== null
      ? versionAgainst(stated, facts, name)
      : words === null
        ? null
        : versionInWords(words, facts, name);
  if (version !== null) shown.version = version;
  const category =
    textIn([entity?.applicationCategory ?? entity?.category].flat()[0]) ??
    (words === null ? null : (categoryLabel.exec(words)?.[1]?.trim() ?? null));
  if (category !== null) shown.category = categoryAgainst(category, facts);
  return shown;
}

/**
 * What an entry that was out of date differed in, and what this reading could not compare again: the page lost what
 * it said for machines, or was opened in a browser. It still holds, unless the fact that it was held against is gone.
 */
export function stillDiffering(before: ShownFacts, now: ShownFacts, facts: readonly Fact[]): ShownFacts {
  return Object.fromEntries(
    Object.entries(before).filter(([field, { against: was, fact_id }]) => {
      const held = now[field]?.against ?? 'unknown';
      const isGone = fact_id !== null && !facts.some(({ id }) => id === fact_id);
      return was === 'differs' && held === 'unknown' && !isGone;
    }),
  );
}
