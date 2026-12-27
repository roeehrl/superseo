/** A lesson applied, refused, or taken out again. Chapter 16 sections 7.3 and 8, chapter 21 section 20. */
import type { LessonState } from '@superseo/api-contract/manifest/machines/lesson';
import { refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/lesson';
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  applyLesson,
  changeOf,
  closeLessonTasks,
  findLesson,
  type LessonRow,
  markLesson,
  readWithdrawal,
  refuseWithoutPerson,
  showLesson,
  takeOut,
  versionsWith,
  wordsOfWithdrawal,
} from '../../../domain/instructions/index.ts';

const isApplied = (state: LessonState) => state === 'applied' || state === 'waiting_review';
const recordOf = ({ id, statement, product_id }: LessonRow) => ({
  kind: 'org_lesson' as const,
  id,
  name: statement,
  product_id,
});

/** The lesson that somebody decides on, held until the transaction ends. The first answer counts. */
async function openLesson(ctx: ReadContext, id: string): Promise<LessonRow> {
  const lesson = await findLesson(ctx, id, true);
  if (lesson.state === 'proposed') return lesson;
  if (isApplied(lesson.state)) {
    throw refuse.state('applied already', 'A rollback takes its rule out again.', 'lesson.rollback');
  }
  throw refuse.state(
    lesson.state.replace('_', ' '),
    'It is decided. Propose it anew if it holds after all.',
    'lesson.propose',
  );
}

function refuseNotApplied({ state }: LessonRow): void {
  if (isApplied(state)) return;
  throw state === 'proposed'
    ? refuse.state('proposed', 'Nothing of it is in the instructions yet. Reject it.', 'lesson.reject')
    : refuse.state(state.replace('_', ' '), 'Nothing of it is in the instructions.', 'lesson.get');
}

/** The runs under way that read the rule: they finish on the version they began with. */
async function runsUnderWay(ctx: ReadContext, lesson: LessonRow): Promise<number> {
  const versions = await versionsWith(ctx, lesson);
  const { rows } = await sql<{ n: number }>`
    select count(*)::int as n from runs where org_id = ${ctx.orgId} and finished_at is null
      and instruction_version_ids && ${versions}::uuid[]`.execute(ctx.trx);
  return rows[0]?.n ?? 0;
}

export default mainPart(contracts, {
  'lesson.accept': {
    async run(ctx, { id }) {
      const lesson = await openLesson(ctx, id);
      await refuseWithoutPerson(ctx, lesson);
      const made = await applyLesson(ctx, lesson);
      await ctx.transition({
        table: 'org_lessons',
        id,
        from: ['proposed'],
        to: 'applied',
        set: { instruction_version_id: made.id },
      });
      await markLesson(ctx, lesson);
      await closeLessonTasks(ctx, id);
      ctx.record(recordOf(lesson));
      ctx.audit({
        details: {
          instruction_version_id: made.id,
          version: made.version,
          layer: changeOf(lesson)?.layer ?? null,
          is_tested: made.is_tested,
        },
      });
      return showLesson(ctx, id);
    },
  },

  'lesson.reject': {
    async run(ctx, { id, reason }) {
      const lesson = await openLesson(ctx, id);
      await ctx.transition({
        table: 'org_lessons',
        id,
        from: ['proposed'],
        to: 'rejected',
        set: { rejected_reason: reason },
      });
      await closeLessonTasks(ctx, id);
      ctx.record(recordOf(lesson));
      ctx.audit({ reason });
      return showLesson(ctx, id);
    },
  },

  'lesson.rollback': {
    async would(ctx, { id }) {
      const lesson = await findLesson(ctx, id);
      refuseNotApplied(lesson);
      const found = await readWithdrawal(ctx, lesson);
      if (found === null) {
        return {
          what: `The lesson "${lesson.statement}" would be rolled back. Its rule is not in force any more as the lesson wrote it, so the instructions stay as they are.`,
        };
      }
      const running = await runsUnderWay(ctx, lesson);
      return {
        what: [
          `The lesson "${lesson.statement}" would be rolled back.`,
          wordsOfWithdrawal(found),
          `That is a new version after version ${found.current.version}, which runs that start after it use.`,
          ...(running === 0
            ? []
            : [
                `${running === 1 ? '1 run under way finishes' : `${running} runs under way finish`} on the version ${running === 1 ? 'it' : 'they'} began with.`,
              ]),
        ].join(' '),
      };
    },
    async run(ctx, { id, reason }) {
      const lesson = await findLesson(ctx, id, true);
      refuseNotApplied(lesson);
      await ctx.transition({
        table: 'org_lessons',
        id,
        from: ['applied', 'waiting_review'],
        to: 'rolled_back',
        set: { rolled_back_reason: reason },
      });
      const made_version = await takeOut(ctx, lesson);
      await closeLessonTasks(ctx, id);
      ctx.record(recordOf(lesson));
      ctx.audit({ reason, details: { instruction_version_id: made_version?.id ?? null } });
      return { ...(await showLesson(ctx, id)), made_version };
    },
  },
});
