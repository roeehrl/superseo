/** The dated marks that numbers are read against. Chapter 15 sections 3, 5 and 18. */
import type { Wire } from '@superseo/api-contract/ops';
import type { Annotation, Days } from '@superseo/api-contract/ops/main/metric';
import type { Annotations } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';

export type Mark = Selectable<Annotations>;

/** The marks that touch these days: of the platform, of the organization and of one or of every product. */
export async function marksIn(
  ctx: ReadContext,
  { from, to }: Days,
  productId?: string | null,
): Promise<Mark[]> {
  return ctx.trx
    .selectFrom('annotations')
    .selectAll()
    .where((eb) => eb.or([eb('org_id', '=', ctx.orgId), eb('org_id', 'is', null)]))
    .$if(productId !== undefined, (query) =>
      query.where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId ?? null)])),
    )
    .where('starts_on', '<=', to)
    .where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>=', from)]))
    .orderBy('starts_on', 'desc')
    .orderBy('id', 'desc')
    .execute();
}

/** The start and the id of the last mark of a page. */
export const markPlaceSchema = z.tuple([z.iso.date(), z.uuid()]);

interface MarksAsked {
  /** With those that are on every product. Null: all. */
  readonly product_id: string | null;
  readonly subject?: string | undefined;
  readonly kinds?: readonly string[] | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly limit: number;
  readonly after?: z.infer<typeof markPlaceSchema> | undefined;
}

/** A page of marks, the latest start first, with one more than the page holds. */
export async function marksPage(ctx: ReadContext, asked: MarksAsked): Promise<Mark[]> {
  const { product_id, subject, kinds, from, to, limit, after } = asked;
  let query = ctx.trx
    .selectFrom('annotations')
    .selectAll()
    .where((eb) => eb.or([eb('org_id', '=', ctx.orgId), eb('org_id', 'is', null)]));
  if (product_id !== null) {
    query = query.where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', product_id)]));
  }
  if (subject !== undefined) query = query.where('subject', 'in', ['', subject]);
  if (kinds !== undefined) query = query.where('kind', 'in', [...kinds]);
  if (to !== undefined) query = query.where('starts_on', '<=', to);
  if (from !== undefined) {
    query = query.where((eb) => eb.or([eb('ends_on', 'is', null), eb('ends_on', '>=', from)]));
  }
  if (after !== undefined) {
    query = query.where(sql<boolean>`(starts_on, id) < (${after[0]}::date, ${after[1]}::uuid)`);
  }
  return query
    .orderBy('starts_on', 'desc')
    .orderBy('id', 'desc')
    .limit(limit + 1)
    .execute();
}

/** What a mark is on, as far as it can name a number. */
export interface Marked {
  readonly metric: string;
  readonly surface: string;
  readonly product_id: string | null;
  /** The words of its sources, and the values of its dimensions. */
  readonly words: readonly string[];
}

/**
 * A mark with no subject is on everything. The subject of a running listing test is its store and its language, as
 * `google_play/de-DE`, and it is on every number of that store: a store counts installs for all languages together.
 */
export const isOn = (mark: Mark, { metric, surface, product_id, words }: Marked): boolean => {
  if (mark.product_id !== null && mark.product_id !== product_id) return false;
  const named = [metric, surface, ...words];
  const [store = ''] = mark.subject.split('/');
  return (
    mark.subject === '' ||
    named.includes(mark.subject) ||
    (mark.kind === 'test_running' && named.includes(store))
  );
};

/**
 * The marks of what the organization did itself: 09 section 7, 11 section 5, 12, 15 section 3 and 16 section 8.
 * The rest are outside events, and an own word of a person too: a launch of a competitor or a holiday that is
 * taken for a change of ours would let an insight say more than its evidence allows.
 */
const ownChanges = [
  'page_live',
  'page_refreshed',
  'pages_merged',
  'placement_live',
  'listing_live',
  'release',
  'price_change',
  'test_running',
  'lesson_applied',
];
/** Numbers are not compared across these at all, so none of them can explain a change. */
const breaksInNumbers = ['gap', 'source_break'];
export const isOwnChange = (kind: string): boolean => ownChanges.includes(kind);
export const isOutsideEvent = (kind: string): boolean =>
  !isOwnChange(kind) && !breaksInNumbers.includes(kind);

/** What breaks a series. A new model of an engine breaks its answers alone. */
const breaks = ['source_break', 'gap', 'engine_release'];

/**
 * The kind of the mark that forbids to compare a window with the one before, or null. A gap forbids it when it
 * touches either, and the others when they began after the first day.
 */
export function breakBetween(marks: readonly Mark[], marked: Marked, { from, to }: Days): string | null {
  const found = marks.find(
    (mark) =>
      breaks.includes(mark.kind) &&
      isOn(mark, marked) &&
      (mark.kind !== 'engine_release' || marked.metric.startsWith('answers.')) &&
      mark.starts_on <= to &&
      (mark.kind === 'gap' ? mark.ends_on === null || mark.ends_on >= from : mark.starts_on > from),
  );
  return found?.kind ?? null;
}

/** How long after a ranking update no search number may be judged. 09 section 7. */
export const freezeDays = 7;

/** The ranking update that forbids a verdict about search on this day, or undefined. */
export async function updateThatFreezes(
  ctx: ReadContext,
  today: string,
  productId: string,
): Promise<Mark | undefined> {
  return ctx.trx
    .selectFrom('annotations')
    .selectAll()
    .where((eb) => eb.or([eb('org_id', '=', ctx.orgId), eb('org_id', 'is', null)]))
    .where((eb) => eb.or([eb('product_id', 'is', null), eb('product_id', '=', productId)]))
    .where('kind', '=', 'core_update')
    .where('starts_on', '<=', today)
    .where((eb) =>
      eb.or([eb('ends_on', 'is', null), sql<boolean>`ends_on + ${freezeDays}::integer >= ${today}::date`]),
    )
    .orderBy('starts_on', 'desc')
    .limit(1)
    .executeTakeFirst();
}

export async function showMarks(ctx: ReadContext, marks: readonly Mark[]): Promise<Wire<Annotation>[]> {
  const named = await actorsOf(
    ctx,
    marks.map((mark) => ({ by: mark.created_by, via: mark.created_via_login_id })),
  );
  return marks.map((mark) => ({
    id: mark.id,
    product_id: mark.product_id,
    subject: mark.subject,
    kind: mark.kind,
    starts_on: mark.starts_on,
    ends_on: mark.ends_on,
    source: mark.source,
    note: mark.note,
    bundle_id: mark.bundle_id,
    is_platform: mark.org_id === null,
    created_by: named({ by: mark.created_by, via: mark.created_via_login_id }),
    created_at: mark.created_at,
  }));
}
