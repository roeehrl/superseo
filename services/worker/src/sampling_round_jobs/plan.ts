/**
 * Opens the rounds of a set that are due, or skips them with the reason. Chapter 10 section 4.2, chapter 21 section 18.
 * It runs in one transaction and holds the rows of the product's sets, so a second run finds its rounds opened.
 */
import { randomInt } from 'node:crypto';
import { budgetsOver, hoursOf } from '@superseo/api/domain/samples/cost';
import { type Asked, readPrompts } from '@superseo/api/domain/samples/set';
import { askedBy, isRunning, nextOpening, pacingOf, readPrices } from '@superseo/api/samples';
import { answerSampling } from '@superseo/api-contract/manifest/metrics';
import { sql } from 'kysely';
import type { ReadContext } from '../api.ts';
import { annotate } from '../collecting/marks.ts';
import type { JobContext } from '../context.ts';
import { contextFor } from '../operation-context.ts';
import { type Access, accessTo, queueOf, type SetRow } from './access.ts';
import { hour, type OrgCall, orgOf, type Round } from './rounds.ts';

const week = 7 * 24 * hour;
/** The words of `sample.schedule_get`, so that the grid gives the reason that the schedule gave before. */
type SkipReason =
  'product_archived' | 'product_paused' | 'not_released' | 'set_ends' | 'no_account' | 'budget';

interface Product {
  readonly id: string;
  readonly state: string;
  readonly paused: boolean;
  readonly sample_day: string;
  readonly sample_day_set_at: Date | null;
}

export interface PlannedRound {
  readonly round_id: string;
  readonly skipped: SkipReason | null;
  readonly runs: number;
}

export async function planRounds(
  ctx: JobContext,
  call: OrgCall,
  { product_id, prompt_set_id }: { product_id: string; prompt_set_id: string },
): Promise<PlannedRound[]> {
  const { trx } = call;
  const org_id = orgOf(call);
  await trx
    .selectFrom('prompt_sets')
    .select('id')
    .where('org_id', '=', org_id)
    .where('product_id', '=', product_id)
    .orderBy('id')
    .forUpdate()
    .execute();
  const set = await trx
    .selectFrom('prompt_sets')
    .selectAll()
    .where('org_id', '=', org_id)
    .where('product_id', '=', product_id)
    .where('id', '=', prompt_set_id)
    .executeTakeFirst();
  const product = await trx
    .selectFrom('products')
    .select(['id', 'state', 'paused', 'sample_day', 'sample_day_set_at'])
    .where('org_id', '=', org_id)
    .where('id', '=', product_id)
    .executeTakeFirst();
  if (set === undefined || product === undefined) return [];
  const waiting = await trx
    .selectFrom('sample_rounds')
    .selectAll()
    .where('org_id', '=', org_id)
    .where('prompt_set_id', '=', set.id)
    .where('state', '=', 'planned')
    .where('opens_at', '<=', call.clock.now())
    .orderBy('opens_at')
    .orderBy('id')
    .forUpdate()
    .execute();
  const weekly = await weeklyRound(ctx, call, product, set);
  const done: PlannedRound[] = [];
  for (const round of [...waiting, ...(weekly === null ? [] : [weekly])]) {
    done.push(await openRound(ctx, call, product, set, round));
  }
  return done;
}

/** The round of the last sampling day, where that day has none yet. Null: there is nothing to open. */
async function weeklyRound(
  { ports }: JobContext,
  call: OrgCall,
  product: Product,
  set: SetRow,
): Promise<Round | null> {
  const { trx } = call;
  const org_id = orgOf(call);
  const due = new Date(nextOpening(product.sample_day, call.clock.now()).getTime() - week);
  if (product.sample_day_set_at !== null && product.sample_day_set_at > due) return null;
  // A version that was released after the day began waits for the next one.
  if (set.released_at !== null && set.released_at > due) return null;
  const { rows } = await sql<{ is_taken: boolean }>`
    select exists (select from sample_rounds r join prompt_sets o on o.org_id = r.org_id and o.id = r.prompt_set_id
        where r.org_id = ${org_id} and r.product_id = ${product.id} and o.setting = own.setting
          and r.trigger = 'schedule' and r.opens_at >= ${due}::timestamptz)
      or exists (select from prompt_sets n where n.org_id = ${org_id} and n.product_id = ${product.id}
        and n.setting = own.setting and n.id <> own.id and n.state = 'released'
        and n.released_at <= ${due}::timestamptz and (n.version > own.version or own.state <> 'released')) as is_taken
    from prompt_sets own where own.org_id = ${org_id} and own.id = ${set.id}`.execute(trx);
  if (rows[0]?.is_taken !== false) return null;
  const round = await trx
    .insertInto('sample_rounds')
    .values({
      org_id,
      product_id: product.id,
      prompt_set_id: set.id,
      set_version: set.version,
      trigger: 'schedule',
      opens_at: due,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await ports.machines.created(call, {
    table: 'sample_rounds',
    id: round.id,
    state: 'planned',
    product_id: product.id,
  });
  return round;
}

interface ToAsk extends Asked {
  readonly kind: string;
  readonly state: string;
}

/** The prompts of the round: all of the version, those of one kind, or one. */
async function promptsOf(own: ReadContext, set: SetRow, round: Round): Promise<ToAsk[]> {
  const prompts = await readPrompts(own, set.prompt_ids);
  return askedBy(set).flatMap((one) => {
    const prompt = prompts.get(one.id);
    const isAsked =
      prompt !== undefined &&
      (round.only_kind === null || prompt.kind === round.only_kind) &&
      (round.only_prompt_id === null || prompt.id === round.only_prompt_id);
    return isAsked ? [{ ...one, kind: prompt.kind, state: prompt.state }] : [];
  });
}

async function openRound(
  ctx: JobContext,
  call: OrgCall,
  product: Product,
  set: SetRow,
  round: Round,
): Promise<PlannedRound> {
  const { machines } = ctx.ports;
  const own = contextFor(call, ctx);
  const now = call.clock.now();
  const access = await accessTo(own, set);
  const asked = await promptsOf(own, set, round);
  const prices = await readPrices(own);
  const runs = asked.reduce((sum, one) => sum + one.runs, 0);
  const ready = access.filter(({ why_not }) => why_not === null);
  const cost = ready.reduce((sum, { engine, by }) => sum + runs * prices(engine, by).micros, 0);
  const skipped_engines = Object.fromEntries(
    access.flatMap(({ engine, why_not }) => (why_not === null ? [] : [[engine, why_not]])),
  );
  const why = async (): Promise<SkipReason | null> => {
    if (product.state === 'archived') return 'product_archived';
    if (product.paused) return 'product_paused';
    if (set.state === 'retired' || !isRunning(set, now)) return 'set_ends';
    if (set.state !== 'released' || set.approval_id === null) return 'not_released';
    if (ready.length === 0 || runs === 0) return 'no_account';
    return (await budgetsOver(own, product.id, cost)).every(({ fits }) => fits) ? null : 'budget';
  };
  const reason = await why();
  const planned = reason === null ? ready.length * runs : 0;
  const set_ = {
    planned,
    estimated_cost_micros: reason === null ? cost : round.estimated_cost_micros,
    skipped_engines: JSON.stringify(skipped_engines),
  };
  if (reason !== null) {
    await machines.transition(call, {
      table: 'sample_rounds',
      id: round.id,
      to: 'skipped',
      set: { ...set_, state_reason: reason },
    });
    return { round_id: round.id, skipped: reason, runs: 0 };
  }
  await machines.transition(call, { table: 'sample_rounds', id: round.id, to: 'open', set: set_ });
  for (const one of ready) await planEngine(call, { set, round, access: one, asked });
  await retireOlder(ctx, call, set);
  if (round.trigger === 'schedule') await markNewBaseline(call, set, round);
  ctx.log.info(
    { round_id: round.id, runs: planned, hours: hoursOf(asked, pacingOf(set)), skipped_engines },
    'A round is open',
  );
  return { round_id: round.id, skipped: null, runs: planned };
}

function shuffled<Item>(items: readonly Item[]): Item[] {
  const all = [...items];
  for (let at = all.length - 1; at > 0; at -= 1) {
    const other = randomInt(at + 1);
    const [a, b] = [all[at], all[other]];
    if (a !== undefined && b !== undefined) [all[at], all[other]] = [b, a];
  }
  return all;
}

/** When each run of one engine is asked: at the pace of its account, and those of one prompt hours apart. */
export function timesOf(
  asked: readonly Asked[],
  { from, everyMs, gapMs }: { from: Date; everyMs: number; gapMs: number },
): { readonly prompt_id: string; readonly run_no: number; readonly at: Date }[] {
  const last = new Map<string, number>();
  let next = from.getTime();
  const most = asked.reduce((max, { runs }) => Math.max(max, runs), 0);
  return Array.from({ length: most }, (_, pass) => shuffled(asked.filter(({ runs }) => runs > pass)))
    .flatMap((prompts, pass) => prompts.map(({ id }) => ({ id, run_no: pass + 1 })))
    .map(({ id, run_no }) => {
      const before = last.get(id);
      const at = Math.max(next, before === undefined ? 0 : before + gapMs);
      last.set(id, at);
      // The canary is a conversation of the account too, and it is held with the first run.
      next = at + (last.size === 1 && run_no === 1 ? 2 : 1) * everyMs;
      return { prompt_id: id, run_no, at: new Date(at) };
    });
}

async function planEngine(
  call: OrgCall,
  given: {
    readonly set: SetRow;
    readonly round: Round;
    readonly access: Access;
    readonly asked: readonly ToAsk[];
  },
): Promise<void> {
  const { set, round, access, asked } = given;
  const { engine, by } = access;
  const org_id = orgOf(call);
  const pacing = pacingOf(set);
  const byId = new Map(asked.map((one) => [one.id, one]));
  const times = timesOf(asked, {
    from: call.clock.now(),
    everyMs: hour / pacing.conversations_per_account_per_hour,
    gapMs: pacing.hours_between_runs_of_a_prompt * hour,
  });
  const rows = times.map(({ prompt_id, run_no, at }) => {
    const prompt = byId.get(prompt_id);
    return {
      id: call.ids.next(),
      org_id,
      product_id: round.product_id,
      round_id: round.id,
      prompt_id,
      run_no,
      kind: 'ai_answer',
      engine,
      interface: by,
      setting: JSON.stringify(set.setting),
      sampled_at: at,
      // An extra round, a pilot and a question that names the product are shown, and are in no figure.
      in_headline: round.trigger === 'schedule' && prompt?.state !== 'pilot' && prompt?.kind !== 'brand',
    };
  });
  for (let at = 0; at < rows.length; at += 200) {
    await call.trx
      .insertInto('samples')
      .values(rows.slice(at, at + 200))
      .execute();
  }
  for (const { id, prompt_id, sampled_at } of rows) {
    await call.enqueue({
      kind: 'sample.answer',
      payload: { round_id: round.id, prompt_id, sample_id: id },
      key: `sample.answer:${id}`,
      queue: queueOf(org_id, access),
      run_at: sampled_at,
    });
  }
}

/** The versions before this one are asked no more, and a yes that no released version rests on is used up. */
async function retireOlder({ ports }: JobContext, call: OrgCall, set: SetRow): Promise<void> {
  const org_id = orgOf(call);
  const { rows } = await sql<{ id: string; approval_id: string | null }>`
    select o.id, o.approval_id from prompt_sets o join prompt_sets n on n.id = ${set.id}
    where o.org_id = ${org_id} and o.product_id = n.product_id and o.setting = n.setting
      and o.version < n.version and o.state = 'released' order by o.version`.execute(call.trx);
  for (const { id } of rows)
    await ports.machines.transition(call, { table: 'prompt_sets', id, to: 'retired' });
  for (const approval of new Set(rows.flatMap(({ approval_id }) => approval_id ?? []))) {
    const { rows: used } = await sql<{ id: string }>`
      select a.id from approvals a where a.org_id = ${org_id} and a.id = ${approval} and a.state = 'approved'
        and not exists (select from prompt_sets o where o.approval_id = a.id and o.state = 'released')`.execute(
      call.trx,
    );
    for (const { id } of used) await ports.machines.transition(call, { table: 'approvals', id, to: 'used' });
  }
}

/** When more than a fifth of the prompts changed, the figure begins anew. Chapter 10 section 5.1. */
async function markNewBaseline(call: OrgCall, set: SetRow, round: Round): Promise<void> {
  const { rows } = await sql<{ prompt_ids: string[]; version: number }>`
    select o.prompt_ids, o.version from sample_rounds r
    join prompt_sets o on o.org_id = r.org_id and o.id = r.prompt_set_id
    join prompt_sets n on n.id = ${set.id} and n.setting = o.setting
    where r.org_id = ${orgOf(call)} and r.product_id = ${set.product_id} and r.trigger = 'schedule'
      and r.state in ('open', 'closed', 'stopped') and r.id <> ${round.id} and r.opens_at < ${round.opens_at}
    order by r.opens_at desc limit 1`.execute(call.trx);
  const [before] = rows;
  if (before === undefined) return;
  const added = set.prompt_ids.filter((id) => !before.prompt_ids.includes(id)).length;
  const gone = before.prompt_ids.filter((id) => !set.prompt_ids.includes(id)).length;
  const size = Math.max(before.prompt_ids.length, set.prompt_ids.length, 1);
  if (Math.max(added, gone) / size <= answerSampling.new_baseline_when_changed_share_over) return;
  await annotate(call, {
    product_id: set.product_id,
    kind: 'source_break',
    subject: 'sampled_answers',
    starts_on: round.opens_at.toISOString().slice(0, 10),
    ends_on: round.opens_at.toISOString().slice(0, 10),
    source: 'sample.round_plan',
    note: `Version ${set.version} of the prompt set adds ${added} prompts to version ${before.version} and leaves ${gone} out, so the figure begins anew`,
  });
}
