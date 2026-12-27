/**
 * What `store_listings.fields` holds: `{"<field>": <value>}`. A value is a text, a list of texts, or a list of
 * pictures and videos, each with what is known of `name`, `url`, `width`, `height` and `seconds`. The field has
 * the name that the store's rules and its connector use, such as `short_description`.
 */
import type { storeListingSchema } from '@superseo/api-contract/ops/main/store';
import { z } from 'zod';

type Field = z.output<typeof storeListingSchema>['fields'][number];
export type ListingValue = NonNullable<Field['value']>;

const segments = new Intl.Segmenter('en', { granularity: 'grapheme' });
/** As a store counts: a letter with its marks is one, and so is an emoji. */
export const charactersOf = (text: string): number => [...segments.segment(text)].length;

const mediaShape = z.object({
  name: z.string().nullish(),
  url: z.string().nullish(),
  width: z.int().nullish(),
  height: z.int().nullish(),
  seconds: z.number().nullish(),
});

const isAddress = (value: unknown): value is string =>
  typeof value === 'string' && /^https?:\/\//.test(value);

/** Null: nothing is there. */
export function readValue(stored: unknown): ListingValue | null {
  if (stored == null || stored === '') return null;
  if (typeof stored === 'string') return { text: stored, media: null };
  if (!Array.isArray(stored)) {
    return { text: typeof stored === 'object' ? JSON.stringify(stored) : String(stored), media: null };
  }
  if (stored.length === 0) return null;
  const list: readonly unknown[] = stored;
  if (!list.every(isAddress) && list.every((one) => typeof one === 'string')) {
    return { text: list.join(', '), media: null };
  }
  return {
    text: null,
    media: list.map((one) => {
      const known = mediaShape.safeParse(isAddress(one) ? { url: one } : one);
      const { name = null, url = null, width = null, height = null, seconds = null } = known.data ?? {};
      return { name, url, width_px: width, height_px: height, duration_seconds: seconds };
    }),
  };
}

/** The fields that differ between two readings, by name. PostgreSQL keeps the keys of a value in one order. */
export function changedFields(before: unknown, after: unknown) {
  const [old, now] = [before, after].map((fields) => (fields ?? {}) as Readonly<Record<string, unknown>>);
  const names = new Set([...Object.keys(old ?? {}), ...Object.keys(now ?? {})]);
  return [...names]
    .toSorted()
    .filter((field) => JSON.stringify(old?.[field] ?? null) !== JSON.stringify(now?.[field] ?? null))
    .map((field) => ({ field, before: readValue(old?.[field]), after: readValue(now?.[field]) }));
}

/** The words that say nothing of what a person looks for. */
const small = new Set('a an and as at by for from in is it of on or the to use with your'.split(' '));
const words = new Intl.Segmenter('und', { granularity: 'word' });

export const wordsOf = (text: string): string[] => [
  ...new Set(
    [...words.segment(text.normalize('NFKC').toLowerCase())]
      .filter(({ isWordLike }) => isWordLike)
      .map(({ segment }) => segment)
      .filter((word) => !small.has(word)),
  ),
];

/** One of a word and its plural stands for both, as in Apple's keyword field (11 section 5.2). */
export const stemOf = (word: string): string =>
  word.length > 3 && !word.endsWith('ss') ? word.replace(/s$/, '') : word;
