/**
 * Whose a difference between two readings of a listing is. Chapter 11 sections 5.1 and 12: a change that the
 * organization sent, or that a person typed into the console from our text, is live once the store shows its words.
 * Everything else was changed by somebody outside the platform, and gets its mark on the numbers.
 */
import { actOf, follow } from '@superseo/api/domain/release/desk';
import { sameLanguage } from '@superseo/api/domain/stores/listings';
import { raiseTask } from '@superseo/api/machines';
import { storeName } from '@superseo/api/stores';
import { sql } from 'kysely';
import type { JobContext } from '../context.ts';
import { settleStoreListingShown } from '../mechanism_checks.ts';
import { contextFor } from '../operation-context.ts';
import type { Fields } from './public-page.ts';
import { type AnyListing, type OrgCall, orgOf, sameText } from './source.ts';

/** A placement of a change to this listing. */
export interface Sent {
  readonly id: string;
  readonly state: 'recorded' | 'live' | 'not_found';
  readonly posted_at: Date;
  readonly task_id: string | null;
  /** Null: the change does not say, so it may be in any. */
  readonly locale: string | null;
  readonly fields: Readonly<Record<string, unknown>>;
  readonly has_pictures: boolean;
}

/** A change is judged for 28 days, and a version may wait for weeks before it goes out. */
const looksBackDays = 180;

/** The changes that were sent to this listing or typed in there, the newest first. */
export async function sentChanges(
  { trx, orgId, clock }: OrgCall,
  { id, product_id, store }: AnyListing,
): Promise<Sent[]> {
  const { rows } = await sql<Sent>`
    select p.id, p.state, p.posted_at, p.task_id, coalesce(l.locale, a.payload ->> 'language', v.language) as locale,
      coalesce(nullif(a.payload -> 'fields', 'null'::jsonb), v.fields, '{}') as fields,
      case when a.payload ? 'images' then jsonb_array_length(a.payload -> 'images') > 0
        else coalesce(cardinality(v.asset_ids), 0) > 0 end as has_pictures
    from placements p
      join venues n on n.id = p.venue_id
      left join approvals a on a.org_id = p.org_id and a.id = p.approval_id
      left join draft_versions v on v.org_id = p.org_id and v.id = p.draft_version_id
      left join tasks t on t.org_id = p.org_id and t.id = p.task_id
      left join store_listings l on l.org_id = p.org_id
        and l.id::text = coalesce(a.payload #>> '{record,id}', case t.record_kind when 'store_listing' then t.record_id::text end)
    where p.org_id = ${orgId} and p.product_id = ${product_id} and n.network = ${store}
      and p.state in ('recorded', 'live', 'not_found')
      and p.posted_at > ${clock.now()}::timestamptz - ${looksBackDays} * interval '1 day'
      and (a.payload ->> 'action' = 'listing_change'
        or (a.id is null and t.kind in ('stores.listing_change', 'stores.listing_locale')))
      and (l.product_source_id is null or l.product_source_id = ${id})
    order by p.posted_at desc, p.id`.execute(trx);
  return rows;
}

/** The payload says `description`, and Google Play has a short and a full one. */
const nameIn = ({ store }: Pick<AnyListing, 'store'>, field: string): string =>
  store === 'google_play' && field === 'description' ? 'full_description' : field;
/** No field of a listing, or one that the pictures of the change stand for. */
const noText: ReadonlySet<string> = new Set(['screenshots', 'previews', 'new_version']);

/** The words that a change puts into each field, by the name that a reading has for it. */
export function wordsOf(
  listing: Pick<AnyListing, 'store'>,
  { fields }: Pick<Sent, 'fields'>,
): Map<string, string> {
  return new Map(
    Object.entries(fields).flatMap(([field, value]) => {
      const text = Array.isArray(value) ? value.join(',') : value;
      return noText.has(field) || typeof text !== 'string' || text === ''
        ? []
        : [[nameIn(listing, field), text] as const];
    }),
  );
}

const isSameLanguage = (one: string, other: string): boolean => {
  const [a, b] = [one, other].map((locale) => locale.toLowerCase().replaceAll('_', '-')) as [string, string];
  return a === b || a.startsWith(`${b}-`) || b.startsWith(`${a}-`);
};
export const isIn = ({ locale }: Pick<Sent, 'locale'>, read: string): boolean =>
  locale === null || isSameLanguage(locale, read);

const mediaOf = (fields: Readonly<Record<string, unknown>>): string =>
  JSON.stringify(Object.entries(fields).filter(([, value]) => Array.isArray(value)));

/**
 * Whether the store shows a change. A field that this way of reading does not have, such as Apple's keywords on the
 * public page, says nothing. Pictures have no words by which they are known again: they are live when the pictures
 * are others than before the change was sent.
 */
export function isShown(
  listing: Pick<AnyListing, 'store'>,
  sent: Sent,
  now: Fields,
  before: Readonly<Record<string, unknown>> | null,
): boolean {
  const seen = [...wordsOf(listing, sent)].filter(([field]) => typeof now[field] === 'string');
  if (!seen.every(([field, text]) => sameText(now[field] as string, text))) return false;
  if (sent.has_pictures) return before !== null && mediaOf(before) !== mediaOf(now);
  return seen.length > 0;
}

/** A mark on the numbers of a product, once for the same day, subject and words. */
export async function markListing(
  { trx, orgId }: OrgCall,
  mark: {
    readonly product_id: string;
    readonly kind: 'listing_live' | 'listing_changed_outside' | 'experiment_disturbed';
    readonly subject: string;
    readonly starts_on: string;
    readonly note: string;
  },
): Promise<void> {
  const row = { org_id: orgOf({ orgId }), source: 'collect.store_listing', ...mark };
  const known = await trx
    .selectFrom('annotations')
    .select('id')
    .where((eb) => eb.and(row))
    .limit(1)
    .executeTakeFirst();
  if (known === undefined) await trx.insertInto('annotations').values(row).execute();
}

/** The store shows what was sent: the placement is live, and the numbers get their mark. */
export async function goLive(
  call: OrgCall,
  listing: AnyListing,
  sent: Sent,
  shown: { readonly locale: string; readonly day: string },
): Promise<void> {
  const now = call.clock.now();
  const moved = await follow(actOf(call), 'placements', sent.id, {
    from: ['recorded', 'not_found'],
    to: 'live',
    set: { verified_by: 'api', live_verified_at: now, last_checked_at: now },
    event: 'placement.live',
  });
  if (moved === null) return;
  await settleStoreListingShown(
    { ...call, orgId: orgOf(call) },
    {
      task_id: sent.task_id,
      placement_id: sent.id,
      store: listing.store,
      locale: shown.locale,
      day: shown.day,
    },
  );
  const fields = [...wordsOf(listing, sent).keys(), ...(sent.has_pictures ? ['pictures'] : [])];
  await markListing(call, {
    product_id: listing.product_id,
    kind: 'listing_live',
    subject: `${listing.store}/${shown.locale}`,
    starts_on: shown.day,
    note: `Our change of ${listOf(fields)} is live in ${storeName(listing.store)}`,
  });
}

const words = (field: string): string => field.replaceAll('_', ' ');
export const listOf = (fields: readonly string[]): string =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(fields.map(words));

/** The mark that spoils the result of one experiment has the experiment as its subject. */
export const disturbedSubject = (experimentId: string): string => `store_experiment:${experimentId}`;

/** Somebody changed it in the store itself. A test that runs there is not read as one of two equal halves. */
export async function changedOutside(
  call: OrgCall,
  listing: AnyListing,
  at: { readonly locale: string; readonly day: string; readonly note: string },
): Promise<void> {
  const mark = {
    product_id: listing.product_id,
    subject: `${listing.store}/${at.locale}`,
    starts_on: at.day,
    note: at.note,
  };
  await markListing(call, { ...mark, kind: 'listing_changed_outside' });
  const running = await call.trx
    .selectFrom('store_experiments')
    .select('id')
    .where('org_id', '=', orgOf(call))
    .where('product_id', '=', listing.product_id)
    .where('store', '=', listing.store)
    .where('state', '=', 'running')
    .where((eb) => eb.or([eb('product_source_id', '=', listing.id), eb('product_source_id', 'is', null)]))
    .where(sameLanguage('locale', at.locale))
    .executeTakeFirst();
  if (running === undefined) return;
  await markListing(call, {
    ...mark,
    kind: 'experiment_disturbed',
    subject: disturbedSubject(running.id),
    note: `The listing changed while an experiment ran on it, so its result is not used. ${at.note}`,
  });
}

/**
 * Apple refused the version that carries the change. The approval is spent, so the task comes back as a new one with
 * what Apple says, and a standing approval under which it left pauses itself (chapter 11 section 12).
 */
export async function refusedByStore(
  ctx: JobContext,
  call: OrgCall,
  listing: AnyListing,
  sent: Sent,
  reason: string,
): Promise<void> {
  // From `not_found` it still goes live once a corrected version shows its words, and it is not told twice.
  const moved = await follow(actOf(call), 'placements', sent.id, {
    from: ['recorded'],
    to: 'not_found',
    set: { last_checked_at: call.clock.now() },
    event: 'placement.not_found',
  });
  if (moved === null) return;
  await contextFor(call, ctx).trip('removed', { kind: 'placement', id: sent.id });
  await raiseTask(call, {
    product_id: listing.product_id,
    kind: 'stores.listing_change',
    title: 'Apple rejected the change of the listing',
    reason,
    record: { kind: 'placement', id: sent.id },
  });
}
