/**
 * What becomes of the plans of an organization when knowledge they rest on is vetoed, retired or changed. Chapter 16
 * sections 5.4, 6, 10, 15 and 20, chapter 21 section 3. No plan is edited here: the supervisor plans that part again.
 *
 *   planAgain     the supervisors of the touched products take a turn, and a person looks where a campaign runs
 *   holdTasks     what was not released waits while the organization vetoes what it rests on
 *   holdVetoed    the same for one task that something else let go meanwhile
 *   goOn          what waited for that goes on, and what a person was asked to look at is closed
 *   carryKnowledge  the work of the job `knowledge.apply_change` in one organization
 */
import { runLimits } from '@superseo/api-contract/manifest/agents';
import { type RawBuilder, sql } from 'kysely';
import { raiseTask } from '../machines/raise-task.ts';
import { type Act, follow } from '../release/desk.ts';
import { cancelRow } from '../release/rows.ts';
import { vetoedReason } from '../tasks_drafts/hold-reasons.ts';
import { letGo } from '../tasks_drafts/let-go.ts';

export { vetoedReason };

/** Plan items that are worked on or may be. The others are ends, or are planned again already. */
const openItems = sql`i.state in ('proposed', 'accepted', 'running')`;
const isVetoed: RawBuilder<boolean> = sql`exists (select from org_knowledge_prefs f where f.org_id = i.org_id
  and f.kind = 'veto' and f.item_id = any (i.knowledge_item_ids)
  and (f.product_id is null or f.product_id = i.product_id))`;
const isRetired: RawBuilder<boolean> = sql`exists (select from knowledge_items k
  where k.id = any (i.knowledge_item_ids) and k.state = 'retired')`;

interface About {
  readonly itemId: string;
  /** Null: every product of the organization. */
  readonly productId: string | null;
}
const restsOn = (desk: Act, { itemId, productId }: About): RawBuilder<boolean> =>
  sql`i.org_id = ${desk.orgId}::uuid and i.knowledge_item_ids @> array[${itemId}::uuid]
    and (${productId}::uuid is null or i.product_id = ${productId}::uuid)`;

/** Answers how many plan items rest on it. */
export async function planAgain(
  desk: Act,
  about: About & {
    readonly title: string;
    readonly why: 'vetoed' | 'retired' | 'changed';
  },
): Promise<{ plan_items: number; reviews_asked: number }> {
  const { rows } = await sql<{ product_id: string; campaign_id: string | null; name: string; n: number }>`
    select i.product_id, c.id as campaign_id, coalesce(c.name, '') as name, count(*)::int as n
    from plan_items i
    join products p on p.org_id = i.org_id and p.id = i.product_id and p.state <> 'archived'
    left join campaigns c on c.org_id = i.org_id and c.id = i.campaign_id and c.state = 'active'
    where ${restsOn(desk, about)} and ${openItems}
    group by i.product_id, c.id, c.name order by i.product_id, c.id`.execute(desk.trx);
  // Several changes at once make one turn, and a turn that waits already is moved and not doubled.
  const run_at = new Date(desk.now.getTime() + runLimits.wake_delay_seconds * 1000);
  for (const product_id of new Set(rows.map((row) => row.product_id))) {
    await desk.call.enqueue({
      kind: 'run.supervisor_turn',
      payload: { product_id },
      key: `run.supervisor_turn:${product_id}`,
      queue: `supervisor:${product_id}`,
      run_at,
    });
  }
  let reviews_asked = 0;
  for (const { product_id, campaign_id, name } of rows) {
    if (campaign_id === null || about.why === 'changed') continue;
    const id = await raiseTask(desk.call, {
      product_id,
      campaign_id,
      kind: 'knowledge.replan',
      title: `Look at what changes in the plan of ${name}`,
      reason: `“${about.title}” was ${about.why}, and plan items of this campaign rest on it. The supervisor plans them again without waiting.`,
      record: { kind: 'campaign', id: campaign_id },
      minutes: 5,
    });
    if (id !== null) reviews_asked += 1;
  }
  return { plan_items: rows.reduce((sum, { n }) => sum + n, 0), reviews_asked };
}

/**
 * "Tasks already released go on. Tasks not yet released are held" (16 section 20). One whose item was approved is
 * released, also where it is the person's again because the provider refused it or their merge is awaited.
 */
const isReleased: RawBuilder<boolean> = sql`exists (select from approvals a where a.org_id = t.org_id
  and a.task_id = t.id and a.state in ('approved', 'used'))`;

/** What asked for a yes to it is withdrawn, so that nobody can give one while it is held. */
async function holdOne(desk: Act, id: string): Promise<boolean> {
  const asked = await desk.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('task_id', '=', id)
    .where('state', '=', 'pending')
    .orderBy('id')
    .forUpdate()
    .execute();
  for (const row of asked) await cancelRow(desk, row, { reason: vetoedReason });
  const held = await follow(desk, 'tasks', id, {
    from: ['scheduled', 'preparing', 'needs_person'],
    to: 'held',
    set: { held_reason: vetoedReason, queue_group: null },
    event: 'task.held',
  });
  return held !== null;
}

export async function holdTasks(desk: Act, about: About): Promise<number> {
  const { rows } = await sql<{ id: string }>`
    select t.id from tasks t join plan_items i on i.org_id = t.org_id and i.id = t.plan_item_id
    where ${restsOn(desk, about)} and (t.state in ('scheduled', 'preparing')
      or t.state = 'needs_person' and not ${isReleased}) order by t.id`.execute(desk.trx);
  let held = 0;
  for (const { id } of rows) if (await holdOne(desk, id)) held += 1;
  return held;
}

/**
 * For whatever lets go a task that it held for a reason of its own, a pause or a gate: called after the change to
 * `scheduled`, it holds the task again where a veto stands over what it rests on. Answers whether it did.
 */
export async function holdVetoed(desk: Act, taskId: string): Promise<boolean> {
  const { rows } = await sql<{ id: string }>`
    select t.id from tasks t join plan_items i on i.org_id = t.org_id and i.id = t.plan_item_id
    where t.org_id = ${desk.orgId}::uuid and t.id = ${taskId}::uuid and t.state in ('scheduled', 'preparing')
      and ${isVetoed}`.execute(desk.trx);
  return rows[0] !== undefined && holdOne(desk, rows[0].id);
}

/** Only what waits for a veto is let go, and only where no other veto stands. */
export async function goOn(desk: Act, about: About): Promise<number> {
  const { rows } = await sql<{ id: string }>`
    select t.id from tasks t join plan_items i on i.org_id = t.org_id and i.id = t.plan_item_id
    where ${restsOn(desk, about)} and t.state = 'held' and t.held_reason = ${vetoedReason}
      and not ${isVetoed} order by t.id`.execute(desk.trx);
  let released = 0;
  for (const { id } of rows) if (await letGo(desk, id)) released += 1;
  await endReviews(desk, about);
  return released;
}

/** A campaign in which nothing rests on vetoed or retired knowledge any more needs no look. */
async function endReviews(desk: Act, about: About): Promise<void> {
  const { rows } = await sql<{ id: string }>`
    select t.id from tasks t
    where t.org_id = ${desk.orgId}::uuid and t.kind = 'knowledge.replan' and t.state = 'needs_person'
      and t.record_kind = 'campaign'
      and exists (select from plan_items i where ${restsOn(desk, about)} and i.campaign_id = t.record_id)
      and not exists (select from plan_items i where i.org_id = t.org_id and i.campaign_id = t.record_id
        and ${openItems} and (${isVetoed} or ${isRetired}))
    order by t.id`.execute(desk.trx);
  for (const { id } of rows) {
    await follow(desk, 'tasks', id, {
      from: ['needs_person'],
      to: 'cancelled',
      set: { cancel_reason: 'What it rested on is in use again.' },
      event: 'task.cancelled',
    });
  }
}

export interface CarriedKnowledge {
  readonly plan_items: number;
  readonly reviews_asked: number;
  /** Lessons of the organization whose shared record was decided. */
  readonly lessons_told: number;
}

/**
 * One decision in one organization, in a transaction of its own. It reads what the item is now, so a decision that
 * was taken back before the job ran has the plans looked at once and nobody asked.
 */
export async function carryKnowledge(
  desk: Act,
  about: { readonly knowledge_item_id?: string; readonly learning_proposal_id?: string },
): Promise<CarriedKnowledge> {
  let carried = { plan_items: 0, reviews_asked: 0 };
  const { knowledge_item_id: itemId, learning_proposal_id: proposalId } = about;
  if (itemId !== undefined) {
    const item = await desk.trx
      .selectFrom('knowledge_items')
      .select(['title', 'state'])
      .where('id', '=', itemId)
      .executeTakeFirst();
    if (item !== undefined) {
      const why = item.state === 'retired' ? 'retired' : 'changed';
      carried = await planAgain(desk, { itemId, productId: null, title: item.title, why });
      if (why === 'changed') await endReviews(desk, { itemId, productId: null });
    }
  }
  let lessons_told = 0;
  if (proposalId !== undefined) {
    // The platform's proposal is not readable from here, only what became of this organization's own lessons.
    const { rows } = await sql<{ id: string; decision: string | null }>`
      select l.id, d.decision from org_lessons l join app.decisions_on_shared_lessons() d on d.lesson_id = l.id
      where l.org_id = ${desk.orgId}::uuid and l.state = 'waiting_review' order by l.id`.execute(desk.trx);
    for (const { id, decision } of rows) {
      await follow(desk, 'org_lessons', id, {
        from: ['waiting_review'],
        to: 'applied',
        ...(decision === null ? {} : { set: { platform_decision: decision } }),
        event: 'lesson.review_done',
      });
    }
    const { rows: rolledBack } = await sql<{ id: string }>`
      select l.id from org_lessons l join app.decisions_on_shared_lessons() d on d.lesson_id = l.id
      where l.org_id = ${desk.orgId}::uuid and l.state = 'applied'
        and d.decision = 'rolled_back' and l.platform_decision is distinct from 'rolled_back'
      order by l.id`.execute(desk.trx);
    for (const { id } of rolledBack) {
      await desk.trx
        .updateTable('org_lessons')
        .set({ platform_decision: 'rolled_back', updated_at: desk.now })
        .where('org_id', '=', desk.orgId)
        .where('id', '=', id)
        .where('state', '=', 'applied')
        .execute();
    }
    lessons_told = rows.length + rolledBack.length;
  }
  return { ...carried, lessons_told };
}
