/**
 * The record that a lesson leaves the organization as. What code can tell is told here from the evidence, in words
 * of closed lists and in bands. The one sentence in general terms is written by the job `lesson.share`, and is null
 * until then. Chapter 16 section 9.
 */

import { type SharedLesson, sharedLessonSchema } from '@superseo/api-contract/ops/main/lesson';
import type { ProductType } from '@superseo/api-contract/ops/main/product';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { evidenceOf, showInsights } from '../metrics/insights.ts';
import { refsOf } from './evidence.ts';
import type { LessonRow } from './lessons.ts';

/** The one word that all of them say, or null. */
const only = <Word>(words: readonly (Word | null)[]): Word | null => {
  const said = new Set(words.filter((word) => word !== null));
  const [first] = said;
  return said.size === 1 && first !== undefined ? first : null;
};

const bandOf = (count: number): SharedLesson['size'] =>
  count < 1
    ? null
    : count < 10
      ? 'under_10'
      : count < 100
        ? '10_to_99'
        : count < 1000
          ? '100_to_999'
          : '1000_or_more';

/** The record as it would leave now. No name, no exact number, no date and no text of anybody is in it. */
export async function buildSharedRecord(ctx: ReadContext, lesson: LessonRow): Promise<SharedLesson> {
  const refs = refsOf(lesson.evidence);
  const idsOf = (kind: (typeof refs)[number]['kind']) =>
    refs.filter((ref) => ref.kind === kind).map(({ id }) => id);
  const rows =
    idsOf('insight').length === 0
      ? []
      : await ctx.trx
          .selectFrom('insights')
          .selectAll()
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', idsOf('insight'))
          .execute();
  const insights = await showInsights(ctx, rows);
  const checkIds = [
    ...idsOf('check'),
    ...rows.flatMap((row) =>
      evidenceOf(row).flatMap((one) => (one.startsWith('check:') ? [one.slice('check:'.length)] : [])),
    ),
  ];
  const { rows: checks } = await sql<{ check_key: string; result: string; network: string | null }>`
    select m.check_key, m.result, v.network from mechanism_checks m
    left join placements p on p.org_id = m.org_id and p.id = m.placement_id
    left join venues v on v.id = p.venue_id
    where m.org_id = ${ctx.orgId} and m.id = any(${checkIds}::uuid[])`.execute(ctx.trx);
  const { rows: places } = await sql<{ network: string; is_removed: boolean; is_live: boolean }>`
    select v.network, p.removed_at is not null as is_removed, p.live_verified_at is not null as is_live
    from placements p join venues v on v.id = p.venue_id
    where p.org_id = ${ctx.orgId} and p.id = any(${idsOf('placement')}::uuid[])
    union all
    select v.network, false, false from opportunities o join venues v on v.id = o.venue_id
    where o.org_id = ${ctx.orgId} and o.id = any(${idsOf('opportunity')}::uuid[])`.execute(ctx.trx);
  const { rows: types } = await sql<{ type: ProductType | null }>`
    select distinct type from products where org_id = ${ctx.orgId}
      and (${lesson.product_id}::uuid is null or id = ${lesson.product_id}::uuid)`.execute(ctx.trx);

  const direction = only([
    ...checks.map(({ result }) =>
      result === 'fired' ? ('helped' as const) : result === 'did_not_fire' ? ('no_effect' as const) : null,
    ),
    ...places.map(({ is_removed, is_live }) =>
      is_removed ? ('hurt' as const) : is_live ? ('helped' as const) : null,
    ),
  ]);
  const has = (confidence: string) => insights.some((one) => one.confidence === confidence);
  const isFact = has('fact') || checks.length > 0 || places.length > 0;
  // The counts behind the sentence, or else how many results there are.
  const counts = insights.flatMap(({ slots }) =>
    slots.flatMap(({ value, number }) =>
      value === 'difference' || number === null || !Number.isInteger(number) ? [] : [number],
    ),
  );
  const readings = new Set([...rows.flatMap(({ reading_id }) => reading_id ?? []), ...idsOf('reading')]).size;
  const held = readings + (lesson.prediction_held === true ? 1 : 0);
  return {
    claim: null,
    surface: only(insights.map(({ surface }) => surface)),
    product_type: only(types.map(({ type }) => type)),
    place: only([...checks.map(({ network }) => network), ...places.map(({ network }) => network)]),
    mechanism: only(checks.map(({ check_key }) => check_key)),
    direction,
    evidence_class: has('measured') ? 'measured' : has('likely') ? 'likely' : isFact ? 'fact' : null,
    size: bandOf(Math.max(checks.length + places.length, ...counts)),
    held_for: held < 1 ? null : held === 1 ? 'one' : held === 2 ? 'two' : 'three_or_more',
    relates_to:
      lesson.knowledge_item_id === null
        ? null
        : {
            knowledge_item_id: lesson.knowledge_item_id,
            says:
              direction === null || direction === 'no_effect'
                ? null
                : direction === 'helped'
                  ? 'supports'
                  : 'contradicts',
          },
  };
}

/** The record word for word, where it was built. */
export const storedSharedRecord = (lesson: Pick<LessonRow, 'shared_payload'>): SharedLesson | null =>
  lesson.shared_payload === null ? null : sharedLessonSchema.parse(lesson.shared_payload);

/** `org_lessons.withheld_reason`. What the check found is not said here either (16 section 9.4). */
const withheld: Readonly<Record<string, string>> = {
  not_whole: 'What it rests on does not fill the record, so nothing left.',
  nothing_general: 'Nothing general was left of it without names and numbers, so nothing left.',
  names: 'Its sentence could not be written without a name, a number or a quote of yours, so nothing left.',
  could_identify:
    'A second check could not rule out that a reader would know your organization by it, so nothing left.',
};

export type SharingStatus = 'left' | 'would_leave' | 'stays';

/** Whether it left, will leave or stays, and why. 16 section 9.1. */
export function sharingOf(
  lesson: Pick<
    LessonRow,
    'state' | 'shared_at' | 'prediction_held' | 'prediction_failures' | 'withheld_reason'
  >,
  isOn: boolean,
): { status: SharingStatus; why: string } {
  if (lesson.shared_at !== null) return { status: 'left', why: 'This record left the organization.' };
  if (['rejected', 'rolled_back', 'expired'].includes(lesson.state)) {
    return {
      status: 'stays',
      why: `The lesson is ${lesson.state.replace('_', ' ')}. Only one that is applied leaves.`,
    };
  }
  if (!isOn) return { status: 'stays', why: 'An admin turned the sharing of lessons off.' };
  if (lesson.state === 'proposed') {
    return {
      status: 'would_leave',
      why: 'It leaves once it is applied and has held at one further reading.',
    };
  }
  if (lesson.withheld_reason !== null) {
    const why = withheld[lesson.withheld_reason];
    return { status: 'stays', why: `${why} It is checked again after the next reading at which it holds.` };
  }
  if (lesson.prediction_held === true) {
    return { status: 'would_leave', why: 'It has held at one further reading, and leaves next.' };
  }
  return {
    status: 'would_leave',
    why:
      lesson.prediction_failures > 0
        ? 'It did not hold at its last reading. It leaves only once it has held at one.'
        : 'It leaves once it has held at one further reading.',
  };
}
