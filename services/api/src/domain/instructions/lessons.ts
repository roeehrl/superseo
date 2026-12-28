/** Lessons as every answer shows them, and what one changes. Chapter 16 sections 7 and 8, chapter 21 section 20. */

import type { LessonState } from '@superseo/api-contract/manifest/machines/lesson';
import type { Confidence } from '@superseo/api-contract/manifest/metrics';
import { type OutputOf, refuse } from '@superseo/api-contract/ops';
import type { ItemChange } from '@superseo/api-contract/ops/main/instruction';
import type contracts from '@superseo/api-contract/ops/main/lesson';
import {
  type LessonChange,
  lessonChangeSchema,
  predictionReadingSchema,
} from '@superseo/api-contract/ops/main/lesson';
import type { OrgLessons } from '@superseo/db';
import { type RawBuilder, type Selectable, sql } from 'kysely';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { evidenceKey, readEvidence, refsOf } from './evidence.ts';
import { differenceOf, fromVersionOf, itemsOf, type StoredItem } from './items.ts';
import { testOf } from './versions.ts';

export type ShownLesson = OutputOf<(typeof contracts)['operations']['lesson.propose']>;

export interface LessonRow extends Omit<Selectable<OrgLessons>, 'state' | 'scope'> {
  readonly state: LessonState;
  readonly scope: ShownLesson['scope'];
  readonly product_name: string | null;
  readonly version_instruction_id: string | null;
  readonly version_number: number | null;
  readonly version_diff: unknown;
  /** The run on the saved cases of the version it made, or of the draft that it would make current. */
  readonly test_result: unknown;
}

/** Lessons that a condition on `l` holds, the newest first where nothing else is asked. */
export async function lessonRows(
  ctx: ReadContext,
  where: RawBuilder<unknown>,
  rest: RawBuilder<unknown> = sql`order by l.created_at desc, l.id desc`,
): Promise<LessonRow[]> {
  const { rows } = await sql<LessonRow>`
    select l.*, p.name as product_name, v.instruction_id as version_instruction_id, v.version as version_number,
      v.diff as version_diff, tried.test_result
    from org_lessons l
    left join products p on p.org_id = l.org_id and p.id = l.product_id
    left join instruction_versions v on v.org_id = l.org_id and v.id = l.instruction_version_id
    left join lateral (
      select t.test_result from instruction_versions t
      where t.org_id = l.org_id and t.lesson_id = l.id and t.author_kind = 'lesson'
      order by t.id is not distinct from l.instruction_version_id desc, t.version desc limit 1
    ) tried on true
    where l.org_id = ${ctx.orgId} and ${where} ${rest}`.execute(ctx.trx);
  return rows;
}

/** One lesson that the caller may see. `lock` holds it until the transaction ends. */
export async function findLesson(ctx: ReadContext, id: string, lock = false): Promise<LessonRow> {
  const [row] = await lessonRows(ctx, sql`l.id = ${id}::uuid`, lock ? sql`for update of l` : sql``);
  if (row === undefined) throw refuse.notFound('lesson');
  // One for the whole organization is read by the agents of every product.
  if (row.product_id !== null) ctx.inScope(row.product_id);
  return row;
}

/** What it changes. Null for a stored change that names no rule of a layer. */
export const changeOf = (row: Pick<LessonRow, 'change'>): LessonChange | null =>
  lessonChangeSchema.safeParse(row.change).data ?? null;

/** The same as a change of `changeItems`, for what applies it. */
export function itemChangeOf(change: LessonChange): ItemChange {
  if (change.do === 'add') return { do: 'add', text: change.text ?? '' };
  const id = change.item_id ?? '';
  return change.do === 'retire' ? { do: 'retire', id } : { do: 'rewrite', id, text: change.text ?? '' };
}

/** How often a prediction fails before a person is asked about a rollback: 16 section 7.3, step 7. */
export const failuresForRollback = 2;

export const predictionReadingOf = (row: Pick<LessonRow, 'prediction_reading'>) =>
  predictionReadingSchema.safeParse(row.prediction_reading).data ?? null;

const refsIn = (
  row: LessonRow,
): Readonly<Record<'proposed' | 'applied' | 'rejected' | 'rolled_back', ActorRef>> => ({
  proposed: { by: row.proposed_by, via: row.proposed_via_login_id, run: row.proposed_run_id },
  applied: { by: row.applied_by, via: row.applied_via_login_id },
  rejected: { by: row.rejected_by, via: row.rejected_via_login_id },
  rolled_back: { by: row.rolled_back_by, via: row.rolled_back_via_login_id },
});

/** Whether a record that a lesson rests on is one that the caller may read: of its product, or of none. */
export const isOwn = (ctx: ReadContext, { product_id }: { readonly product_id: string | null }): boolean =>
  ctx.productId === null || product_id === null || product_id === ctx.productId;

/** `with_outside`: the words of others that the evidence holds go beside the answer, as data. */
export async function showLessons(
  ctx: ReadContext,
  rows: readonly LessonRow[],
  { with_outside = false }: { with_outside?: boolean } = {},
): Promise<ShownLesson[]> {
  if (rows.length === 0) return [];
  const evidence = await readEvidence(
    ctx,
    rows.flatMap((row) => refsOf(row.evidence)),
  );
  const named = await actorsOf(
    ctx,
    rows.flatMap((row) => Object.values(refsIn(row))),
  );
  // A lesson for the whole organization rests on several products, and an agent of one reads that one's alone.
  for (const [key, one] of evidence) if (!isOwn(ctx, one)) evidence.delete(key);
  if (with_outside) for (const { outside } of evidence.values()) if (outside !== null) ctx.outside(outside);
  return rows.map((row): ShownLesson => {
    const refs = refsIn(row);
    const isOpen = row.state === 'proposed';
    return {
      id: row.id,
      statement: row.statement,
      scope: row.scope,
      product: row.product_id === null ? null : { id: row.product_id, name: row.product_name ?? '' },
      state: row.state,
      evidence: refsOf(row.evidence).map((ref) => {
        const found = evidence.get(evidenceKey(ref));
        return {
          ...ref,
          text: found?.text ?? null,
          confidence: (found?.confidence ?? null) as Confidence | null,
          is_from_outside: found !== undefined && found.outside_source !== null,
          at: found?.at?.toISOString() ?? null,
        };
      }),
      rests_on_outside_text: row.rests_on_outside_text,
      outside_source: row.outside_source,
      change: changeOf(row),
      instruction_version:
        row.instruction_version_id === null || row.version_instruction_id === null
          ? null
          : {
              id: row.instruction_version_id,
              instruction_id: row.version_instruction_id,
              version: row.version_number ?? 1,
              from_version: fromVersionOf(row.version_diff) ?? null,
            },
      test: testOf(row),
      prediction: {
        text: row.prediction,
        reading: predictionReadingOf(row),
        held: row.prediction_held,
        checked_at: row.prediction_checked_at?.toISOString() ?? null,
        failures: row.prediction_failures,
        is_up_for_rollback:
          (row.state === 'applied' || row.state === 'waiting_review') &&
          row.prediction_failures >= failuresForRollback,
      },
      grade:
        row.graded_at === null
          ? null
          : {
              supports: row.grade_supports === true,
              reason: row.grade_reason ?? '',
              at: row.graded_at.toISOString(),
            },
      proposed: { by: named(refs.proposed), at: row.created_at.toISOString() },
      answer_by: isOpen ? (row.answer_by?.toISOString() ?? null) : null,
      default_action: isOpen ? (row.default_action as ShownLesson['default_action']) : null,
      // One that is applied by default does not expire.
      expires_at: isOpen && row.default_action === 'wait' ? (row.expires_at?.toISOString() ?? null) : null,
      defaulted_at: row.defaulted_at?.toISOString() ?? null,
      applied: row.applied_at === null ? null : { by: named(refs.applied), at: row.applied_at.toISOString() },
      rejected:
        row.rejected_at === null
          ? null
          : {
              by: named(refs.rejected),
              at: row.rejected_at.toISOString(),
              reason: row.rejected_reason ?? '',
            },
      rolled_back:
        row.rolled_back_at === null
          ? null
          : {
              by: named(refs.rolled_back),
              at: row.rolled_back_at.toISOString(),
              reason: row.rolled_back_reason ?? '',
            },
      expired_at: row.expired_at?.toISOString() ?? null,
      shared_at: row.shared_at?.toISOString() ?? null,
    };
  });
}

/** One lesson for the answer of an operation that made or changed it. */
export async function showLesson(ctx: ReadContext, id: string): Promise<ShownLesson> {
  const [shown] = await showLessons(ctx, [await findLesson(ctx, id)]);
  if (shown === undefined) throw new Error(`The lesson ${id} was not read`);
  return shown;
}

/**
 * The versions that carry what a lesson changed: the one it made, and each later one that nobody took it out of.
 * The runs that read one of these are the runs that the lesson reached.
 */
export async function versionsWith(
  ctx: ReadContext,
  lesson: Pick<
    LessonRow,
    'instruction_version_id' | 'version_instruction_id' | 'version_number' | 'version_diff'
  >,
): Promise<string[]> {
  if (lesson.instruction_version_id === null || lesson.version_number === null) return [];
  const rows = await ctx.trx
    .selectFrom('instruction_versions')
    .select(['id', 'version', 'items', 'made_current_at'])
    .where('org_id', '=', ctx.orgId)
    .where('instruction_id', '=', lesson.version_instruction_id)
    .orderBy('version', 'desc')
    .execute();
  const versions = rows.map((row) => ({ ...row, items: itemsOf(row.items) }));
  const made = versions.find(({ id }) => id === lesson.instruction_version_id);
  if (made === undefined) return [];
  const from = fromVersionOf(lesson.version_diff);
  const before =
    versions.find(({ version }) => version === from) ??
    versions.find((one) => one.version < made.version && one.made_current_at !== null);
  const { added, rewritten, retired } = differenceOf(before?.items ?? [], made.items);
  const written = [
    ...added.map(({ id, text }) => ({ id, text })),
    ...rewritten.map((one) => ({ id: one.id, text: one.after })),
  ];
  const carries = (items: readonly StoredItem[]) =>
    written.every(({ id, text }) => items.some((item) => item.id === id && item.text === text)) &&
    retired.every(({ id }) => !items.some((item) => item.id === id));
  return versions.filter((one) => one.version >= made.version && carries(one.items)).map(({ id }) => id);
}
