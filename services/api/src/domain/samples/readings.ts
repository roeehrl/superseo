/**
 * The answers of a window, counted by prompt, engine and interface: what every share over more than one prompt is
 * made of. Chapter 10 section 7.2, chapter 15 section 8.1.
 */
import type { MainData } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import type { Interface } from './engines.ts';
import { citesOwnPage } from './own-pages.ts';
import type { ShownSetting } from './set.ts';
import { counted, namesAreRead, type Rounds } from './window.ts';

type Shared = MainData<'sample.share'>['items'][number];
export type Mechanism = Shared['mechanisms'][number]['key'];
export type Stance = keyof MainData<'sample.named_list'>['items'][number]['stances'];

/** How often one product was named in these answers. */
export interface Naming {
  readonly named: number;
  readonly named_first: number;
  readonly ways: Readonly<Partial<Record<Mechanism, number>>>;
  readonly stances: Readonly<Partial<Record<Stance, number>>>;
}

/** One prompt on one engine through one interface. */
export interface Reading {
  readonly prompt: string;
  readonly need: string;
  readonly kind: string;
  readonly engine: string;
  readonly by: Interface;
  readonly place: string;
  readonly answers: number;
  readonly named: number;
  readonly named_first: number;
  readonly failed: number;
  readonly not_read: number;
  readonly searched: number;
  readonly from_memory: number;
  /**
   * The answers of `answers` whose names the reader has not listed yet. The plain match says of them only whether
   * they name ours: who else is named, and who first, is not known (10 section 5.2).
   */
  readonly names_not_read: number;
  /** The answers that name no product at all, of those that the reader has read. */
  readonly no_product: number;
  /** The answers of each way of being named, and how many of them name ours. */
  readonly ways: Readonly<
    Record<Mechanism, { readonly answers: number; readonly named: number; readonly names_not_read: number }>
  >;
  readonly last_day: string | null;
  /** By the id of the product that is named. */
  readonly products: Readonly<Record<string, Naming>>;
}

/** Which answers are asked for: those of one prompt, of one kind, or those of the headline. */
export interface ReadingsOf {
  readonly product_id: string;
  readonly setting: ShownSetting | null;
  readonly rounds: Rounds;
  readonly prompt_id?: string | undefined;
  readonly kind?: string | undefined;
  readonly place?: string | null | undefined;
}

/**
 * `judged`: the good answers and the failed ones, each with the way it came about. Only what is planned for the
 * headline is in a figure over prompts, so a pilot, an extra round and a prompt that names the product are not. A
 * figure of one prompt, or of the prompts that name the product, is asked for as such.
 */
export function judged(orgId: string, of: ReadingsOf) {
  const { prompt_id: promptId = null, kind = null } = of;
  const isAsked = promptId !== null || kind === 'brand';
  return sql`
    counted as (${counted(orgId, of.product_id, of.rounds, of.setting?.country ?? null, of.place ?? of.setting?.place ?? null)}),
    judged as (
      select s.*, p.need, p.kind as prompt_kind, s.state = 'ok' and s.named is not null as is_good,
        ${namesAreRead} as names_are_read,
        case when s.searched = 'no' then 'from_memory' when s.searched is distinct from 'yes' then 'not_known'
          when ${citesOwnPage} then 'searched_and_cites_us' else 'searched_without_us' end as way
      from counted s join prompts p on p.org_id = s.org_id and p.id = s.prompt_id
      where (${promptId}::uuid is null or p.id = ${promptId}::uuid) and (${kind}::text is null or p.kind = ${kind})
        and (${isAsked} or (s.in_headline and p.kind <> 'brand')))`;
}

/**
 * The same cell with only the answers whose names the reader has listed: the base of the share of another product,
 * of what is named first, and of the answers that name nobody.
 */
export function withNames(reading: Reading): Reading {
  const ways = Object.entries(reading.ways).map(([way, part]) => [
    way,
    { ...part, answers: part.answers - part.names_not_read, names_not_read: 0 },
  ]);
  return {
    ...reading,
    answers: reading.answers - reading.names_not_read,
    names_not_read: 0,
    ways: Object.fromEntries(ways) as Reading['ways'],
  };
}

export const waysOf = ['searched_and_cites_us', 'searched_without_us', 'from_memory', 'not_known'] as const;

interface WayRow extends Omit<Reading, 'ways' | 'products' | 'searched' | 'from_memory'> {
  readonly way: Mechanism;
}
interface NameRow {
  readonly prompt: string;
  readonly engine: string;
  readonly by: Interface;
  readonly place: string;
  readonly way: Mechanism;
  readonly product: string;
  readonly stance: Stance;
  readonly named: number;
  readonly named_first: number;
}

const keyOf = (row: { prompt: string; engine: string; by: string; place: string }) =>
  `${row.prompt} ${row.engine} ${row.by} ${row.place}`;

function addName(all: Record<string, Naming>, row: NameRow): void {
  const had = all[row.product] ?? { named: 0, named_first: 0, ways: {}, stances: {} };
  all[row.product] = {
    named: had.named + row.named,
    named_first: had.named_first + row.named_first,
    ways: { ...had.ways, [row.way]: (had.ways[row.way] ?? 0) + row.named },
    stances: { ...had.stances, [row.stance]: (had.stances[row.stance] ?? 0) + row.named },
  };
}

export async function readReadings(ctx: ReadContext, of: ReadingsOf): Promise<Reading[]> {
  if (of.rounds.ids.length === 0) return [];
  const { rows } = await sql<WayRow>`
    with ${judged(ctx.orgId, of)}
    select j.prompt_id as prompt, j.need, j.prompt_kind as kind, j.engine, j.interface as by,
      coalesce(j.setting->>'place', '') as place, j.way,
      count(*) filter (where j.is_good)::integer as answers,
      count(*) filter (where j.is_good and j.named)::integer as named,
      count(*) filter (where j.is_good and j.named and j.named_first)::integer as named_first,
      count(*) filter (where j.state = 'failed')::integer as failed,
      count(*) filter (where j.state = 'ok' and j.named is null)::integer as not_read,
      count(*) filter (where j.is_good and not j.names_are_read)::integer as names_not_read,
      count(*) filter (where j.is_good and j.names_are_read and not j.named and not exists (select from answer_mentions m
        where m.org_id = j.org_id and m.sample_id = j.id))::integer as no_product,
      max((j.asked_at at time zone 'UTC')::date) filter (where j.state = 'ok')::text as last_day
    from judged j group by 1, 2, 3, 4, 5, 6, 7 order by j.need, j.prompt_id`.execute(ctx.trx);
  const names = await sql<NameRow>`
    with ${judged(ctx.orgId, of)}
    select j.prompt_id as prompt, j.engine, j.interface as by,
      coalesce(j.setting->>'place', '') as place, j.way, m.named_product_id as product, m.stance,
      count(*)::integer as named, count(*) filter (where m."order" = 1)::integer as named_first
    from judged j join answer_mentions m on m.org_id = j.org_id and m.sample_id = j.id
      and m.sampled_at = j.sampled_at
    where j.is_good group by 1, 2, 3, 4, 5, 6, 7`.execute(ctx.trx);
  const products = new Map<string, Record<string, Naming>>();
  for (const row of names.rows) {
    const own = products.get(keyOf(row)) ?? {};
    addName(own, row);
    products.set(keyOf(row), own);
  }
  const cells = new Map<string, WayRow[]>();
  for (const row of rows) cells.set(keyOf(row), [...(cells.get(keyOf(row)) ?? []), row]);
  return [...cells].flatMap(([key, parts]) => {
    const [first] = parts;
    if (first === undefined) return [];
    const sum = (
      field: 'answers' | 'named' | 'named_first' | 'failed' | 'not_read' | 'names_not_read' | 'no_product',
    ) => parts.reduce((all, part) => all + part[field], 0);
    const ofWay = (way: Mechanism) => {
      const part = parts.find((one) => one.way === way);
      return {
        answers: part?.answers ?? 0,
        named: part?.named ?? 0,
        names_not_read: part?.names_not_read ?? 0,
      };
    };
    const ways = Object.fromEntries(waysOf.map((way) => [way, ofWay(way)])) as Reading['ways'];
    return [
      {
        prompt: first.prompt,
        need: first.need,
        kind: first.kind,
        engine: first.engine,
        by: first.by,
        place: first.place,
        answers: sum('answers'),
        named: sum('named'),
        named_first: sum('named_first'),
        failed: sum('failed'),
        not_read: sum('not_read'),
        names_not_read: sum('names_not_read'),
        searched: ways.searched_and_cites_us.answers + ways.searched_without_us.answers,
        from_memory: ways.from_memory.answers,
        no_product: sum('no_product'),
        ways,
        last_day: parts.reduce<string | null>(
          (last, { last_day }) => (last_day !== null && (last === null || last_day > last) ? last_day : last),
          null,
        ),
        products: products.get(key) ?? {},
      },
    ];
  });
}
