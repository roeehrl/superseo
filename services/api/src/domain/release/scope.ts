/**
 * The scope of a standing approval: what it says for each of the eight kinds, its fingerprint, and one
 * sentence for a person. Chapter 28 sections 2.1 and 2.2.
 */
import {
  type StandingKind,
  standingKind,
  standingKindSchema,
} from '@superseo/api-contract/manifest/standing-kinds';
import { refuse } from '@superseo/api-contract/ops';
import { idSchema } from '@superseo/api-contract/primitives';
import { z } from 'zod';
import { hashOf } from '../../pipeline/canonical.ts';

const words = z.string().trim().min(1).max(200);
/** A list whose order means nothing: it is kept sorted, so that one scope has one fingerprint. */
const setOf = <Item extends z.ZodType<string>>(item: Item) =>
  z
    .array(item)
    .min(1)
    .max(50)
    .transform((values) => [...new Set(values)].sort());
const anySetOf = <Item extends z.ZodType<string>>(item: Item) =>
  z
    .array(item)
    .max(50)
    .transform((values) => [...new Set(values)].sort());

const textScope = z.strictObject({ text_kinds: setOf(words), campaign: idSchema.nullable() });
/** A listing by its store and its source. For a listing in a directory, the place names it and both are null. */
const listing = z.strictObject({ store: words.nullable(), product_source_id: idSchema.nullable() });
const stars = z.int().min(1).max(5);

/** Whether a list of the audience says today what a scope holds of it, whatever the order. */
export const sameWords = (now: readonly string[], held: readonly string[]): boolean =>
  JSON.stringify([...new Set(now.map((word) => word.trim()))].sort()) === JSON.stringify(held);

/** `standing_approvals.scope`, by the kind. */
export const standingScopes = {
  post_api: textScope,
  reply_api: textScope,
  review_reply: z.strictObject({
    listing,
    star_range: z
      .strictObject({ from: stars, to: stars })
      .refine((range) => range.from <= range.to, { error: 'The lower end comes first' }),
    // A fault, a price complaint and a hostile review always wait for a person.
    review_kinds: setOf(z.enum(['request', 'question', 'praise', 'not_about_product'])),
  }),
  email_first: z.strictObject({
    campaign: idSchema,
    lead_kind: z.enum(['buyer', 'partner']),
    /** The audience as the person read it. When the audience changes, the scope no longer covers it. */
    audience_rule: z.strictObject({
      audience_id: idSchema,
      traits: anySetOf(words),
      roles: anySetOf(words),
      disqualifiers: anySetOf(words),
    }),
  }),
  email_answer: z.strictObject({
    campaign: idSchema.nullable(),
    reply_details: setOf(z.enum(['later', 'declines', 'wrong_person', 'asks_question'])),
  }),
  listing_change: z.strictObject({ listing, locale: words, fields: setOf(words) }),
  directory_form: z.strictObject({
    directory_kind: words,
    /** The draft version with the listing text that a person approved as an item. */
    listing_text: idSchema,
  }),
  browser_post: textScope,
} as const satisfies Record<StandingKind, z.ZodType>;

export type StandingScope<Kind extends StandingKind = StandingKind> = z.output<(typeof standingScopes)[Kind]>;

export type ScopeOf = {
  [Kind in StandingKind]: { readonly kind: Kind; readonly scope: StandingScope<Kind> };
};
export type KindAndScope = ScopeOf[StandingKind];

/** Reads a stored or a given scope. It refuses one that names what never leaves under a standing approval. */
export function readScope(kind: string, scope: unknown): KindAndScope {
  const known = standingKindSchema.safeParse(kind);
  if (!known.success) {
    throw refuse.invalid('kind', `One of ${standingKindSchema.options.join(', ')}.`);
  }
  const read = standingScopes[known.data].safeParse(scope);
  if (!read.success) {
    const [issue] = read.error.issues;
    const { never_covers } = standingKind(known.data);
    throw refuse.invalid(
      ['scope', ...(issue?.path ?? [])].join('.'),
      `${issue?.message ?? 'It does not fit the kind'}. A standing approval of this kind never covers: ${never_covers.join('. ')}.`,
    );
  }
  return { kind: known.data, scope: read.data } as KindAndScope;
}

/** What makes another standing approval when it changes: `part_of_fingerprint` of the manifest. */
export interface ScopeFields {
  readonly product_id: string;
  readonly kind: StandingKind;
  readonly venue_id: string | null;
  readonly account_id: string | null;
  readonly mailbox_id: string | null;
  readonly route: string;
  readonly scope: unknown;
}

export const scopeFingerprint = (row: ScopeFields): string =>
  hashOf({
    product_id: row.product_id,
    kind: row.kind,
    venue_id: row.venue_id,
    account_id: row.account_id,
    mailbox_id: row.mailbox_id,
    route: row.route,
    scope: row.scope,
  }).toString('hex');

const list = (values: readonly string[]): string =>
  values.map((value) => value.replaceAll('_', ' ')).join(', ');
const some = (label: string, values: readonly string[]): string =>
  values.length === 0 ? '' : ` ${label}: ${list(values)}.`;

/** What may go out, without the place and the account, which a page names from their records. */
function coveredWords(read: KindAndScope): string {
  switch (read.kind) {
    case 'post_api':
      return `Posts of these kinds: ${list(read.scope.text_kinds)}`;
    case 'reply_api':
      return `Replies of these kinds: ${list(read.scope.text_kinds)}`;
    case 'browser_post':
      return `Posts and replies through the browser of these kinds: ${list(read.scope.text_kinds)}`;
    case 'review_reply': {
      const { from, to } = read.scope.star_range;
      return `Replies to reviews of ${from === to ? from : `${from} to ${to}`} stars that are: ${list(read.scope.review_kinds)}`;
    }
    case 'email_first':
      return `First emails and their follow-ups to people who are ${read.scope.lead_kind}s and match one audience rule`;
    case 'email_answer':
      return `Answers to replies that say: ${list(read.scope.reply_details)}`;
    case 'listing_change':
      return `Changes to these fields of the ${read.scope.locale} listing: ${list(read.scope.fields)}`;
    case 'directory_form':
      return `One approved listing text, sent to directories of the kind ${read.scope.directory_kind}`;
  }
}

export interface ScopeNames {
  readonly product: string;
  readonly place: string | null;
  /** The account or the mailbox. */
  readonly from: string | null;
}

/** One plain sentence, from the stored row alone and never from words that the proposer gave. */
export function scopeSentence(read: KindAndScope, names: ScopeNames): string {
  const place = names.place === null ? '' : `, in ${names.place}`;
  const from = names.from === null ? '' : `, from ${names.from}`;
  const rule =
    read.kind === 'email_first'
      ? some('Traits', read.scope.audience_rule.traits) +
        some('Roles', read.scope.audience_rule.roles) +
        some('Never', read.scope.audience_rule.disqualifiers)
      : '';
  return `${coveredWords(read)}, for ${names.product}${place}${from}.${rule}`;
}
