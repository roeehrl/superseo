/** The rounds that a share rests on, and the share with its range. Chapter 10 sections 4.2 and 7.2. */
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import type { MainData, MainInput } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext } from '../../context.ts';
import { wilson as wilsonOf } from '../metrics/chance.ts';
import { enginePlace, type Interface, isAssistant } from './engines.ts';
import type { ShownSetting } from './set.ts';

type WindowText = Exclude<MainInput<'sample.prompt_get'>['window'], undefined>;
export type WindowAsked = '28d' | 'prev' | '6w' | { readonly from: string; readonly to: string };
export type ShownWindow = MainData<'sample.prompt_get'>['window'];
export type Share = MainData<'sample.prompt_get'>['share'];

/** The closed rounds of a schedule, the newest first, with the days they opened. */
export interface Rounds {
  readonly ids: readonly string[];
  readonly from: string | null;
  readonly to: string | null;
  /** No later round of the schedule is closed, so the window goes on until now. */
  readonly isNewest: boolean;
  /** The versions of the set that they asked, the oldest first. */
  readonly versions: readonly number[];
}
const day = (at: Date): string => at.toISOString().slice(0, 10);

const isDay = (text: string): boolean => {
  const at = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && day(at) === text;
};

/** The window of an input: one by its name, or two days in one text. */
export function windowAsked(window: WindowText = '28d'): WindowAsked {
  if (window === '28d' || window === 'prev' || window === '6w') return window;
  const [from = '', to = ''] = window.split('_');
  if (!isDay(from) || !isDay(to)) throw refuse.invalid('window', 'Give two days as 2026-12-15_2027-01-11.');
  if (from > to) throw refuse.invalid('window', 'The window ends before it begins.');
  return { from, to };
}

interface ClosedRound {
  readonly id: string;
  readonly opens_at: Date;
  readonly closed_at: Date | null;
  readonly set_version: number;
}

/** The closed rounds of the schedule in one setting, the newest first. */
async function closedRounds(
  ctx: ReadContext,
  productId: string,
  setting: ShownSetting | null,
): Promise<ClosedRound[]> {
  if (setting === null) return [];
  return ctx.trx
    .selectFrom('sample_rounds as round')
    .innerJoin('prompt_sets as set', (join) =>
      join.onRef('set.id', '=', 'round.prompt_set_id').onRef('set.org_id', '=', 'round.org_id'),
    )
    .select(['round.id', 'round.opens_at', 'round.closed_at', 'round.set_version'])
    .where('round.org_id', '=', ctx.orgId)
    .where('round.product_id', '=', productId)
    .where('round.trigger', '=', 'schedule')
    .where('round.state', '=', 'closed')
    .where(sql<boolean>`set.setting->>'country' is not distinct from ${setting.country}::text`)
    .where(sql<boolean>`set.setting->>'language' is not distinct from ${setting.language}::text`)
    .orderBy('round.opens_at', 'desc')
    .orderBy('round.id', 'desc')
    .execute();
}

function partOf(rows: readonly ClosedRound[], start: number, length: number): Rounds {
  const some = rows.slice(start, start + length);
  const newest = some[0];
  const oldest = some.at(-1);
  return {
    ids: some.map(({ id }) => id),
    from: oldest === undefined ? null : day(oldest.opens_at),
    to: newest === undefined ? null : day(newest.closed_at ?? newest.opens_at),
    isNewest: start === 0,
    versions: [...new Set(some.map(({ set_version }) => set_version))].sort((a, b) => a - b),
  };
}

const block = answerSampling.rounds_per_block;
/** How many windows a trend has. */
const windowsShown = 6;

/** The rounds of a window, and those of the window before it: as many again. */
export async function roundsOf(
  ctx: ReadContext,
  productId: string,
  setting: ShownSetting | null,
  asked: WindowAsked,
): Promise<{ readonly now: Rounds; readonly before: Rounds }> {
  const rows = await closedRounds(ctx, productId, setting);
  const [first, length] =
    typeof asked === 'object'
      ? [
          rows.filter((row) => day(row.opens_at) > asked.to).length,
          rows.filter((row) => day(row.opens_at) >= asked.from && day(row.opens_at) <= asked.to).length,
        ]
      : ({ '28d': [0, block], prev: [block, block], '6w': [0, windowsShown * block] } as const)[asked];
  return { now: partOf(rows, first, length), before: partOf(rows, first + length, length) };
}

/** The last six windows of four rounds, the newest first, each with the one before it. */
export async function lastWindows(
  ctx: ReadContext,
  productId: string,
  setting: ShownSetting | null,
): Promise<{ readonly now: Rounds; readonly before: Rounds }[]> {
  const rows = await closedRounds(ctx, productId, setting);
  return Array.from({ length: windowsShown }, (_, at) => ({
    now: partOf(rows, at * block, block),
    before: partOf(rows, (at + 1) * block, block),
  })).filter(({ now }) => now.ids.length > 0);
}

export const showWindow = (
  rounds: Pick<Rounds, 'ids' | 'from' | 'to'>,
  lastDay: string | null,
): ShownWindow => ({
  from: rounds.from,
  to: rounds.to,
  round_ids: [...rounds.ids],
  source: 'sampled_answers',
  last_day: lastDay,
  level: answerSampling.range_level,
});

/** What a prompt got from one engine in the rounds of a window. */
export interface Cell {
  readonly prompt_id: string;
  readonly engine: string;
  readonly by: Interface;
  readonly place: string;
  readonly answers: number;
  readonly named: number;
  readonly named_first: number;
  readonly failed: number;
  readonly not_read: number;
  readonly searched: number;
  /** The answers of `answers` whose names the reader has not listed yet. */
  readonly names_not_read: number;
  /** Answers that name another product and not this one. */
  readonly others_only: number;
  readonly new_model_since: string | null;
  readonly last_day: string | null;
}

/** Whether the reader has listed the products of the answer `s`. The plain match sets `named` alone (10 section 5.2). */
export const namesAreRead = sql<boolean>`(s.named_first is not null or s.reader_version is not null)`;

/**
 * The answers that may be counted together: those of the setting's country, and of an engine that got a new model
 * inside the window only the ones after it. Chapter 10 section 7.3, "Never mixed". The rows have every column of
 * `samples`, and `since`. An answer that stays out of the headline, such as one to a pilot, is still in the count of
 * its own prompt: what is over more prompts than one asks for `in_headline` too.
 */
export const counted = (
  orgId: string,
  productId: string,
  rounds: Rounds,
  country: string | null,
  place: string | null = null,
) => sql`
  select s.*, mark.since from samples s
  left join lateral (
    select max(a.starts_on) as since from annotations a
    where a.kind = ${answerSampling.new_model_annotation} and (a.org_id is null or a.org_id = s.org_id)
      and (a.product_id is null or a.product_id = s.product_id) and a.subject in ('', s.engine)
      and a.starts_on > ${rounds.from}::date and a.starts_on <= ${rounds.to}::date
  ) mark on true
  where s.org_id = ${orgId} and s.product_id = ${productId} and s.kind = 'ai_answer'
    and s.round_id = any(${[...rounds.ids]}::uuid[])
    and coalesce(s.setting->>'country', ${country}::text, '') = coalesce(${country}::text, '')
    and (${place}::text is null or coalesce(s.setting->>'place', '') = ${place}::text)
    and (mark.since is null or (coalesce(s.asked_at, s.sampled_at) at time zone 'UTC')::date >= mark.since)`;

export async function readCells(
  ctx: ReadContext,
  productId: string,
  setting: ShownSetting | null,
  rounds: Rounds,
  promptId: string | null = null,
): Promise<Cell[]> {
  if (rounds.ids.length === 0) return [];
  const { rows } = await sql<Cell>`
    with counted as (select s.*, ${namesAreRead} as names_are_read
      from (${counted(ctx.orgId, productId, rounds, setting?.country ?? null, setting?.place ?? null)}) s)
    select c.prompt_id, c.engine, c.interface as by, coalesce(c.setting->>'place', '') as place,
      c.since::text as new_model_since,
      count(*) filter (where c.state = 'ok' and c.named is not null)::integer as answers,
      count(*) filter (where c.state = 'ok' and c.named)::integer as named,
      count(*) filter (where c.state = 'ok' and c.named and c.named_first)::integer as named_first,
      count(*) filter (where c.state = 'failed')::integer as failed,
      count(*) filter (where c.state = 'ok' and c.named is null)::integer as not_read,
      count(*) filter (where c.state = 'ok' and c.named is not null and not c.names_are_read)::integer
        as names_not_read,
      count(*) filter (where c.state = 'ok' and c.named is not null and c.searched = 'yes')::integer as searched,
      count(*) filter (where c.state = 'ok' and not c.named and exists (
        select from answer_mentions m join named_products p on p.org_id = m.org_id and p.id = m.named_product_id
        where m.org_id = c.org_id and m.sample_id = c.id and not p.is_ours))::integer as others_only,
      max((c.asked_at at time zone 'UTC')::date)::text as last_day
    from counted c where ${promptId}::uuid is null or c.prompt_id = ${promptId}::uuid
    group by c.prompt_id, c.engine, c.interface, coalesce(c.setting->>'place', ''), c.since`.execute(ctx.trx);
  return rows.sort((a, b) => enginePlace(a.engine) - enginePlace(b.engine) || a.by.localeCompare(b.by));
}

/** A share as it is answered: from 0 to 1, to a tenth of a percent. */
export const rounded = (share: number): number => Math.round(share * 1000) / 1000;

/** The Wilson score interval of one prompt. */
export function wilson(named: number, answers: number): { low: number; high: number } {
  const { low, high } = wilsonOf(named, answers);
  return { low: rounded(low), high: rounded(high) };
}

type Counts = Pick<Cell, 'answers' | 'named' | 'named_first' | 'failed' | 'not_read' | 'names_not_read'>;

const sum = (cells: readonly Counts[]): Counts => ({
  answers: cells.reduce((all, one) => all + one.answers, 0),
  named: cells.reduce((all, one) => all + one.named, 0),
  named_first: cells.reduce((all, one) => all + one.named_first, 0),
  failed: cells.reduce((all, one) => all + one.failed, 0),
  not_read: cells.reduce((all, one) => all + one.not_read, 0),
  names_not_read: cells.reduce((all, one) => all + one.names_not_read, 0),
});

export const isThin = ({ answers }: Pick<Cell, 'answers'>): boolean =>
  answers < answerSampling.cell_thin_below_good_runs;

/** One prompt on one engine, or a sum of such cells. Too few answers are a count and no percentage. */
export function shareOf(cells: readonly Counts[]): Share {
  const counts = sum(cells);
  const thin = isThin(counts);
  const range = thin ? null : wilson(counts.named, counts.answers);
  return {
    ...counts,
    value: thin ? null : rounded(counts.named / counts.answers),
    low: range?.low ?? null,
    high: range?.high ?? null,
    thin,
  };
}

/** Whether a cell can be in the figure across the engines. */
export const isPooled = (cell: Pick<Cell, 'engine' | 'by'>): boolean =>
  cell.by === 'consumer' && isAssistant(cell.engine);

/**
 * One prompt across the four assistants. A thin cell stays out of a figure, and what failed is still told. When
 * every cell is thin there is a count of them all and no percentage.
 */
export function pooledShare(cells: readonly Cell[]): Share {
  const own = cells.filter(isPooled);
  const good = own.filter((cell) => !isThin(cell));
  if (good.length === 0) return { ...shareOf(own), value: null, low: null, high: null, thin: true };
  const { failed, not_read } = sum(own);
  return { ...shareOf(good), failed, not_read };
}

export const lastDayOf = (cells: readonly Cell[]): string | null =>
  cells.reduce<string | null>(
    (last, { last_day }) => (last_day !== null && (last === null || last_day > last) ? last_day : last),
    null,
  );
