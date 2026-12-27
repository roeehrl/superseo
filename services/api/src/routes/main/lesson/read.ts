/** The ledger, one lesson with what came since, and the record that leaves. Chapter 18a section 12.6. */
import contracts from '@superseo/api-contract/ops/main/lesson';
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import {
  buildSharedRecord,
  findLesson,
  isOwn,
  type LessonRow,
  lessonRows,
  refsOf,
  sharingOf,
  showLessons,
  storedSharedRecord,
  versionsWith,
} from '../../../domain/instructions/index.ts';
import { showInsights } from '../../../domain/metrics/insights.ts';
import { readRuns, showRuns } from '../../../domain/runs/index.ts';
import { mustBeThere } from '../../../named.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

const recent = 10;
/** 16 section 9.5: three organizations or more are "several". */
const several = 3;

/** What the platform learned from the results of organizations: titles and how many stand behind, never which. */
async function platformLearning(ctx: ReadContext) {
  const { rows } = await sql<{ id: string; title: string; supports: number }>`
    select k.id, k.title, count(*)::int as supports
    from knowledge_support s join knowledge_items k on k.id = s.item_id
    where s.direction = 'supports' and k.state = 'live'
    group by k.id order by count(*) desc, k.title limit 50`.execute(ctx.trx);
  return {
    items: rows.map(({ id, title, supports }) => ({
      knowledge_item_id: id,
      title,
      support: supports >= several ? ('several_organizations' as const) : ('early_results' as const),
    })),
  };
}

/** What came since the lesson was applied. An agent of one product sees that product's alone. */
async function readSince(ctx: ReadContext, lesson: LessonRow, runIds: readonly string[]) {
  const nothing = {
    readings: [],
    insights: [],
    drafts: { written: 0, rewritten: 0, sent_back: 0 },
  };
  if (lesson.applied_at === null) return nothing;
  const productId = lesson.product_id ?? ctx.productId;
  const until = lesson.rolled_back_at ?? ctx.now;
  const { rows: readings } = await sql<{
    id: string;
    product_id: string;
    block_start: string;
    block_end: string;
    read_at: Date | null;
  }>`
    select id, product_id, block_start::text, block_end::text, read_at from readings
    where org_id = ${ctx.orgId} and (${productId}::uuid is null or product_id = ${productId}::uuid)
      and read_at > ${lesson.applied_at} and read_at <= ${until}
    order by read_at desc, id desc limit ${recent}`.execute(ctx.trx);
  let insights = ctx.trx
    .selectFrom('insights')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('created_at', '>', lesson.applied_at)
    .where('created_at', '<=', until)
    .where('state', 'not in', ['dismissed', 'superseded']);
  if (productId !== null) insights = insights.where('product_id', '=', productId);
  const { rows: drafts } = await sql<{ written: number; rewritten: number; sent_back: number }>`
    select count(*)::int as written,
      count(*) filter (where exists (select from draft_versions e where e.org_id = d.org_id and e.draft_id = d.id
        and e.author_kind = 'person'))::int as rewritten,
      count(*) filter (where d.review_rounds > 0)::int as sent_back
    from drafts d where d.org_id = ${ctx.orgId} and exists (
      select from draft_versions v where v.org_id = d.org_id and v.draft_id = d.id
        and v.run_id = any(${[...runIds]}::uuid[]))`.execute(ctx.trx);
  return {
    readings,
    insights: await showInsights(
      ctx,
      await insights.orderBy('created_at', 'desc').orderBy('id', 'desc').limit(recent).execute(),
    ),
    drafts: drafts[0] ?? nothing.drafts,
  };
}

export default mainPart(contracts, {
  'lesson.list': {
    async run(ctx, { product_id, scope, state, cursor, limit }) {
      const productId = product_id ?? ctx.productId;
      await mustBeThere(ctx, { product_id: productId });
      const mine = sql`(${productId}::uuid is null or l.product_id is null or l.product_id = ${productId}::uuid)
        and (${scope ?? null}::text is null or l.scope = ${scope ?? null})`;
      const rows = await lessonRows(
        ctx,
        sql`${mine} and (${state ?? null}::text is null or l.state = ${state ?? null})
          and ${isAfter('l.created_at', 'l.id', readCursor(cursor))}`,
        sql`order by l.created_at desc, l.id desc limit ${limit + 1}`,
      );
      const page = toPage(
        rows,
        limit,
        (row) => [row.created_at, row.id],
        (row) => row,
      );
      const { rows: counted } = await sql<{ state: string; n: number }>`
        select l.state, count(*)::int as n from org_lessons l
        where l.org_id = ${ctx.orgId} and ${mine} group by 1`.execute(ctx.trx);
      const count = (of: string) => counted.find((one) => one.state === of)?.n ?? 0;
      return {
        items: await showLessons(ctx, page.items),
        next_cursor: page.next_cursor,
        counts: {
          proposed: count('proposed'),
          applied: count('applied'),
          waiting_review: count('waiting_review'),
          rejected: count('rejected'),
          rolled_back: count('rolled_back'),
          expired: count('expired'),
        },
        platform: await platformLearning(ctx),
      };
    },
  },

  'lesson.get': {
    async run(ctx, { lesson_id }) {
      const lesson = await findLesson(ctx, lesson_id);
      const [shown] = await showLessons(ctx, [lesson], { with_outside: true });
      if (shown === undefined) throw new Error(`The lesson ${lesson_id} was not read`);
      const insightIds = refsOf(lesson.evidence).flatMap(({ kind, id }) => (kind === 'insight' ? [id] : []));
      const insights =
        insightIds.length === 0
          ? []
          : await ctx.trx
              .selectFrom('insights')
              .selectAll()
              .where('org_id', '=', ctx.orgId)
              .where('id', 'in', insightIds)
              .orderBy('created_at')
              .execute();
      const versions = await versionsWith(ctx, lesson);
      const { rows: reached } = await sql<{ id: string }>`
        select id from runs r where r.org_id = ${ctx.orgId} and r.instruction_version_ids && ${versions}::uuid[]
          and (${ctx.productId}::uuid is null or r.product_id = ${ctx.productId}::uuid)`.execute(ctx.trx);
      const runIds = reached.map(({ id }) => id);
      const runs = await readRuns(
        ctx,
        sql`r.id = any(${runIds}::uuid[])`,
        sql`order by r.created_at desc, r.id desc limit ${recent}`,
      );
      const task = await ctx.trx
        .selectFrom('tasks')
        .select('id')
        .where('org_id', '=', ctx.orgId)
        .where('record_kind', '=', 'org_lesson')
        .where('record_id', '=', lesson.id)
        .where('state', 'in', ['scheduled', 'preparing', 'needs_person', 'held', 'sending'])
        .orderBy('created_at', 'desc')
        .executeTakeFirst();
      return {
        ...shown,
        insights: await showInsights(
          ctx,
          insights.filter((insight) => isOwn(ctx, insight)),
        ),
        runs: { count: runIds.length, items: await showRuns(ctx, runs) },
        since: await readSince(ctx, lesson, runIds),
        task_id: task?.id ?? null,
      };
    },
  },

  'lesson.shared_get': {
    async run(ctx, { lesson_id }) {
      const lesson = await findLesson(ctx, lesson_id);
      const { share_lessons: isOn } = await ctx.trx
        .selectFrom('org_settings')
        .select('share_lessons')
        .where('org_id', '=', ctx.orgId)
        .executeTakeFirstOrThrow();
      const { rows } = await sql<{ decision: 'applied' | 'rejected' | 'rolled_back' }>`
        select decision from app.decisions_on_shared_lessons() where lesson_id = ${lesson.id}::uuid`.execute(
        ctx.trx,
      );
      const { rows: reasons } = await sql<{ reason: string | null }>`
        select reason from app.reasons_on_shared_lessons() where lesson_id = ${lesson.id}::uuid`.execute(
        ctx.trx,
      );
      const stored = storedSharedRecord(lesson);
      return {
        lesson_id: lesson.id,
        ...sharingOf(lesson, isOn),
        is_sharing_on: isOn,
        record: stored ?? (await buildSharedRecord(ctx, lesson)),
        is_exact: stored !== null,
        reference: lesson.shared_ref,
        left_at: lesson.shared_at,
        platform_decision:
          rows[0]?.decision ?? (lesson.platform_decision as 'applied' | 'rejected' | 'rolled_back' | null),
        platform_reason: reasons[0]?.reason ?? null,
      };
    },
  },
});
