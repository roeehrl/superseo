/**
 * When two proposals are one item, and what a person said no to. Chapter 08 section 2: the same item is never proposed
 * again unchanged. The words are compared, and with them where it goes and for whom.
 */
import { z } from 'zod';
import type { ItemRow } from './items.ts';
import { sameWords } from './waiting.ts';

const places = ['venue_id', 'audience_id', 'campaign_id', 'route'] as const;

const sayingSchema = z.strictObject({
  title: z.string(),
  detail: z.string(),
  venue_id: z.uuid().nullable(),
  audience_id: z.uuid().nullable(),
  campaign_id: z.uuid().nullable(),
  route: z.string().nullable(),
});
export type Saying = z.output<typeof sayingSchema>;

type Asked = Pick<Saying, 'title' | 'detail'> & {
  readonly [Name in (typeof places)[number]]?: string | null | undefined;
};

export const sayingOf = ({ title, detail, venue_id, audience_id, campaign_id, route }: ItemRow): Saying => ({
  title,
  detail,
  venue_id,
  audience_id,
  campaign_id,
  route,
});

/** What the item said each time it was disputed. */
export const disputedWordsOf = (row: Pick<ItemRow, 'disputed_words'>): Saying[] =>
  z.array(sayingSchema).parse(row.disputed_words);

/** What `asked` leaves out says nothing against it: a campaign can take an item long after it was proposed. */
export const isSameItem = (held: Saying, asked: Asked): boolean =>
  sameWords(held.title) === sameWords(asked.title) &&
  sameWords(held.detail) === sameWords(asked.detail) &&
  places.every((name) => asked[name] === undefined || asked[name] === held[name]);
