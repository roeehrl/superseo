/** The schedule of a product, what a round costs, and an extra round. Chapter 10 sections 4.2 and 4.5. */
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import { type MainData, type MainInput, refuse, type Wire } from '@superseo/api-contract/ops';
import type { ReadContext, WriteContext } from '../../context.ts';
import { runwayJob } from '../runway/index.ts';
import {
  budgetsOver,
  type Cost,
  costNote,
  dollars,
  type Estimate,
  estimateRound,
  mustFit,
  mustFitSchedule,
  readPrices,
  roundCost,
} from './cost.ts';
import { firstEngines, inOrder, readinessOf, samplingAccounts } from './engines.ts';
import { findPrompt } from './prompts.ts';
import { isRunning, nextOpening, showRounds } from './rounds.ts';
import {
  type Asked,
  askedBy,
  changed,
  findProduct,
  findSet,
  openNext,
  type Product,
  pacingOf,
  productToChange,
  promptRunsOf,
  readPrompts,
  readVersions,
  type SetChange,
  type SetRow,
  type ShownSetting,
  type Versions,
  writeSet,
} from './set.ts';

type Schedule = Wire<MainData<'sample.schedule_get'>>;
type ScheduleInput = MainInput<'sample.schedule_set'>;
type RunInput = MainInput<'sample.run'>;

/** What keeps the next round from opening. */
function whyNot(
  product: Product,
  { released, next, latest }: Versions,
  opens: Date,
  estimate: Estimate | null,
): Schedule['next_round']['why_not'] {
  if (product.state === 'archived') return 'product_archived';
  if (product.paused) return 'product_paused';
  if (released === null) return next === null && latest !== null ? 'set_ends' : 'not_released';
  if (!isRunning(released, opens)) return 'set_ends';
  if (estimate?.answers === 0) return 'no_account';
  return estimate?.fits === false ? 'budget' : null;
}

/** `sample.schedule_get` */
export async function showSchedule(
  ctx: ReadContext,
  product: Product,
  setting?: ShownSetting,
): Promise<Schedule> {
  const versions = await readVersions(ctx, product.id, setting);
  const { released, next, latest: set } = versions;
  const opens = nextOpening(product.sample_day, ctx.now);
  const lists = set ?? { engines: [], api_engines: [] };
  const engines = readinessOf(await samplingAccounts(ctx), lists);
  const estimate = set === null ? null : await estimateRound(ctx, set, askedBy(set), engines);
  const why_not = whyNot(product, versions, opens, estimate);
  const waiting = next === null ? null : roundCost(next, askedBy(next), await readPrices(ctx));
  return {
    product_id: product.id,
    product_paused: product.paused,
    day: product.sample_day as Schedule['day'],
    setting: versions.setting,
    released_version: released?.version ?? null,
    runs_per_round: set?.runs_per_round ?? answerSampling.runs_per_round_default,
    prompt_runs: set === null ? [] : promptRunsOf(set),
    pacing: pacingOf(set ?? { pacing: {} }),
    engines,
    next_round: {
      opens_at: opens.toISOString(),
      version: released?.version ?? null,
      answers: estimate?.answers ?? 0,
      cost_micros: estimate?.cost_micros ?? 0,
      cost_is_whole: estimate?.cost_is_whole ?? true,
      will_open: why_not === null,
      why_not,
    },
    window_cost_micros: estimate?.window_cost_micros ?? 0,
    budgets: estimate?.budgets ?? (await budgetsOver(ctx, product.id, 0)),
    waits_for_release:
      released === null || next === null || waiting === null
        ? null
        : {
            prompt_set_id: next.id,
            version: next.version,
            state: next.state as NonNullable<Schedule['waits_for_release']>['state'],
            runs_per_round: next.runs_per_round,
            prompt_runs: promptRunsOf(next),
            engines: inOrder(next.engines),
            api_engines: inOrder(next.api_engines),
            round_cost_micros: waiting.micros,
            cost_is_whole: waiting.whole,
          },
  };
}

interface Planned {
  readonly product: Product;
  /** What goes into the next version. Null: only the day is set. */
  readonly change: SetChange | null;
  readonly cost: number;
  readonly what: string;
}

/** What `sample.schedule_set` would write, and that the budget covers it. */
export async function planSchedule(ctx: ReadContext, input: ScheduleInput): Promise<Planned> {
  const product = await productToChange(ctx, input.product_id);
  const { runs_per_round, prompt_runs, engines, api_engines, day } = input;
  const touchesSet = [runs_per_round, prompt_runs, engines, api_engines].some((one) => one !== undefined);
  if (day === undefined && !touchesSet) {
    throw refuse.invalid('day', 'Say what to change: the day, the runs, the engines or the paid readings.');
  }
  const { setting, next, latest } = await readVersions(ctx, product.id, input.setting);
  if (touchesSet && setting === null) {
    throw refuse.invalid(
      'setting',
      'This is the first prompt set of the product. Say for which country and language it is.',
    );
  }
  const base = next ?? latest;
  const change: SetChange = {
    ...(runs_per_round === undefined ? {} : { runs_per_round }),
    ...(engines === undefined ? {} : { engines: inOrder(engines) }),
    ...(prompt_runs === undefined
      ? {}
      : { prompt_runs: Object.fromEntries(prompt_runs.map(({ prompt_id, runs }) => [prompt_id, runs])) }),
  };
  const on = inOrder(change.engines ?? base?.engines ?? firstEngines);
  const paid = inOrder(api_engines ?? base?.api_engines ?? []);
  const extra = paid.find((one) => !on.includes(one));
  if (api_engines !== undefined && extra !== undefined) {
    throw refuse.invalid('api_engines', `${extra} is not among the engines that are on.`);
  }
  const known = base?.prompt_ids ?? [];
  if (prompt_runs?.some(({ prompt_id }) => !known.includes(prompt_id)) === true) {
    throw refuse.notFound('prompt');
  }
  const whole: SetChange = {
    ...change,
    ...(api_engines === undefined && engines === undefined
      ? {}
      : { api_engines: paid.filter((one) => on.includes(one)) }),
  };
  const after = base === null ? null : changed(base, whole);
  const cost: Cost =
    after === null ? { micros: 0, whole: true } : roundCost(after, askedBy(after), await readPrices(ctx));
  const window = cost.micros * answerSampling.rounds_per_block;
  if (touchesSet) mustFitSchedule(cost.micros, await budgetsOver(ctx, product.id, cost.micros));
  const words = [
    ...(day === undefined
      ? []
      : [`Rounds open on ${day.slice(0, 1).toUpperCase()}${day.slice(1)} at 00:00 UTC.`]),
    ...(touchesSet
      ? [
          `The runs and the engines go into the next version of the prompt set, and count once it is released.`,
          `A round then costs about ${dollars(cost.micros)}, and four rounds about ${dollars(window)}.`,
          ...costNote(cost),
        ]
      : []),
    ...(touchesSet && next?.state === 'waiting_release'
      ? ['Its release was asked for, and has to be asked for again.']
      : []),
  ];
  return { product, change: touchesSet ? whole : null, cost: touchesSet ? window : 0, what: words.join(' ') };
}

/** `sample.schedule_set`, with its yes. */
export async function setSchedule(ctx: WriteContext, input: ScheduleInput): Promise<Schedule> {
  const { product, change } = await planSchedule(ctx, input);
  if (input.day !== undefined && input.day !== product.sample_day) {
    await ctx.trx
      .updateTable('products')
      .set({ sample_day: input.day })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', product.id)
      .execute();
  }
  if (change !== null) {
    const { set } = await openNext(ctx, product.id, input.setting);
    await writeSet(ctx, set, change);
  }
  ctx.record({ kind: 'product', id: product.id, name: product.name, product_id: product.id });
  ctx.audit({
    details: {
      ...(input.day === undefined ? {} : { day: input.day }),
      ...(input.runs_per_round === undefined ? {} : { runs_per_round: input.runs_per_round }),
      ...(input.engines === undefined ? {} : { engines: inOrder(input.engines) }),
      ...(input.api_engines === undefined ? {} : { api_engines: inOrder(input.api_engines) }),
    },
  });
  await ctx.enqueue(runwayJob(ctx.orgId));
  return showSchedule(ctx, await findProduct(ctx, product.id), input.setting);
}

type Scope = Pick<RunInput, 'kind' | 'prompt_id'>;

/** The prompts of a version that a round of one kind, or of one prompt, asks. */
async function scoped(ctx: ReadContext, set: SetRow, { kind, prompt_id }: Scope): Promise<Asked[]> {
  if (kind !== undefined && prompt_id !== undefined) {
    throw refuse.invalid('kind', 'Give a kind or a prompt, and not both.');
  }
  const asked = askedBy(set);
  if (prompt_id !== undefined) {
    const prompt = await findPrompt(ctx, prompt_id);
    const one = asked.filter(({ id }) => id === prompt.id);
    if (one.length === 0) {
      throw refuse.invalid(
        'prompt_id',
        `The prompt is not in version ${set.version}. Only what is in a released version is asked.`,
      );
    }
    return one;
  }
  if (kind === undefined) return asked;
  const prompts = await readPrompts(ctx, set.prompt_ids);
  const some = asked.filter(({ id }) => prompts.get(id)?.kind === kind);
  if (some.length === 0) throw refuse.invalid('kind', `Version ${set.version} has no prompt of this kind.`);
  return some;
}

/** `sample.estimate` */
export async function estimate(
  ctx: ReadContext,
  input: MainInput<'sample.estimate'>,
): Promise<Wire<MainData<'sample.estimate'>>> {
  const product = await findProduct(ctx, input.product_id);
  let set: SetRow | null;
  if (input.prompt_set_id === undefined) {
    set = (await readVersions(ctx, product.id, input.setting)).latest;
  } else {
    set = await findSet(ctx, input.prompt_set_id);
    if (set.product_id !== product.id) throw refuse.notFound('prompt set');
  }
  if (set === null) {
    throw refuse.state('empty', 'The product has no prompts yet. Add the first ones.', 'sample.prompt_add');
  }
  const ready = readinessOf(await samplingAccounts(ctx), set);
  return {
    product_id: product.id,
    prompt_set_id: set.id,
    version: set.version,
    ...(await estimateRound(ctx, set, await scoped(ctx, set, input), ready)),
  };
}

interface PlannedRun {
  readonly product: Product;
  readonly set: SetRow;
  readonly estimate: Estimate;
  readonly what: string;
}

const hasEnded = ({ ends_on }: SetRow) =>
  refuse.state('ended', `The release of the set ended on ${ends_on}.`, 'sample.set_release');

/** What `sample.run` would start, and that it can. */
export async function planRun(ctx: ReadContext, input: RunInput): Promise<PlannedRun> {
  const product = await productToChange(ctx, input.product_id);
  if (product.paused) {
    throw refuse.paused('The product is paused, and no round opens.', { operation: 'product.resume' });
  }
  const { released: set, next, latest } = await readVersions(ctx, product.id, input.setting);
  if (set === null && next === null && latest !== null) throw hasEnded(latest);
  if (set === null) {
    throw refuse.state(
      'not released',
      'Nothing is asked before a person has released the prompt set.',
      'sample.set_release',
    );
  }
  if (!isRunning(set, ctx.now)) {
    throw hasEnded(set);
  }
  const asked = await scoped(ctx, set, input);
  const cost = await estimateRound(ctx, set, asked, readinessOf(await samplingAccounts(ctx), set));
  if (cost.answers === 0) {
    throw refuse.state(
      'not ready',
      'No engine of the set can be read now: the sampling accounts are missing, paused or signed out.',
      'account.list',
    );
  }
  mustFit(cost.cost_micros, cost.budgets);
  const open = await ctx.trx
    .selectFrom('sample_rounds')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('prompt_set_id', '=', set.id)
    .where('trigger', '=', 'person')
    .where('state', 'in', ['planned', 'open'])
    .where('only_kind', 'is not distinct from', input.kind ?? null)
    .where('only_prompt_id', 'is not distinct from', input.prompt_id ?? null)
    .limit(1)
    .executeTakeFirst();
  if (open !== undefined) {
    throw refuse.state('running', 'The same extra round is under way.', 'sample.round_get');
  }
  const out = cost.engines.filter(({ ready }) => !ready).map(({ name }) => name);
  return {
    product,
    set,
    estimate: cost,
    what: [
      `${asked.length} ${asked.length === 1 ? 'prompt is' : 'prompts are'} asked now: ${cost.answers} answers for about ${dollars(cost.cost_micros)}, in about ${cost.hours} ${cost.hours === 1 ? 'hour' : 'hours'}.`,
      ...(out.length === 0
        ? []
        : [`${out.join(' and ')} cannot be read now and ${out.length === 1 ? 'is' : 'are'} left out.`]),
      ...costNote({ whole: cost.cost_is_whole }),
      'Its answers stay out of the headline.',
    ].join(' '),
  };
}

/** `sample.run`, with its yes: the round is planned, and the job opens it. */
export async function startRound(ctx: WriteContext, input: RunInput): Promise<Wire<MainData<'sample.run'>>> {
  const { product, set, estimate: cost } = await planRun(ctx, input);
  const round = await ctx.trx
    .insertInto('sample_rounds')
    .values({
      org_id: ctx.orgId,
      product_id: product.id,
      prompt_set_id: set.id,
      set_version: set.version,
      trigger: 'person',
      only_kind: input.kind ?? null,
      only_prompt_id: input.prompt_id ?? null,
      asked_by: ctx.who.membership_id,
      asked_via_login_id: ctx.who.login_id,
      opens_at: ctx.now,
      planned: cost.answers,
      estimated_cost_micros: cost.cost_micros,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await ctx.created({ table: 'sample_rounds', id: round.id, state: 'planned', product_id: product.id });
  ctx.record({
    kind: 'sample_round',
    id: round.id,
    name: `An extra round of ${product.name}`,
    product_id: product.id,
  });
  // The weekly round of the same set has a job of its own, and neither may take the place of the other.
  await ctx.enqueue({
    kind: 'sample.round_plan',
    payload: { org_id: ctx.orgId, product_id: product.id, prompt_set_id: set.id },
    key: `sample.round_plan:${set.id}:${round.id}`,
  });
  const [shown] = await showRounds(ctx, [round]);
  if (shown === undefined) throw new Error('The round that was just planned is not there');
  return { round: shown, estimate: cost };
}
