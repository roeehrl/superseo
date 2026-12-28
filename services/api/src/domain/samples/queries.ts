/**
 * The search queries whose results page is read, each in one setting. Chapter 09 sections 3 and 7, chapter 15
 * section 8.2. A tracked term of a store is a row of the same table and belongs to `store.keyword_list`.
 */
import type { MainData, MainInput } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import { json, type TrackedQueries } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext, WriteContext } from '../../context.ts';
import { mustBeThere } from '../../named.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import { findProduct, productToChange } from './set.ts';

type Listed = MainData<'sample.tracked_query_list'>;
type Shown = Listed['items'][number];
type PlaceRead = NonNullable<Shown['reading']>;
type Query = Selectable<TrackedQueries>;

/** The one search engine whose results page the readings are of. */
const engine = 'google';

const settingShape = z.object({
  country: z.string().nullish(),
  language: z.string().nullish(),
  device: z.string().nullish(),
});

interface ReadingRow {
  readonly tracked_query_id: string;
  readonly which: 'reading' | 'before' | 'unconfirmed' | 'tried';
  readonly id: string;
  readonly read_at: Date;
  readonly state: string;
  readonly failed_reason: string | null;
  readonly in_top10: boolean;
  readonly position: number | null;
  readonly result_url: string | null;
  readonly ai_overview_shown: boolean | null;
}

/**
 * Of each query: the last confirmed reading, the one before that says something else, a newer one that waits for a
 * second day, and the last try. A reading that Search Console contradicts is not shown. Two readings below the
 * first ten say the same, because no place is told there.
 */
async function readPlaces(ctx: ReadContext, ids: readonly string[]): Promise<ReadingRow[]> {
  if (ids.length === 0) return [];
  const { rows } = await sql<ReadingRow>`
    with read as (
      select s.tracked_query_id, s.id, s.sampled_at, coalesce(s.asked_at, s.sampled_at) as read_at, s.state,
        s.failed_reason, s.confirmed, s.flagged, s.result_url, s.ai_overview_shown,
        coalesce(s.in_top10, s.position <= 10, false) as in_top10,
        case when s.position <= 10 and not s.low_confidence then s.position end as position
      from samples s where s.org_id = ${ctx.orgId} and s.kind = 'web_rank'
        and s.tracked_query_id = any(${[...ids]}::uuid[]) and s.state in ('ok', 'failed')),
    good as (select * from read where state = 'ok' and not flagged),
    reading as (select distinct on (tracked_query_id) * from good where confirmed
      order by tracked_query_id, sampled_at desc, id desc),
    before as (select distinct on (g.tracked_query_id) g.* from good g join reading r using (tracked_query_id)
      where g.confirmed and g.sampled_at < r.sampled_at
        and (g.in_top10, g.position) is distinct from (r.in_top10, r.position)
      order by g.tracked_query_id, g.sampled_at desc, g.id desc),
    unconfirmed as (select distinct on (g.tracked_query_id) g.* from good g
      left join reading r using (tracked_query_id)
      where not g.confirmed and (r.id is null or (g.sampled_at > r.sampled_at
        and (g.in_top10, g.position) is distinct from (r.in_top10, r.position)))
      order by g.tracked_query_id, g.sampled_at desc, g.id desc),
    tried as (select distinct on (tracked_query_id) * from read order by tracked_query_id, sampled_at desc, id desc)
    select 'reading' as which, * from reading union all select 'before', * from before
    union all select 'unconfirmed', * from unconfirmed union all select 'tried', * from tried`.execute(
    ctx.trx,
  );
  return rows;
}

const showPlace = (row: ReadingRow | undefined): PlaceRead | null =>
  row === undefined
    ? null
    : {
        sample_id: row.id,
        read_at: row.read_at.toISOString(),
        in_top10: row.in_top10,
        position: row.position,
        result_url: row.result_url,
        ai_overview_shown: row.ai_overview_shown,
      };

async function showQueries(ctx: ReadContext, queries: readonly Query[]): Promise<Shown[]> {
  const places = await readPlaces(
    ctx,
    queries.map(({ id }) => id),
  );
  const groupIds = [...new Set(queries.flatMap(({ group_id }) => group_id ?? []))];
  const groups =
    groupIds.length === 0
      ? []
      : await ctx.trx
          .selectFrom('query_groups')
          .select(['id', 'label'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', groupIds)
          .execute();
  const named = await actorsOf(
    ctx,
    queries.flatMap((one) => [
      { by: one.added_by, via: one.added_via_login_id },
      { by: one.removed_by, via: one.removed_via_login_id },
    ]),
  );
  return queries.map((one) => {
    const setting = settingShape.parse(one.setting);
    const place = (which: ReadingRow['which']) =>
      places.find((row) => row.tracked_query_id === one.id && row.which === which);
    const tried = place('tried');
    return {
      id: one.id,
      product_id: one.product_id,
      text: one.text,
      engine: one.engine,
      setting: {
        country: setting.country ?? null,
        language: setting.language ?? null,
        device: setting.device ?? null,
      },
      group: groups.find(({ id }) => id === one.group_id) ?? null,
      state: one.state as Shown['state'],
      added: {
        by: named({ by: one.added_by, via: one.added_via_login_id }),
        at: one.created_at.toISOString(),
      },
      removed:
        one.removed_at === null
          ? null
          : {
              by: named({ by: one.removed_by, via: one.removed_via_login_id }),
              at: one.removed_at.toISOString(),
            },
      reading: showPlace(place('reading')),
      before: showPlace(place('before')),
      unconfirmed: showPlace(place('unconfirmed')),
      failed:
        tried?.state === 'failed'
          ? { at: tried.read_at.toISOString(), reason: tried.failed_reason ?? '' }
          : null,
    };
  });
}

async function showOne(ctx: ReadContext, query: Query): Promise<Shown> {
  const [shown] = await showQueries(ctx, [query]);
  if (shown === undefined) throw new Error('One query is shown for one');
  return shown;
}

export async function listQueries(
  ctx: ReadContext,
  input: MainInput<'sample.tracked_query_list'>,
): Promise<Listed> {
  const productId = input.product_id ?? ctx.productId;
  if (productId !== null) await findProduct(ctx, productId);
  await mustBeThere(ctx, { query_group_id: input.group_id });
  const limit = input.limit ?? 50;
  let query = ctx.trx
    .selectFrom('tracked_queries')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('source_id', 'is', null)
    .where('state', '=', input.state ?? 'active')
    .where(isAfter('created_at', 'id', readCursor(input.cursor)));
  if (productId !== null) query = query.where('product_id', '=', productId);
  if (input.group_id !== undefined) query = query.where('group_id', '=', input.group_id);
  if (input.search !== undefined) {
    query = query.where('text', 'ilike', `%${input.search.replaceAll(/[\\%_]/g, '\\$&')}%`);
  }
  const rows = await query
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit + 1)
    .execute();
  const shown = await showQueries(ctx, rows.slice(0, limit));
  const { next_cursor } = toPage(
    rows,
    limit,
    (row) => [row.created_at, row.id],
    (row) => row.id,
  );
  return { items: shown, next_cursor };
}

const about = (query: Query) => ({
  kind: 'tracked_query',
  id: query.id,
  name: query.text,
  product_id: query.product_id,
});

/** One spelling for one query: a search does not tell capitals apart. */
const plain = (text: string): string => text.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();

/** The group that is asked for, or else the one that this query is in already. */
async function groupFor(ctx: ReadContext, productId: string, text: string, id: string | undefined) {
  if (id === undefined) {
    const known = await ctx.trx
      .selectFrom('search_queries')
      .select('group_id')
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', productId)
      .where(sql<boolean>`lower(text) = ${text}`)
      .where('group_id', 'is not', null)
      .limit(1)
      .executeTakeFirst();
    return known?.group_id ?? null;
  }
  const group = await ctx.trx
    .selectFrom('query_groups')
    .select(['id', 'product_id'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (group === undefined) throw refuse.notFound('query group');
  if (group.product_id !== productId) {
    throw refuse.invalid('group_id', 'It is a group of another product.');
  }
  return group.id;
}

/** `sample.tracked_query_add`. A query that was removed comes back with its readings. The week's job reads it. */
export async function addQuery(
  ctx: WriteContext,
  input: MainInput<'sample.tracked_query_add'>,
): Promise<Shown> {
  const { id: productId } = await productToChange(ctx, input.product_id);
  // The lock keeps two calls from adding one query twice.
  await ctx.trx
    .selectFrom('products')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', productId)
    .forUpdate()
    .execute();
  const text = plain(input.text);
  const setting = { country: input.country, language: input.language, device: input.device ?? 'desktop' };
  const group_id = await groupFor(ctx, productId, text, input.group_id);
  const there = await ctx.trx
    .selectFrom('tracked_queries')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('source_id', 'is', null)
    .where('engine', '=', engine)
    .where('text', '=', text)
    .where('setting', '=', json(setting))
    .orderBy('state')
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst();
  const isActive = there?.state === 'active';
  if (there !== undefined && isActive && (input.group_id === undefined || there.group_id === group_id)) {
    ctx.unchanged();
    return showOne(ctx, there);
  }
  const added = { added_by: ctx.who.membership_id, added_via_login_id: ctx.who.login_id };
  const query =
    there === undefined
      ? await ctx.trx
          .insertInto('tracked_queries')
          .values({
            id: ctx.ids.next(),
            org_id: ctx.orgId,
            product_id: productId,
            engine,
            text,
            setting: json(setting),
            group_id,
            ...added,
          })
          .returningAll()
          .executeTakeFirstOrThrow()
      : await ctx.trx
          .updateTable('tracked_queries')
          .set({
            group_id: group_id ?? there.group_id,
            ...(isActive
              ? {}
              : {
                  state: 'active',
                  removed_at: null,
                  removed_by: null,
                  removed_via_login_id: null,
                  ...added,
                }),
          })
          .where('org_id', '=', ctx.orgId)
          .where('id', '=', there.id)
          .returningAll()
          .executeTakeFirstOrThrow();
  ctx.record(about(query));
  return showOne(ctx, query);
}

export async function removeQuery(ctx: WriteContext, id: string): Promise<Shown> {
  const query = await ctx.trx
    .selectFrom('tracked_queries')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('source_id', 'is', null)
    .forUpdate()
    .executeTakeFirst();
  if (query === undefined) throw refuse.notFound('tracked query');
  await findProduct(ctx, query.product_id);
  if (query.state === 'removed') {
    ctx.unchanged();
    return showOne(ctx, query);
  }
  const removed = await ctx.trx
    .updateTable('tracked_queries')
    .set({
      state: 'removed',
      removed_at: ctx.now,
      removed_by: ctx.who.membership_id,
      removed_via_login_id: ctx.who.login_id,
    })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', query.id)
    .returningAll()
    .executeTakeFirstOrThrow();
  ctx.record(about(removed));
  return showOne(ctx, removed);
}
