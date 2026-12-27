/** A plan item as every operation answers it. Chapter 08 section 2, chapter 18a section 9.3. */
import type { PostingRoute, TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { CampaignState } from '@superseo/api-contract/manifest/machines/campaign';
import type { FactState } from '@superseo/api-contract/manifest/machines/fact';
import type { LessonState } from '@superseo/api-contract/manifest/machines/lesson';
import type { PlanItemState } from '@superseo/api-contract/manifest/machines/plan_item';
import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { AudienceState } from '@superseo/api-contract/ops/main/audience';
import type { KnowledgeSurface } from '@superseo/api-contract/ops/main/knowledge';
import {
  itemEvidenceSchema,
  type PlanGateState,
  type PlanItem,
  type PlanItemFull,
  type planKnowledgeSchema,
  type WaitsBecause,
} from '@superseo/api-contract/ops/main/plan';
import type { PlanItems } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { decisionConditions } from '../machines/conditions.ts';
import { isAnswered, newestProfiles, questionsOf } from '../products/index.ts';
import { howTasksLeave } from '../tasks_drafts/leaves.ts';
import { openStates, ownersOf, selectTasks, showTask } from '../tasks_drafts/tasks.ts';
import { refOf } from '../venues/index.ts';
import { gatesOf, showGate } from './gates.ts';
import { byIds, threadsOf, todayOf } from './names.ts';
import { proposerOf } from './run.ts';
import { sameWords, showWaiting } from './waiting.ts';

export type ItemRow = Selectable<PlanItems>;
export type ShownItem = PlanItem;
export type ShownItemFull = Wire<PlanItemFull>;
export type ShownKnowledge = z.output<typeof planKnowledgeSchema>;

const factNeededSchema = z.strictObject({ question: z.string(), fact_id: z.uuid().optional() });
export const factsNeededOf = (row: Pick<ItemRow, 'facts_needed'>) =>
  z.array(factNeededSchema).parse(row.facts_needed);

const alternativesSchema = z.array(z.strictObject({ what: z.string(), why: z.string() }));

/** How the event and the audit row name it. */
export const aboutItem = (row: Pick<ItemRow, 'id' | 'title' | 'product_id'>) => ({
  kind: 'plan_item',
  id: row.id,
  name: row.title,
  product_id: row.product_id,
});

/** The row, for a caller who may see its product. A change locks it. */
export async function findItem(ctx: ReadContext, id: string, lock = false): Promise<ItemRow> {
  const query = ctx.trx
    .selectFrom('plan_items')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  const row = await (lock ? query.forUpdate() : query).executeTakeFirst();
  if (row === undefined) throw refuse.notFound('plan item');
  ctx.inScope(row.product_id);
  ctx.show({ item: row.id });
  return row;
}

/** Why no default is taken for an item that waits. Chapter 28 section 4. */
async function whyItemWaits(ctx: ReadContext, row: ItemRow): Promise<WaitsBecause[]> {
  const fits = await decisionConditions.planItem(ctx.trx, {
    ...row,
    cost_cents: Number(row.cost_cents ?? 0),
    needs_new_connection: false,
  });
  return [
    ...(fits ? [] : (['over_budget'] as const)),
    ...(row.needs_new_connection ? (['new_connection'] as const) : []),
  ];
}

/** The active standing approvals of these products, the one that ends last first. */
async function standingOf(ctx: ReadContext, productIds: readonly string[]) {
  return ctx.trx
    .selectFrom('standing_approvals')
    .select([
      'id',
      'product_id',
      'kind',
      'venue_id',
      'ends_at',
      sql<boolean>`jsonb_exists(scope, 'campaign')`.as('is_scoped'),
      sql<string | null>`scope ->> 'campaign'`.as('campaign_id'),
    ])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', 'in', [...productIds])
    .where('state', '=', 'active')
    .where('ends_at', '>', ctx.now)
    .orderBy('ends_at', 'desc')
    .orderBy('id')
    .execute();
}
type Standing = Awaited<ReturnType<typeof standingOf>>[number];

/**
 * It runs alone while a standing approval of its kind covers its place and its campaign. The release step decides
 * for each thing that leaves, with its text in hand.
 */
function howItRuns(row: ItemRow, standing: readonly Standing[]): ShownItem['runs'] {
  const none = { standing_approval_id: null, standing_ends_at: null };
  if (row.route === 'by_hand' || row.runs_how === 'by_hand') {
    return { how: 'by_hand', standing_kind: null, ...none };
  }
  if (row.route === null) return { how: 'nothing', standing_kind: null, ...none };
  const standing_kind = row.standing_kind as StandingKind | null;
  const covering =
    row.runs_how === 'alone' && standing_kind !== null
      ? standing.find(
          (one) =>
            one.product_id === row.product_id &&
            one.kind === standing_kind &&
            (one.venue_id === null || one.venue_id === row.venue_id) &&
            (!one.is_scoped || one.campaign_id === row.campaign_id),
        )
      : undefined;
  if (covering === undefined) return { how: 'yes_each', standing_kind, ...none };
  return {
    how: 'alone',
    standing_kind,
    standing_approval_id: covering.id,
    standing_ends_at: covering.ends_at.toISOString(),
  };
}

async function taskCounts(ctx: ReadContext, ids: readonly string[]) {
  const rows = await ctx.trx
    .selectFrom('tasks')
    .select([
      'plan_item_id as id',
      sql<number>`count(*)::int`.as('total'),
      sql<number>`(count(*) filter (where state in (${sql.join([...openStates])})))::int`.as('open'),
      sql<number>`(count(*) filter (where state = 'done'))::int`.as('done'),
    ])
    .where('org_id', '=', ctx.orgId)
    .where('plan_item_id', 'in', [...ids])
    .groupBy('plan_item_id')
    .execute();
  return new Map(rows.map(({ id, ...counts }) => [id, counts]));
}

const accepterOf = (row: ItemRow): ActorRef => ({ by: row.accepted_by, via: row.accepted_via_login_id });
const disputerOf = (row: ItemRow): ActorRef => ({ by: row.disputed_by, via: row.disputed_via_login_id });
const withdrawerOf = (row: ItemRow): ActorRef => ({ by: row.withdrawn_by, via: row.withdrawn_via_login_id });

export async function showItems(ctx: ReadContext, rows: readonly ItemRow[]): Promise<ShownItem[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(({ id }) => id);
  const productIds = [...new Set(rows.map(({ product_id }) => product_id))];
  const today = await todayOf(ctx);
  const campaigns = await byIds(
    rows.map((row) => row.campaign_id),
    (wanted) =>
      ctx.trx
        .selectFrom('campaigns')
        .select(['id', 'name', 'state'])
        .where('org_id', '=', ctx.orgId)
        .where('id', 'in', wanted)
        .execute(),
  );
  const audiences = await byIds(
    rows.map((row) => row.audience_id),
    (wanted) =>
      ctx.trx
        .selectFrom('audiences')
        .select(['id', 'name', 'state'])
        .where('org_id', '=', ctx.orgId)
        .where('id', 'in', wanted)
        .execute(),
  );
  const venues = await byIds(
    rows.map((row) => row.venue_id),
    (wanted) =>
      ctx.trx
        .selectFrom('venues')
        .select(['id', 'name', 'network', 'community'])
        .where('id', 'in', wanted)
        .execute(),
  );
  const facts = await byIds(
    rows.flatMap((row) => factsNeededOf(row).map(({ fact_id }) => fact_id)),
    (wanted) =>
      ctx.trx
        .selectFrom('facts')
        .select(['id', 'state'])
        .where('org_id', '=', ctx.orgId)
        .where('id', 'in', wanted)
        .execute(),
  );
  const profiles = await newestProfiles(ctx.trx, ctx.orgId, productIds);
  const answered = new Map(
    [...profiles].map(([productId, profile]) => [
      productId,
      new Set(
        questionsOf(profile)
          .filter(isAnswered)
          .map(({ question }) => sameWords(question)),
      ),
    ]),
  );
  // Titles of the whole plan, not of the rows alone, because a list can be filtered.
  const siblings = await ctx.trx
    .selectFrom('plan_items')
    .select(['id', 'plan_id', 'title'])
    .where('org_id', '=', ctx.orgId)
    .where(
      'plan_id',
      'in',
      rows.map(({ plan_id }) => plan_id),
    )
    .where('state', '!=', 'withdrawn')
    .orderBy('created_at')
    .execute();
  const titled = new Map(siblings.map(({ id, plan_id, title }) => [`${plan_id} ${sameWords(title)}`, id]));
  const standing = await standingOf(ctx, productIds);
  const counts = await taskCounts(ctx, ids);
  const threads = await threadsOf(ctx, 'plan_item', ids);
  const named = await actorsOf(
    ctx,
    rows.flatMap((row) => [proposerOf(row), accepterOf(row), disputerOf(row), withdrawerOf(row)]),
  );

  const shown: ShownItem[] = [];
  for (const row of rows) {
    const campaign = campaigns.get(row.campaign_id ?? '');
    const audience = audiences.get(row.audience_id ?? '');
    const venue = venues.get(row.venue_id ?? '');
    const dayCame = row.gate_state === 'blocked_until' && (row.blocked_until ?? '') <= today;
    const act = (ref: ActorRef, at: Date | null) =>
      at === null ? null : { by: named(ref), at: at.toISOString() };
    shown.push({
      id: row.id,
      product_id: row.product_id,
      title: row.title,
      detail: row.detail,
      surface: row.surface as KnowledgeSurface,
      state: row.state as PlanItemState,
      confidence: row.confidence as ShownItem['confidence'],
      ...(await showWaiting(ctx, 'plan_item', row, () => whyItemWaits(ctx, row))),
      campaign:
        campaign === undefined
          ? null
          : { id: campaign.id, name: campaign.name, state: campaign.state as CampaignState },
      audience:
        audience === undefined
          ? null
          : { id: audience.id, name: audience.name, state: audience.state as AudienceState },
      venue: venue === undefined ? null : refOf(venue),
      route: row.route as PostingRoute | null,
      text_tier: row.text_tier as TextTier | null,
      runs: howItRuns(row, standing),
      gate_state: dayCame ? 'open' : (row.gate_state as PlanGateState),
      blocked_until: dayCame ? null : row.blocked_until,
      blocked_on: row.blocked_on,
      gates: gatesOf(row.gates).map((gate) => showGate(gate, today)),
      lead_time_days: row.lead_time_days,
      effort_minutes: row.effort_minutes,
      is_weekly: row.is_weekly,
      cost_cents: row.cost_cents === null ? null : Number(row.cost_cents),
      is_within_budget: row.is_within_budget,
      needs_new_connection: row.needs_new_connection,
      after: row.after_titles.map((title) => ({
        title,
        item_id: titled.get(`${row.plan_id} ${sameWords(title)}`) ?? null,
      })),
      facts_needed: factsNeededOf(row).map(({ question, fact_id }) => {
        const fact = facts.get(fact_id ?? '');
        const isKnown = answered.get(row.product_id)?.has(sameWords(question)) === true;
        return {
          question,
          fact_id: fact?.id ?? null,
          state: (fact?.state as FactState | undefined) ?? (isKnown ? 'answered' : 'open'),
        };
      }),
      knowledge_item_ids: row.knowledge_item_ids,
      lesson_ids: row.lesson_ids,
      tasks: counts.get(row.id) ?? { total: 0, open: 0, done: 0 },
      proposed: {
        by: named(proposerOf(row)),
        at: row.created_at.toISOString(),
        run_id: row.proposed_run_id,
        is_persons: row.proposed_by !== null,
      },
      accepted: act(accepterOf(row), row.accepted_at),
      dispute_reason: row.dispute_reason,
      disputed: act(disputerOf(row), row.disputed_at),
      thread_id: row.chat_thread_id ?? threads.get(row.id) ?? null,
      withdrawn_reason: row.withdrawn_reason,
      withdrawn: act(withdrawerOf(row), row.withdrawn_at),
      created_at: row.created_at.toISOString(),
      updated_at: row.updated_at.toISOString(),
    });
  }
  return shown;
}

/** The knowledge that these items rest on, that behind the most of them first. */
export async function showKnowledge(
  ctx: ReadContext,
  productId: string,
  items: readonly Pick<ItemRow, 'state' | 'knowledge_item_ids'>[],
): Promise<ShownKnowledge[]> {
  const uses = new Map<string, number>();
  for (const item of items) {
    const counts = item.state !== 'withdrawn' && item.state !== 'disputed';
    for (const id of new Set(item.knowledge_item_ids)) uses.set(id, (uses.get(id) ?? 0) + (counts ? 1 : 0));
  }
  if (uses.size === 0) return [];
  const rows = await ctx.trx
    .selectFrom('knowledge_items as k')
    .select([
      'k.id',
      'k.title',
      'k.surface',
      'k.state',
      sql<boolean>`exists (select from org_knowledge_prefs p where p.org_id = ${ctx.orgId} and p.item_id = k.id
        and p.kind = 'veto' and (p.product_id is null or p.product_id = ${productId}))`.as('is_vetoed'),
    ])
    .where('k.id', 'in', [...uses.keys()])
    .orderBy('k.title')
    .execute();
  return rows
    .map((row) => ({
      id: row.id,
      title: row.title,
      surface: row.surface as KnowledgeSurface,
      is_retired: row.state === 'retired',
      is_vetoed: row.is_vetoed,
      items: uses.get(row.id) ?? 0,
    }))
    .sort((a, b) => b.items - a.items);
}

/** How many tasks an item brings with it. `task.list` has the rest. */
const mostTasks = 100;

export async function showItemFull(ctx: ReadContext, id: string): Promise<ShownItemFull> {
  const row = await findItem(ctx, id);
  const [shown] = await showItems(ctx, [row]);
  if (shown === undefined) throw refuse.notFound('plan item');
  const tasks = await selectTasks(ctx.trx, ctx.orgId)
    .where('tasks.plan_item_id', '=', row.id)
    .orderBy('tasks.created_at', 'desc')
    .orderBy('tasks.id', 'desc')
    .limit(mostTasks)
    .execute();
  const leaves = await howTasksLeave(ctx, tasks);
  const owners = await actorsOf(ctx, ownersOf(tasks));
  const lessons =
    row.lesson_ids.length === 0
      ? []
      : await ctx.trx
          .selectFrom('org_lessons')
          .select(['id', 'statement', 'state'])
          .where('org_id', '=', ctx.orgId)
          .where('id', 'in', row.lesson_ids)
          .orderBy('created_at')
          .execute();
  // The items of the whole plan say how many rest on each piece of knowledge.
  const siblings = await ctx.trx
    .selectFrom('plan_items')
    .select(['state', 'knowledge_item_ids'])
    .where('org_id', '=', ctx.orgId)
    .where('plan_id', '=', row.plan_id)
    .execute();
  const knowledge = await showKnowledge(ctx, row.product_id, siblings);
  return {
    ...shown,
    reasoning: row.reasoning,
    evidence: z.array(itemEvidenceSchema).parse(row.evidence),
    rejected_alternatives: alternativesSchema.parse(row.rejected_alternatives),
    expected_effect: row.expected_effect,
    risk: row.risk,
    mechanism: row.mechanism,
    how_we_will_know: row.how_we_will_know,
    knowledge: knowledge.filter((one) => row.knowledge_item_ids.includes(one.id)),
    lessons: lessons.map((lesson) => ({ ...lesson, state: lesson.state as LessonState })),
    task_list: tasks.map((task) => ({ ...showTask(task, owners), leaves: leaves(task) })),
    done_at: row.done_at?.toISOString() ?? null,
    proof: row.proof,
  };
}
