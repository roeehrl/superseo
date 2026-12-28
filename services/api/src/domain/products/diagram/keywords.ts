/**
 * The keyword map: the queries that showed the product most, by their position and their impressions, each with
 * the page that ranks for it. Chapter 09 sections 3 and 7. The queries are words from outside.
 */
import { sql } from 'kysely';
import type { ReadContext } from '../../../context.ts';
import { sourceName } from '../../metrics/catalog.ts';
import { addDays } from '../../release/zone.ts';
import { windowOf } from '../../sources/pages.ts';
import type { AskedWindow } from '../surfaces.ts';
import { type Asked, type Behind, type Days, type Drawing, madeId } from './drawing.ts';
import { readPlanItems } from './records.ts';

const mostQueries = 50;
/** Below this many impressions a position says nothing (09 section 7). */
const enoughImpressions = 100;
const lengths = { '28d': 28, prev: 28, '6w': 42, '12w': 84 } as const;

/** A named window ends on the last day that is final at the source. */
function daysOf(asked: AskedWindow, last: string): Days {
  if (typeof asked !== 'string') return asked;
  const to = asked === 'prev' ? addDays(last, -lengths.prev) : last;
  return { from: addDays(to, 1 - lengths[asked]), to };
}

interface QueryRow {
  readonly query: string;
  readonly query_id: string | null;
  readonly group_id: string | null;
  readonly label: string | null;
  readonly clicks: string;
  readonly impressions: string;
  readonly position: string;
  readonly fetched_at: Date;
  readonly page: string;
  readonly page_id: string | null;
  readonly page_title: string | null;
}

export async function drawKeywords(ctx: ReadContext, asked: Asked, drawing: Drawing): Promise<void> {
  const { product } = asked;
  const of = { orgId: ctx.orgId, productId: product.id };
  const last = await windowOf(ctx.trx, of, '28d');
  if (last === null) {
    const search = (await asked.readings()).find(({ surface }) => surface === 'search');
    drawing.missing.push({
      part: 'Queries',
      why: search?.why ?? 'No search engine has said yet which queries show the product.',
    });
    return;
  }
  const days = daysOf(asked.window, last.to);
  drawing.window = days;
  const { rows } = await sql<QueryRow>`
    with by_page as (
      select query, page, sum(clicks) as clicks, sum(impressions) as impressions,
        sum(position * impressions) as weighted, max(fetched_at) as fetched_at
      from search_rows
      where org_id = ${ctx.orgId} and product_id = ${product.id} and source = ${last.source}
        and day_starts_at >= ${`${days.from}T00:00:00Z`}::timestamptz
        and day_starts_at <= ${`${days.to}T00:00:00Z`}::timestamptz
        and search_type = 'web' and scope = 'overall' and country is null and device is null
        and query is not null and page is not null and position is not null
      group by query, page
    ), by_query as (
      select query, sum(clicks) as clicks, sum(impressions) as impressions,
        sum(weighted) / nullif(sum(impressions), 0) as position, max(fetched_at) as fetched_at,
        (array_agg(page order by impressions desc, page))[1] as page
      from by_page group by query having sum(impressions) > 0
      order by sum(impressions) desc, query limit ${mostQueries}
    )
    select b.*, q.id as query_id, g.id as group_id, g.label, p.id as page_id, p.title as page_title
    from by_query b
      left join search_queries q on q.org_id = ${ctx.orgId} and q.product_id = ${product.id} and q.text = b.query
      left join query_groups g on g.org_id = q.org_id and g.id = q.group_id
      left join site_pages p on p.org_id = ${ctx.orgId} and p.product_id = ${product.id} and p.url = b.page
    order by b.impressions desc, b.query`.execute(ctx.trx);

  const source = sourceName(last.source === 'bing' ? 'bing_webmaster' : last.source);
  const items = await itemsOfPages(ctx, product.id);
  drawing.columns = [
    { id: 'queries', name: 'Queries' },
    { id: 'pages', name: 'Pages that rank' },
  ];
  for (const row of rows) {
    const id = row.query_id ?? madeId(product.id, 'keywords', `query ${row.query}`);
    const cluster = row.group_id ?? 'none';
    if (!drawing.clusters.some((one) => one.id === cluster)) {
      drawing.clusters.push({ id: cluster, name: row.label ?? 'In no group' });
    }
    const [clicks, impressions, position] = [row.clicks, row.impressions, row.position].map(Number) as [
      number,
      number,
      number,
    ];
    const isSmall = impressions < enoughImpressions;
    const number = (name: string, value: number, why: string | null = null) => ({
      name,
      value,
      unit: name === 'Position' ? 'position' : 'count',
      metric: null,
      source,
      as_of: days.to,
      why,
    });
    ctx.outside({ from: source, source: id, read_at: row.fetched_at, text: row.query });
    const behind: Behind = {
      numbers: [
        number(
          'Position',
          position,
          isSmall ? `Fewer than ${enoughImpressions} impressions: too small.` : null,
        ),
        number('Impressions', impressions),
        number('Clicks', clicks),
      ],
      plan_items: row.page_id === null ? [] : (items.get(row.page_id) ?? []),
      sources:
        row.page_id === null
          ? []
          : [{ kind: 'site_page', id: row.page_id, name: row.page_title || row.page, url: row.page }],
    };
    drawing.node(
      {
        id,
        title: null,
        kind: 'outside',
        column: 'queries',
        too_small: isSmall,
        record: row.query_id === null ? null : { kind: 'search_query', id: row.query_id },
        keyword: { cluster, position, impressions, clicks },
      },
      behind,
    );
    if (row.page_id === null) continue;
    drawing.node(
      {
        id: row.page_id,
        title: row.page_title || row.page,
        kind: 'stored',
        column: 'pages',
        record: { kind: 'site_page', id: row.page_id },
      },
      { plan_items: items.get(row.page_id) ?? [], sources: behind.sources ?? [] },
    );
    drawing.link(id, row.page_id);
  }
  if (rows.length === 0) {
    drawing.missing.push({ part: 'Queries', why: `${source} counted no query in this window.` });
  }
}

/** The items of the plan whose tasks are about a page. */
async function itemsOfPages(ctx: ReadContext, productId: string) {
  const items = new Map((await readPlanItems(ctx, productId)).map((item) => [item.id, item]));
  const tasks = await ctx.trx
    .selectFrom('tasks')
    .select(['record_id', 'plan_item_id'])
    .distinct()
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', productId)
    .where('record_kind', '=', 'site_page')
    .where('plan_item_id', 'is not', null)
    .execute();
  const found = new Map<string, { id: string; title: string; state: string }[]>();
  for (const { record_id, plan_item_id } of tasks) {
    const item = items.get(plan_item_id ?? '');
    if (record_id === null || item === undefined) continue;
    const { id, title, state } = item;
    found.set(record_id, [...(found.get(record_id) ?? []), { id, title, state }]);
  }
  return found;
}
