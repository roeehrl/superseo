/** Runs one query of the console over the reporting views. Chapter 18b section 3.5, `Data`. */
import { observabilityLevel } from '@superseo/api-contract/manifest/guardrails';
import { type LevelSettings, levelOf, refuse } from '@superseo/api-contract/ops';
import { type RawBuilder, sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { readQuery } from './query-text.ts';
import { type ReportingColumn, type ReportingView, reportingViews } from './reporting.ts';

/** A query that takes longer is stopped: the console reads the database that the platform works on. */
const timeoutSeconds = 10;
/** The most characters of one answer. */
const mostCharacters = 1_000_000;
/** The count of a view stops here. */
export const mostCounted = 100_000;

type Hidden = NonNullable<ReportingColumn['material']>;
/** What is above the level in force, by the column. */
export type HiddenFrom = (column: ReportingColumn) => Hidden | null;

export async function hiddenFrom(ctx: ReadContext): Promise<HiddenFrom> {
  const settings = await ctx.trx
    .selectFrom('org_settings')
    .select(['level_ceiling', 'level_ceiling_overrides', 'level_own', 'level_own_overrides'])
    .where('org_id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  return ({ material }) => {
    if (material === undefined) return null;
    const level = levelOf(settings as LevelSettings, material.subject);
    return observabilityLevel(level).rank >= observabilityLevel(material.level).rank ? null : material;
  };
}

/** The views of the caller. An agent of one product has those that say which product a row is of. */
export const viewsFor = (ctx: ReadContext): readonly ReportingView[] =>
  reportingViews.filter(({ product }) => ctx.productId === null || product !== null);

const rowsOf = (ctx: ReadContext, view: ReportingView): RawBuilder<unknown> => {
  const parts = [sql`t.org_id = ${ctx.orgId}::uuid`];
  if (ctx.productId !== null && view.product !== null) {
    parts.push(sql`${sql.ref(`t.${view.product}`)} = ${ctx.productId}::uuid`);
  }
  if (view.where !== undefined) parts.push(sql`(${sql.raw(view.where)})`);
  return sql`from public.${sql.ref(view.table)} t where ${sql.join(parts, sql` and `)}`;
};

/** The view as a WITH. It is a fence where it leaves out rows, so that no error of a query can name them. */
function withOf(ctx: ReadContext, view: ReportingView, hidden: HiddenFrom): RawBuilder<unknown> {
  const shown = view.columns.map((column) => {
    const above = hidden(column);
    const value = above === null ? sql.raw(column.of) : sql.lit(`Hidden: needs the level "${above.level}"`);
    return sql`${value} as ${sql.ref(column.name)}`;
  });
  const fence = view.where !== undefined || ctx.productId !== null;
  return sql`${sql.ref(view.name)} as ${sql.raw(fence ? 'materialized' : 'not materialized')} (
    select ${sql.join(shown)} ${rowsOf(ctx, view)})`;
}

/** Each view with its columns and how many rows it has now. */
export async function describeViews(ctx: ReadContext) {
  const hidden = await hiddenFrom(ctx);
  const views = viewsFor(ctx);
  const counts = views.map(
    (view) => sql`select ${view.name}::text as name, (select count(*)::int from (
      select 1 ${rowsOf(ctx, view)} limit ${mostCounted}) c) as row_count`,
  );
  const { rows } = await sql<{
    name: string;
    row_count: number;
  }>`${sql.join(counts, sql` union all `)}`.execute(ctx.trx);
  const counted = new Map(rows.map(({ name, row_count }) => [name, row_count]));
  return views.map((view) => ({
    name: view.name,
    what: view.what,
    row_count: counted.get(view.name) ?? 0,
    columns: view.columns.map((column) => {
      const above = hidden(column);
      return {
        name: column.name,
        type: column.type,
        hidden: above === null ? null : { subject: above.subject, level_needed: above.level },
      };
    }),
  }));
}

/** How many stored rows this transaction has read. */
async function scanned(ctx: ReadContext): Promise<number> {
  const { rows } = await sql<{ rows_read: number }>`
    select coalesce(sum(coalesce(seq_tup_read, 0) + coalesce(idx_tup_fetch, 0)), 0)::float8 as rows_read
    from pg_stat_xact_user_tables`.execute(ctx.trx);
  return rows[0]?.rows_read ?? 0;
}

/** What the database says of the text itself is the answer to it. Anything else is a fault. */
function refusalOf(error: unknown, seconds: number): unknown {
  const { code, message } = error as { code?: unknown; message?: string };
  if (typeof code !== 'string') return error;
  if (code === '57014') {
    return refuse.limit(
      `The query took longer than ${seconds} seconds and was stopped. Read fewer days, or one table less.`,
    );
  }
  // 22 is a wrong value, 21 a subquery with too many rows, 42 a wrong name or form, 0A what cannot be done,
  // 25006 a change, 54 a text that is too complex.
  if (/^(21|22|42|0A|54)/.test(code) || code === '25006') {
    return refuse.invalid('sql', `The database answers: ${message ?? code}. Nothing ran.`);
  }
  if (code.startsWith('53')) {
    return refuse.limit('The query needs more memory than there is. Read fewer days, or one table less.');
  }
  return error;
}

export interface QueryAnswer {
  readonly columns: string[];
  readonly rows: unknown[][];
  readonly is_cut: boolean;
  readonly how_to_narrow: string | null;
  readonly duration_ms: number;
  readonly rows_scanned: number;
  readonly hidden: {
    readonly table: string;
    readonly column: string;
    readonly subject: Hidden['subject'];
    readonly level_needed: Hidden['level'];
  }[];
}

export async function runQuery(
  ctx: ReadContext,
  text: string,
  limit: number,
  seconds = timeoutSeconds,
): Promise<QueryAnswer> {
  const schemas = await sql<{ nspname: string }>`select nspname from pg_namespace`.execute(ctx.trx);
  const query = readQuery(text, new Set(schemas.rows.map(({ nspname }) => nspname)));
  const hidden = await hiddenFrom(ctx);
  const all = viewsFor(ctx);
  const views = all.filter(({ name }) => query.names.has(name));
  if (views.length === 0) {
    throw refuse.invalid(
      'sql',
      `A query reads at least one of the reporting views: ${all.map(({ name }) => name).join(', ')}.`,
    );
  }
  const withs = sql.join(views.map((view) => withOf(ctx, view, hidden)));
  // The text is checked, closes every bracket it opens, and may end in a comment: so the bracket after it
  // stands on a line of its own.
  const asked = sql`(${sql.raw(query.sql)}
  )`;

  const started = ctx.clock.now().getTime();
  try {
    await sql`savepoint query_console`.execute(ctx.trx);
    await sql`set transaction read only`.execute(ctx.trx);
    await sql`set local search_path = pg_catalog`.execute(ctx.trx);
    await sql`set local standard_conforming_strings = on`.execute(ctx.trx);
    await sql`set local statement_timeout = ${sql.lit(Math.ceil(seconds * 1000))}`.execute(ctx.trx);
    const before = await scanned(ctx);
    const head = await sql<{ columns: string[] }>`with ${withs}
      select array(select f.key from json_each((
        select row_to_json(one) from (select q.*) one)) with ordinality f (key, value, n) order by f.n) as columns
      from (select 1) always left join ${asked} q on false`.execute(ctx.trx);
    // One row more than asked for tells whether there are more. A row past the size comes without its cells.
    const body = await sql<{ cells: string | null }>`with ${withs}
      select case when s.size <= ${mostCharacters}::bigint then s.cells end as cells
      from (select r.cells, sum(length(r.cells)) over (rows unbounded preceding) as size
        from (select (select json_agg(f.value order by f.n)
            from json_each(row_to_json(q)) with ordinality f (key, value, n))::text as cells
          from ${asked} q limit ${limit + 1}::int) r) s`.execute(ctx.trx);
    const after = await scanned(ctx);
    await sql`rollback to savepoint query_console`.execute(ctx.trx);

    const whole = body.rows.flatMap(({ cells }) => (cells === null ? [] : [JSON.parse(cells) as unknown[]]));
    const tooLong = whole.length < Math.min(body.rows.length, limit);
    const more = body.rows.length > limit;
    return {
      columns: head.rows[0]?.columns ?? [],
      rows: whole.slice(0, limit),
      is_cut: more || tooLong,
      how_to_narrow: tooLong
        ? 'The answer was cut at 1 MB. Choose fewer columns, or group the rows.'
        : more
          ? `There are more than ${limit} rows. Add a WHERE, group them, or read on with ORDER BY and OFFSET ${limit}.`
          : null,
      duration_ms: Math.max(0, ctx.clock.now().getTime() - started),
      rows_scanned: Math.max(0, after - before),
      hidden: views.flatMap((view) =>
        view.columns.flatMap((column) => {
          const above = hidden(column);
          return above === null
            ? []
            : [{ table: view.name, column: column.name, subject: above.subject, level_needed: above.level }];
        }),
      ),
    };
  } catch (error) {
    // The transaction goes on: the run is a row of the history. Where the connection is lost, so is that.
    await sql`rollback to savepoint query_console`.execute(ctx.trx).catch(() => undefined);
    throw refusalOf(error, seconds);
  }
}
