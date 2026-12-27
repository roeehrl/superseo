/** What a round costs, how long it takes, and whether the budgets have room for it. Chapter 10 section 4.5. */
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import type { MainData, Wire } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { readShownBudgets } from '../runs/budgets.ts';
import { type EngineReady, engineName, type Interface, inOrder } from './engines.ts';
import { type Asked, type Pacing, pacingOf, type SetRow } from './set.ts';

export type Estimate = Pick<
  Wire<MainData<'sample.estimate'>>,
  | 'prompts'
  | 'answers'
  | 'cost_micros'
  | 'window_cost_micros'
  | 'cost_is_whole'
  | 'hours'
  | 'engines'
  | 'budgets'
  | 'fits'
>;
export type Fit = Estimate['budgets'][number];

/** Reading one answer. Assumed by chapter 10 section 4.5: about 0.7 cents, between half a cent and 2 cents. */
const readingOne = 7_000;
/**
 * What each engine asks for one call to its API, as data: a row of `platform_settings` with the engine and the
 * millionths of a dollar, such as `{"perplexity": 5000}`. An engine that is not in it has no known price.
 */
export const callPricesKey = 'sample.api_call_prices';
const callPricesSchema = z.record(z.string(), z.number().int().nonnegative());
/** So many answers give an average that says more than the planning figure: one cell of a window. */
const enoughToMeasure = answerSampling.runs_per_block_default;

export interface Price {
  readonly micros: number;
  /** `not_known`: the engine's price for a call is not in it, because nobody has given one. */
  readonly from: Wire<MainData<'sample.estimate'>>['engines'][number]['cost_from'];
}
export type Prices = (engine: string, by: Interface) => Price;

/** What one answer has cost the organization until now, or else the figure that is planned with. */
export async function readPrices(ctx: ReadContext): Promise<Prices> {
  const { rows } = await sql<{ engine: string; by: Interface; micros: string }>`
    select engine, interface as by, ceil(avg(cost_micros)) as micros from samples
    where org_id = ${ctx.orgId} and kind = 'ai_answer' and state = 'ok' and named is not null and cost_micros > 0
      and sampled_at > ${ctx.now}::timestamptz - interval '90 days'
    group by engine, interface having count(*) >= ${enoughToMeasure}`.execute(ctx.trx);
  const measured = new Map(rows.map((row) => [`${row.engine} ${row.by}`, Number(row.micros)]));
  const setting = await ctx.trx
    .selectFrom('platform_settings')
    .select('value')
    .where('key', '=', callPricesKey)
    .executeTakeFirst();
  const calls = new Map(Object.entries(callPricesSchema.parse(setting?.value ?? {})));
  return (engine, by) => {
    const micros = measured.get(`${engine} ${by}`);
    if (micros !== undefined) return { micros, from: 'measured' };
    if (by === 'consumer') return { micros: readingOne, from: 'planning_figure' };
    const call = calls.get(engine);
    return call === undefined
      ? { micros: readingOne, from: 'not_known' }
      : { micros: call + readingOne, from: 'price_list' };
  };
}

const interfaceOf = (set: Pick<SetRow, 'api_engines'>, engine: string): Interface =>
  set.api_engines.includes(engine) ? 'api' : 'consumer';

/** `whole` is false where the price of an engine's call is not known, and so not in it. */
export interface Cost {
  readonly micros: number;
  readonly whole: boolean;
}

/** What one round of a version costs with every engine that it has on. */
export function roundCost(set: SetRow, asked: readonly Asked[], prices: Prices): Cost {
  const runs = asked.reduce((sum, one) => sum + one.runs, 0);
  const each = set.engines.map((engine) => prices(engine, interfaceOf(set, engine)));
  return {
    micros: each.reduce((sum, { micros }) => sum + runs * micros, 0),
    whole: runs === 0 || each.every(({ from }) => from !== 'not_known'),
  };
}

/**
 * How long a round takes at the least. The engines are read beside each other, each at the pace of its account. The
 * second run of a prompt waits its hours after the first, so what is left to ask then still takes its own time.
 */
export function hoursOf(asked: readonly Asked[], pacing: Pacing): number {
  const { conversations_per_account_per_hour: pace, hours_between_runs_of_a_prompt: gap } = pacing;
  const most = asked.reduce((max, { runs }) => Math.max(max, runs), 0);
  const after = Array.from({ length: most }, (_, done) => {
    const left = asked.reduce((sum, { runs }) => sum + Math.max(0, runs - done), 0);
    return done * gap + Math.ceil(left / pace);
  });
  return Math.max(0, ...after);
}

/** The budgets over a product that a round is charged to, each with whether the cost still goes into it. */
export async function budgetsOver(ctx: ReadContext, productId: string, cost: number): Promise<Fit[]> {
  const budgets = await readShownBudgets(
    ctx,
    sql`(b.subject = 'organization' or (b.subject = 'product' and b.product_id = ${productId}::uuid))`,
  );
  return budgets.map(({ id, subject, period, amount_micros, left_micros }) => ({
    id,
    subject: subject as Fit['subject'],
    period,
    amount_micros,
    left_micros,
    fits: left_micros > 0 && left_micros >= cost,
  }));
}

/** One round of these prompts on the engines that could be read now. */
export async function estimateRound(
  ctx: ReadContext,
  set: SetRow,
  asked: readonly Asked[],
  ready: readonly EngineReady[],
): Promise<Estimate> {
  const prices = await readPrices(ctx);
  const runs = asked.reduce((sum, one) => sum + one.runs, 0);
  const engines = inOrder(set.engines).map((engine) => {
    const by = interfaceOf(set, engine);
    const state = ready.find((one) => one.engine === engine);
    const price = prices(engine, by);
    const answers = state?.ready === true ? runs : 0;
    return {
      engine,
      name: engineName(engine),
      interface: by,
      answers,
      cost_micros: answers * price.micros,
      cost_from: price.from,
      ready: state?.ready === true,
      why_not: state?.why_not ?? null,
    };
  });
  const cost = engines.reduce((sum, one) => sum + one.cost_micros, 0);
  const answers = engines.reduce((sum, one) => sum + one.answers, 0);
  const budgets = await budgetsOver(ctx, set.product_id, cost);
  return {
    prompts: asked.length,
    answers,
    cost_micros: cost,
    window_cost_micros: cost * answerSampling.rounds_per_block,
    cost_is_whole: engines.every((one) => one.answers === 0 || one.cost_from !== 'not_known'),
    hours: answers === 0 ? 0 : hoursOf(asked, pacingOf(set)),
    engines,
    budgets,
    fits: budgets.every(({ fits }) => fits),
  };
}

export const dollars = (micros: number): string => `$${(micros / 1_000_000).toFixed(2)}`;

export const nameOfBudget = ({ subject, period }: Fit): string =>
  `The ${period === 'day' ? 'daily' : 'monthly'} budget of the ${subject}`;

/** Refuses a round that a budget has no room for. */
export function mustFit(cost: number, budgets: readonly Fit[]): void {
  const full = budgets.find(({ fits }) => !fits);
  if (full === undefined) return;
  throw refuse.budget(
    `It costs about ${dollars(cost)}. ${nameOfBudget(full)} has ${dollars(full.left_micros)} left. An admin can raise it.`,
    { operation: 'budget.set' },
  );
}

/** What a cost leaves out, to be said beside it. */
export const costNote = ({ whole }: Pick<Cost, 'whole'>): string[] =>
  whole
    ? []
    : ['The price of a call to an engine that is read through its API is not known, and comes on top.'];

/**
 * Refuses a schedule that no budget could ever pay: one round is more than a whole day's budget, or the window of
 * four rounds more than a whole month's.
 */
export function mustFitSchedule(round: number, budgets: readonly Fit[]): void {
  const day = budgets.find(({ period, amount_micros }) => period === 'day' && amount_micros < round);
  if (day !== undefined) {
    throw refuse.budget(
      `One round costs about ${dollars(round)}. ${nameOfBudget(day)} is ${dollars(day.amount_micros)}. An admin can raise it.`,
      { operation: 'budget.set' },
    );
  }
  const window = round * answerSampling.rounds_per_block;
  const small = budgets.find(({ period, amount_micros }) => period === 'month' && amount_micros < window);
  if (small === undefined) return;
  throw refuse.budget(
    `Four rounds cost about ${dollars(window)}. ${nameOfBudget(small)} is ${dollars(small.amount_micros)}. An admin can raise it.`,
    { operation: 'budget.set' },
  );
}
