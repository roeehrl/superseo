/** Everything a person needs to do one task: `task.get`. */
import { postingRouteSchema } from '@superseo/api-contract/manifest/guardrails';
import type { DraftState } from '@superseo/api-contract/manifest/machines/draft';
import type { OpportunityState } from '@superseo/api-contract/manifest/machines/opportunity';
import { taskStateSchema } from '@superseo/api-contract/manifest/machines/task';
import type { Wire } from '@superseo/api-contract/ops';
import type { placeRulesSchema, taskFullSchema } from '@superseo/api-contract/ops/main/task';
import { disclosureShape, venueRuleShape } from '@superseo/guardrails/shapes';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { readPlace } from '../release/place.ts';
import { labelChangesOf } from '../sources/repository-writes.ts';
import { afterOf, stepsOf } from './by-hand.ts';
import { storedGates } from './gates.ts';
import { ownersOf, showTask, type TaskView } from './tasks.ts';

const mostHistory = 100;

type PlaceRules = Omit<z.output<typeof placeRulesSchema>, 'verified_at'> & {
  readonly verified_at: Date | null;
};
type FullTask = Wire<z.output<typeof taskFullSchema>>;

/** In words. An entry that only says whether it is needed is told so. */
function disclosed(value: unknown): string | null {
  const read = disclosureShape.safeParse(value);
  if (!read.success) return null;
  return read.data.how ?? (read.data.required ? 'It is required.' : 'It is not required.');
}

export async function rulesOfPlace(ctx: ReadContext, venueId: string): Promise<PlaceRules | null> {
  const place = await readPlace(ctx.trx, ctx.orgId, venueId);
  if (place === null) return null;
  const entry = await ctx.trx
    .selectFrom('venues')
    .select([
      'url',
      'tier_reason',
      'self_promotion',
      'disclosure_maker',
      'disclosure_ai',
      'rules',
      'works_there',
      'gets_removed',
      'title_form',
      'links_max',
      'last_verified_at',
    ])
    .where('id', '=', venueId)
    .executeTakeFirstOrThrow();
  return {
    id: place.id,
    name: place.name,
    network: place.network,
    community: place.community,
    url: entry.url,
    text_tier: place.text_tier,
    tier_reason: entry.tier_reason,
    post_route: postingRouteSchema.parse(place.post_route),
    reply_route: postingRouteSchema.parse(place.reply_route),
    self_promotion: entry.self_promotion as PlaceRules['self_promotion'],
    disclosure: { maker: disclosed(entry.disclosure_maker), ai: disclosed(entry.disclosure_ai) },
    rules: z
      .array(z.unknown())
      .parse(entry.rules)
      .flatMap((value) => {
        const rule = venueRuleShape.safeParse(value);
        if (!rule.success) return [];
        return typeof rule.data === 'string'
          ? [{ text: rule.data, source_url: null }]
          : [{ text: rule.data.text, source_url: rule.data.source_url ?? null }];
      }),
    works_there: entry.works_there,
    gets_removed: entry.gets_removed,
    title_form: entry.title_form,
    links_max: entry.links_max,
    paused: place.paused,
    verified_at: entry.last_verified_at,
  };
}

async function draftOf(ctx: ReadContext, id: string | null): Promise<FullTask['draft']> {
  if (id === null) return null;
  const draft = await ctx.trx
    .selectFrom('drafts')
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom('draft_versions')
          .select(['draft_versions.version', 'draft_versions.check_state'])
          .whereRef('draft_versions.org_id', '=', 'drafts.org_id')
          .whereRef('draft_versions.draft_id', '=', 'drafts.id')
          .orderBy('draft_versions.version', 'desc')
          .limit(1)
          .as('newest'),
      (join) => join.onTrue(),
    )
    .select([
      'drafts.id',
      'drafts.kind',
      'drafts.title',
      'drafts.state',
      'newest.version',
      'newest.check_state',
    ])
    .where('drafts.org_id', '=', ctx.orgId)
    .where('drafts.id', '=', id)
    .executeTakeFirstOrThrow();
  return {
    ...draft,
    kind: draft.kind as 'text' | 'brief',
    state: draft.state as DraftState,
    check_state: draft.check_state as NonNullable<FullTask['draft']>['check_state'],
  };
}

/** The words of the conversation go into `outside`. The rest is what the platform found out about it. */
export async function tellConversation(
  ctx: ReadContext,
  id: string | null,
): Promise<FullTask['opportunity']> {
  if (id === null) return null;
  const found = await ctx.trx
    .selectFrom('opportunities')
    .select([
      'id',
      'url',
      'state',
      'fit',
      'posted_at',
      'stale_at',
      'title',
      'extract',
      'author_handle',
      'seen_at',
    ])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirst();
  if (found === undefined) return null;
  const { title, extract, author_handle, seen_at, fit, state, ...rest } = found;
  const text = [title, extract].filter((words) => words !== '').join('\n\n');
  if (text !== '') {
    ctx.outside({ from: author_handle ?? 'unknown', source: found.url, read_at: seen_at, text });
  }
  return {
    ...rest,
    state: state as OpportunityState,
    // The rubric gives 0 to 1, and a person reads 0 to 100. Chapter 13 section 5.1.
    fit: fit === null ? null : Math.round(Number(fit) * 100),
  };
}

export async function wholeTask(ctx: ReadContext, task: TaskView): Promise<FullTask> {
  const events = await ctx.trx
    .selectFrom('events')
    .select(['at', 'name', 'state_before', 'state_after', 'membership_id', 'login_id', 'run_id'])
    .where('org_id', '=', ctx.orgId)
    .where('record_kind', '=', 'task')
    .where('record_id', '=', task.id)
    .orderBy('number', 'desc')
    .limit(mostHistory)
    .execute();
  const createdBy: ActorRef = {
    by: task.created_by,
    via: task.created_via_login_id,
    run: task.run_id,
  };
  const completedBy: ActorRef = { by: task.completed_by, via: task.completed_via_login_id };
  const refOf = (event: (typeof events)[number]): ActorRef => ({
    by: event.membership_id,
    via: event.login_id,
    run: event.run_id,
  });
  const named = await actorsOf(ctx, [...ownersOf([task]), createdBy, completedBy, ...events.map(refOf)]);
  const place = task.venue_id === null ? null : await rulesOfPlace(ctx, task.venue_id);
  const labels = labelChangesOf(task);
  const stateOf = (value: string | null) => taskStateSchema.nullable().catch(null).parse(value);
  return {
    ...showTask(task, named),
    note: task.note,
    gates: storedGates(task.gates),
    gates_checked_at: task.gates_checked_at,
    place,
    draft: await draftOf(ctx, task.draft_id),
    ...(labels === null
      ? {}
      : { labels: { state: task.labels_state as 'queued' | 'done' | 'refused', issues: labels.issues } }),
    opportunity: await tellConversation(ctx, task.opportunity_id),
    steps: await stepsOf(ctx, task, place),
    after: await afterOf(ctx, task),
    handoff_tries: task.handoff_tries,
    closed_reason: task.skip_reason ?? task.cancel_reason ?? task.not_posted_reason,
    proof: task.proof as Record<string, unknown> | null,
    created: { by: named(createdBy), at: task.created_at },
    completed:
      task.completed_at === null || task.state !== 'done'
        ? null
        : { by: named(completedBy), at: task.completed_at },
    history: events.map((event) => ({
      at: event.at,
      what: event.name,
      from: stateOf(event.state_before),
      to: stateOf(event.state_after),
      by: named(refOf(event)),
    })),
  };
}
