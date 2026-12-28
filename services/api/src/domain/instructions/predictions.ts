/**
 * The check of a lesson's prediction. Chapter 16 section 7.3, step 7: "At each later reading the Analyst checks the
 * prediction. A lesson that fails its check twice is put up for rollback, with a task." The Analyst says it with an
 * insight of the reading, so the evidence stands beside the word, and `insight.save` records it here.
 */
import { refuse } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import type { WriteContext } from '../../context.ts';
import { raiseTask } from '../machines/raise-task.ts';
import { localTime } from '../release/zone.ts';
import { failuresForRollback, predictionReadingOf } from './lessons.ts';

/** The states in which the change of a lesson is in the instructions, so that a reading can show what came of it. */
const inForce = ['applied', 'waiting_review'];

export interface Checked {
  readonly lesson_id: string;
  readonly held: boolean;
  readonly reading_id: string;
  readonly product_id: string;
  /** What the insight says, which is the reason of the task. */
  readonly sentence: string;
}

export async function recordPrediction(ctx: WriteContext, checked: Checked): Promise<void> {
  const { held, product_id } = checked;
  const lesson = await ctx.trx
    .selectFrom('org_lessons')
    .select([
      'id',
      'product_id',
      'statement',
      'state',
      'applied_at',
      'prediction_held',
      'prediction_failures',
      'prediction_checked_at',
      'prediction_reading',
    ])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', checked.lesson_id)
    .forUpdate()
    .executeTakeFirst();
  if (lesson === undefined || (lesson.product_id !== null && lesson.product_id !== product_id))
    throw refuse.notFound('lesson');
  if (!inForce.includes(lesson.state) || lesson.applied_at === null)
    throw refuse.state(
      lesson.state,
      'Only a lesson that is applied has a prediction to check.',
      'lesson.get',
    );
  const reading = await ctx.trx
    .selectFrom('readings')
    .innerJoin('organizations', 'organizations.id', 'readings.org_id')
    .select(['readings.id', 'readings.block_end', 'readings.due_on', 'organizations.time_zone'])
    .where('readings.org_id', '=', ctx.orgId)
    .where('readings.product_id', '=', product_id)
    .where('readings.id', '=', checked.reading_id)
    .executeTakeFirst();
  if (reading === undefined) throw refuse.notFound('reading');
  if (reading.block_end < localTime(lesson.applied_at, reading.time_zone).date)
    throw refuse.invalid(
      'checks_lesson',
      'That block ended before the lesson was applied. A later one checks it.',
    );

  // One reading checks it once. A block that is read again takes the place of what it said before.
  const last = predictionReadingOf(lesson);
  const isAgain = lesson.prediction_checked_at !== null && last?.reading_id === reading.id;
  const before = isAgain && lesson.prediction_held === false ? 1 : 0;
  const failures = lesson.prediction_failures - before + (held ? 0 : 1);
  await ctx.trx
    .updateTable('org_lessons')
    .set({
      prediction_held: held,
      prediction_checked_at: ctx.now,
      prediction_failures: failures,
      prediction_reading: json({ reading_id: reading.id, due_on: reading.due_on }),
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', lesson.id)
    .execute();
  if (held || failures < failuresForRollback || lesson.state !== 'applied') return;
  // Nothing is rolled back by default: the lesson stays applied until a person decides.
  await raiseTask(ctx.port, {
    product_id,
    kind: 'knowledge.lesson_rollback',
    title: `Decide on a lesson that did not hold twice: ${lesson.statement}`,
    reason: checked.sentence,
    record: { kind: 'org_lesson', id: lesson.id },
    minutes: 2,
  });
}
