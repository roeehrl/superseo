/** An organization's pin or veto of an item, for one product or for all of them. Chapter 16 section 6. */
import type { Wire } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import type { KnowledgeSaid } from '@superseo/api-contract/ops/main/knowledge';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import { asideOf } from '../placements/aside.ts';
import { findItem, type ItemRow } from './item.ts';
import { productAsked, type Say, sayOf } from './own.ts';
import { goOn, holdTasks, planAgain } from './plans.ts';

interface Asked {
  readonly knowledge_item_id: string;
  readonly product_id?: string | undefined;
}

/** The scope that is meant. For the whole organization it takes an admin. */
async function scopeOf(ctx: WriteContext, asked: Asked): Promise<string | null> {
  const productId = await productAsked(ctx, asked.product_id);
  if (productId === null) ctx.needRole('admin');
  return productId;
}

/** The say of this scope alone, locked for what comes. */
async function readSay(ctx: WriteContext, itemId: string, productId: string | null) {
  const { rows } = await sql<{ id: string; kind: Say['kind']; reason: string | null }>`
    select id, kind, reason from org_knowledge_prefs
    where org_id = ${ctx.orgId}::uuid and item_id = ${itemId}::uuid
      and product_id is not distinct from ${productId}::uuid for update`.execute(ctx.trx);
  return rows[0];
}

const nothing = { plan_items: 0, tasks_held: 0, tasks_released: 0 };

async function show(
  ctx: WriteContext,
  item: ItemRow,
  productId: string | null,
  did: Partial<typeof nothing> = {},
): Promise<Wire<KnowledgeSaid>> {
  ctx.record({
    kind: 'knowledge_item',
    id: item.id,
    name: item.title,
    ...(productId === null ? {} : { product_id: productId }),
  });
  return {
    knowledge_item_id: item.id,
    say: (await sayOf(ctx, [item.id], productId))(item.id),
    ...nothing,
    ...did,
  };
}

/** Lets go what a veto held, and has the supervisors look at what they may use again. */
async function lift(ctx: WriteContext, item: ItemRow, productId: string | null) {
  const desk = asideOf(ctx);
  const about = { itemId: item.id, productId };
  const tasks_released = await goOn(desk, about);
  const { plan_items } = await planAgain(desk, { ...about, title: item.title, why: 'changed' });
  return { plan_items, tasks_released };
}

export async function saySo(
  ctx: WriteContext,
  asked: Asked & { readonly kind: Say['kind']; readonly reason: string | null },
): Promise<Wire<KnowledgeSaid>> {
  const { kind, reason } = asked;
  const productId = await scopeOf(ctx, asked);
  const item = await findItem(ctx, asked.knowledge_item_id);
  if (item.state === 'retired') {
    throw refuse.state('retired', 'No agent is given it any more.', 'knowledge.get');
  }
  const before = await readSay(ctx, item.id, productId);
  if (before?.kind === kind && before.reason === reason) {
    ctx.unchanged();
    return show(ctx, item, productId);
  }
  const { membership_id: by, login_id: via } = ctx.who;
  await sql`
    insert into org_knowledge_prefs (id, org_id, item_id, product_id, kind, reason, set_by, set_via_login_id)
    values (${ctx.ids.next()}, ${ctx.orgId}, ${item.id}, ${productId}, ${kind}, ${reason}, ${by}, ${via})
    on conflict on constraint org_knowledge_prefs_one_key do update
      set kind = excluded.kind, reason = excluded.reason, set_by = excluded.set_by,
        set_via_login_id = excluded.set_via_login_id`.execute(ctx.trx);
  ctx.audit({ ...(reason === null ? {} : { reason }), details: { before: before?.kind ?? null } });
  if (before?.kind === kind) return show(ctx, item, productId);
  if (kind === 'pin') {
    // "Pinned: nothing changes until the next planning run." Only a veto that stood here is lifted at once.
    return show(ctx, item, productId, before === undefined ? {} : await lift(ctx, item, productId));
  }
  const desk = asideOf(ctx);
  const about = { itemId: item.id, productId };
  const { plan_items } = await planAgain(desk, { ...about, title: item.title, why: 'vetoed' });
  return show(ctx, item, productId, { plan_items, tasks_held: await holdTasks(desk, about) });
}

export async function takeBack(ctx: WriteContext, asked: Asked): Promise<Wire<KnowledgeSaid>> {
  const productId = await scopeOf(ctx, asked);
  const item = await findItem(ctx, asked.knowledge_item_id);
  const before = await readSay(ctx, item.id, productId);
  if (before === undefined) throw refuse.notFound('pin or veto of this item');
  await ctx.trx
    .deleteFrom('org_knowledge_prefs')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', before.id)
    .execute();
  ctx.audit({ details: { before: before.kind } });
  return show(ctx, item, productId, before.kind === 'veto' ? await lift(ctx, item, productId) : {});
}
