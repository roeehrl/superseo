/**
 * The tasks of an account while nobody may go on from it: chapter 13 sections 5.5 and 8, chapter 23 section 8.
 *
 *   holdTasks(ctx, accountId, why)       when it is paused, warned, or a post of it was removed
 *   askForLook(ctx, account, productId)  the task `communities.standing_check`, one while it is open
 *   releaseTasks(ctx, accountId)         when a person says that it goes on
 *
 * Only what waits for one of these reasons is let go: a task that waits for something else as well stays.
 */
import type { WriteContext } from '../../context.ts';
import { raiseTask } from '../machines/raise-task.ts';
import { follow } from '../release/desk.ts';
import { asideOf } from './aside.ts';
import { heldOverPace } from './over-pace.ts';
import type { AccountRow } from './pace.ts';

export const accountWaits = {
  paused: 'Its account is paused.',
  warned: 'Something happened to its account. A person decides whether it goes on.',
  removal: 'A post of its account was removed. A person decides whether the account goes on.',
  over_pace: heldOverPace,
} as const;

export const openTasks = ['scheduled', 'preparing', 'needs_person', 'held'] as const;

/** Answers how many were held. */
export async function holdTasks(
  ctx: WriteContext,
  accountId: string,
  why: keyof typeof accountWaits,
): Promise<number> {
  const desk = asideOf(ctx);
  const tasks = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('account_id', '=', accountId)
    .where('state', 'in', ['scheduled', 'preparing'])
    .orderBy('id')
    .execute();
  let held = 0;
  for (const { id } of tasks) {
    const moved = await follow(desk, 'tasks', id, {
      from: ['scheduled', 'preparing'],
      to: 'held',
      set: { held_reason: accountWaits[why] },
      event: 'task.held',
    });
    if (moved !== null) held += 1;
  }
  return held;
}

export const heldTasks = async (
  { trx, orgId }: Pick<WriteContext, 'trx' | 'orgId'>,
  accountId: string,
): Promise<string[]> => {
  const rows = await trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', orgId)
    .where('account_id', '=', accountId)
    .where('state', '=', 'held')
    .where('held_reason', 'in', Object.values(accountWaits))
    .orderBy('id')
    .execute();
  return rows.map(({ id }) => id);
};

/** Answers how many go on. */
export async function releaseTasks(ctx: WriteContext, accountId: string): Promise<number> {
  const desk = asideOf(ctx);
  const ids = await heldTasks(ctx, accountId);
  for (const id of ids)
    await follow(desk, 'tasks', id, { from: ['held'], to: 'scheduled', event: 'task.released' });
  return ids.length;
}

/**
 * A task is one of a product, and an account is not: that of the call, the one that used it last, or one that
 * chose it for a place.
 */
async function productOf(ctx: WriteContext, accountId: string): Promise<string | null> {
  if (ctx.productId !== null) return ctx.productId;
  const { trx, orgId } = ctx;
  const used = await trx
    .selectFrom('placements as p')
    .innerJoin('products', (join) =>
      join.onRef('products.org_id', '=', 'p.org_id').onRef('products.id', '=', 'p.product_id'),
    )
    .select('products.id')
    .where('p.org_id', '=', orgId)
    .where('p.account_id', '=', accountId)
    .where('products.state', '!=', 'archived')
    .orderBy('p.posted_at', 'desc')
    .orderBy('p.id')
    .limit(1)
    .executeTakeFirst();
  if (used !== undefined) return used.id;
  const planned = await trx
    .selectFrom('tasks as t')
    .innerJoin('products', (join) =>
      join.onRef('products.org_id', '=', 't.org_id').onRef('products.id', '=', 't.product_id'),
    )
    .select('products.id')
    .where('t.org_id', '=', orgId)
    .where('t.account_id', '=', accountId)
    .where('products.state', '!=', 'archived')
    .orderBy('t.created_at', 'desc')
    .orderBy('t.id')
    .limit(1)
    .executeTakeFirst();
  if (planned !== undefined) return planned.id;
  const chosen = await trx
    .selectFrom('product_venues as v')
    .innerJoin('products', (join) =>
      join.onRef('products.org_id', '=', 'v.org_id').onRef('products.id', '=', 'v.product_id'),
    )
    .select('products.id')
    .where('v.org_id', '=', orgId)
    .where('v.account_id', '=', accountId)
    .where('products.state', '!=', 'archived')
    .orderBy('v.created_at')
    .orderBy('v.id')
    .limit(1)
    .executeTakeFirst();
  return chosen?.id ?? null;
}

/** An account that no product has used yet has no work that waits, so nobody is asked. */
export async function askForLook(
  ctx: WriteContext,
  account: Pick<AccountRow, 'id' | 'handle'>,
  reason: string,
  productId?: string | null,
): Promise<void> {
  const product_id = productId ?? (await productOf(ctx, account.id));
  if (product_id === null) return;
  await raiseTask(asideOf(ctx).call, {
    product_id,
    kind: 'communities.standing_check',
    title: `See what happened to ${account.handle}`,
    reason,
    record: { kind: 'account', id: account.id },
    minutes: 5,
  });
}

/** The person has looked and decided. */
export async function endLooks(
  ctx: WriteContext,
  accountId: string,
  as: 'done' | 'cancelled',
  reason: string,
): Promise<void> {
  const desk = asideOf(ctx);
  const looks = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('kind', '=', 'communities.standing_check')
    .where('record_kind', '=', 'account')
    .where('record_id', '=', accountId)
    .where('state', '=', 'needs_person')
    .execute();
  for (const { id } of looks)
    await follow(
      desk,
      'tasks',
      id,
      as === 'done'
        ? { from: ['needs_person'], to: 'done', event: 'task.done' }
        : {
            from: ['needs_person'],
            to: 'cancelled',
            set: { cancel_reason: reason },
            event: 'task.cancelled',
          },
    );
}
