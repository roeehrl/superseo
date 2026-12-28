/** Registering a product, and starting the Learner on it. Chapter 21 section 2, chapter 18a section 7. */
import { pausedBy } from '@superseo/agents';
import { changedSourceBudgetMicros, startRun } from '@superseo/agents/runs';
import { refuse } from '@superseo/api-contract/ops';
import type { ProductType } from '@superseo/api-contract/ops/main/product';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { checkRoom } from '../controls/limits.ts';
import { budgetItWouldGet, startedBy } from '../runs/engine.ts';
import { endedStates, readRequests } from '../runs/rows.ts';
import { dataOf, findSource, mustBeThere, type Source, storeSource } from '../sources/index.ts';
import { about, findProduct, mustBeInUse, type Product } from './find.ts';
import { freeKey, readLinks } from './links.ts';

/** The product, its links and its supervisor, which is one row of `agents` for the whole life of the product. */
export async function createProduct(
  ctx: WriteContext,
  given: {
    readonly name: string;
    readonly links: readonly string[];
    readonly type?: ProductType | undefined;
    readonly languages?: readonly string[] | undefined;
    /** What the links do not say. The Learner reads it with `product.profile_get`. */
    readonly note?: string | undefined;
  },
): Promise<{ product: Product; sources: Source[] }> {
  const links = readLinks(given.links);
  await checkRoom(ctx, 'products');
  const by = { created_by: ctx.who.membership_id, created_via_login_id: ctx.who.login_id };
  const product = await ctx.trx
    .insertInto('products')
    .values({
      org_id: ctx.orgId,
      key: await freeKey(ctx, given.name),
      name: given.name,
      type: given.type ?? null,
      languages: [...new Set(given.languages ?? [])],
      note_for_learner: given.note ?? null,
      ...by,
    })
    .returningAll()
    .executeTakeFirstOrThrow();
  await ctx.trx
    .insertInto('agents')
    .values({
      org_id: ctx.orgId,
      kind: 'supervisor',
      agent_type: 'supervisor',
      product_id: product.id,
      ...by,
    })
    .execute();
  const sources: Source[] = [];
  for (const link of links) {
    sources.push(await storeSource(ctx, { product_id: product.id, from: { link } }));
  }
  await ctx.created({ table: 'products', id: product.id, state: 'registered', product_id: product.id });
  return { product, sources };
}

interface Learning {
  readonly product: Product;
  readonly run_id: string;
  readonly source_ids: string[];
  readonly was_running: boolean;
}

/** The runs of the Learner on this product that have not ended, with the sources each was given. */
async function openRuns(ctx: ReadContext, productId: string) {
  const { rows } = await sql<{ id: string }>`
    select id from runs where org_id = ${ctx.orgId} and product_id = ${productId} and agent_type = 'learner'
      and state <> all(${[...endedStates]}::text[]) order by created_at desc, id desc`.execute(ctx.trx);
  const asked = await readRequests(
    ctx,
    rows.map(({ id }) => id),
  );
  return rows.map(({ id }) => {
    const brief = asked.get(id)?.brief as { source_ids?: unknown } | undefined;
    return { id, source_ids: Array.isArray(brief?.source_ids) ? brief.source_ids.map(String) : [] };
  });
}

/** An empty list is all of them, and a list of some is a second look at those. */
const briefOf = (sourceId: string | undefined) => ({
  source_ids: sourceId === undefined ? [] : [sourceId],
});

/** The budget of the run that a call would start, which a limit on spending is about. No run costs nothing. */
export async function costOfLearning(
  ctx: ReadContext,
  { product_id: productId, source_id: sourceId }: { product_id: string; source_id?: string | undefined },
): Promise<number> {
  if ((await openRuns(ctx, productId)).length > 0) return 0;
  return budgetItWouldGet(ctx, (port, deps) =>
    startRun(port, deps, {
      orgId: ctx.orgId,
      agent: { type: 'learner' },
      productId,
      campaignId: null,
      parentRunId: null,
      trigger: ctx.caller.kind === 'platform_agent' ? 'parent' : 'person',
      brief: briefOf(sourceId),
      mode: null,
      becomes: null,
      venueId: null,
      budgetMicros: sourceId === undefined ? null : changedSourceBudgetMicros,
      startedBy: startedBy(ctx),
      traceContext: ctx.traceContext ?? null,
    }),
  );
}

/**
 * Starts the Learner on all sources, or on one. The first time it moves the product to `learning`; later the
 * product keeps its state. A run that reads the same is answered in place of a second one.
 */
export async function learn(
  ctx: WriteContext,
  { product_id: productId, source_id: sourceId }: { product_id: string; source_id?: string | undefined },
): Promise<Learning> {
  // The lock makes the second of two that come at once see the run of the first.
  const product = await findProduct(ctx, productId, true);
  mustBeInUse(product);
  if (sourceId !== undefined) {
    const source = await findSource(ctx, sourceId);
    mustBeThere(source);
    if (source.product_id !== product.id) {
      throw refuse.invalid('source_id', 'This source belongs to another product.');
    }
  }
  const all = await ctx.trx
    .selectFrom('product_sources')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', product.id)
    .where('removed_at', 'is', null)
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  if (all.length === 0) {
    throw refuse.state('without a source', 'Add a link to the product first.', 'source.add');
  }
  const wanted = sourceId === undefined ? all.map(({ id }) => id) : [sourceId];

  const [open] = await openRuns(ctx, product.id);
  if (open !== undefined) {
    const reads = open.source_ids.length === 0 ? all.map(({ id }) => id) : open.source_ids;
    if (wanted.every((id) => reads.includes(id))) {
      ctx.record(about(product));
      ctx.unchanged();
      return { product, run_id: open.id, source_ids: reads, was_running: true };
    }
    throw refuse.state('learning', 'The Learner reads other sources now. Wait until it is done.', 'run.get');
  }

  const paused = await pausedBy(
    ctx.trx,
    { orgId: ctx.orgId, productId: product.id, agentId: null },
    ctx.hard.agents,
  );
  if (paused !== null) {
    throw refuse.paused(paused.text, paused.operation === undefined ? {} : { operation: paused.operation });
  }
  const started = await ctx.call('run.start', {
    agent_type: 'learner',
    product_id: product.id,
    brief: briefOf(sourceId),
    ...(sourceId === undefined ? {} : { budget_micros: changedSourceBudgetMicros }),
  });
  // What makes a start wait makes `product.learn` wait too, before it runs (`costOfLearning`). So this is the
  // trial of the pipeline before it asks a person: nothing refused, all is undone, and nobody reads the answer.
  // With no run in it, the answer would not pass its contract.
  if (started.status === 'pending_approval') {
    return { product, run_id: '', source_ids: wanted, was_running: false };
  }
  const { run_id } = dataOf(started);
  if (product.state === 'registered') {
    await ctx.transition({
      table: 'products',
      id: product.id,
      from: ['registered'],
      to: 'learning',
      set: { state_reason: null },
    });
  }
  ctx.record(about(product));
  ctx.audit({ details: { run_id, source_ids: wanted } });
  return { product: await findProduct(ctx, product.id), run_id, source_ids: wanted, was_running: false };
}

/** Says on a product that stays `registered` why nobody reads it yet. */
export async function stayRegistered(ctx: WriteContext, productId: string, why: string): Promise<void> {
  await ctx.trx
    .updateTable('products')
    .set({ state_reason: why })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', productId)
    .where('state', '=', 'registered')
    .execute();
}
