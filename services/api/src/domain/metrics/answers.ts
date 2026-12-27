/**
 * Shares of AI answers, from the samples of the consumer interfaces. Chapter 15 section 8.1, chapter 10
 * section 7.2. A cell is one prompt on one engine in one window. A thin cell is counted and is in no share.
 */
import { answerEngines, answerSampling } from '@superseo/api-contract/manifest/metrics';
import type { Days } from '@superseo/api-contract/ops/main/metric';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { drawAgain, type Range, wilson } from './chance.ts';
import { groupBy } from './groups.ts';

export const isOfAnswers = (metric: string): boolean => metric.startsWith('answers.');

/** What a share of answers can be split by. */
export const answerDimensions = ['engine', 'prompt', 'need', 'country', 'host', 'product'] as const;
/** Each site and each product has a share of its own, always. */
export const itemDimension: Readonly<Record<string, 'host' | 'product'>> = {
  'answers.sources': 'host',
  'answers.others': 'product',
};

/** One engine's answers to one prompt in one country on one day. */
export interface AnswerRow {
  readonly product_id: string;
  readonly engine: string;
  readonly prompt: string;
  readonly need: string;
  readonly country: string;
  readonly day: string;
  readonly answers: number;
  readonly named: number;
  readonly named_first: number;
  readonly cited: number;
  readonly no_search: number;
  /** The answers that cite each site, and that name each other product. */
  readonly hosts: Readonly<Record<string, number>>;
  readonly products: Readonly<Record<string, number>>;
  readonly last_at: Date;
}

/** Whether the answer `s` of `samples` cites one of the product's own pages. */
export const citesOwn = sql<boolean>`exists (select from answer_citations c
    where c.org_id = s.org_id and c.sample_id = s.id and c.sampled_at = s.sampled_at
      and (exists (select from cited_sources o where o.org_id = s.org_id and o.product_id = s.product_id
          and o.url = c.url and o.kind = 'own_page')
        or exists (select from product_sources w where w.org_id = s.org_id and w.product_id = s.product_id
          and w.kind = 'site' and w.removed_at is null
          and regexp_replace(lower(split_part(split_part(w.url, '://', 2), '/', 1)), '^www\\.', '')
            = regexp_replace(lower(c.host), '^www\\.', ''))))`;

/** The good answers that the headline counts: scheduled ones, to prompts that do not name the product. */
export async function answerRows(
  trx: Trx,
  asked: { orgId: string; timeZone: string; days: Days; productIds: readonly string[] },
): Promise<AnswerRow[]> {
  const { orgId, timeZone, days, productIds } = asked;
  if (productIds.length === 0) return [];
  const { rows } = await sql<AnswerRow>`
    with good as (
      select s.id, s.sampled_at, s.product_id, s.engine, s.prompt_id as prompt, p.need,
        coalesce(s.setting ->> 'country', '') as country, (s.sampled_at at time zone ${timeZone})::date as day,
        s.named, s.named_first, s.searched,
        ${citesOwn} as cited
      from samples s join prompts p on p.org_id = s.org_id and p.id = s.prompt_id
      where s.org_id = ${orgId} and s.product_id = any(${[...productIds]}::uuid[]) and s.kind = 'ai_answer'
        and s.state = 'ok' and s.in_headline and s.interface = 'consumer' and p.kind <> 'brand'
        and (s.sampled_at at time zone ${timeZone})::date between ${days.from}::date and ${days.to}::date)
    , cells as (
      select product_id, engine, prompt, need, country, day, count(*)::integer as answers,
        (count(*) filter (where named))::integer as named,
        (count(*) filter (where named_first))::integer as named_first,
        (count(*) filter (where cited))::integer as cited,
        (count(*) filter (where searched = 'no'))::integer as no_search, max(sampled_at) as last_at
      from good group by product_id, engine, prompt, need, country, day)
    , hosts as (
      select product_id, engine, prompt, need, country, day, jsonb_object_agg(host, n) as hosts from (
        select g.product_id, g.engine, g.prompt, g.need, g.country, g.day, c.host,
          count(distinct g.id)::integer as n
        from good g join answer_citations c on c.org_id = ${orgId} and c.sample_id = g.id
          and c.sampled_at = g.sampled_at
        group by 1, 2, 3, 4, 5, 6, 7) h group by 1, 2, 3, 4, 5, 6)
    , products as (
      select product_id, engine, prompt, need, country, day, jsonb_object_agg(name, n) as products from (
        select g.product_id, g.engine, g.prompt, g.need, g.country, g.day, o.name,
          count(distinct g.id)::integer as n
        from good g join answer_mentions m on m.org_id = ${orgId} and m.sample_id = g.id
          and m.sampled_at = g.sampled_at
        join named_products o on o.org_id = ${orgId} and o.id = m.named_product_id and not o.is_ours
        group by 1, 2, 3, 4, 5, 6, 7) n group by 1, 2, 3, 4, 5, 6)
    select cells.*, coalesce(hosts.hosts, '{}') as hosts, coalesce(products.products, '{}') as products
    from cells
      left join hosts using (product_id, engine, prompt, need, country, day)
      left join products using (product_id, engine, prompt, need, country, day)
    order by day, engine, prompt`.execute(trx);
  return rows;
}

const pooledEngines = answerEngines
  .filter(({ in_pooled_figure }) => in_pooled_figure)
  .map(({ key }) => key as string);

/** How many of these answers count for a metric, of one site or one other product where it has them. */
export function hitsOf(row: AnswerRow, metric: string, item: string): number {
  switch (metric) {
    case 'answers.named':
      return row.named;
    case 'answers.named_first':
      return row.named_first;
    case 'answers.cited':
      return row.cited;
    case 'answers.no_search':
      return row.no_search;
    case 'answers.sources':
      return row.hosts[item] ?? 0;
    default:
      return row.products[item] ?? 0;
  }
}

interface Cell {
  readonly prompt: string;
  readonly need: string;
  readonly engine: string;
  answers: number;
  hits: number;
}

export interface Share {
  readonly count: number;
  readonly base: number;
  /** Null under the floor: the counts alone are shown. */
  readonly value: number | null;
  readonly range: Range | null;
  readonly under_floor: string | null;
  /** The engines that are left out, since too many of their cells are thin. */
  readonly incomplete: readonly string[];
  readonly cells: readonly Cell[];
}

function cellsOf(rows: readonly AnswerRow[], metric: string, item: string): Cell[] {
  const cells = new Map<string, Cell>();
  for (const row of rows) {
    const key = `${row.engine} ${row.prompt}`;
    const cell = cells.get(key) ?? {
      prompt: row.prompt,
      need: row.need,
      engine: row.engine,
      answers: 0,
      hits: 0,
    };
    cell.answers += row.answers;
    cell.hits += hitsOf(row, metric, item);
    cells.set(key, cell);
  }
  return [...cells.values()];
}

const isThin = ({ answers }: Cell): boolean => answers < answerSampling.cell_thin_below_good_runs;

interface Need {
  readonly count: number;
  readonly base: number;
}
const add = (parts: readonly Need[]): Need =>
  parts.reduce((sum, part) => ({ count: sum.count + part.count, base: sum.base + part.base }), {
    count: 0,
    base: 0,
  });
const ofCells = (cells: readonly Cell[]): Need =>
  add(cells.map(({ hits, answers }) => ({ count: hits, base: answers })));
const shareOf = ({ count, base }: Need): number | null => (base === 0 ? null : count / base);

/**
 * The share of these answers. `engine` is null for the figure over the four assistants, which leaves AI
 * Overviews and every incomplete engine out.
 */
export function shareIn(
  rows: readonly AnswerRow[],
  metric: string,
  item: string,
  only: { engine: string | null; prompt: string | null },
): Share {
  const all = cellsOf(
    rows.filter(({ engine }) =>
      only.engine === null ? pooledEngines.includes(engine) : engine === only.engine,
    ),
    metric,
    item,
  );
  if (only.prompt !== null) {
    const { count, base } = ofCells(all);
    const isShort = all.length === 0 || all.every(isThin);
    return {
      count,
      base,
      value: isShort ? null : count / base,
      range: base === 0 ? null : wilson(count, base),
      under_floor: isShort ? `Fewer than ${answerSampling.cell_thin_below_good_runs} good answers` : null,
      incomplete: [],
      cells: isShort ? [] : all.filter((cell) => !isThin(cell)),
    };
  }
  const byEngine = groupBy(all, ({ engine }) => engine);
  const incomplete = [...byEngine]
    .filter(
      ([, cells]) =>
        cells.filter(isThin).length / cells.length > answerSampling.engine_incomplete_over_thin_cell_share,
    )
    .map(([engine]) => engine);
  const cells = all.filter(
    (cell) => !isThin(cell) && (only.engine !== null || !incomplete.includes(cell.engine)),
  );
  const { count, base } = ofCells(cells);
  const needs = [...groupBy(cells, ({ need }) => need).values()].map(ofCells);
  if (base === 0) {
    const counted = ofCells(all);
    return {
      ...counted,
      value: null,
      range: null,
      under_floor: 'Too few good answers in each prompt',
      incomplete,
      cells: [],
    };
  }
  if (needs.length < answerSampling.min_needs_for_pooled_range) {
    return {
      count,
      base,
      value: null,
      range: null,
      under_floor: `Fewer than ${answerSampling.min_needs_for_pooled_range} needs, so counts only`,
      incomplete,
      cells,
    };
  }
  return {
    count,
    base,
    value: count / base,
    range: drawAgain(needs, (drawn) => shareOf(add(drawn))),
    under_floor: null,
    incomplete,
    cells,
  };
}

/** The difference on the prompts that both windows have, with its own range by the same draw. */
export function shareDifference(
  now: Share,
  before: Share,
): { difference: number; range: Range | null } | null {
  const key = ({ engine, prompt }: Cell) => `${engine} ${prompt}`;
  const inNow = new Set(now.cells.map(key));
  const inBoth = new Set(before.cells.map(key).filter((one) => inNow.has(one)));
  const paired = (cells: readonly Cell[]) => cells.filter((cell) => inBoth.has(key(cell)));
  const nowCells = groupBy(paired(now.cells), ({ need }) => need);
  const beforeCells = groupBy(paired(before.cells), ({ need }) => need);
  const needs = [...nowCells].map(([need, cells]) => ({
    now: ofCells(cells),
    before: ofCells(beforeCells.get(need) ?? []),
  }));
  const figure = (drawn: readonly (typeof needs)[number][]): number | null => {
    const after = shareOf(add(drawn.map((need) => need.now)));
    const earlier = shareOf(add(drawn.map((need) => need.before)));
    return after === null || earlier === null ? null : after - earlier;
  };
  const difference = figure(needs);
  if (difference === null) return null;
  const isEnough = needs.length >= answerSampling.min_needs_for_pooled_range;
  return { difference, range: isEnough ? drawAgain(needs, figure) : null };
}
