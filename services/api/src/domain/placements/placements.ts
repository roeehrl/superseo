/** A placement as the operations of every group answer it. Chapter 13 section 5.9, chapter 27 section 7. */

import { placementStateSchema } from '@superseo/api-contract/manifest/machines/placement';
import { type InputOf, type MainData, refuse, type Wire } from '@superseo/api-contract/ops';
import type contracts from '@superseo/api-contract/ops/main/placement';
import { placementCheckSchema, placementRouteSchema } from '@superseo/api-contract/ops/main/placement';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { mustBeThere } from '../../named.ts';
import { zoneOf } from '../release/slots.ts';
import { type Counts, countsOf } from './counts.ts';
import { findLink, showLink } from './links.ts';

export type ShownPlacement = Wire<MainData<'placement.list'>['items'][number]>;
type FullPlacement = Wire<MainData<'placement.get'>>;
type Summary = NonNullable<Wire<MainData<'placement.list'>['summary']>>;
type Reply = FullPlacement['replies'][number];
/** What `placement.list` filters by. `placement.export` takes the same, without the page. */
export type PlacementFilter = Omit<
  InputOf<(typeof contracts)['operations']['placement.list']>,
  'cursor' | 'limit'
>;

const mostReplies = 20;
const mostHistory = 100;

export const selectPlacements = (trx: Trx, orgId: string) =>
  trx
    .selectFrom('placements')
    .innerJoin('venues', 'venues.id', 'placements.venue_id')
    .leftJoin('products', (join) =>
      join
        .onRef('products.id', '=', 'placements.product_id')
        .onRef('products.org_id', '=', 'placements.org_id'),
    )
    .leftJoin('campaigns', (join) =>
      join
        .onRef('campaigns.id', '=', 'placements.campaign_id')
        .onRef('campaigns.org_id', '=', 'placements.org_id'),
    )
    .leftJoin('tasks', (join) =>
      join.onRef('tasks.id', '=', 'placements.task_id').onRef('tasks.org_id', '=', 'placements.org_id'),
    )
    .leftJoin('accounts', (join) =>
      join
        .onRef('accounts.id', '=', 'placements.account_id')
        .onRef('accounts.org_id', '=', 'placements.org_id'),
    )
    .leftJoin('draft_versions', (join) =>
      join
        .onRef('draft_versions.id', '=', 'placements.draft_version_id')
        .onRef('draft_versions.org_id', '=', 'placements.org_id'),
    )
    .leftJoin('drafts', (join) =>
      join
        .onRef('drafts.id', '=', 'draft_versions.draft_id')
        .onRef('drafts.org_id', '=', 'placements.org_id'),
    )
    .leftJoin('approvals', (join) =>
      join
        .onRef('approvals.id', '=', 'placements.approval_id')
        .onRef('approvals.org_id', '=', 'placements.org_id'),
    )
    .leftJoin('standing_approvals', (join) =>
      join
        .onRef('standing_approvals.id', '=', 'approvals.standing_approval_id')
        .onRef('standing_approvals.org_id', '=', 'placements.org_id'),
    )
    .leftJoin('links', (join) =>
      join.onRef('links.placement_id', '=', 'placements.id').onRef('links.org_id', '=', 'placements.org_id'),
    )
    .selectAll('placements')
    .select([
      'venues.name as venue_name',
      'venues.network as venue_network',
      'venues.community as venue_community',
      'products.name as product_name',
      'campaigns.name as campaign_name',
      'tasks.title as task_title',
      'tasks.kind as task_kind',
      'tasks.opportunity_id as opportunity_id',
      'accounts.handle as account_handle',
      'accounts.label as account_label',
      'drafts.id as draft_id',
      'drafts.title as draft_title',
      'drafts.kind as draft_kind',
      'draft_versions.version as draft_version',
      'standing_approvals.id as standing_id',
      'standing_approvals.kind as standing_kind',
      'links.id as link_id',
      'links.form as link_form',
      'links.tag as link_tag',
      'links.url as link_url',
    ])
    .where('placements.org_id', '=', orgId);

export type PlacementView = Awaited<
  ReturnType<ReturnType<typeof selectPlacements>['executeTakeFirstOrThrow']>
>;

/** The placement by its id, held for the change when `lock` is set. */
export async function findPlacement(ctx: ReadContext, id: string, lock = false): Promise<PlacementView> {
  const query = selectPlacements(ctx.trx, ctx.orgId).where('placements.id', '=', id);
  const placement = await (lock ? query.forUpdate('placements') : query).executeTakeFirst();
  if (placement === undefined) throw refuse.notFound('placement');
  ctx.inScope(placement.product_id);
  return placement;
}

const releasedAs = sql<string>`case
  when standing_approvals.id is not null then 'standing'
  when placements.approval_id is not null then 'item'
  when placements.route in ('by_hand', 'pull_request') then placements.route
  else 'open_form' end`;

/** The placements of a filter, in the product of the agent that asks. */
export async function filterPlacements(ctx: ReadContext, filter: PlacementFilter) {
  await mustBeThere(ctx, filter);
  const { product_id = ctx.productId } = filter;
  let query = selectPlacements(ctx.trx, ctx.orgId);
  if (product_id !== null) query = query.where('placements.product_id', '=', product_id);
  for (const name of ['venue_id', 'campaign_id', 'task_id', 'account_id', 'route'] as const) {
    const value = filter[name];
    if (value !== undefined) query = query.where(`placements.${name}`, '=', value);
  }
  const { network, states, released, standing_approval_id, posted_from, posted_to } = filter;
  if (network !== undefined) query = query.where('venues.network', '=', network);
  if (states !== undefined) query = query.where('placements.state', 'in', states);
  if (released !== undefined) query = query.where(releasedAs, '=', released);
  if (standing_approval_id !== undefined)
    query = query.where('standing_approvals.id', '=', standing_approval_id);
  if (posted_from !== undefined || posted_to !== undefined) {
    const zone = await zoneOf(ctx.trx, ctx.orgId);
    const day = sql<string>`(placements.posted_at at time zone ${zone})::date`;
    if (posted_from !== undefined) query = query.where(day, '>=', posted_from);
    if (posted_to !== undefined) query = query.where(day, '<=', posted_to);
  }
  return query;
}

const refsOf = (row: PlacementView): Record<'posted' | 'recorded' | 'verified', ActorRef> => ({
  posted: { by: row.posted_by },
  recorded: { by: row.recorded_by, via: row.recorded_via_login_id },
  verified: { by: row.verified_by_member, via: row.verified_via_login_id },
});

const ref = (id: string | null, name: string | null) => (id === null || name === null ? null : { id, name });
const wordsOf = (title: string | null): string | null => (title === '' ? null : title);

function releasedOf(row: PlacementView): ShownPlacement['released'] {
  const standing_approval =
    row.standing_id === null || row.standing_kind === null
      ? null
      : {
          id: row.standing_id,
          kind: row.standing_kind as NonNullable<ShownPlacement['released']['standing_approval']>['kind'],
        };
  const how =
    standing_approval !== null
      ? 'standing'
      : row.approval_id !== null
        ? 'item'
        : row.route === 'by_hand' || row.route === 'pull_request'
          ? row.route
          : 'open_form';
  return { how, approval_id: row.approval_id, standing_approval };
}

/** `counted` is given where the numbers of more than these rows were read already. */
export async function showPlacements(
  ctx: ReadContext,
  rows: readonly PlacementView[],
  counted?: (id: string) => Counts,
): Promise<(row: PlacementView) => ShownPlacement> {
  const counts =
    counted ??
    (await countsOf(
      ctx,
      rows.map(({ id }) => id),
    ));
  const named = await actorsOf(
    ctx,
    rows.map((row) => refsOf(row).posted),
  );
  return (row) => ({
    id: row.id,
    product: ref(row.product_id, row.product_name),
    campaign: ref(row.campaign_id, row.campaign_name),
    task_id: row.task_id,
    task_kind: row.task_kind as ShownPlacement['task_kind'],
    opportunity_id: row.opportunity_id,
    title: wordsOf(row.draft_title) ?? wordsOf(row.task_title),
    venue_id: row.venue_id,
    place: {
      id: row.venue_id,
      name: row.venue_name,
      network: row.venue_network,
      community: row.venue_community,
    },
    account:
      row.account_id === null || row.account_handle === null
        ? null
        : { id: row.account_id, handle: row.account_handle, label: row.account_label ?? '' },
    route: row.route as ShownPlacement['route'],
    url: row.url,
    is_shared_url: row.is_shared_url,
    parent_placement_id: row.parent_placement_id,
    is_promotional: row.is_promotional,
    posted_at: row.posted_at,
    posted_by: named(refsOf(row).posted),
    released: releasedOf(row),
    state: row.state as ShownPlacement['state'],
    verified_by: row.verified_by as ShownPlacement['verified_by'],
    live_verified_at: row.live_verified_at,
    last_checked_at: row.last_checked_at,
    next_check_at: row.next_check_at,
    differs_from_approved: row.differs_from_approved,
    removed:
      row.removed_at === null || row.state !== 'removed'
        ? null
        : {
            at: row.removed_at,
            by_whom: row.removed_by_whom,
            reason: row.removed_reason,
            rule: row.removed_rule,
          },
    pull_request:
      row.pr_number === null
        ? null
        : {
            number: row.pr_number,
            state: row.pr_state as NonNullable<ShownPlacement['pull_request']>['state'],
            closes_at: row.pr_close_at,
          },
    link_id: row.link_id,
    link:
      row.link_id === null || row.link_tag === null || row.link_url === null
        ? null
        : {
            id: row.link_id,
            form: row.link_form as NonNullable<ShownPlacement['link']>['form'],
            tag: row.link_tag,
            url: row.link_url,
          },
    ...counts(row.id),
  });
}

/** One placement as it is now, and the parameter of its screen. */
export async function placementNow(ctx: ReadContext, id: string): Promise<ShownPlacement> {
  const row = await findPlacement(ctx, id);
  ctx.show({ placement: id });
  return (await showPlacements(ctx, [row]))(row);
}

/** The newest of an account, for the page of that record. */
export async function newestPlacements(
  ctx: ReadContext,
  { account_id, limit }: { readonly account_id: string; readonly limit: number },
): Promise<ShownPlacement[]> {
  const rows = await (await filterPlacements(ctx, { account_id }))
    .orderBy('placements.posted_at', 'desc')
    .orderBy('placements.id', 'desc')
    .limit(limit)
    .execute();
  return rows.map(await showPlacements(ctx, rows));
}

type Counted = Pick<ShownPlacement, 'route' | 'state'> & { readonly id: string };

function addUp(rows: readonly Counted[], counts: (id: string) => Counts): Omit<Summary, 'routes'> {
  const inState = (state: string) => rows.filter((row) => row.state === state).length;
  const all = rows.map(({ id }) => counts(id));
  const clicks = all.flatMap(({ clicks: { value } }) => value ?? []);
  return {
    total: rows.length,
    recorded: inState('recorded'),
    live: inState('live'),
    not_found: inState('not_found'),
    removed: inState('removed'),
    clicks: clicks.length === 0 ? null : clicks.reduce((sum, value) => sum + value, 0),
    conversations: all.reduce((sum, { conversations }) => sum + conversations, 0),
  };
}

/** The whole filter in numbers, with those of every row in it. */
export async function summarize(ctx: ReadContext, filter: PlacementFilter) {
  const rows = (await (
    await filterPlacements(ctx, filter)
  )
    .clearSelect()
    .select(['placements.id', 'placements.route', 'placements.state'])
    .execute()) as Counted[];
  const counts = await countsOf(
    ctx,
    rows.map(({ id }) => id),
  );
  const routes = placementRouteSchema.options.flatMap((route) => {
    const found = rows.filter((row) => row.route === route);
    return found.length === 0 ? [] : [{ route, ...addUp(found, counts) }];
  });
  return { counts, summary: { ...addUp(rows, counts), routes } satisfies Summary };
}

/** What a listener or a person gave as evidence, as `placements.evidence` holds it. */
export const storedEvidenceSchema = z.object({
  url: z.string(),
  run_id: z.string().nullable().default(null),
  passage: z
    .object({ quote: z.string(), from: z.string(), source: z.string(), read_at: z.string() })
    .nullable()
    .default(null),
});

const replyFields = [
  'opportunities.id',
  'opportunities.placement_id',
  'opportunities.reply_kind',
  'opportunities.state',
  'opportunities.url',
  'opportunities.language',
  'opportunities.posted_at',
  'opportunities.seen_at',
  'opportunities.task_id',
  'opportunities.title',
  'opportunities.extract',
  'opportunities.author_handle',
] as const;

/** Every reply under a placement. The words go into `outside`, each under the address of its reply. */
export const selectAllReplies = (ctx: ReadContext) =>
  ctx.trx
    .selectFrom('opportunities')
    .innerJoin('placements', (join) =>
      join
        .onRef('placements.org_id', '=', 'opportunities.org_id')
        .onRef('placements.id', '=', 'opportunities.placement_id'),
    )
    .select(replyFields)
    .where('opportunities.org_id', '=', ctx.orgId)
    .where('opportunities.origin', '=', 'reply');

export const selectReplies = (ctx: ReadContext, placementId: string) =>
  selectAllReplies(ctx).where('opportunities.placement_id', '=', placementId);
export type ReplyRow = Awaited<ReturnType<ReturnType<typeof selectReplies>['executeTakeFirstOrThrow']>>;

export function showReply(ctx: ReadContext, row: ReplyRow): Reply {
  if (row.placement_id === null) throw new Error('A reply answers a placement');
  const text = [row.title, row.extract].filter((words) => words !== '').join('\n\n');
  if (text !== '')
    ctx.outside({ from: row.author_handle ?? 'unknown', source: row.url, read_at: row.seen_at, text });
  return {
    opportunity_id: row.id,
    placement_id: row.placement_id,
    kind: row.reply_kind as Reply['kind'],
    state: row.state as Reply['state'],
    url: row.url,
    language: row.language,
    posted_at: row.posted_at,
    seen_at: row.seen_at,
    task_id: row.task_id,
  };
}

async function textOf(ctx: ReadContext, row: PlacementView): Promise<FullPlacement['text']> {
  if (row.draft_version_id === null || row.draft_id === null || row.draft_version === null) return null;
  const { body, fields } = await ctx.trx
    .selectFrom('draft_versions')
    .select(['body', 'fields'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.draft_version_id)
    .executeTakeFirstOrThrow();
  return {
    draft_id: row.draft_id,
    version_id: row.draft_version_id,
    version: row.draft_version,
    kind: row.draft_kind as NonNullable<FullPlacement['text']>['kind'],
    body,
    fields: fields as Record<string, unknown> | null,
  };
}

export async function wholePlacement(ctx: ReadContext, row: PlacementView): Promise<FullPlacement> {
  const { trx, orgId } = ctx;
  const events = await trx
    .selectFrom('events')
    .select(['at', 'name', 'state_before', 'state_after', 'membership_id', 'login_id', 'run_id'])
    .where('org_id', '=', orgId)
    .where('record_kind', '=', 'placement')
    .where('record_id', '=', row.id)
    .orderBy('number', 'desc')
    .limit(mostHistory)
    .execute();
  const refOf = (event: (typeof events)[number]): ActorRef => ({
    by: event.membership_id,
    via: event.login_id,
    run: event.run_id,
  });
  const refs = refsOf(row);
  const named = await actorsOf(ctx, [refs.recorded, refs.verified, ...events.map(refOf)]);
  const stateOf = (value: string | null) => placementStateSchema.nullable().catch(null).parse(value);
  const evidence = row.evidence === null ? null : storedEvidenceSchema.parse(row.evidence);
  if (row.live_text !== null && row.live_text !== '')
    ctx.outside({
      from: row.account_handle ?? 'the page',
      source: row.url,
      read_at: row.last_checked_at ?? row.posted_at,
      text: row.live_text,
    });
  if (evidence?.passage != null)
    ctx.outside({
      from: evidence.passage.from,
      source: evidence.url,
      read_at: evidence.passage.read_at,
      text: evidence.passage.quote,
    });
  const replies = await selectReplies(ctx, row.id)
    .orderBy('seen_at', 'desc')
    .orderBy('id', 'desc')
    .limit(mostReplies)
    .execute();
  ctx.show({ placement: row.id });
  return {
    ...(await showPlacements(ctx, [row]))(row),
    text: await textOf(ctx, row),
    has_live_text: row.live_text !== null && row.live_text !== '',
    suggestion_distance: row.suggestion_distance === null ? null : Number(row.suggestion_distance),
    capture_id: row.capture,
    evidence: evidence === null ? null : { url: evidence.url, run_id: evidence.run_id },
    checks: z.array(placementCheckSchema).parse(row.checks),
    missed_checks: row.missed_checks,
    first_missed_at: row.first_missed_at,
    whole_link: row.link_id === null ? null : await showLink(ctx, await findLink(ctx, row.link_id)),
    replies: replies.map((reply) => showReply(ctx, reply)),
    replies_until: row.replies_until,
    recorded: { by: named(refs.recorded), at: row.created_at },
    verified:
      row.live_verified_at === null || row.verified_by_member === null
        ? null
        : { by: named(refs.verified), at: row.live_verified_at },
    history: events.map((event) => ({
      at: event.at,
      what: event.name,
      from: stateOf(event.state_before),
      to: stateOf(event.state_after),
      by: named(refOf(event)),
    })),
  };
}
