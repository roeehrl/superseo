/** The tracked terms of a listing with their dated readings. Chapter 11 section 5.2, chapter 15 section 8.2. */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { storeTermSchema } from '@superseo/api-contract/ops/main/store';
import type { Samples, TrackedQueries } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import { lastReadings, pickReading, type Reading } from './listings.ts';
import { readValue, stemOf, wordsOf } from './values.ts';

export type Term = Selectable<TrackedQueries>;
type ShownTerm = Wire<z.output<typeof storeTermSchema>>;
/** `on` is a day of the organization's own zone. */
type Day = ShownTerm['days'][number];
type Sample = Pick<
  Selectable<Samples>,
  'tracked_query_id' | 'position' | 'setting' | 'low_confidence' | 'approximate'
> & { readonly at: Date };

/** `tracked_queries.setting` of a term. The rows of `samples` add the `depth` of the results that were read. */
export const termSettingShape = z.object({
  country: z.string().nullish(),
  language: z.string().nullish(),
  device: z.string().nullish(),
});
const depthShape = z.object({ depth: z.int().positive() });

/** One spelling for one term: a store does not tell capitals apart. */
export const termText = (typed: string): string =>
  typed.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** A term of a store. A query of a web search has no listing, and is not found here. */
export async function findTerm(ctx: ReadContext, id: string, productId: string): Promise<Term> {
  const term = await ctx.trx
    .selectFrom('tracked_queries')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('product_id', '=', productId)
    .where('source_id', 'is not', null)
    .executeTakeFirst();
  if (term === undefined) throw refuse.notFound('tracked term');
  return term;
}

const belowTen = 10;

function showDay(on: string, samples: readonly Sample[]): Day {
  const last = samples.toSorted((a, b) => b.at.getTime() - a.at.getTime())[0];
  if (last === undefined) throw new Error('A day of readings has at least one');
  const found = samples.flatMap(({ position }) => (position === null ? [] : [position]));
  const sorted = samples.map(({ position }) => position ?? Infinity).toSorted((a, b) => a - b);
  const middle = sorted[Math.floor((sorted.length - 1) / 2)] ?? Infinity;
  const depths = samples.flatMap(({ setting }) => depthShape.safeParse(setting).data?.depth ?? []);
  return {
    on,
    last_read_at: last.at,
    readings: samples.length,
    found: found.length,
    place: Number.isFinite(middle) ? middle : null,
    best: found.length === 0 ? null : Math.min(...found),
    worst: found.length === 0 ? null : Math.max(...found),
    depth: depths.length === 0 ? null : Math.max(...depths),
    low_confidence: middle > belowTen || samples.some(({ low_confidence }) => low_confidence),
    approximate: samples.some(({ approximate }) => approximate),
  };
}

const rank = (day: Day): number => day.place ?? Infinity;

/**
 * The last day against the one before the two last: it counts when both of these moved the same way. A single
 * day that differs is said to be seen once, and no more.
 */
export function changeOf(days: readonly Day[]): ShownTerm['change'] {
  const [last, before, base] = days;
  if (last === undefined || before === undefined) return null;
  if (base !== undefined) {
    const moved = Math.sign(rank(base) - rank(last)) || 0;
    const alsoMoved = Math.sign(rank(base) - rank(before)) || 0;
    if (moved !== 0 && moved === alsoMoved) {
      const places = base.place === null || last.place === null ? null : base.place - last.place;
      return { state: moved > 0 ? 'better' : 'worse', places, since: before.on };
    }
  }
  return rank(last) === rank(before)
    ? { state: 'same', places: 0, since: before.on }
    : { state: 'seen_once', places: null, since: last.on };
}

/** The fields that a store's search reads. For a store that is not here: every text of the listing. */
const searched: Readonly<Record<string, readonly string[]>> = {
  app_store: ['name', 'subtitle', 'keywords'],
  google_play: ['name', 'short_description', 'full_description'],
  chrome_web_store: ['name', 'summary', 'description'],
};

export function wordsIn(store: string, text: string, reading: Reading): NonNullable<ShownTerm['words']> {
  const read = reading.fields as Readonly<Record<string, unknown>>;
  const asked = wordsOf(text);
  const missing = new Set(asked);
  const fields = (searched[store] ?? Object.keys(read).toSorted()).flatMap((field) => {
    const held = readValue(read[field])?.text;
    if (held == null || isAddress(held)) return [];
    const there = new Set(wordsOf(held).map(stemOf));
    const both = asked.filter((word) => there.has(stemOf(word)));
    for (const word of both) missing.delete(word);
    return both.length === 0 ? [] : [{ field, words: both }];
  });
  return { fields, nowhere: [...missing] };
}
const isAddress = (text: string): boolean => /^https?:\/\/\S+$/.test(text);

async function readSamples(ctx: ReadContext, ids: readonly string[], since: Date) {
  const at = sql<Date>`coalesce(asked_at, sampled_at)`;
  const good = await ctx.trx
    .selectFrom('samples')
    .select(['tracked_query_id', 'position', 'setting', 'low_confidence', 'approximate', at.as('at')])
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'store_rank')
    .where('tracked_query_id', 'in', ids)
    .where('state', '=', 'ok')
    // One that a better source contradicts is not shown (15 section 8.2).
    .where('flagged', '=', false)
    .where('sampled_at', '>=', since)
    .orderBy('sampled_at', 'desc')
    .execute();
  const tried = await ctx.trx
    .selectFrom('samples')
    .distinctOn('tracked_query_id')
    .select(['tracked_query_id', 'state', 'failed_reason', at.as('at')])
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'store_rank')
    .where('tracked_query_id', 'in', ids)
    .where('state', 'in', ['ok', 'failed'])
    .where('sampled_at', '>=', since)
    .orderBy('tracked_query_id')
    .orderBy('sampled_at', 'desc')
    .execute();
  return { good, tried };
}

const dayMs = 86_400_000;

export async function showTerms(
  ctx: ReadContext,
  terms: readonly Term[],
  days: number,
): Promise<ShownTerm[]> {
  if (terms.length === 0) return [];
  const since = new Date(ctx.now.getTime() - days * dayMs);
  const { good, tried } = await readSamples(
    ctx,
    terms.map(({ id }) => id),
    since,
  );
  const zone = await zoneOf(ctx.trx, ctx.orgId);
  const byTerm = new Map<string, Map<string, Sample[]>>();
  for (const sample of good) {
    const ofTerm = byTerm.get(sample.tracked_query_id ?? '') ?? new Map<string, Sample[]>();
    byTerm.set(sample.tracked_query_id ?? '', ofTerm);
    const on = localTime(sample.at, zone).date;
    ofTerm.set(on, [...(ofTerm.get(on) ?? []), sample]);
  }
  const sourceIds = [...new Set(terms.flatMap(({ source_id }) => source_id ?? []))];
  const readings = await lastReadings(ctx, sourceIds);
  const refs = terms.flatMap((term): ActorRef[] => [
    { by: term.added_by, via: term.added_via_login_id },
    { by: term.removed_by, via: term.removed_via_login_id },
  ]);
  const named = await actorsOf(ctx, refs);
  return terms.map((term) => {
    const setting = termSettingShape.parse(term.setting);
    const shown = [...(byTerm.get(term.id) ?? [])]
      .toSorted(([a], [b]) => b.localeCompare(a))
      .map(([on, samples]) => showDay(on, samples));
    const last = tried.find(({ tracked_query_id }) => tracked_query_id === term.id);
    const listing = pickReading(
      readings.filter(({ product_source_id }) => product_source_id === term.source_id),
      setting.language ?? 'en',
    );
    return {
      id: term.id,
      product_id: term.product_id,
      source_id: term.source_id,
      store: term.engine,
      text: term.text,
      setting: {
        country: setting.country ?? null,
        language: setting.language ?? null,
        device: setting.device ?? null,
      },
      state: term.state as ShownTerm['state'],
      added: { by: named({ by: term.added_by, via: term.added_via_login_id }), at: term.created_at },
      removed:
        term.removed_at === null
          ? null
          : { by: named({ by: term.removed_by, via: term.removed_via_login_id }), at: term.removed_at },
      days: shown,
      change: changeOf(shown),
      failed: last?.state === 'failed' ? { at: last.at, reason: last.failed_reason ?? '' } : null,
      words: listing === undefined ? null : wordsIn(term.engine, term.text, listing),
    };
  });
}
