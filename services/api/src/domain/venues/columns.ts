/**
 * The columns of an entry that a change may hold, and whether a change makes the entry stricter. Chapter 16
 * section 12: a stricter rule holds at once and pauses the standing approvals of its place, a looser one waits.
 */
import { textTier } from '@superseo/api-contract/manifest/guardrails';
import { refuse } from '@superseo/api-contract/ops';
import { venueEditSchema } from '@superseo/api-contract/ops/admin/venue';
import { type JsonValue, json } from '@superseo/db';
import { venueRuleShape } from '@superseo/guardrails/shapes';
import { z } from 'zod';
import { type Entry, gatesOf, selfPromotionOf, tierOfEntry } from './entry.ts';
import { type Limits, limitsOf } from './pacing.ts';

const jsonColumns = new Set([
  'pacing',
  'account_gates',
  'disclosure_maker',
  'disclosure_ai',
  'rules',
  'fields',
  'browser_rule',
]);

/** A rule may stand without the page that it was read on. */
const columnsSchema = venueEditSchema.extend({ rules: z.array(venueRuleShape).optional() });

/** A new place has where it is, too. */
const newPlaceSchema = columnsSchema.extend({
  network: z.string().min(1),
  community: z.string().min(1).nullable(),
  name: z.string().min(1),
});

const written = (values: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(values)
      .filter(([, value]) => value !== undefined)
      .map(([column, value]) => [
        column,
        jsonColumns.has(column) && value !== null ? json(value as JsonValue) : value,
      ]),
  );

/** The values of a change as the table takes them. One that is no change of an entry is refused as it stands. */
export function columnsOf(after: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const read = columnsSchema.safeParse(after);
  if (!read.success)
    throw refuse.state(
      'not readable',
      'This change does not fit an entry. Propose it again.',
      'venue.propose',
    );
  return written(read.data);
}

/** The values that a rejection puts back: they stood in the entry, so nothing about them is asked. */
export const columnsBefore = (before: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  written(Object.fromEntries(Object.entries(before).filter(([column]) => column in columnsSchema.shape)));

export function newPlaceOf(after: Readonly<Record<string, unknown>>) {
  const read = newPlaceSchema.safeParse(after);
  if (!read.success)
    throw refuse.state('not readable', 'This is no entry of a place. Propose it again.', 'venue.propose');
  const { network, community, name, ...rest } = read.data;
  return { network, community, name, columns: written(rest) };
}

/* ------------------------------------------------------------------------------------ stricter or looser */

/** Above nothing: the second is stricter. Below: it is looser. */
type Compare = (before: Entry, after: Entry) => number;

/** The platform may do less by hand than by itself, and nothing where the place takes nothing. */
const routeRank = { api: 0, browser: 0, pull_request: 0, by_hand: 1, none: 2 } as const;
const promotionRank = { welcome: 0, case_by_case: 1, limited: 2, banned: 3 } as const;

const route =
  (column: 'listen_route' | 'post_route' | 'reply_route'): Compare =>
  (before, after) =>
    routeRank[after[column] as keyof typeof routeRank] - routeRank[before[column] as keyof typeof routeRank];

/** Of two caps the lower is stricter, and none at all is the loosest. */
const lower = (before: number | null, after: number | null): number => {
  const [was, is] = [before ?? Number.POSITIVE_INFINITY, after ?? Number.POSITIVE_INFINITY];
  return was === is ? 0 : is < was ? 1 : -1;
};
const higher = (before: number | null, after: number | null): number => lower(after ?? 0, before ?? 0);

const cap =
  (read: (limits: Limits) => number | null, compare = lower): Compare =>
  (before, after) => {
    // A state that falls back is not what a change is about.
    const of = (entry: Entry) => read(limitsOf({ ...entry, verify_state: 'verified' }));
    return compare(of(before), of(after));
  };
const rate = (window: { readonly days: number } | null, most: number | undefined): number | null =>
  window === null || most === undefined ? null : most / window.days;

const gate =
  (key: 'age_days' | 'karma' | 'community_karma'): Compare =>
  (before, after) => {
    const of = (entry: Entry) => {
      const value = gatesOf(entry)[key];
      return typeof value === 'number' ? value : null;
    };
    return higher(of(before), of(after));
  };

const asks = (column: 'disclosure_maker' | 'disclosure_ai'): Compare => {
  const of = (entry: Entry) => ((entry[column] as { required?: boolean } | null)?.required === true ? 1 : 0);
  return (before, after) => of(after) - of(before);
};

const comparisons: readonly Compare[] = [
  route('listen_route'),
  route('post_route'),
  route('reply_route'),
  (before, after) => textTier(tierOfEntry(after)).strictness - textTier(tierOfEntry(before)).strictness,
  (before, after) => {
    const [was, is] = [selfPromotionOf(before), selfPromotionOf(after)];
    // Rules that were not read say nothing, so a first reading is stricter only where it forbids something.
    return (is === null ? 0 : promotionRank[is]) - (was === null ? 0 : promotionRank[was]);
  },
  (before, after) => lower(before.links_max, after.links_max),
  asks('disclosure_maker'),
  asks('disclosure_ai'),
  gate('age_days'),
  gate('karma'),
  gate('community_karma'),
  cap(({ account_per_day }) => account_per_day),
  cap(({ account_per_week }) => account_per_week),
  cap(({ minutes_after_last_post }) => minutes_after_last_post, higher),
  cap(({ community }) => rate(community, community?.posts)),
  cap(({ community }) => rate(community, community?.links ?? undefined)),
  cap(({ promotional_share }) => promotional_share?.percent ?? null),
  cap(({ brand_share_percent }) => brand_share_percent),
  cap(({ listing_change }) => rate(listing_change, listing_change?.changes)),
  cap(({ open_pull_requests_most }) => open_pull_requests_most),
  cap(({ messages_most }) => messages_most),
  cap(({ days_between_messages }) => days_between_messages?.least ?? null, higher),
  // A title that has a form, and a language that is asked for, are rules that a check tests by code (23 section 7).
  (before, after) => Number(after.title_form !== null) - Number(before.title_form !== null),
  (before, after) => Number(after.language !== null) - Number(before.language !== null),
];

/**
 * How a change compares with the entry. One that is stricter in anything is `tightened`, also where it is looser
 * in something else: what was allowed may not be any more. `pending`: neither.
 */
export function comparedWith(
  entry: Entry,
  after: Readonly<Record<string, unknown>>,
): 'tightened' | 'loosened' | 'pending' {
  const next = { ...entry, ...after } as Entry;
  const found = comparisons.map((compare) => compare(entry, next));
  if (found.some((one) => one > 0)) return 'tightened';
  return found.some((one) => one < 0) ? 'loosened' : 'pending';
}
