/** Puts an item into the plan, and changes one that waits. Chapter 21 section 3, chapter 08 section 2. */
import { refuse } from '@superseo/api-contract/ops';
import type { WriteContext } from '../../context.ts';
import { waits } from '../machines/index.ts';
import { findProduct, mustBeInUse, type Product } from '../products/index.ts';
import { changedIn, columnsOf, contentOf, type ProposeInput, type ReviseInput } from './item-content.ts';
import { aboutItem, findItem } from './items.ts';
import { keepLeftOut, leftOutOf, openPlan, recordPlanChange } from './plan-row.ts';
import { runOf } from './run.ts';
import { disputedWordsOf, isSameItem, sayingOf } from './same-item.ts';
import { sameWords, wasUndone } from './waiting.ts';

/** The Planner returned. An item of a person's own is no plan, and leaves the product where it is. */
async function plannerReturned(ctx: WriteContext, product: Pick<Product, 'id' | 'state'>): Promise<boolean> {
  if (product.state !== 'planning' || ctx.caller.kind !== 'platform_agent') return false;
  await ctx.transition({ table: 'products', id: product.id, from: ['planning'], to: 'plan_proposed' });
  return true;
}

/** Answers the id of the item. The same words as an item that is open are that item. */
export async function proposeItem(ctx: WriteContext, input: ProposeInput): Promise<string> {
  const { product_id, run_id, left_out, ...given } = input;
  const product = await findProduct(ctx, product_id, true);
  mustBeInUse(product);
  const runId = await runOf(ctx, run_id, product.id);
  const plan = await openPlan(ctx, product.id, runId);

  const items = await ctx.trx
    .selectFrom('plan_items')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('plan_id', '=', plan.id)
    .execute();
  const same = items.filter((item) => isSameItem(sayingOf(item), given));
  const open = same.find(({ state }) => state === 'proposed' || state === 'accepted' || state === 'running');
  if (open !== undefined) {
    ctx.record(aboutItem(open));
    ctx.show({ item: open.id });
    // Whatever became of the item, the run says what it left out, and that it is back.
    const isListed = left_out !== undefined && (await keepLeftOut(ctx, plan, left_out));
    const isBack = await plannerReturned(ctx, product);
    if (!isListed && !isBack) ctx.unchanged();
    return open.id;
  }
  // What a person said no to stays that, also after the item was changed and says something else now.
  const refusedBefore =
    same.find(({ state }) => state === 'disputed') ??
    items.find((item) => disputedWordsOf(item).some((held) => isSameItem(held, given)));
  if (refusedBefore !== undefined) {
    const words = `A person disputed this item: "${refusedBefore.dispute_reason ?? ''}". It is proposed again only when something about it changed.`;
    throw refusedBefore.state === 'disputed'
      ? refuse.state('disputed', words, 'plan.item_revise')
      : refuse.state(refusedBefore.state, words, 'plan.item_get');
  }
  const content = await contentOf(ctx, product.id, given, null);
  const id = ctx.ids.next();
  await ctx.trx
    .insertInto('plan_items')
    .values({
      id,
      org_id: ctx.orgId,
      product_id: product.id,
      plan_id: plan.id,
      ...columnsOf(content),
      ...(await waits.planItem(ctx.port, { product_id: product.id, ...content })),
      proposed_by: ctx.who.membership_id,
      proposed_via_login_id: ctx.who.login_id,
      proposed_run_id: runId,
    })
    .execute();
  // What a person proposes is no longer a tactic that was left out. A run says itself what it left out.
  const leftOut =
    left_out ?? leftOutOf(plan).filter(({ what }) => sameWords(what) !== sameWords(content.title));
  await recordPlanChange(
    ctx,
    plan,
    { item_id: id, title: content.title, change: 'proposed' },
    runId,
    leftOut,
  );
  await ctx.created({ table: 'plan_items', id, state: 'proposed', product_id: product.id });
  ctx.record(aboutItem({ id, title: content.title, product_id: product.id }));
  ctx.show({ item: id });
  await plannerReturned(ctx, product);
  return id;
}

/** Answers the id of the item, which waits for an answer afterwards. */
export async function reviseItem(ctx: WriteContext, input: ReviseInput): Promise<string> {
  const { item_id, run_id, left_out, ...given } = input;
  const held = await findItem(ctx, item_id, true);
  const product = await findProduct(ctx, held.product_id);
  mustBeInUse(product);
  if (held.state !== 'proposed' && held.state !== 'disputed') {
    throw refuse.state(
      held.state,
      'Only an item that is proposed or disputed is changed. Dispute it first, or propose another.',
      held.state === 'accepted' || held.state === 'running' ? 'plan.item_dispute' : 'plan.item_propose',
    );
  }
  const runId = await runOf(ctx, run_id, product.id);
  const content = await contentOf(ctx, product.id, given, held);
  const changed = changedIn(content, held);
  if (changed.length === 0) {
    throw refuse.state(held.state, 'Nothing about the item would change. Say what is different.');
  }

  // An agent does not go back to words that a person said no to.
  if (
    ctx.caller.kind === 'platform_agent' &&
    changed.some((field) => field === 'title' || field === 'detail') &&
    disputedWordsOf(held).some((said) => isSameItem(said, content))
  ) {
    throw refuse.state(
      held.state,
      `A person disputed these words: "${held.dispute_reason ?? ''}". Say something else, or withdraw the item.`,
      'plan.item_withdraw',
    );
  }

  const wait = await waits.planItem(ctx.port, { product_id: product.id, ...content });
  const isAnswered =
    held.state === 'disputed' || held.disputed_at !== null || (await wasUndone(ctx, 'plan_item', held.id));
  const set = {
    ...columnsOf(content),
    ...wait,
    // A person who disputed it or took the default back has answered, and decides themselves, whatever it says now.
    ...(isAnswered ? { default_action: 'wait' } : {}),
    proposed_run_id: runId ?? held.proposed_run_id,
  };
  if (held.state === 'disputed') {
    await ctx.transition({
      table: 'plan_items',
      id: held.id,
      from: ['disputed'],
      to: 'proposed',
      set: { ...set, defaulted_at: null, accepted_at: null, accepted_by: null, accepted_via_login_id: null },
    });
  } else {
    await ctx.trx
      .updateTable('plan_items')
      .set(set)
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', held.id)
      .execute();
    await ctx.emit({
      name: 'plan_item.revised',
      record: { kind: 'plan_item', id: held.id },
      product_id: product.id,
      state_before: 'proposed',
      state_after: 'proposed',
    });
  }
  const plan = await openPlan(ctx, product.id, runId);
  await recordPlanChange(
    ctx,
    plan,
    { item_id: held.id, title: content.title, change: 'revised' },
    runId,
    left_out,
  );
  if (runId !== null) await plannerReturned(ctx, product);
  ctx.record(aboutItem({ id: held.id, title: content.title, product_id: product.id }));
  ctx.audit({ details: { changed } });
  return held.id;
}
