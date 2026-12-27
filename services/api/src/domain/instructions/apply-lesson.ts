/**
 * A lesson put into the instructions, and taken out again: what `lesson.accept` and `lesson.rollback` share. Chapter
 * 16 sections 7.3 and 8, chapter 21 section 20.
 */
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import type { LessonChange } from '@superseo/api-contract/ops/main/lesson';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { actOf, follow } from '../release/desk.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import { casesFor, type SavedCase, startTest, testable } from './bench.ts';
import { conflictsIn, refuseConflicts } from './conflicts.ts';
import { areSame, changeItems, differenceOf, fromVersionOf, lessonBehind, type StoredItem } from './items.ts';
import {
  holdLayer,
  type LayerKey,
  type LayerRow,
  layerKey,
  layerName,
  layerRows,
  openLayer,
} from './layers.ts';
import { changeOf, itemChangeOf, type LessonRow } from './lessons.ts';
import {
  currentOf,
  insertDraftOfLesson,
  insertOfLesson,
  insertWithoutLesson,
  putInForce,
  versionsOf,
} from './save.ts';
import { comparedWith, type VersionRow } from './versions.ts';

/**
 * The lesson as it stands cannot be applied. It is no fault of the caller, so the job that takes a default makes it
 * wait for a person, who can reject it or save the rule by hand.
 */
const cannotApply = (why: string) =>
  refuse.guardrail('lesson_change', `${why} Reject it, or change the layer by hand.`, {
    operation: 'lesson.reject',
  });

/**
 * What a job may apply without a person (16 section 7.3, 28 section 4). The yes of a person needs none of it. The
 * refusal makes the lesson wait.
 */
export async function refuseWithoutPerson(ctx: ReadContext, lesson: LessonRow): Promise<void> {
  const { caller } = ctx;
  if (caller.kind !== 'job') return;
  const wait = (why: string) => refuse.guardrail('lesson_review', `${why} It waits for a person.`);
  if (lesson.rests_on_outside_text) throw wait('It rests on text from outside.');
  if (lesson.default_action !== 'apply') throw wait('It is not applied by default.');
  // Its time came before its grader. That is no word against it, so it is tried again and not left to a person.
  if (lesson.grade_supports === null) {
    throw refuse.paused('No grader has read its evidence yet. It is applied once one has passed it.');
  }
  if (!lesson.grade_supports) throw wait('The grader found that its evidence does not support it.');
  if (caller.jobKind === 'decision.default') return;
  // Any other job applies it at once, and only where the organization asked for that.
  const settings = await ctx.trx
    .selectFrom('org_settings')
    .select('lesson_review')
    .where('org_id', '=', ctx.orgId)
    .executeTakeFirst();
  if (settings?.lesson_review !== 'auto') throw wait('The organization reads its lessons first.');
}

/** The layer it changes, which may have gone with its campaign or its agent since it was proposed. */
async function keyOf(ctx: ReadContext, change: LessonChange): Promise<LayerKey> {
  try {
    return await layerKey(ctx, change);
  } catch (error) {
    if (error instanceof RefusedError && ['not_found', 'state', 'invalid'].includes(error.refusal.reason)) {
      throw cannotApply(`The ${change.layer} layer that it changes is not there any more.`);
    }
    throw error;
  }
}

/** The one rule is changed as it was shown to whoever decided: never what somebody wrote there since. */
function refuseMoved(change: LessonChange, current: VersionRow | null): void {
  const items = current?.items ?? [];
  if (change.do === 'add') {
    if (items.some(({ text }) => text === change.text)) throw cannotApply('The layer has this rule already.');
    return;
  }
  const rule = items.find(({ id }) => id === change.item_id);
  if (rule === undefined) throw cannotApply('The rule that it changes is not in force any more.');
  if (rule.text !== change.before) {
    throw cannotApply('The rule that it changes says something else since it was proposed.');
  }
}

/** The rules of a layer with the change of the lesson. */
const itemsWith = (
  ctx: WriteContext,
  lessonId: string,
  change: LessonChange,
  before: readonly StoredItem[],
): StoredItem[] =>
  changeItems(before, [itemChangeOf(change)], {
    current: before,
    newId: () => ctx.ids.next(),
    sourceOf: () => ({ kind: 'lesson', lesson_id: lessonId }),
  });

/** Runs a version of a lesson on the saved cases beside the one in force. */
const testBeside = (
  ctx: WriteContext,
  versionId: string,
  current: VersionRow | null,
  cases: readonly SavedCase[],
) => startTest(ctx, versionId, current === null ? null : { id: current.id, version: current.version }, cases);

/**
 * Runs a lesson that was just proposed on the saved cases, where a task has three, so that whoever decides reads the
 * outputs side by side first (16 section 8, step 3). The version is a draft until the lesson is accepted. One that
 * could not be applied as it stands is not worth a run, and `lesson.accept` says why.
 */
export async function tryLesson(
  ctx: WriteContext,
  lesson: Pick<LessonRow, 'id' | 'statement'>,
  change: LessonChange,
): Promise<boolean> {
  const cases = testable(
    await casesFor(ctx, { layer: change.layer, locked: false, agent_type: change.agent_type }),
  );
  if (cases.length === 0) return false;
  const layer = await openLayer(ctx, await layerKey(ctx, change));
  const versions = await versionsOf(ctx, layer);
  const current = currentOf(versions);
  const before = current?.items ?? [];
  if (change.do === 'add' && before.some(({ text }) => text === change.text)) return false;
  const items = itemsWith(ctx, lesson.id, change, before);
  const old = new Map(before.map(({ id, text }) => [id, text]));
  const written = items.filter(({ id, text }) => old.get(id) !== text);
  if ((await conflictsIn(ctx, written)).length > 0) return false;
  const made = await insertDraftOfLesson(ctx, layer, versions, {
    items,
    from: current,
    note: lesson.statement,
    lesson_id: lesson.id,
  });
  await testBeside(ctx, made.id, current, cases);
  return true;
}

/**
 * Puts the version of the layer with the change of the lesson in force, which runs that start after it use: the draft
 * that was tried, as long as it starts from what is in force, or else a new one.
 */
export async function applyLesson(
  ctx: WriteContext,
  lesson: LessonRow,
): Promise<{ id: string; version: number; is_tested: boolean }> {
  const change = changeOf(lesson);
  if (change === null) throw cannotApply('It names no rule of a layer that it would change.');
  const layer = await openLayer(ctx, await keyOf(ctx, change));
  const versions = await versionsOf(ctx, layer);
  const current = currentOf(versions);
  refuseMoved(change, current);
  const before = current?.items ?? [];
  const tried = versions.find(
    (one) =>
      one.state === 'draft' &&
      one.author_kind === 'lesson' &&
      one.lesson_id === lesson.id &&
      (fromVersionOf(one.diff) ?? null) === (current?.version ?? null),
  );
  if (tried !== undefined) {
    await refuseConflicts(ctx, tried.items, before);
    await putInForce(ctx, layer, versions, tried);
    return { id: tried.id, version: tried.version, is_tested: tried.test_result !== null };
  }
  const items = itemsWith(ctx, lesson.id, change, before);
  await refuseConflicts(ctx, items, before);
  const made = await insertOfLesson(ctx, layer, versions, {
    items,
    from: current,
    note: lesson.statement,
    lesson_id: lesson.id,
  });
  const cases = testable(await casesFor(ctx, layer));
  if (cases.length > 0) await testBeside(ctx, made.id, current, cases);
  return { ...made, is_tested: cases.length > 0 };
}

/** So that a later reading can see the change beside its numbers. 16 section 8 step 6, 15 section 3. */
export async function markLesson(ctx: WriteContext, lesson: LessonRow): Promise<void> {
  const { date } = localTime(ctx.now, await zoneOf(ctx.trx, ctx.orgId));
  await ctx.trx
    .insertInto('annotations')
    .values({
      id: ctx.ids.next(),
      org_id: ctx.orgId,
      product_id: lesson.product_id,
      kind: 'lesson_applied',
      starts_on: date,
      ends_on: date,
      source: 'learning',
      note: lesson.statement,
      created_by: ctx.who.membership_id,
      created_via_login_id: ctx.who.login_id,
      created_at: ctx.now,
    })
    .execute();
}

/** What a person was asked about the lesson is answered. */
export async function closeLessonTasks(ctx: WriteContext, lessonId: string): Promise<void> {
  const open = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'org_lesson')
    .where('record_id', '=', lessonId)
    .where('kind', 'in', ['knowledge.lesson_review', 'knowledge.lesson_rollback'])
    .where('state', '=', 'needs_person')
    .orderBy('created_at')
    .execute();
  for (const { id } of open) {
    await follow(actOf(ctx.port), 'tasks', id, { from: ['needs_person'], to: 'done', event: 'task.done' });
  }
}

export interface Withdrawal {
  readonly layer: LayerRow;
  readonly versions: readonly VersionRow[];
  readonly current: VersionRow;
  /** The rules in force without the change of the lesson. */
  readonly items: readonly StoredItem[];
}

/** The lessons whose rules no longer belong in the instructions, among those that wrote a rule of these versions. */
async function withdrawnLessons(ctx: ReadContext, versions: readonly VersionRow[]): Promise<Set<string>> {
  const ids = [
    ...new Set(versions.flatMap(({ items }) => items.flatMap((item) => lessonBehind(item) ?? []))),
  ];
  if (ids.length === 0) return new Set();
  const rows = await ctx.trx
    .selectFrom('org_lessons')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', 'in', ids)
    .where('state', 'in', ['applied', 'waiting_review'])
    .execute();
  const applied = new Set(rows.map(({ id }) => id));
  return new Set(ids.filter((id) => !applied.has(id)));
}

/**
 * The last text of a rule that still holds, going back from a version: never one of a lesson that was itself taken
 * out. Undefined: no such text is left, because a lesson that is gone had added the rule.
 */
function lastGoodText(
  id: string,
  from: VersionRow | null,
  versions: readonly VersionRow[],
  gone: ReadonlySet<string>,
): StoredItem | undefined {
  for (let at = from; at !== null; at = comparedWith(at, versions)) {
    const item = at.items.find((one) => one.id === id);
    const lesson = item === undefined ? null : lessonBehind(item);
    if (item === undefined || lesson === null || !gone.has(lesson)) return item;
  }
  return undefined;
}

/**
 * Puts a rule back where it stood: after the nearest rule before it that is in force, or first. A rule before it may
 * have been out when it was retired and be back since, so older versions are asked too.
 */
function putBack(
  items: readonly StoredItem[],
  item: StoredItem,
  from: VersionRow | null,
  versions: readonly VersionRow[],
): StoredItem[] {
  const inForce = new Set(items.map(({ id }) => id));
  for (let at = from; at !== null; at = comparedWith(at, versions)) {
    const place = at.items.findIndex(({ id }) => id === item.id);
    const neighbour = at.items.slice(0, Math.max(place, 0)).findLast(({ id }) => inForce.has(id));
    if (neighbour !== undefined) {
      return items.toSpliced(items.findIndex(({ id }) => id === neighbour.id) + 1, 0, item);
    }
  }
  return [item, ...items];
}

/**
 * What a rollback would take out of the instructions: what the lesson added leaves, what it rewrote says again what it
 * said, and what it retired comes back to its place. A text that somebody wrote over that of the lesson stays. Null:
 * nothing of the lesson is in force any more.
 */
export async function readWithdrawal(ctx: ReadContext, lesson: LessonRow): Promise<Withdrawal | null> {
  if (lesson.version_instruction_id === null) return null;
  const [layer] = await layerRows(ctx, sql`i.id = ${lesson.version_instruction_id}::uuid`);
  if (layer === undefined) return null;
  const versions = await versionsOf(ctx, layer);
  const current = currentOf(versions);
  const made = versions.find(({ id }) => id === lesson.instruction_version_id);
  if (current === null || made === undefined) return null;
  const start = comparedWith(made, versions);
  const before = start?.items ?? [];
  const gone = (await withdrawnLessons(ctx, versions)).add(lesson.id);
  const { added, rewritten, retired } = differenceOf(before, made.items);
  const leaves = new Set(added.map(({ id }) => id));
  const inForce = new Set(current.items.map(({ id }) => id));
  const good = (id: string) => lastGoodText(id, start, versions, gone);
  let items = current.items
    .filter(({ id }) => !leaves.has(id))
    .flatMap((item) =>
      rewritten.some(({ id, after }) => id === item.id && after === item.text)
        ? (good(item.id) ?? [])
        : [item],
    );
  for (const { id } of retired) {
    const item = inForce.has(id) ? undefined : good(id);
    if (item !== undefined) items = putBack(items, item, start, versions);
  }
  return areSame(items, current.items) ? null : { layer, versions, current, items };
}

/** What happens to each rule: 'The rule "Be brief." leaves the layer Product of Pad'. */
export function wordsOfWithdrawal({ layer, current, items }: Withdrawal): string {
  const { added, rewritten, retired } = differenceOf(current.items, items);
  const where = `the layer ${layerName(layer)}`;
  return [
    ...retired.map(({ text }) => `The rule "${text}" leaves ${where}.`),
    ...rewritten.map(({ before, after }) => `The rule "${before}" says "${after}" again in ${where}.`),
    ...added.map(({ text }) => `The rule "${text}" comes back to ${where}.`),
  ].join(' ');
}

/** Makes the version of the layer without the change of the lesson, and says on it why. */
export async function takeOut(
  ctx: WriteContext,
  lesson: LessonRow,
): Promise<{ id: string; version: number } | null> {
  if (lesson.version_instruction_id !== null) await holdLayer(ctx, lesson.version_instruction_id);
  const found = await readWithdrawal(ctx, lesson);
  if (found === null) return null;
  const { layer, versions, current, items } = found;
  return insertWithoutLesson(ctx, layer, versions, {
    items,
    from: current,
    note: `Without the lesson: ${lesson.statement}`,
    lesson_id: lesson.id,
  });
}
