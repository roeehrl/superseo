/** `plan.replan`: the Planner now, on the whole plan or on one item. Chapter 19 sections 5 and 18, chapter 22 section 7. */
import { startRun } from '@superseo/agents/runs';
import { findingsOf } from '@superseo/agents/types/planner';
import type { RunState } from '@superseo/api-contract/manifest/machines/run';
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { about, findProduct, mustBeInUse, type Product } from '../products/index.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import { budgetItWouldGet, startedBy } from '../runs/engine.ts';
import { endedStates, readRequests } from '../runs/rows.ts';
import { dataOf } from '../sources/index.ts';
import { findItem, type ItemRow } from './items.ts';

interface Asked {
  readonly product_id: string;
  readonly item_id?: string | undefined;
}

/** How a brief names the one item, so that a second call finds the run that is on it. */
const sourceOf = (itemId: string): string => `plan item ${itemId}`;
/** So many findings of the audits go into the brief, the worst first. */
const mostFindings = 50;

/** The runs of these types on the product that have not ended. */
async function openRuns(ctx: ReadContext, productId: string, types: readonly string[]) {
  const { rows } = await sql<{ id: string }>`
    select id from runs where org_id = ${ctx.orgId} and product_id = ${productId}
      and agent_type = any(${[...types]}::text[]) and state <> all(${[...endedStates]}::text[])
    order by created_at desc, id desc`.execute(ctx.trx);
  return rows.map(({ id }) => id);
}

/** The Planner that is at work, and the item it was started on. Null: on the whole plan. */
async function planning(ctx: ReadContext, productId: string) {
  const [id] = await openRuns(ctx, productId, ['planner']);
  if (id === undefined) return undefined;
  const brief = (await readRequests(ctx, [id])).get(id)?.brief as
    | { disputed?: { item_id?: unknown }; findings?: { source?: unknown }[] }
    | undefined;
  const named =
    brief?.disputed?.item_id ??
    brief?.findings
      ?.map(({ source }) => /^plan item (\S+)$/.exec(String(source))?.[1])
      .find((itemId) => itemId !== undefined);
  return { id, item_id: named === undefined ? null : String(named) };
}

async function itemToPlan(ctx: ReadContext, { product_id, item_id }: Asked): Promise<ItemRow | null> {
  if (item_id === undefined) return null;
  const item = await findItem(ctx, item_id);
  if (item.product_id !== product_id) throw refuse.notFound('plan item');
  if (item.state === 'accepted' || item.state === 'running') {
    throw refuse.state(
      item.state,
      'The Planner changes nothing that was agreed. Dispute it, and it plans the item again.',
      'plan.item_dispute',
    );
  }
  if (item.state !== 'proposed' && item.state !== 'disputed') {
    throw refuse.state(item.state, 'It is over. Plan the whole product again.');
  }
  return item;
}

/** A disputed item goes to the Planner with the person's reason, as after the dispute. */
async function briefOf(ctx: ReadContext, productId: string, item: ItemRow | null) {
  const today = localTime(ctx.now, await zoneOf(ctx.trx, ctx.orgId)).date;
  const passed = dataOf(
    await ctx.call('source.finding_list', { product_id: productId, results: ['pass'], limit: mostFindings }),
  );
  const passed_checks = [...new Set(passed.items.map(({ check }) => check))];
  if (item === null) {
    const { items } = dataOf(
      await ctx.call('source.finding_list', { product_id: productId, states: ['open'], limit: mostFindings }),
    );
    const findings = items.map(({ what, address, severity }) => ({
      what,
      source: address ?? 'no address',
      weight: severity,
    }));
    const latestResearch = await ctx.trx
      .selectFrom('runs')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('product_id', '=', productId)
      .where('agent_type', '=', 'researcher')
      .where('state', '=', 'done')
      .orderBy('finished_at', 'desc')
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(1)
      .executeTakeFirst();
    if (latestResearch !== undefined) {
      const contentRow = await ctx.trx
        .selectFrom('run_content')
        .select('content')
        .where('org_id', '=', ctx.orgId)
        .where('run_id', '=', latestResearch.id)
        .where('kind', '=', 'result')
        .orderBy('created_at', 'desc')
        .limit(1)
        .executeTakeFirst();
      if (contentRow !== undefined) {
        const content = contentRow.content as { value?: unknown } | null;
        const researchValue =
          content !== null && typeof content === 'object' && 'value' in content
            ? content.value
            : contentRow.content;
        const seen = new Set(findings.map(({ what, source }) => `${what}|${source}`));
        for (const found of findingsOf([researchValue])) {
          const key = `${found.what}|${found.source}`;
          if (seen.has(key)) continue;
          seen.add(key);
          findings.push(found);
        }
      }
    }
    return {
      findings,
      passed_checks,
      today,
    };
  }
  if (item.state === 'disputed') {
    return { disputed: { item_id: item.id, reason: item.dispute_reason ?? '' }, passed_checks, today };
  }
  return {
    findings: [
      {
        what: `A person asks for one item alone to be planned again: ${item.id}, "${item.title}". Change it or withdraw it, and leave every other item as it is.`,
        source: sourceOf(item.id),
        weight: 'asked by a person',
      },
    ],
    passed_checks,
    today,
  };
}

const words = (state: string): string => state.replaceAll('_', ' ');

/** Why there is nothing to plan yet. */
async function mustBePlannable(ctx: ReadContext, product: Product): Promise<void> {
  mustBeInUse(product);
  if (product.state === 'registered' || product.state === 'learning') {
    throw refuse.state(
      words(product.state),
      'Its sources are read before anything is planned.',
      'product.get',
    );
  }
  if (product.state === 'profile_proposed') {
    throw refuse.state('profile proposed', 'Its profile waits for a yes.', 'product.profile_confirm');
  }
  // The supervisor starts the Planner by itself with what they find, and would not after a Planner ran without it.
  if (
    product.state === 'planning' &&
    (await openRuns(ctx, product.id, ['auditor', 'researcher'])).length > 0
  ) {
    throw refuse.state(
      'planning',
      'The audits before its plan are at work, and the Planner starts when they are back.',
      'run.list',
    );
  }
}

/** One Planner works on a plan at a time. Its run is the answer only to whoever asks for the same thing. */
function mustBeTheSame(open: { readonly item_id: string | null }, item: ItemRow | null): void {
  if (open.item_id === (item?.id ?? null)) return;
  throw refuse.state(
    'planning',
    open.item_id === null
      ? 'The Planner is at work on the whole plan. Wait until it is done.'
      : 'The Planner is at work on one item of this plan. Wait until it is done.',
    'run.get',
  );
}

/** The budget of the run that a call would start. One that is at work already costs nothing more. */
export async function costOfPlanning(ctx: ReadContext, asked: Asked): Promise<number> {
  const product = await findProduct(ctx, asked.product_id);
  await mustBePlannable(ctx, product);
  const item = await itemToPlan(ctx, asked);
  const open = await planning(ctx, product.id);
  if (open !== undefined) {
    mustBeTheSame(open, item);
    return 0;
  }
  const brief = await briefOf(ctx, product.id, item);
  return budgetItWouldGet(ctx, (port, deps) =>
    startRun(port, deps, {
      orgId: ctx.orgId,
      agent: { type: 'planner' },
      productId: product.id,
      campaignId: null,
      parentRunId: null,
      trigger: ctx.caller.kind === 'platform_agent' ? 'parent' : 'person',
      brief,
      mode: null,
      becomes: null,
      venueId: null,
      budgetMicros: null,
      startedBy: startedBy(ctx),
      traceContext: ctx.traceContext ?? null,
    }),
  );
}

export async function replan(ctx: WriteContext, asked: Asked) {
  // The lock makes the second of two that come at once see the run of the first.
  const product = await findProduct(ctx, asked.product_id, true);
  await mustBePlannable(ctx, product);
  const item = await itemToPlan(ctx, asked);
  ctx.record(about(product));

  const open = await planning(ctx, product.id);
  if (open !== undefined) mustBeTheSame(open, item);
  const answer = { product_id: product.id, item_id: item?.id ?? null };
  if (open !== undefined) {
    ctx.unchanged();
    return { ...answer, run_id: open.id, ...(await runNow(ctx, open.id)), was_running: true };
  }

  const started = await ctx.call('run.start', {
    agent_type: 'planner',
    product_id: product.id,
    brief: await briefOf(ctx, product.id, item),
  });
  // The trial before a person is asked, as in `learn`: all of it is undone, and nobody reads the answer.
  if (started.status === 'pending_approval') {
    return { ...answer, run_id: '', state: 'queued' as const, budget_micros: 0, was_running: false };
  }
  const { run_id } = dataOf(started);
  ctx.audit({ details: { run_id, item_id: answer.item_id } });
  return { ...answer, run_id, ...(await runNow(ctx, run_id)), was_running: false };
}

async function runNow(ctx: ReadContext, id: string) {
  const run = await ctx.trx
    .selectFrom('runs')
    .select(['state', 'budget_micros'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  return { state: run.state as RunState, budget_micros: Number(run.budget_micros) };
}
