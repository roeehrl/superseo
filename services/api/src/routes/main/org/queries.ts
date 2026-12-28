/** The query console: one read-only query, the saved ones, and the caller's own history. Chapter 18b section 3.5. */
import { RefusedError, refuse } from '@superseo/api-contract/ops';
import contracts from '@superseo/api-contract/ops/main/org';
import { type ActorRef, actorsOf } from '../../../actors.ts';
import type { ReadContext } from '../../../context.ts';
import { mainPart } from '../../../declare.ts';
import { describeViews, type QueryAnswer, runQuery } from '../../../domain/org_data/query.ts';
import { readQuery } from '../../../domain/org_data/query-text.ts';
import { isAfter, readCursor, toPage } from '../../../page.ts';

interface SavedRow {
  readonly id: string;
  readonly name: string;
  readonly query: string;
  readonly saved_by: string | null;
  readonly saved_via_login_id: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}
const savedBy = (row: SavedRow): ActorRef => ({ by: row.saved_by, via: row.saved_via_login_id });

async function shownSaved(ctx: ReadContext, rows: readonly SavedRow[]) {
  const named = await actorsOf(ctx, rows.map(savedBy));
  return rows.map((row) => ({
    query_id: row.id,
    name: row.name,
    sql: row.query,
    saved_by: named(savedBy(row)),
    created_at: row.created_at,
    updated_at: row.updated_at,
  }));
}

const noAnswer = {
  columns: [],
  rows: [],
  is_cut: false,
  how_to_narrow: null,
  rows_scanned: 0,
  hidden: [],
} satisfies Partial<QueryAnswer>;

/**
 * A query that was refused or failed is a run too, and the one that its writer needs again. A refusal of the
 * call would undo its row of the history, so the answer says what was wrong.
 */
async function tried(ctx: ReadContext, text: string, limit: number) {
  const started = ctx.clock.now().getTime();
  try {
    const answer = await runQuery(ctx, text, limit);
    return { ...answer, row_count: answer.rows.length, failure: null };
  } catch (error) {
    if (!(error instanceof RefusedError)) throw error;
    const { reason, next } = error.refusal;
    return {
      ...noAnswer,
      row_count: null,
      duration_ms: Math.max(0, ctx.clock.now().getTime() - started),
      failure: {
        reason: reason === 'limit' ? ('limit' as const) : ('invalid' as const),
        text: next?.text ?? '',
      },
    };
  }
}

export const queryRoutes = mainPart(contracts, {
  'org.query_run': {
    // A row of `query_runs`, which is the caller's own history.
    leaves_log: true,
    async run(ctx, input) {
      const answer = await tried(ctx, input.sql, input.limit);
      // The history is a person's, so a run without one leaves none.
      if (ctx.who.membership_id !== null) {
        await ctx.trx
          .insertInto('query_runs')
          .values({
            org_id: ctx.orgId,
            ran_by: ctx.who.membership_id,
            ran_via_login_id: ctx.who.login_id,
            at: ctx.now,
            query: input.sql,
            row_count: answer.row_count,
            duration_ms: answer.duration_ms,
          })
          .execute();
      }
      return { ...answer, read_at: ctx.now };
    },
  },

  'org.query_list': {
    async run(ctx, input) {
      const { membership_id } = ctx.who;
      const rows =
        membership_id === null
          ? []
          : await ctx.trx
              .selectFrom('query_runs')
              .selectAll()
              .where('org_id', '=', ctx.orgId)
              .where('ran_by', '=', membership_id)
              .where(isAfter('at', 'id', readCursor(input.cursor)))
              .orderBy('at', 'desc')
              .orderBy('id', 'desc')
              .limit(input.limit + 1)
              .execute();
      const ranBy = (row: (typeof rows)[number]): ActorRef => ({ by: row.ran_by, via: row.ran_via_login_id });
      const named = await actorsOf(ctx, rows.map(ranBy));
      const history = toPage(
        rows,
        input.limit,
        (row) => [row.at, row.id],
        (row) => ({
          id: row.id,
          at: row.at,
          sql: row.query,
          ran_by: named(ranBy(row)),
          row_count: row.row_count === null ? null : Number(row.row_count),
          duration_ms: row.duration_ms,
        }),
      );
      if (input.cursor !== undefined) return { ...history, saved: [], tables: [] };
      const saved = await ctx.trx
        .selectFrom('saved_queries')
        .selectAll()
        .where('org_id', '=', ctx.orgId)
        .orderBy('name')
        .orderBy('id')
        .execute();
      return { ...history, saved: await shownSaved(ctx, saved), tables: await describeViews(ctx) };
    },
  },

  'org.query_save': {
    async run(ctx, { query_id, name, sql }) {
      // Saving runs nothing, so only the text is looked at: a name of a view that is wrong shows when it runs.
      if (sql !== undefined) readQuery(sql, new Set());
      const queries = () => ctx.trx.selectFrom('saved_queries').selectAll().where('org_id', '=', ctx.orgId);
      const old =
        query_id === undefined
          ? undefined
          : await queries().where('id', '=', query_id).forUpdate().executeTakeFirst();
      if (query_id !== undefined && old === undefined) throw refuse.notFound('saved query');
      const wanted = { name: name ?? old?.name ?? '', query: sql ?? old?.query ?? '' };
      if (old !== undefined && old.name === wanted.name && old.query === wanted.query) {
        ctx.unchanged();
        const [same] = await shownSaved(ctx, [old]);
        return same as NonNullable<typeof same>;
      }
      const taken = await queries()
        .where('name', '=', wanted.name)
        .where('id', '<>', old?.id ?? '00000000-0000-0000-0000-000000000000')
        .executeTakeFirst();
      const isTaken = () =>
        refuse.invalid('name', 'There is a saved query of this name. Choose another, or change that one.');
      if (taken !== undefined) throw isTaken();
      const values = {
        ...wanted,
        saved_by: ctx.who.membership_id,
        saved_via_login_id: ctx.who.login_id,
      };
      const row =
        old === undefined
          ? await ctx.trx
              .insertInto('saved_queries')
              .values({ id: ctx.ids.next(), org_id: ctx.orgId, ...values })
              .onConflict((conflict) => conflict.columns(['org_id', 'name']).doNothing())
              .returningAll()
              .executeTakeFirst()
          : await ctx.trx
              .updateTable('saved_queries')
              .set(values)
              .where('org_id', '=', ctx.orgId)
              .where('id', '=', old.id)
              .returningAll()
              .executeTakeFirst();
      if (row === undefined) throw isTaken();
      ctx.record({ kind: 'saved_query', id: row.id, name: row.name });
      const [saved] = await shownSaved(ctx, [row]);
      return saved as NonNullable<typeof saved>;
    },
  },

  'org.query_remove': {
    async run(ctx, { query_id }) {
      const row = await ctx.trx
        .deleteFrom('saved_queries')
        .where('org_id', '=', ctx.orgId)
        .where('id', '=', query_id)
        .returning(['id', 'name'])
        .executeTakeFirst();
      if (row === undefined) throw refuse.notFound('saved query');
      ctx.record({ kind: 'saved_query', id: row.id, name: row.name });
      return { query_id: row.id, name: row.name };
    },
  },
});
