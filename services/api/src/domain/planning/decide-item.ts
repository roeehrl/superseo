/** The answers to a plan item and its two ends. Chapter 21 section 3, chapter 19 section 18. */
import { refuse } from '@superseo/api-contract/ops';
import { json } from '@superseo/db';
import type { WriteContext } from '../../context.ts';
import { findProduct, mustBeInUse } from '../products/index.ts';
import { actOf, follow } from '../release/desk.ts';
import { findCampaign } from './campaigns.ts';
import { endTasks, holdTasks, itemDisputed, openItems, releaseTasks, withdrawRequests } from './held-work.ts';
import { aboutItem, findItem, type ItemRow } from './items.ts';
import { lockProductPlan, openPlan, recordPlanChange } from './plan-row.ts';
import { disputedWordsOf, sayingOf } from './same-item.ts';
import { openThread } from './threads.ts';

/** The item, held for a change, behind the lock of its product: the state of both can change here. */
async function heldItem(ctx: WriteContext, id: string) {
  const { product_id } = await findItem(ctx, id);
  await lockProductPlan(ctx, product_id);
  const product = await findProduct(ctx, product_id, true);
  mustBeInUse(product);
  return { product, item: await findItem(ctx, id, true) };
}

const isOver = ({ state }: ItemRow): boolean => state === 'done' || state === 'withdrawn';

export async function acceptItem(ctx: WriteContext, id: string): Promise<void> {
  const { product, item } = await heldItem(ctx, id);
  if (item.state !== 'proposed' && item.state !== 'disputed') {
    throw refuse.state(
      item.state,
      isOver(item) ? 'It is over. Propose it anew.' : 'It was accepted already.',
      isOver(item) ? 'plan.item_propose' : 'plan.item_get',
    );
  }
  if (item.campaign_id !== null) {
    const campaign = await findCampaign(ctx, item.campaign_id);
    ctx.show({ item: item.id });
    if (campaign.state === 'finished' || campaign.state === 'discarded') {
      throw refuse.state(
        item.state,
        `Its campaign "${campaign.name}" was ${campaign.state} and takes no new work. Give the item another one, or withdraw it.`,
        'plan.item_revise',
      );
    }
  }
  await ctx.transition({
    table: 'plan_items',
    id: item.id,
    from: ['proposed', 'disputed'],
    to: 'accepted',
    // Whoever takes a disputed item as it stands takes back the last thing that was said against it.
    ...(item.state === 'disputed'
      ? { set: { disputed_words: json(disputedWordsOf(item).slice(0, -1)) } }
      : {}),
  });
  if (product.state === 'plan_proposed') {
    await ctx.transition({ table: 'products', id: product.id, from: ['plan_proposed'], to: 'planned' });
  }
  const released = await releaseTasks(ctx, { plan_item_id: item.id }, itemDisputed);
  // `accepted` says that no task exists yet. One that was disputed while it ran has them, and goes on where it was.
  const task = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('plan_item_id', '=', item.id)
    .where('state', '<>', 'cancelled')
    .limit(1)
    .executeTakeFirst();
  if (task !== undefined) {
    await follow(actOf(ctx.port), 'plan_items', item.id, {
      from: ['accepted'],
      to: 'running',
      event: 'plan_item.started',
    });
  }
  ctx.record(aboutItem(item));
  if (released > 0) ctx.audit({ details: { tasks_released: released } });
}

/** The supervisor reads the event, and starts the Planner on the item with the reason. */
export async function disputeItem(ctx: WriteContext, id: string, reason: string): Promise<void> {
  const { item } = await heldItem(ctx, id);
  if (item.state === 'disputed') {
    throw refuse.state('disputed', 'Say more in its thread.', 'chat.send');
  }
  if (isOver(item)) throw refuse.state(item.state, 'It is over, so nothing is done with it.');
  const { thread_id } = await openThread(ctx, 'plan_item', item.id);
  await ctx.transition({
    table: 'plan_items',
    id: item.id,
    from: ['proposed', 'accepted', 'running'],
    to: 'disputed',
    set: {
      dispute_reason: reason,
      chat_thread_id: thread_id,
      // A person answered, so nothing about it was decided without them any more (21 section 26).
      defaulted_at: null,
      disputed_words: json([...disputedWordsOf(item), sayingOf(item)]),
    },
  });
  // The requests go first: a task that was approved comes back to the queue with its request, and is held from there.
  const requests = await withdrawRequests(ctx, { plan_item_id: item.id }, 'Its plan item is disputed');
  const tasks = await holdTasks(ctx, { plan_item_id: item.id }, itemDisputed);
  ctx.record(aboutItem(item));
  ctx.audit({ reason, details: { thread_id, tasks_held: tasks, requests_withdrawn: requests } });
}

/** The open items of a campaign that ends. Answers how many. */
export async function withdrawOpenItems(
  ctx: WriteContext,
  campaign: { readonly id: string; readonly product_id: string },
  reason: string,
): Promise<number> {
  const items = await ctx.trx
    .selectFrom('plan_items')
    .select(['id', 'title'])
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', '=', campaign.id)
    .where('state', 'in', [...openItems])
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  for (const { id, title } of items) {
    await endTasks(ctx, { plan_item_id: id }, reason);
    await follow(actOf(ctx.port), 'plan_items', id, {
      from: openItems,
      to: 'withdrawn',
      set: { withdrawn_reason: reason },
      event: 'plan_item.withdrawn',
      params: { reason },
    });
    const plan = await openPlan(ctx, campaign.product_id, ctx.who.run_id);
    await recordPlanChange(ctx, plan, { item_id: id, title, change: 'withdrawn' });
  }
  return items.length;
}

export async function withdrawItem(ctx: WriteContext, id: string, reason: string): Promise<void> {
  const { product, item } = await heldItem(ctx, id);
  if (isOver(item)) throw refuse.state(item.state, 'It is over already.');
  await ctx.transition({
    table: 'plan_items',
    id: item.id,
    from: ['proposed', 'disputed', 'accepted', 'running'],
    to: 'withdrawn',
    set: { withdrawn_reason: reason },
  });
  const ended = await endTasks(ctx, { plan_item_id: item.id }, `Its plan item was withdrawn: ${reason}`);
  const plan = await openPlan(ctx, product.id, ctx.who.run_id);
  await recordPlanChange(ctx, plan, { item_id: item.id, title: item.title, change: 'withdrawn' });
  ctx.record(aboutItem(item));
  ctx.audit({ reason, details: { tasks_cancelled: ended.tasks, requests_withdrawn: ended.requests } });
}

/** The machine refuses it while a task is open. */
export async function closeItem(ctx: WriteContext, id: string, proof: string): Promise<void> {
  const { item } = await heldItem(ctx, id);
  if (item.state !== 'running') {
    throw refuse.state(
      item.state,
      isOver(item)
        ? 'It is over already.'
        : 'Only an item with tasks is done. Withdraw it if nothing comes of it.',
      isOver(item) ? undefined : 'plan.item_withdraw',
    );
  }
  if (item.is_weekly && ctx.caller.kind === 'platform_agent') {
    throw refuse.state('running', 'A weekly item runs until a revision ends it.', 'revision.propose');
  }
  await ctx.transition({
    table: 'plan_items',
    id: item.id,
    from: ['running'],
    to: 'done',
    set: { proof },
  });
  ctx.record(aboutItem(item));
}
