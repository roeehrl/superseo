/** Makes a task from a plan item, a conversation or what a person asked for. Chapter 21 section 4. */
import { type TaskKind, taskKind } from '@superseo/api-contract/manifest/task-kinds';
import type { InputOf } from '@superseo/api-contract/ops';
import { refuse } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/task';
import type { TaskGate } from '@superseo/api-contract/ops/main/task';
import type { ActsOn } from '@superseo/api-contract/ports';
import { json, type Opportunities, type PlanItems } from '@superseo/db';
import type { Selectable } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { raiseTask } from '../machines/raise-task.ts';
import { addTaskMechanismChecks } from '../metrics/mechanism-checks.ts';
import { actOf, follow } from '../release/desk.ts';
import { isInOwnThread, type Place, readPlace } from '../release/place.ts';
import { zoneOf } from '../release/slots.ts';
import { localTime } from '../release/zone.ts';
import { expectListing, listingKinds } from '../venues/listing-row.ts';
import { queueCheckOf } from '../venues/requests.ts';
import {
  assertGateRecords,
  gateOf,
  gateReason,
  lacksOf,
  missingLaunchGates,
  plannedGates,
  readGates,
  unmetOf,
} from './gates.ts';
import { campaignPaused, launchUnread } from './hold-reasons.ts';
import { waitsForReading } from './let-go.ts';
import { assertRecord } from './records.ts';
import { engineOf, kindAbout, routeOf, tierFor } from './resolve.ts';
import { assertDay, assertOwner, gateDeskOf, openStates } from './tasks.ts';

export type CreateInput = InputOf<(typeof contracts)['operations']['task.create']>;
type PlanItem = Selectable<PlanItems>;
type Opportunity = Selectable<Opportunities>;

async function itemOf(ctx: ReadContext, input: CreateInput): Promise<PlanItem | null> {
  if (input.plan_item_id === undefined) return null;
  const item = await ctx.trx
    .selectFrom('plan_items')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', input.plan_item_id)
    .where('product_id', '=', input.product_id)
    .executeTakeFirst();
  if (item === undefined) throw refuse.notFound('plan item');
  return item;
}

async function opportunityOf(ctx: ReadContext, input: CreateInput): Promise<Opportunity | null> {
  if (input.opportunity_id === undefined) return null;
  const found = await ctx.trx
    .selectFrom('opportunities')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', input.opportunity_id)
    .where('product_id', '=', input.product_id)
    .executeTakeFirst();
  if (found === undefined) throw refuse.notFound('conversation');
  return found;
}

/** What it is about, for the autonomy table: also where the plan item or the conversation names the place. */
export async function createActsOn(ctx: ReadContext, input: CreateInput): Promise<ActsOn> {
  const item = await itemOf(ctx, input);
  const opportunity = await opportunityOf(ctx, input);
  return {
    product_id: input.product_id,
    venue_id: input.venue_id ?? item?.venue_id ?? opportunity?.venue_id ?? null,
    account_id: input.account_id ?? null,
    record:
      opportunity !== null
        ? { kind: 'opportunity', id: opportunity.id }
        : item !== null
          ? { kind: 'plan_item', id: item.id }
          : (input.record ?? null),
  };
}

export function assertItem(item: PlanItem): void {
  if (item.state === 'proposed')
    throw refuse.state('proposed', 'It waits for its yes, and has no task before that.', 'plan.item_accept');
  if (item.state === 'disputed' || item.state === 'withdrawn')
    throw refuse.state(item.state, 'Work on it starts again once it is accepted.', 'plan.item_accept');
  if (item.state === 'done') throw refuse.state('done', 'Its work was finished.');
}

export async function assertFree(ctx: ReadContext, opportunity: Opportunity): Promise<void> {
  if (opportunity.state !== 'new' && opportunity.state !== 'queued')
    throw refuse.state(opportunity.state, 'Only a conversation that is new or queued gets a task.');
  const open = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('opportunity_id', '=', opportunity.id)
    .where('state', 'in', [...openStates])
    .limit(1)
    .executeTakeFirst();
  if (open !== undefined)
    throw refuse.state('queued', `The task ${open.id} answers this conversation.`, 'task.get');
}

/** What the account would do. Chapter 13 section 5.5, chapter 21 section 13. */
export interface AccountUse {
  readonly answers: boolean;
  /** The task is a post of the product's own. */
  readonly promotes: boolean;
}

export async function assertAccount(
  ctx: ReadContext,
  id: string,
  place: Place | null,
  { answers, promotes }: AccountUse,
): Promise<void> {
  const account = await ctx.trx
    .selectFrom('accounts')
    .innerJoin('venues', 'venues.id', 'accounts.venue_id')
    .select([
      'accounts.handle',
      'accounts.standing',
      'accounts.paused_at',
      'accounts.removed_at',
      'venues.network',
    ])
    .where('accounts.org_id', '=', ctx.orgId)
    .where('accounts.id', '=', id)
    .executeTakeFirst();
  if (account === undefined || account.removed_at !== null) throw refuse.notFound('account');
  if (account.paused_at !== null)
    throw refuse.paused(`The account ${account.handle} is paused.`, { operation: 'account.resume' });
  if (answers && (account.standing === 'limited' || account.standing === 'restricted'))
    throw refuse.state(
      account.standing,
      `The account ${account.handle} answers nobody until it is well again.`,
    );
  if (promotes && account.standing === 'restricted')
    throw refuse.state('restricted', `The account ${account.handle} posts nothing of its own now.`);
  if (place !== null && place.network !== account.network)
    throw refuse.invalid(
      'account_id',
      `This is an account on ${account.network}, and the place is on ${place.network}.`,
    );
}

/** Answers its state: a paused campaign takes new work, which is held until it goes on (21 section 5). */
export async function assertCampaign(ctx: ReadContext, id: string, productId: string): Promise<string> {
  const campaign = await ctx.trx
    .selectFrom('campaigns')
    .select('state')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('product_id', '=', productId)
    .executeTakeFirst();
  if (campaign === undefined) throw refuse.notFound('campaign');
  if (campaign.state === 'finished' || campaign.state === 'discarded')
    throw refuse.state(campaign.state, 'It takes no new work.');
  return campaign.state;
}

/** Answers the day of the task that is followed, while it is still to be done. Null: it is done. */
export async function assertBefore(ctx: ReadContext, id: string, productId: string) {
  const before = await ctx.trx
    .selectFrom('tasks')
    .select(['title', 'state', 'due_date'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('product_id', '=', productId)
    .executeTakeFirst();
  if (before === undefined) throw refuse.notFound('task');
  if (['skipped', 'not_posted', 'cancelled'].includes(before.state))
    throw refuse.state(
      before.state,
      `"${before.title}" will not be done, so nothing can follow it.`,
      'task.reopen',
    );
  return before.state === 'done' ? null : { title: before.title, due_date: before.due_date };
}

/** A task that follows another is not due before it. */
export function assertFollows(day: string, before: { readonly title: string; readonly due_date: string }) {
  if (day < before.due_date)
    throw refuse.invalid('due_date', `It follows "${before.title}", which is due on ${before.due_date}.`);
}

/** Posts of the product's own. A comment that only takes part names no product. */
const promotionalKinds: ReadonlySet<string> = new Set<TaskKind>([
  'communities.community_post',
  'communities.launch_post',
  'communities.directory_submission',
]);
export const isPromotional = (kind: string): boolean => promotionalKinds.has(kind);

/** What an agent asked for twice, in the same words and about the same record, is one task. */
async function sameAsked(ctx: ReadContext, input: CreateInput, kind: string): Promise<string | null> {
  const { group, record, title } = input;
  if (group === undefined || record === undefined || title === undefined) return null;
  const open = await ctx.trx
    .selectFrom('tasks')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', input.product_id)
    .where('record_kind', '=', record.kind)
    .where('record_id', '=', record.id)
    .where('kind', '=', kind)
    .where('title', '=', title)
    .where('state', 'in', [...openStates])
    .limit(1)
    .executeTakeFirst();
  return open?.id ?? null;
}

/** A page that a person marked to be left alone gets no work that would change it. Chapter 09 section 3. */
async function assertMayChange(ctx: ReadContext, id: string): Promise<void> {
  const page = await ctx.trx
    .selectFrom('site_pages')
    .select('url')
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('left_alone', '=', true)
    .executeTakeFirst();
  if (page !== undefined)
    throw refuse.state('to be left alone', `${page.url} is marked so.`, 'source.page_update');
}

/**
 * A finding with a task is queued, and names it (09 section 5.1, step 5). The task that it named before stays on it
 * while that is still to be done. Only an audit that passes it says that it is fixed.
 */
async function queueFinding(ctx: WriteContext, id: string, task_id: string): Promise<void> {
  const queued = await follow(actOf(ctx.port), 'audit_findings', id, {
    from: ['open'],
    to: 'task_queued',
    set: { task_id },
  });
  if (queued !== null) return;
  await ctx.trx
    .updateTable('audit_findings')
    .set({ task_id })
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .where('state', '=', 'task_queued')
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('tasks as t')
            .select('t.id')
            .whereRef('t.org_id', '=', 'audit_findings.org_id')
            .whereRef('t.id', '=', 'audit_findings.task_id')
            .where('t.state', 'in', [...openStates]),
        ),
      ),
    )
    .execute();
}

/** Answers the id of the task. */
export async function createTask(ctx: WriteContext, input: CreateInput): Promise<string> {
  const product = await ctx.trx
    .selectFrom('products')
    .select(['name', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', input.product_id)
    .executeTakeFirst();
  if (product === undefined) throw refuse.notFound('product');
  if (product.state === 'archived') throw refuse.state('archived', 'It takes no new work.');

  const item = await itemOf(ctx, input);
  const opportunity = await opportunityOf(ctx, input);
  if (item !== null) assertItem(item);
  if (opportunity !== null) await assertFree(ctx, opportunity);

  const named = input.kind ?? (opportunity === null ? undefined : 'communities.community_reply');
  if (named === undefined) throw refuse.invalid('kind', 'Say what kind of work it is.');
  const kind = named === 'other' ? await kindAbout(ctx.trx, ctx.orgId, input.record) : named;
  const same = await sameAsked(ctx, input, kind);
  if (same !== null) {
    ctx.unchanged();
    return same;
  }

  const venue_id = input.venue_id ?? item?.venue_id ?? opportunity?.venue_id ?? null;
  const place = venue_id === null ? null : await readPlace(ctx.trx, ctx.orgId, venue_id);
  if (venue_id !== null && place === null) throw refuse.notFound('place');
  if (isPromotional(kind) && place?.self_promotion === 'banned') {
    throw refuse.guardrail('rulebook', `${place.name} bans self-promotion.`);
  }
  const answers = opportunity !== null || kind.endsWith('_reply');
  const account_id = input.account_id ?? null;
  if (account_id !== null)
    await assertAccount(ctx, account_id, place, {
      answers,
      promotes: isPromotional(kind),
    });
  if (input.record !== undefined) await assertRecord(ctx, input.record, input.product_id);
  const campaign_id = input.campaign_id ?? item?.campaign_id ?? null;
  const isPaused =
    campaign_id !== null && (await assertCampaign(ctx, campaign_id, input.product_id)) === 'paused';
  const before =
    input.after_task_id === undefined ? null : await assertBefore(ctx, input.after_task_id, input.product_id);
  if (input.owner_id !== undefined) await assertOwner(ctx, input.owner_id);

  const title =
    input.title ?? item?.title ?? (place === null ? undefined : `Answer a conversation in ${place.name}`);
  if (title === undefined) throw refuse.invalid('title', 'Say in a few words what is to be done.');
  const why = input.why ?? (item === null ? '' : item.reasoning || item.detail);
  if (why === '') throw refuse.invalid('why', 'Say why it is worth doing.');

  const { routes, minutes, queue_groups } = taskKind(kind);
  if (input.route !== undefined && routes.length > 0 && !routes.includes(input.route))
    throw refuse.invalid('route', `This kind of work goes out by ${routes.join(' or ')}.`);
  if (input.group !== undefined && input.kind !== 'other' && !queue_groups.includes(input.group))
    throw refuse.invalid('group', `This kind of work waits in ${queue_groups.join(' or ')}.`);
  const route = routeOf({
    kind,
    given: input.route,
    planned: item?.route ?? null,
    found: opportunity?.route ?? null,
    place,
    answers,
    account_id,
  });
  if (route === null && opportunity !== null)
    throw refuse.state('closed to answers', `${place?.name} takes no answer from the platform or by hand.`);

  if (route === 'pull_request' && input.record?.kind === 'site_page')
    await assertMayChange(ctx, input.record.id);

  const gates: TaskGate[] = [];
  for (const [index, gate] of input.gates.entries()) {
    const lack = lacksOf(gate);
    if (lack !== null) throw refuse.invalid(`gates.${index}`, lack);
    gates.push(gateOf(ctx.ids, gate));
  }
  if (item !== null) gates.push(...plannedGates(ctx.ids, item));
  if (kind === 'communities.launch_post' && place !== null)
    gates.push(...missingLaunchGates(ctx.ids, place.network, gates));

  const desk = await gateDeskOf(ctx);
  await assertGateRecords(desk, input.product_id, gates);
  if (input.due_date !== undefined) {
    assertDay(input.due_date, desk.today, gates);
    if (before !== null) assertFollows(input.due_date, before);
  }
  const opens = gates.flatMap(({ key, opens_on }) => (key === 'date' && opens_on !== null ? [opens_on] : []));
  const first = [desk.today, ...opens, ...(before === null ? [] : [before.due_date])];
  const due_date = input.due_date ?? first.toSorted().at(-1) ?? desk.today;
  const window = input.window_ends_at ?? opportunity?.stale_at ?? null;
  if (window !== null) {
    const ends = new Date(window);
    if (ends <= ctx.now) throw refuse.state('over', 'The window of the conversation has passed.');
    if (due_date > localTime(ends, await zoneOf(ctx.trx, ctx.orgId)).date)
      throw refuse.invalid('due_date', `The window ends on ${ends.toISOString().slice(0, 10)}.`);
  }

  const language = input.language ?? opportunity?.language ?? null;
  const checked = await readGates(
    desk,
    {
      id: null,
      product_id: input.product_id,
      campaign_id,
      account_id,
      venue_id,
      language,
      record_kind: input.record?.kind ?? null,
      record_id: input.record?.id ?? null,
    },
    gates,
  );
  const unmet = unmetOf(checked);
  // Nobody is asked for work that cannot go on yet: with a gate that is not met it is held, whatever group it
  // was to wait in (13 section 5.11). The same holds for the work of a paused campaign.
  const isUnread = await waitsForReading(ctx, { kind, venue_id, due_date });
  const held_reason = isPaused
    ? campaignPaused
    : unmet.length > 0
      ? gateReason(unmet)
      : isUnread
        ? launchUnread
        : null;
  const group = held_reason === null ? input.group : undefined;
  const { id } = await ctx.trx
    .insertInto('tasks')
    .values({
      org_id: ctx.orgId,
      product_id: input.product_id,
      campaign_id,
      plan_item_id: item?.id ?? null,
      opportunity_id: opportunity?.id ?? null,
      venue_id,
      account_id,
      after_task_id: input.after_task_id ?? null,
      record_kind: input.record?.kind ?? null,
      record_id: input.record?.id ?? null,
      kind,
      engine: engineOf(kind),
      title,
      reason: why,
      note: input.note ?? null,
      language,
      route,
      text_tier: tierFor({
        kind,
        given: input.text_tier,
        planned: item?.text_tier ?? null,
        place,
        answers,
        account_id,
        in_own_channel:
          opportunity === null
            ? !answers
            : await isInOwnThread(ctx.trx, ctx.orgId, { url: opportunity.url, account_id }),
      }),
      minutes: input.minutes ?? (item?.effort_minutes || (minutes?.max ?? 0)),
      due_date,
      due_time: input.due_time ?? null,
      window_ends_at: window,
      owner_id: input.owner_id ?? null,
      gates: json(checked),
      gates_checked_at: checked.length === 0 ? null : ctx.now,
      created_by: ctx.who.membership_id,
      created_via_login_id: ctx.who.login_id,
      run_id: ctx.who.run_id,
      // While a gate holds it, the row still says where it goes afterwards.
      queue_group: input.group ?? null,
      ...(group === undefined ? {} : { state: 'needs_person', needs_person_at: ctx.now }),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  ctx.record({ kind: 'task', id, name: title, product_id: input.product_id });

  if (group === undefined) {
    await ctx.created({ table: 'tasks', id, state: 'scheduled', product_id: input.product_id });
    if (held_reason !== null) {
      await follow(actOf(ctx.port), 'tasks', id, {
        from: ['scheduled'],
        to: 'held',
        set: { held_reason },
        event: 'task.held',
      });
    }
  } else {
    // A person is asked at once. It is the way in that the timers of the machines take too.
    await addTaskMechanismChecks(ctx.port, {
      id,
      product_id: input.product_id,
      kind,
      plan_item_id: item?.id ?? null,
      venue_id,
      due_date,
    });
    for (const name of ['task.created', 'task.needs_person'] as const) {
      await ctx.emit({
        name,
        record: { kind: 'task', id },
        product_id: input.product_id,
        state_after: 'needs_person',
      });
    }
  }

  if (isUnread && venue_id !== null) await queueCheckOf(ctx, venue_id, 'launch');
  if (
    place?.rules_source === 'third_party' &&
    venue_id !== null &&
    [
      'communities.community_post',
      'communities.launch_post',
      'communities.community_reply',
      'communities.thread_reply',
    ].includes(kind)
  ) {
    const existing = await ctx.trx
      .selectFrom('placements')
      .select('id')
      .where('org_id', '=', ctx.orgId)
      .where('venue_id', '=', venue_id)
      .limit(1)
      .executeTakeFirst();
    if (existing === undefined) {
      await raiseTask(ctx.port, {
        product_id: input.product_id,
        kind: 'communities.venue_review',
        title: `Read and paste the rules of ${place.name}`,
        reason: `The rulebook entry for ${place.name} comes from a third party. Verify the sidebar rules before the first post.`,
        record: { kind: 'venue', id: venue_id },
      });
    }
  }
  const listing = listingKinds[kind];
  if (listing !== undefined && venue_id !== null) {
    await expectListing(ctx, { product_id: input.product_id, venue_id, kind: listing });
  }
  if (input.record?.kind === 'audit_finding') await queueFinding(ctx, input.record.id, id);

  // The first task of an accepted item starts it, and a conversation with a task is queued.
  const act = actOf(ctx.port);
  if (item?.state === 'accepted')
    await follow(act, 'plan_items', item.id, {
      from: ['accepted'],
      to: 'running',
      event: 'plan_item.started',
    });
  if (opportunity !== null) {
    await ctx.trx
      .updateTable('opportunities')
      .set({ task_id: id })
      .where('org_id', '=', ctx.orgId)
      .where('id', '=', opportunity.id)
      .execute();
    await follow(act, 'opportunities', opportunity.id, {
      from: ['new'],
      to: 'queued',
      event: 'opportunity.queued',
    });
  }
  return id;
}
