/** The sources of an item, as a run read them. Chapter 16 section 5.1. */
import type { WriteContext } from '@superseo/api/context';
import type { KnowledgeSource } from '@superseo/api-contract/ops/main/knowledge';
import { z } from 'zod';
import type { Gathered } from './loop.ts';
import { pageWith } from './loop.ts';
import { dayOf } from './model.ts';

/** From the strongest to the weakest. Results of the platform come from lessons, and no page is one. */
const strengths = ['documented', 'measured', 'vendor_published', 'practitioner', 'own_results'] as const;
type Strength = (typeof strengths)[number];
const pageStrengths = ['documented', 'measured', 'vendor_published', 'practitioner'] as const;

/** A quote as a model gives it. Its page and its words are checked by code. */
export const quotedSchema = z.object({
  url: z.string(),
  /** The passage, copied word for word. */
  quote: z.string(),
  /** Who publishes the page. */
  publisher: z.string(),
  source_kind: z.enum(pageStrengths),
  /** The date that the page itself states, as 2027-01-31. */
  source_date: z.string().nullable(),
});
export type Quoted = z.infer<typeof quotedSchema>;

export const howToQuote = `- quotes: the passages that it rests on. source_kind is "documented" where the provider or the place says so on its own page, "measured" for a study with a stated method, "vendor_published" for numbers of a party that sells something related, "practitioner" for advice or a single case. source_date is the date that the page states, or null.`;

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (value: string): boolean =>
  datePattern.test(value) && !Number.isNaN(Date.parse(value)) && dayOf(new Date(value)) === value;

export const standing = (gathered: Gathered, quotes: readonly Quoted[]): Quoted[] =>
  quotes.filter((one) => pageWith(gathered, one) !== undefined);

/** What is told to the model where the words stand nowhere. */
export const notStanding = (gathered: Gathered, quotes: readonly Quoted[]): string[] =>
  quotes
    .filter((one) => pageWith(gathered, one) === undefined)
    .map(({ url, quote }) => `The words "${quote.slice(0, 200)}" do not stand in a page read at ${url}`);

/** One source for a page, with the first passage that was quoted from it. */
export function sourcesOf(gathered: Gathered, quotes: readonly Quoted[]): KnowledgeSource[] {
  const found = new Map<string, KnowledgeSource>();
  for (const one of quotes) {
    const page = pageWith(gathered, one);
    if (page === undefined || found.has(page.url)) continue;
    found.set(page.url, {
      url: page.url,
      publisher: (one.publisher.trim() || new URL(page.url).hostname).slice(0, 300),
      source_kind: one.source_kind,
      source_date: one.source_date !== null && isDate(one.source_date) ? one.source_date : null,
      read_on: dayOf(page.text.read_at),
      opened: true,
      quote: one.quote.trim().slice(0, 2000),
    });
  }
  return [...found.values()];
}

/** One that was only seen in a search result is worth no more than advice until its page is opened. */
const worthOf = ({ source_kind, opened }: KnowledgeSource): number => {
  const place = strengths.indexOf(source_kind);
  return opened ? place : Math.max(place, strengths.indexOf('practitioner'));
};
/** "The strongest kind among its sources." */
export const strengthOf = (sources: readonly KnowledgeSource[]): Strength =>
  strengths[Math.min(...sources.map(worthOf), strengths.length - 1)] ?? 'practitioner';

/** What an item has afterwards: a page that was read again takes the place of its earlier reading. */
export function joined(
  before: readonly KnowledgeSource[],
  read: readonly KnowledgeSource[],
): KnowledgeSource[] {
  const all = new Map(before.map((source) => [source.url, source]));
  for (const source of read) all.set(source.url, source);
  return [...all.values()];
}

/** Stamps the item's own pages that were opened again, with the passage where one was quoted. */
export async function stampSources(
  { trx }: WriteContext,
  itemId: string,
  gathered: Gathered,
  quoted: readonly KnowledgeSource[],
): Promise<void> {
  for (const page of gathered.pages.values()) {
    const passage = quoted.find(({ url }) => url === page.url);
    await trx
      .updateTable('knowledge_sources')
      .set({
        read_on: dayOf(page.text.read_at),
        opened: true,
        ...(passage === undefined ? {} : { quote: passage.quote }),
      })
      .where('item_id', '=', itemId)
      .where('url', 'in', [...new Set([page.url, page.url.replace(/\/$/, '')])])
      .execute();
  }
}
