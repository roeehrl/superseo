/**
 * Insights: a sentence with slots, each bound to the lineage reference of a value. Chapter 15 sections 6 and 12.
 * The number is read when the sentence is read, so that it cannot differ from the Numbers screen.
 *
 *   showInsights(ctx, rows)   as every list shows them, the revision's included
 *   findInsight(ctx, id)      one, for a caller who may see it
 */
import type { InsightState } from '@superseo/api-contract/manifest/machines/insight';
import { type Confidence, confidenceLevels } from '@superseo/api-contract/manifest/metrics';
import { refuse } from '@superseo/api-contract/ops';
import type { Insight, SlotValue } from '@superseo/api-contract/ops/main/insight';
import type { Insights } from '@superseo/db';
import type { Selectable } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { parseReference } from './reference.ts';
import type { Value } from './types.ts';
import { valuesOf } from './values.ts';

export type InsightRow = Selectable<Insights>;

/** `insights.slots`: what each slot of the sentence stands for, and the number when it was saved. */
const slotsSchema = z.record(
  z.string(),
  z.object({
    lineage: z.string(),
    value: z.enum(['now', 'before', 'difference']),
    saved: z.number().nullable(),
  }),
);
export type StoredSlots = z.infer<typeof slotsSchema>;
export const slotsOf = (row: Pick<InsightRow, 'slots'>): StoredSlots => slotsSchema.parse(row.slots);
export const evidenceOf = (row: Pick<InsightRow, 'evidence'>): string[] =>
  z.array(z.string()).parse(row.evidence);

const inSentence = /\{([a-z_]+)\}/g;
/** The slots that some texts name, in their order. */
export const slotNames = (...texts: readonly string[]): string[] => [
  ...new Set(texts.flatMap((text) => [...text.matchAll(inSentence)]).map(([, name = '']) => name)),
];

/** Every text of an insight that a person reads. Any of them may hold slots, and none a number of its own. */
export const textsOf = (
  row: Pick<InsightRow, 'sentence' | 'mechanism' | 'confidence_reason' | 'other_explanations'>,
): string[] => [row.sentence, row.mechanism, row.confidence_reason, ...row.other_explanations];

/** A text with its numbers in it. */
export function fillIn(text: string, slots: readonly { readonly slot: string; readonly text: string }[]) {
  const texts = new Map(slots.map(({ slot, text: number }) => [slot, number]));
  return text.replace(inSentence, (whole, name) => texts.get(name) ?? whole);
}

/** The number of a value that a slot stands for. */
export const numberIn = (value: Value, which: SlotValue): number | null =>
  which === 'now' ? value.value : which === 'before' ? value.previous : value.difference;

const isShare = (unit: string): boolean => unit === 'rate' || unit === 'share';

/** A number as it stands in a sentence. A difference has its sign, and that of two shares is in points. */
export function inWords(
  number: number | null,
  which: SlotValue,
  unit: string,
  counts?: { readonly count: number | null; readonly base: number | null },
): string {
  if (
    isShare(unit) &&
    which !== 'difference' &&
    counts?.base !== null &&
    counts?.base !== undefined &&
    counts.base < 100 &&
    counts.count !== null
  ) {
    return `${counts.count} of ${counts.base}`;
  }
  if (number === null) return 'no value';
  const sign = which === 'difference' && number > 0 ? '+' : '';
  const shown = isShare(unit) ? number * 100 : number;
  const digits = unit === 'count' || (isShare(unit) && Math.abs(shown) >= 10) ? 0 : 1;
  const text = shown.toLocaleString('en-US', { maximumFractionDigits: digits });
  return `${sign}${text}${isShare(unit) ? (which === 'difference' ? ' points' : '%') : ''}`;
}

/** Two readings of a rate can differ in the last bits. */
const isSameNumber = (a: number | null, b: number | null): boolean =>
  a === b || (a !== null && b !== null && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)));

export async function showInsights(ctx: ReadContext, rows: readonly InsightRow[]) {
  const slots = new Map(rows.map((row) => [row.id, slotsOf(row)]));
  const references = [...slots.values()].flatMap((one) =>
    Object.values(one).flatMap(({ lineage }) => parseReference(lineage) ?? []),
  );
  const values = await valuesOf(ctx, references);
  const ref = (row: InsightRow) => ({ by: row.saved_by, via: row.saved_via_login_id, run: row.run_id });
  const named = await actorsOf(ctx, rows.map(ref));
  return rows.map((row) => {
    const stored = slots.get(row.id) ?? {};
    // In the order of the texts: the database keeps no order of the names.
    const filled = slotNames(...textsOf(row)).flatMap((slot) => {
      const one = stored[slot];
      if (one === undefined) return [];
      const { lineage, value, saved } = one;
      const found = values.get(lineage);
      const number = found === undefined ? null : numberIn(found, value);
      return {
        slot,
        lineage,
        value,
        number,
        text: inWords(
          number,
          value,
          found?.unit ?? 'count',
          found === undefined
            ? undefined
            : value === 'before'
              ? { count: found.previous_count, base: found.previous_base }
              : { count: found.count, base: found.base },
        ),
        was_revised: !isSameNumber(number, saved),
      };
    });
    return {
      id: row.id,
      product_id: row.product_id,
      campaign_id: row.campaign_id,
      reading_id: row.reading_id,
      surface: row.surface,
      kind: row.kind,
      sentence: fillIn(row.sentence, filled),
      slots: filled,
      evidence: evidenceOf(row),
      confidence: row.confidence as Confidence,
      confidence_reason: fillIn(row.confidence_reason, filled),
      rung: (confidenceLevels.find(({ key }) => key === row.confidence)?.rung ?? null) as Insight['rung'],
      mechanism: fillIn(row.mechanism, filled),
      state: row.state as InsightState,
      revision_id: row.revision_id,
      superseded_by: row.superseded_by,
      objection: row.objection,
      saved_by: named(ref(row)),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  });
}

export async function findInsight(ctx: ReadContext, id: string, lock = false): Promise<InsightRow> {
  let query = ctx.trx.selectFrom('insights').selectAll().where('org_id', '=', ctx.orgId).where('id', '=', id);
  if (lock) query = query.forUpdate();
  const row = await query.executeTakeFirst();
  if (row === undefined) throw refuse.notFound('insight');
  ctx.inScope(row.product_id);
  return row;
}
