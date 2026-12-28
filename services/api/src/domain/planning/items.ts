/** A plan item as every operation answers it. Chapter 08 section 2, chapter 18a section 9.3. */
import type { PostingRoute, TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { CampaignState } from '@superseo/api-contract/manifest/machines/campaign';
import type { FactState } from '@superseo/api-contract/manifest/machines/fact';
import type { LessonState } from '@superseo/api-contract/manifest/machines/lesson';
import type { PlanItemState } from '@superseo/api-contract/manifest/machines/plan_item';
import { type StandingKind, standingKind } from '@superseo/api-contract/manifest/standing-kinds';
import type { TaskRoute } from '@superseo/api-contract/manifest/task-kinds';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { AudienceState } from '@superseo/api-contract/ops/main/audience';
import { evidenceStrengthSchema, type KnowledgeSurface } from '@superseo/api-contract/ops/main/knowledge';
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
import { readTightened, rowWaits } from '../release/breakpoints.ts';
import { readPlace } from '../release/place.ts';
import { covers } from '../runway/covers.ts';
import { readRows } from '../runway/index.ts';
import type { StandingRow } from '../runway/types.ts';
import { howTasksLeave } from '../tasks_drafts/leaves.ts';
import { gateDeskOf, openStates, ownersOf, selectTasks, showTask } from '../tasks_drafts/tasks.ts';
import { refOf } from '../venues/index.ts';
import { gateStateOf, gatesOf, showGates } from './gates.ts';
import { byIds, threadsOf } from './names.ts';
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

/** From the strongest to the weakest (16 section 5.1). A class in words of its own stands behind those. */
const strengthOf = (of: string): number => {
  const at = (evidenceStrengthSchema.options as readonly string[]).indexOf(
    sameWords(of).replaceAll(' ', '_'),
  );
  return at < 0 ? evidenceStrengthSchema.options.length : at;
};
const strongestOf = (classes: readonly string[]): string | null =>
  classes.toSorted((a, b) => strengthOf(a) - strengthOf(b))[0] ?? null;

/** Why no default is taken for an item that waits. Chapter 28 section 4. */
async function whyItemWaits(ctx: ReadContext, row: ItemRow): Promise<WaitsBecause[]> {
  const fits = await decisionConditions.planItem(ctx, {
    ...row,
    cost_cents: Number(row.cost_cents ?? 0),
    needs_new_connection: false,
  });
  return [
    ...(fits ? [] : (['over_budget'] as const)),
    ...(row.needs_new_connection ? (['new_connection'] as const) : []),
  ];
}

type Runs = ShownItem['runs'];

/** Whether an active standing approval covers what the item would let out, as far as the item says it. */
async function coversOf(ctx: ReadContext, rows: readonly ItemRow[]) {
  const alone = rows.filter((row) => row.runs_how === 'alone' && row.standing_kind !== null);
  if (alone.length === 0) return () => undefined;
  const held = await readRows(ctx.trx, { orgId: ctx.orgId, now: ctx.now, hard: ctx.hard });
  // A standing approval for directories names no place, so that of the item is read beside the others.
  const places = new Map(held.places);
  for (const { venue_id } of alone) {
    if (venue_id === null || places.has(venue_id)) continue;
    const place = await readPlace(ctx.trx, ctx.orgId, venue_id);
    if (place !== null) places.set(venue_id, { ...place, verified: true });
  }
  const active = held.standing
    .filter(
      ({ state, starts_at, ends_at }) =>
        state === 'active' && ends_at > ctx.now && (starts_at === null || starts_at <= ctx.now),
    )
    .toReversed();
  return (row: ItemRow) => {
    if (row.runs_how !== 'alone' || row.standing_kind === null) return undefined;
    const kind = standingKind(row.standing_kind as StandingKind);
    if (kind.place_tier !== null && row.text_tier !== null && row.text_tier !== kind.place_tier) {
      return undefined;
    }
    // What the item does not say yet, such as the account and the kind of text, does not speak against it.
    const task = {
      id: row.id,
      product_id: row.product_id,
      campaign_id: row.campaign_id,
      plan_item_id: row.id,
      venue_id: row.venue_id,
      account_id: null,
      mailbox_id: null,
      kind: kind.task_kinds[0] ?? '',
      route: row.route as TaskRoute | null,
      due_date: '',
      due_minutes: null,
      state: 'scheduled',
      queue_group: null,
      owner_id: null,
      sequence_id: null,
      text_kind: null,
      fields: [],
      written_by_agent: false,
      in_own_channel: true,
      review: null,
      approval: null,
      after: null,
    };
    return active.find(
      (one) => one.kind === row.standing_kind && covers(one, task, { places, accounts: held.accounts }),
    );
  };
}

/** Whether the organization asked for a yes before a pull request is opened. Chapter 23 section 15. */
async function pullRequestsWait(ctx: ReadContext, rows: readonly ItemRow[]): Promise<boolean> {
  if (!rows.some(({ route }) => route === 'pull_request')) return false;
  const { autonomy, breakpoints } = await readTightened(ctx.trx, ctx.orgId);
  return Object.hasOwn(breakpoints, 'pull_request') || rowWaits('own_pull_request', autonomy, {});
}

/**
 * It runs alone while a standing approval of its kind covers its place and its campaign, by the rules of a planned
 * task. The release step decides for each thing that leaves, with its text in hand. A pull request on the customer's
 * own repository needs none (08 section 3).
 */
function howItRuns(row: ItemRow, covering: StandingRow | undefined, pullsWait: boolean): Runs {
  const none = { standing_approval_id: null, standing_ends_at: null };
  if (row.route === 'by_hand' || row.runs_how === 'by_hand') {
    return { how: 'by_hand', standing_kind: null, ...none };
  }
  if (row.route === null) return { how: 'nothing', standing_kind: null, ...none };
  const standing_kind = row.standing_kind as StandingKind | null;
  if (row.route === 'pull_request') {
    const waits = pullsWait || row.runs_how === 'yes_each';
    return { how: waits ? 'yes_each' : 'alone', standing_kind: null, ...none };
  }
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
  const desk = await gateDeskOf(ctx);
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
  const knowledge = await byIds(
    rows.flatMap((row) => row.knowledge_item_ids),
    (wanted) =>
      ctx.trx
        .selectFrom('knowledge_items')
        .select(['id', 'evidence_strength'])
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
  const covering = await coversOf(ctx, rows);
  const pullsWait = await pullRequestsWait(ctx, rows);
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
    const gates = await showGates(desk, row, gatesOf(row.gates));
    const dayCame = row.gate_state === 'blocked_until' && (row.blocked_until ?? '') <= desk.today;
    // What is stored says how it stood when the item was last changed. Its gates say how it stands now.
    const stands =
      gates.length > 0
        ? gateStateOf(gates)
        : {
            gate_state: dayCame ? ('open' as const) : (row.gate_state as PlanGateState),
            blocked_until: dayCame ? null : row.blocked_until,
            blocked_on: row.blocked_on,
          };
    const own = z.array(itemEvidenceSchema).parse(row.evidence);
    const act = (ref: ActorRef, at: Date | null) =>
      at === null ? null : { by: named(ref), at: at.toISOString() };
    shown.push({
      id: row.id,
      product_id: row.product_id,
      title: row.title,
      detail: row.detail,
      reason: row.reasoning,
      evidence_class:
        strongestOf(own.map((one) => one.class)) ??
        strongestOf(row.knowledge_item_ids.flatMap((id) => knowledge.get(id)?.evidence_strength ?? [])),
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
      runs: howItRuns(row, covering(row), pullsWait),
      ...stands,
      gates,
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
      playbook_key: row.playbook_key,
      playbook_row_version: row.playbook_row_version,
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
      'k.verify_due_at',
      sql<boolean>`exists (select from org_knowledge_prefs p where p.org_id = ${ctx.orgId} and p.item_id = k.id
        and p.kind = 'veto' and (p.product_id is null or p.product_id = ${productId}))`.as('is_vetoed'),
    ])
    .where('k.id', 'in', [...uses.keys()])
    .orderBy('k.title')
    .execute();
  const today = ctx.now.toISOString().slice(0, 10);
  return rows
    .map((row) => ({
      id: row.id,
      title: row.title,
      surface: row.surface as KnowledgeSurface,
      is_retired: row.state === 'retired',
      is_vetoed: row.is_vetoed,
      is_stale:
        row.state === 'due' ||
        (row.verify_due_at !== null &&
          (row.verify_due_at instanceof Date
            ? row.verify_due_at.toISOString().slice(0, 10)
            : String(row.verify_due_at)) <= today),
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
