/** Today's queue of one person, in its three groups. Chapter 18a section 8.1, chapter 21 section 4. */

import type { TextTier } from '@superseo/api-contract/manifest/guardrails';
import type { DraftState } from '@superseo/api-contract/manifest/machines/draft';
import type { QueueGroup, TaskRoute } from '@superseo/api-contract/manifest/task-kinds';
import { queueGroups, taskRoutes } from '@superseo/api-contract/manifest/task-kinds';
import { type InputOf, refuse, type Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/queue';
import type {
  queueOtherSchema,
  queueTaskSchema,
  waitingApprovalSchema,
  waitingHandoffSchema,
} from '@superseo/api-contract/ops/main/queue';
import { isPersonGate } from '@superseo/api-contract/ops/main/task';
import { mainOperations } from '@superseo/api-contract/registry';
import { sql } from 'kysely';
import { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { mustBeThere } from '../../named.ts';
import { readPlace } from '../release/place.ts';
import { zoneOf } from '../release/slots.ts';
import { addDays, localTime, weekOf } from '../release/zone.ts';
import { storedGates, unmetOf } from './gates.ts';
import { howTasksLeave } from './leaves.ts';
import { openStates, ownersOf, placeOf, selectTasks, showTask, type TaskView } from './tasks.ts';
import { tellConversation } from './whole-task.ts';

export type QueueInput = InputOf<(typeof contracts)['operations']['queue.get']>;
type QueueTask = Wire<z.output<typeof queueTaskSchema>>;
type QueueOther = Wire<z.output<typeof queueOtherSchema>>;
type WaitingApproval = Wire<z.output<typeof waitingApprovalSchema>>;
type WaitingHandoff = Wire<z.output<typeof waitingHandoffSchema>>;

const day = 86_400_000;

/** 0 on a task: none, or not known. What waits for a person takes some. */
const minutesOf = (minutes: number | null): number | null => (minutes === 0 ? null : minutes);

interface Asked {
  readonly productId: string | null;
  readonly memberId: string | null;
}

async function waitingApprovals(ctx: ReadContext, { productId }: Asked) {
  let query = ctx.trx
    .selectFrom('approvals')
    .leftJoin('draft_versions', (join) =>
      join
        .onRef('draft_versions.id', '=', 'approvals.draft_version_id')
        .onRef('draft_versions.org_id', '=', 'approvals.org_id'),
    )
    .leftJoin('drafts', (join) =>
      join.onRef('drafts.id', '=', 'draft_versions.draft_id').onRef('drafts.org_id', '=', 'approvals.org_id'),
    )
    .leftJoin('venues', 'venues.id', 'approvals.venue_id')
    .leftJoin('tasks', (join) =>
      join.onRef('tasks.id', '=', 'approvals.task_id').onRef('tasks.org_id', '=', 'approvals.org_id'),
    )
    .selectAll('approvals')
    .select([
      'drafts.title as draft_title',
      'venues.name as venue_name',
      'venues.network as venue_network',
      'venues.community as venue_community',
      'tasks.owner_id as task_owner_id',
      'tasks.remind_at as task_remind_at',
      'tasks.minutes as task_minutes',
      'tasks.text_tier as task_text_tier',
    ])
    .where('approvals.org_id', '=', ctx.orgId)
    .where('approvals.state', '=', 'pending');
  if (productId !== null) query = query.where('approvals.product_id', '=', productId);
  return query.orderBy('approvals.expires_at').orderBy('approvals.id').execute();
}
type ApprovalRow = Awaited<ReturnType<typeof waitingApprovals>>[number];

const showApproval = (row: ApprovalRow): WaitingApproval => ({
  id: row.id,
  operation: row.operation,
  waits_because: row.waits_because,
  waits_check: row.waits_check ?? row.breakpoint,
  second_reader_reason: row.second_reader === 'disagreed' ? row.second_reader_reason : null,
  held_under_id: row.held_under_id,
  asked_at: row.created_at,
  expires_at: row.expires_at,
});

async function waitingHandoffs(ctx: ReadContext, { productId, memberId }: Asked) {
  let query = ctx.trx
    .selectFrom('handoffs')
    .innerJoin('browser_sessions', (join) =>
      join
        .onRef('browser_sessions.id', '=', 'handoffs.session_id')
        .onRef('browser_sessions.org_id', '=', 'handoffs.org_id'),
    )
    .leftJoin('tasks', (join) =>
      join
        .onRef('tasks.id', '=', 'browser_sessions.task_id')
        .onRef('tasks.org_id', '=', 'browser_sessions.org_id'),
    )
    .selectAll('handoffs')
    .select([
      'browser_sessions.task_id',
      'browser_sessions.product_id',
      'tasks.minutes as task_minutes',
      'tasks.route as task_route',
      'tasks.text_tier as task_text_tier',
    ])
    .where('handoffs.org_id', '=', ctx.orgId)
    .where('handoffs.state', 'in', ['open', 'taken']);
  if (productId !== null) query = query.where('browser_sessions.product_id', '=', productId);
  if (memberId !== null)
    query = query.where(
      sql<boolean>`coalesce(handoffs.taken_by, handoffs.assigned_to, ${memberId}) = ${memberId}`,
    );
  return query.orderBy('handoffs.lapses_at').orderBy('handoffs.id').execute();
}
type HandoffRow = Awaited<ReturnType<typeof waitingHandoffs>>[number];

const showHandoff = (row: HandoffRow): WaitingHandoff => ({
  id: row.id,
  session_id: row.session_id,
  reason: row.reason,
  detail: row.detail,
  state: row.state as 'open' | 'taken',
  opened_at: row.opened_at,
  lapses_at: row.lapses_at,
});

/** `product_profile.questions`, as chapter 27 section 3 lists its fields. */
const questionSchema = z.object({
  id: z.string(),
  question: z.string(),
  claim: z.string().nullish(),
  choices: z.array(z.string()).nullish(),
  answer_by: z.string().nullish(),
  defaulted_at: z.string().nullish(),
  answered_at: z.string().nullish(),
});
const leftOutSchema = z.object({ claim: z.string(), question_id: z.string().nullish() });

/** The questions of the newest profile of each product that nobody has answered, and what went on without. */
async function openQuestions(ctx: ReadContext, { productId }: Asked): Promise<QueueOther[]> {
  const profiles = await ctx.trx
    .selectFrom('product_profile as profile')
    .innerJoin('products', (join) =>
      join.onRef('products.id', '=', 'profile.product_id').onRef('products.org_id', '=', 'profile.org_id'),
    )
    .select(['profile.product_id', 'profile.questions'])
    .distinctOn('profile.product_id')
    .where('profile.org_id', '=', ctx.orgId)
    .where('products.state', '!=', 'archived')
    .where((eb) => (productId === null ? eb.val(true) : eb('profile.product_id', '=', productId)))
    .orderBy('profile.product_id')
    .orderBy('profile.version', 'desc')
    .execute();
  const open = profiles.flatMap(({ product_id, questions }) =>
    z
      .array(z.unknown())
      .parse(questions)
      .flatMap((value) => {
        const read = questionSchema.safeParse(value);
        if (!read.success || (read.data.answered_at ?? null) !== null) return [];
        return [{ product_id, ...read.data }];
      }),
  );
  if (open.length === 0) return [];
  const without = await ctx.trx
    .selectFrom('drafts')
    .innerJoinLateral(
      (eb) =>
        eb
          .selectFrom('draft_versions')
          .select('draft_versions.claims_left_out')
          .whereRef('draft_versions.org_id', '=', 'drafts.org_id')
          .whereRef('draft_versions.draft_id', '=', 'drafts.id')
          .orderBy('draft_versions.version', 'desc')
          .limit(1)
          .as('newest'),
      (join) => join.onTrue(),
    )
    .select(['drafts.id', 'drafts.title', 'drafts.product_id', 'newest.claims_left_out'])
    .where('drafts.org_id', '=', ctx.orgId)
    .where('drafts.product_id', 'in', [...new Set(open.map(({ product_id }) => product_id))])
    .where('drafts.state', '!=', 'discarded')
    .where(sql<boolean>`newest.claims_left_out <> '[]'::jsonb`)
    .orderBy('drafts.created_at', 'desc')
    .execute();
  const productIds = [...new Set(open.map(({ product_id }) => product_id))];
  const threads = await ctx.trx
    .selectFrom('chat_threads')
    .select(['id', 'agent_id', 'product_id', 'title', 'subject'])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', 'in', productIds)
    .where('archived_at', 'is', null)
    .orderBy('created_at', 'desc')
    .execute();
  return open.map(
    ({ id, product_id, question, claim = null, choices, answer_by = null, defaulted_at }): QueueOther => {
      const thread =
        threads.find(
          (row) =>
            row.product_id === product_id &&
            (row.subject === `question:${id}` || row.title === question || row.title.includes(id)),
        ) ?? threads.find((row) => row.product_id === product_id && row.agent_id !== null);
      return {
        what: 'question',
        id,
        title: question,
        product_id,
        claim,
        choices: choices ?? [],
        answer_by,
        minutes: null,
        went_on:
          (defaulted_at ?? null) !== null ||
          (answer_by !== null && Date.parse(answer_by) <= ctx.now.getTime()),
        drafts: without
          .filter(
            (draft) =>
              draft.product_id === product_id &&
              z
                .array(z.unknown())
                .parse(draft.claims_left_out)
                .some((value) => {
                  const left = leftOutSchema.safeParse(value).data;
                  return left !== undefined && (left.question_id === id || left.claim === claim);
                }),
          )
          .map(({ id: draftId, title }) => ({ id: draftId, title })),
        ...(thread !== undefined
          ? { thread_id: thread.id, agent_id: thread.agent_id }
          : { thread_id: null, agent_id: null }),
      };
    },
  );
}

/** Tasks that are held until a person says what they saw. */
async function gateQuestions(ctx: ReadContext, { productId, memberId }: Asked): Promise<QueueOther[]> {
  let query = ctx.trx
    .selectFrom('tasks')
    .select(['id', 'title', 'product_id', 'gates', 'minutes'])
    .where('org_id', '=', ctx.orgId)
    .where('state', '=', 'held')
    .where(sql<boolean>`gates @> '[{"state": "unknown"}]'::jsonb`);
  if (productId !== null) query = query.where('product_id', '=', productId);
  if (memberId !== null)
    query = query.where((eb) => eb.or([eb('owner_id', 'is', null), eb('owner_id', '=', memberId)]));
  const held = await query.orderBy('due_date').orderBy('id').execute();
  return held.flatMap((task) =>
    unmetOf(storedGates(task.gates))
      .filter((gate) => gate.state === 'unknown' && isPersonGate(gate.key))
      .map(
        (gate): QueueOther => ({
          what: 'gate',
          id: gate.id,
          title: gate.says,
          product_id: task.product_id,
          task_id: task.id,
          minutes: minutesOf(task.minutes),
          gate,
        }),
      ),
  );
}

/** What each brief says to cover, by its draft. */
async function pointsOf(ctx: ReadContext, tasks: readonly TaskView[]): Promise<Map<string, string[]>> {
  const ids = tasks.flatMap(({ draft_id, draft_kind }) =>
    draft_id !== null && draft_kind === 'brief' ? [draft_id] : [],
  );
  if (ids.length === 0) return new Map();
  const briefs = await ctx.trx
    .selectFrom('draft_versions')
    .select(['draft_id', 'brief'])
    .distinctOn('draft_id')
    .where('org_id', '=', ctx.orgId)
    .where('draft_id', 'in', ids)
    .orderBy('draft_id')
    .orderBy('version', 'desc')
    .execute();
  const shape = z.object({ structure: z.array(z.string()) });
  return new Map(
    briefs.map(({ draft_id, brief }) => [draft_id, shape.safeParse(brief).data?.structure ?? []]),
  );
}

/** What the pace still takes: the promotional posts of the last day, week and window. Chapter 23 section 8. */
async function paceLeft(ctx: ReadContext, task: TaskView): Promise<QueueTask['pace_left']> {
  if (task.account_id === null || task.venue_id === null) return null;
  const place = await readPlace(ctx.trx, ctx.orgId, task.venue_id);
  if (place === null) return null;
  const { account_per_day, account_per_week, community } = place.pacing;
  const window = Math.max(7, community?.days ?? 0);
  const posts = await ctx.trx
    .selectFrom('placements')
    .select(['account_id', 'venue_id', 'posted_at'])
    .where('org_id', '=', ctx.orgId)
    .where('is_promotional', '=', true)
    // An answer in the thread under one's own post is not counted (13 section 5.5).
    .where('parent_placement_id', 'is', null)
    .where('posted_at', '<=', ctx.now)
    .where('posted_at', '>', new Date(ctx.now.getTime() - window * day))
    .where((eb) => eb.or([eb('account_id', '=', task.account_id), eb('venue_id', '=', task.venue_id ?? '')]))
    .execute();
  const count = (days: number, is: (post: (typeof posts)[number]) => boolean) =>
    posts.filter((post) => is(post) && post.posted_at.getTime() > ctx.now.getTime() - days * day).length;
  const ofAccount = (post: (typeof posts)[number]) => post.account_id === task.account_id;
  return {
    account_today: Math.max(0, account_per_day - count(1, ofAccount)),
    account_this_week: Math.max(0, account_per_week - count(7, ofAccount)),
    place:
      community === null
        ? null
        : {
            left: Math.max(
              0,
              community.posts - count(community.days, ({ venue_id }) => venue_id === task.venue_id),
            ),
            of: community.posts,
            days: community.days,
          },
  };
}

const sentences = new Map(mainOperations.map(({ name, sentence }) => [name as string, sentence]));
const asRoute = (route: string | null): TaskRoute | null =>
  taskRoutes.find((known) => known === route) ?? null;

/** This week of a product, or of all of them: how much goes out alone, and what comes next. 18a section 8.4. */
async function weekOfWork(ctx: ReadContext, productId: string | null, today: string) {
  const from = weekOf(today);
  const to = addDays(from, 6);
  let query = selectTasks(ctx.trx, ctx.orgId)
    .where('tasks.state', 'in', [...openStates])
    .where('tasks.due_date', '>=', from)
    .where('tasks.due_date', '<=', to);
  if (productId !== null) query = query.where('tasks.product_id', '=', productId);
  const tasks = await query
    .orderBy('tasks.due_date')
    .orderBy(sql`tasks.due_time asc nulls last`)
    .orderBy('tasks.id')
    .execute();
  const leaves = await howTasksLeave(ctx, tasks);
  const goesAlone = (task: TaskView) => ['by_itself', 'approved'].includes(leaves(task)?.how ?? '');
  const asksPerson = (task: TaskView) =>
    task.state === 'needs_person' || ['needs_yes', 'by_hand'].includes(leaves(task)?.how ?? '');
  const first = tasks.slice(0, 3);
  const named = await actorsOf(ctx, ownersOf(first));
  return {
    from,
    to,
    tasks: tasks.length,
    by_itself: tasks.filter((task) => goesAlone(task) && task.state !== 'needs_person').length,
    faster_with_you: tasks.filter(asksPerson).length,
    first: first.map((task) => ({ ...showTask(task, named), leaves: leaves(task) })),
  };
}

export async function readQueue(ctx: ReadContext, input: QueueInput) {
  await mustBeThere(ctx, { product_id: input.product_id });
  const asked: Asked = {
    productId: input.product_id ?? ctx.productId,
    memberId: input.member_id ?? ctx.who.membership_id,
  };
  if (input.member_id !== undefined) {
    const member = await ctx.trx
      .selectFrom('memberships')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', input.member_id)
      .where('state', '=', 'active')
      .executeTakeFirst();
    if (member === undefined) throw refuse.notFound('member');
  }

  let query = selectTasks(ctx.trx, ctx.orgId)
    // What a person said yes to stays in sight until it is gone. What is held is not there at all.
    .where((eb) =>
      eb.or([
        eb('tasks.state', '=', 'needs_person'),
        eb.and([eb('tasks.state', '=', 'sending'), eb('tasks.queue_group', 'is not', null)]),
      ]),
    )
    .where((eb) => eb.or([eb('tasks.remind_at', 'is', null), eb('tasks.remind_at', '<=', ctx.now)]));
  if (asked.productId !== null) query = query.where('tasks.product_id', '=', asked.productId);
  if (asked.memberId !== null) {
    const { memberId } = asked;
    query = query.where((eb) =>
      eb.or([eb('tasks.owner_id', 'is', null), eb('tasks.owner_id', '=', memberId)]),
    );
  }
  const tasks = await query
    .orderBy('tasks.due_date')
    .orderBy(sql`tasks.window_ends_at asc nulls last`)
    .orderBy(sql`tasks.due_time asc nulls last`)
    .orderBy('tasks.id')
    .execute();

  const wanted = queueGroups.filter(({ key }) => input.group === undefined || key === input.group);
  const wants = (group: QueueGroup) => wanted.some(({ key }) => key === group);
  const approvals = await waitingApprovals(ctx, asked);
  const handoffs = await waitingHandoffs(ctx, asked);
  const shown = new Set(tasks.map(({ id }) => id));
  const named = await actorsOf(ctx, [
    ...ownersOf(tasks),
    ...handoffs.map((row) => ({ by: row.taken_by ?? row.assigned_to })),
  ]);
  const points = await pointsOf(ctx, tasks);
  const leaves = await howTasksLeave(ctx, tasks);

  const views = new Map<QueueGroup, QueueTask[]>(wanted.map(({ key }) => [key, []]));
  for (const task of tasks) {
    const group = task.queue_group as QueueGroup;
    const list = views.get(group);
    if (list === undefined) continue;
    const approval = approvals.find(({ task_id }) => task_id === task.id);
    const handoff = handoffs.find(({ task_id }) => task_id === task.id);
    if (group === 'post_by_hand') await tellConversation(ctx, task.opportunity_id);
    list.push({
      ...showTask(task, named),
      leaves: leaves(task),
      draft_kind: task.draft_kind,
      draft_state: task.draft_state as DraftState | null,
      points: points.get(task.draft_id ?? '') ?? [],
      pace_left: group === 'post_by_hand' ? await paceLeft(ctx, task) : null,
      approval: approval === undefined ? null : showApproval(approval),
      handoff: handoff === undefined ? null : showHandoff(handoff),
    });
  }

  const others: Record<QueueGroup, QueueOther[]> = { approve: [], post_by_hand: [], unblock: [] };
  if (wants('approve')) {
    others.approve = approvals
      .filter(
        ({ task_id, task_owner_id, task_remind_at }) =>
          task_id === null ||
          (!shown.has(task_id) &&
            (task_remind_at === null || task_remind_at <= ctx.now) &&
            (asked.memberId === null || task_owner_id === null || task_owner_id === asked.memberId)),
      )
      .map(
        (row): QueueOther => ({
          what: 'approval',
          id: row.id,
          title: row.draft_title || (sentences.get(row.operation) ?? row.operation),
          product_id: row.product_id,
          task_id: row.task_id,
          venue: placeOf(row),
          route: asRoute(row.route),
          minutes: minutesOf(row.task_minutes),
          text_tier: row.task_text_tier as TextTier | null,
          approval: showApproval(row),
        }),
      );
  }
  if (wants('unblock')) {
    others.unblock = [
      ...handoffs
        .filter(({ task_id }) => task_id === null || !shown.has(task_id))
        .map(
          (row): QueueOther => ({
            what: 'handoff',
            id: row.id,
            title: row.detail || 'A page in the browser asks for a person.',
            product_id: row.product_id,
            task_id: row.task_id,
            assigned_to: named({ by: row.taken_by ?? row.assigned_to }),
            minutes: minutesOf(row.task_minutes),
            route: asRoute(row.task_route),
            text_tier: row.task_text_tier as TextTier | null,
            handoff: showHandoff(row),
          }),
        ),
      ...(await gateQuestions(ctx, asked)),
      ...(await openQuestions(ctx, asked)),
    ];
  }

  const day = localTime(ctx.now, await zoneOf(ctx.trx, ctx.orgId)).date;
  return {
    day,
    member_id: asked.memberId,
    groups: wanted.map(({ key, label }) => ({
      key,
      name: label,
      optional: key !== 'approve',
      tasks: views.get(key) ?? [],
      others: others[key],
    })),
    week: await weekOfWork(ctx, asked.productId, day),
  };
}
