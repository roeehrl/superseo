/** The listings of a product: their links, their readings and the experiment that freezes one. Chapter 11 section 3. */
import { storeListingRules } from '@superseo/api-contract/manifest/guardrails';
import type { StoreExperimentState } from '@superseo/api-contract/manifest/machines/store_experiment';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { SourceReadState } from '@superseo/api-contract/ops/main/source';
import type {
  listingFieldSchema,
  listingFrozenSchema,
  listingSourceSchema,
  storeListingSchema,
} from '@superseo/api-contract/ops/main/store';
import type { ProductSources, StoreListings } from '@superseo/db';
import { venueFieldsShape } from '@superseo/guardrails/shapes';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { listingAddress } from '../sources/index.ts';
import { charactersOf, type ListingValue, readValue } from './values.ts';

export type ListingSource = Selectable<ProductSources> & { readonly store: string };
export type Reading = Selectable<StoreListings>;
type ShownSource = Wire<z.output<typeof listingSourceSchema>>;
type ShownField = Wire<z.output<typeof listingFieldSchema>>;
type ShownFrozen = Wire<z.output<typeof listingFrozenSchema>>;
type ShownListing = Wire<z.output<typeof storeListingSchema>>;

/** What a reader of rows needs of a context. A job of the worker has it without the rest. */
export type Reads = Pick<ReadContext, 'trx' | 'orgId'>;

export interface OfListing {
  readonly product_id: string;
  readonly store: string;
  readonly source_id?: string | undefined;
}

/** The links of a product to one store, the first added first. One that was removed is not among them. */
export async function listingSources(ctx: Reads, of: OfListing): Promise<ListingSource[]> {
  const rows = await ctx.trx
    .selectFrom('product_sources')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', of.product_id)
    .where('kind', '=', 'store_listing')
    .where('store', '=', of.store)
    .where('removed_at', 'is', null)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  return rows as ListingSource[];
}

/** The listing that a call names: by its source, else the first that the product has in the store. */
export function pickSource(sources: readonly ListingSource[], id: string | undefined): ListingSource {
  const source = id === undefined ? sources[0] : sources.find((one) => one.id === id);
  if (source === undefined) throw refuse.notFound('store listing');
  return source;
}

export const showListingSource = (source: ListingSource): ShownSource => ({
  source_id: source.id,
  store: source.store,
  store_item_id: source.store_item_id,
  storefront: source.storefront,
  url:
    source.url ??
    (source.store_item_id === null
      ? null
      : listingAddress(source.store, source.store_item_id, source.storefront)),
  connection_id: source.connection_id,
  read_state: source.read_state as SourceReadState,
  read_error: source.read_error,
  last_read_at: source.last_read_at,
});

/** The last reading of each language of each of these listings, the language that was read first first. */
export async function lastReadings(ctx: Reads, sourceIds: readonly string[]): Promise<Reading[]> {
  if (sourceIds.length === 0) return [];
  const rows = await ctx.trx
    .selectFrom('store_listings')
    .distinctOn(['product_source_id', 'locale'])
    .selectAll()
    .select(sql<Date>`min(read_at) over (partition by product_source_id, locale)`.as('first_read_at'))
    .where('org_id', '=', ctx.orgId)
    .where('product_source_id', 'in', sourceIds)
    .orderBy('product_source_id')
    .orderBy('locale')
    .orderBy('read_at', 'desc')
    .execute();
  return rows.toSorted(
    (a, b) => a.first_read_at.getTime() - b.first_read_at.getTime() || a.locale.localeCompare(b.locale),
  );
}

const languageOf = (locale: string): string => locale.split('-')[0]?.toLowerCase() ?? '';

/** The language that is shown when nobody names one: English where it is there, else the first that was read. */
export function pickReading(readings: readonly Reading[], language = 'en'): Reading | undefined {
  const asked = language.toLowerCase();
  return (
    readings.find(({ locale }) => locale.toLowerCase() === (asked === 'en' ? 'en-us' : asked)) ??
    readings.find(({ locale }) => languageOf(locale) === languageOf(language)) ??
    readings[0]
  );
}

interface Limits {
  label: string | null;
  characters_least: number | null;
  characters_most: number | null;
  count_most: number | null;
  rules: string[];
}

/** The one of two limits that leaves less. */
const stricter = (a: number | null, b: number | null | undefined, pick: (...of: number[]) => number) =>
  a === null || b == null ? (a ?? b ?? null) : pick(a, b);

/**
 * The limits of a store's fields: those of chapter 23 section 6, and the rulebook's own entry where it is
 * stricter or names one more field.
 */
export async function limitsOf(ctx: Reads, store: string): Promise<Map<string, Limits>> {
  const limits = new Map<string, Limits>();
  const known = storeListingRules.find(({ key }) => key === store);
  for (const { field, ...rule } of known?.fields ?? []) {
    const {
      characters_least,
      characters_most,
      count_most,
      rule: words,
    } = rule as {
      characters_least?: number;
      characters_most?: number;
      count_most?: number;
      rule?: string;
    };
    limits.set(field, {
      label: null,
      characters_least: characters_least ?? null,
      characters_most: characters_most ?? null,
      count_most: count_most ?? null,
      rules: words === undefined ? [] : [words],
    });
  }
  const venue = await ctx.trx
    .selectFrom('venues')
    .select('fields')
    .where('network', '=', store)
    .where('community', 'is', null)
    .executeTakeFirst();
  const entry = venueFieldsShape.safeParse(venue?.fields ?? {});
  for (const [field, own] of Object.entries(entry.success ? entry.data : {})) {
    const held = limits.get(field);
    limits.set(field, {
      label: own.label ?? null,
      characters_least: stricter(held?.characters_least ?? null, own.characters_least, Math.max),
      characters_most: stricter(held?.characters_most ?? null, own.characters_most, Math.min),
      count_most: stricter(held?.count_most ?? null, own.count_most, Math.min),
      rules: [...new Set([...(held?.rules ?? []), ...(own.rules ?? [])])],
    });
  }
  return limits;
}

/** The limit of a reply to a review stands among the fields of its store, and is no field of a listing. */
export const replyField = 'review_reply';

function showField(field: string, value: ListingValue | null, limits: Limits | undefined): ShownField {
  return {
    field,
    label: limits?.label ?? null,
    value,
    characters: value?.text == null ? null : charactersOf(value.text),
    count: value?.media == null ? null : value.media.length,
    characters_least: limits?.characters_least ?? null,
    characters_most: limits?.characters_most ?? null,
    count_most: limits?.count_most ?? null,
    rules: limits?.rules ?? [],
  };
}

export async function showFields(ctx: ReadContext, store: string, reading: Reading): Promise<ShownField[]> {
  const limits = await limitsOf(ctx, store);
  limits.delete(replyField);
  const read = reading.fields as Readonly<Record<string, unknown>>;
  const others = Object.keys(read).filter((field) => !limits.has(field));
  return [...limits.keys(), ...others.toSorted()].map((field) =>
    showField(field, readValue(read[field]), limits.get(field)),
  );
}

/**
 * Whether two languages can be those of one listing, however each is written. `de` is every German listing and
 * `de-AT` is one of them. `de-AT` and `de-DE` are not the same one.
 */
export const sameLanguage = (column: string, language: string): RawBuilder<boolean> => {
  const held = sql`lower(replace(${sql.ref(column)}, '_', '-'))`;
  const asked = language.toLowerCase().replaceAll('_', '-');
  return sql<boolean>`(${held} = ${asked} or starts_with(${held}, ${asked} || '-')
    or starts_with(${asked}, ${held} || '-'))`;
};

/**
 * A test whose stop was approved still shows its variant in the store, until the person has done the task of
 * stopping it or the platform has sent the stop. So long it holds the listing (chapter 11 section 5.3).
 */
export const stillShown = sql<boolean>`(store_experiments.state = 'stopped' and (
  exists (select from tasks open where open.org_id = store_experiments.org_id
    and open.id = store_experiments.task_id
    and open.state in ('scheduled', 'preparing', 'needs_person', 'held', 'sending'))
  or exists (select from approvals yes where yes.org_id = store_experiments.org_id
    and yes.id = store_experiments.stop_approval_id and yes.state = 'approved')))`;

/** What one of these changes: the listing in one language, or with no language all of its languages. */
export interface Target {
  readonly product_id: string;
  readonly store: string;
  readonly source_id?: string | null;
  readonly locale: string | null;
}

/**
 * The experiment that holds a listing. While it is in review or runs, and until the store has stopped showing it,
 * nothing on the listing changes.
 */
export async function frozenBy(ctx: ReadContext, target: Target): Promise<ShownFrozen | null> {
  const { source_id: sourceId = null, locale } = target;
  const row = await ctx.trx
    .selectFrom('store_experiments')
    .select(['id', 'element', 'state', 'read_after', 'last_day'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', target.product_id)
    .where('store', '=', target.store)
    .where((eb) => eb.or([eb('state', 'in', ['in_review', 'running']), stillShown]))
    .$if(locale !== null, (query) => query.where(sameLanguage('locale', locale ?? '')))
    .$if(sourceId !== null, (query) =>
      query.where((eb) =>
        eb.or([eb('product_source_id', '=', sourceId), eb('product_source_id', 'is', null)]),
      ),
    )
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .limit(1)
    .executeTakeFirst();
  if (row === undefined) return null;
  return {
    experiment_id: row.id,
    element: row.element as ShownFrozen['element'],
    state: row.state as StoreExperimentState,
    read_after: row.read_after,
    last_day: row.last_day,
  };
}

/** Refuses a change to a listing that an experiment holds (18a section 9.5). */
export async function mustNotBeFrozen(ctx: ReadContext, target: Target): Promise<void> {
  const frozen = await frozenBy(ctx, target);
  if (frozen === null) return;
  if (frozen.state === 'stopped') {
    throw refuse.state(
      'frozen',
      'The store still shows the variant of an experiment that is being stopped. Nothing on the listing changes before that is done.',
      'store.experiment_get',
    );
  }
  const until = frozen.last_day === null ? '' : ` It runs until ${frozen.last_day} at the latest.`;
  throw refuse.state(
    'frozen',
    `An experiment runs on this listing, and nothing on it changes before it ends.${until}`,
    'store.experiment_get',
  );
}

export async function showListing(
  ctx: ReadContext,
  of: OfListing,
  locale: string | undefined,
): Promise<ShownListing> {
  const sources = await listingSources(ctx, of);
  const source = pickSource(sources, of.source_id);
  const readings = await lastReadings(ctx, [source.id]);
  const reading =
    locale === undefined ? pickReading(readings) : readings.find((one) => one.locale === locale);
  if (reading === undefined && locale !== undefined) throw refuse.notFound('listing in this language');
  return {
    product_id: of.product_id,
    source: showListingSource(source),
    locale: reading?.locale ?? null,
    languages: readings.map((one) => ({ locale: one.locale, last_checked_at: one.last_checked_at })),
    source_ids: sources.map(({ id }) => id),
    reading:
      reading === undefined
        ? null
        : {
            id: reading.id,
            read_via: reading.read_via as 'api' | 'public_page',
            read_at: reading.read_at,
            last_checked_at: reading.last_checked_at,
          },
    fields: reading === undefined ? [] : await showFields(ctx, of.store, reading),
    frozen: await frozenBy(ctx, { ...of, source_id: source.id, locale: reading?.locale ?? null }),
  };
}
