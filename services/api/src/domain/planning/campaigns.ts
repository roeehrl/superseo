/** A campaign as every operation answers it. Chapter 07 section 2, chapter 18a section 9.4. */
import type { CampaignState } from '@superseo/api-contract/manifest/machines/campaign';
import type { PlanItemState } from '@superseo/api-contract/manifest/machines/plan_item';
import type { RevisionState } from '@superseo/api-contract/manifest/machines/revision';
import type { TaskState } from '@superseo/api-contract/manifest/machines/task';
import type { StandingKind } from '@superseo/api-contract/manifest/standing-kinds';
import type { TaskRoute } from '@superseo/api-contract/manifest/task-kinds';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type { AudienceState } from '@superseo/api-contract/ops/main/audience';
import type { Campaign, CampaignFull, campaignVenueSchema } from '@superseo/api-contract/ops/main/campaign';
import type { WaitsBecause } from '@superseo/api-contract/ops/main/plan';
import type { Campaigns } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { decisionConditions, fitsBudgets, placesAreConnected } from '../machines/conditions.ts';
import { countsOf } from '../placements/counts.ts';
import { showAudience } from '../products/index.ts';
import { readShownBudgets } from '../runs/budgets.ts';
import { openStates } from '../tasks_drafts/tasks.ts';
import { changesSince } from '../venues/entry.ts';
import { placesOf, refOf } from '../venues/index.ts';
import { byIds } from './names.ts';
import { proposerOf } from './run.ts';
import { showWaiting } from './waiting.ts';

export type CampaignRow = Selectable<Campaigns>;
export type ShownCampaign = Wire<Campaign>;
export type ShownCampaignFull = Wire<CampaignFull>;

const usedVenueSchema = z.strictObject({ venue_id: z.uuid(), account_id: z.uuid().nullable().default(null) });
export type UsedVenue = z.output<typeof usedVenueSchema>;
/** `campaigns.venues`: each place with the account that is used there. */
export const venuesOf = (row: Pick<CampaignRow, 'venues'>): UsedVenue[] =>
  z.array(usedVenueSchema).parse(row.venues);

/** How the event and the audit row name it. */
export const aboutCampaign = (row: Pick<CampaignRow, 'id' | 'name' | 'product_id'>) => ({
  kind: 'campaign',
  id: row.id,
  name: row.name,
  product_id: row.product_id,
});

/** The row, for a caller who may see its product. A change locks it. */
export async function findCampaign(ctx: ReadContext, id: string, lock = false): Promise<CampaignRow> {
  const query = ctx.trx
    .selectFrom('campaigns')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  const row = await (lock ? query.forUpdate() : query).executeTakeFirst();
  if (row === undefined) throw refuse.notFound('campaign');
  ctx.inScope(row.product_id);
  ctx.show({ campaign: row.id });
  return row;
}

/** Why no default is taken for a campaign that waits. Chapter 21 section 26. */
async function whyCampaignWaits(ctx: ReadContext, row: CampaignRow): Promise<WaitsBecause[]> {
  const { product_id, audience_id } = row;
  const venues = venuesOf(row);
  if (await decisionConditions.campaign(ctx, { id: row.id, product_id, audience_id, venues })) return [];
  const fits = await fitsBudgets(ctx, { productId: product_id, campaignId: row.id });
  const connected = await placesAreConnected(ctx, venues);
  return [
    ...(fits ? [] : (['over_budget'] as const)),
    ...(connected ? [] : (['new_connection'] as const)),
    // The condition has three parts, and the other two hold.
    ...(fits && connected ? (['audience_waits'] as const) : []),
  ];
}

const isOpen = sql<boolean>`t.state in (${sql.join([...openStates])})`;

interface TaskFigures {
  readonly campaign_id: string;
  readonly total: number;
  readonly open: number;
  readonly done: number;
  readonly needs_person: number;
}
interface NextTask {
  readonly campaign_id: string;
  readonly task_id: string;
  readonly title: string;
  readonly due_date: string;
  readonly state: string;
  readonly route: string | null;
}

async function tasksOf(ctx: ReadContext, ids: string[]) {
  const counted = await sql<TaskFigures>`
    select t.campaign_id, count(*)::int as total, (count(*) filter (where ${isOpen}))::int as open,
      (count(*) filter (where t.state = 'done'))::int as done,
      (count(*) filter (where t.state = 'needs_person'))::int as needs_person
    from tasks t where t.org_id = ${ctx.orgId} and t.campaign_id = any(${ids}::uuid[])
    group by t.campaign_id`.execute(ctx.trx);
  const next = await sql<NextTask>`
    select distinct on (t.campaign_id) t.campaign_id, t.id as task_id, t.title, t.due_date::text as due_date,
      t.state, t.route
    from tasks t where t.org_id = ${ctx.orgId} and t.campaign_id = any(${ids}::uuid[]) and ${isOpen}
    order by t.campaign_id, t.due_date, t.due_time nulls last, t.id`.execute(ctx.trx);
  return {
    counts: new Map(counted.rows.map(({ campaign_id, ...row }) => [campaign_id, row])),
    next: new Map(next.rows.map(({ campaign_id, ...row }) => [campaign_id, row])),
  };
}

type Results = Omit<ShownCampaign['results'], 'first_due_on'>;

/** What the placements of each campaign brought. A number that nothing counts is no zero (15 section 4). */
async function resultsOf(ctx: ReadContext, ids: string[]): Promise<(id: string) => Results> {
  const placements = await ctx.trx
    .selectFrom('placements')
    .select(['id', 'campaign_id', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', 'in', ids)
    .execute();
  const counts = await countsOf(
    ctx,
    placements.map(({ id }) => id),
  );
  return (campaignId) => {
    const own = placements.filter(({ campaign_id }) => campaign_id === campaignId);
    const each = own.map(({ id }) => counts(id));
    const values = each.flatMap(({ clicks }) => (clicks.value === null ? [] : [clicks.value]));
    const isUnconnected = each.some(({ clicks }) => clicks.why_none === 'not_connected');
    return {
      placements: own.length,
      placements_live: own.filter(({ state }) => state === 'live').length,
      clicks: {
        value: values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0),
        why_none:
          values.length > 0
            ? null
            : own.length === 0
              ? 'no_placement'
              : isUnconnected
                ? 'not_connected'
                : 'no_link',
        not_counted: each.length - values.length,
      },
      conversations: each.reduce((sum, { conversations }) => sum + conversations, 0),
    };
  };
}

async function openRevisions(ctx: ReadContext, ids: string[]) {
  const rows = await ctx.trx
    .selectFrom('revisions')
    .select(['campaign_id', sql<number>`count(*)::int`.as('open')])
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', 'in', ids)
    .where('state', 'in', ['proposed', 'in_discussion'])
    .groupBy('campaign_id')
    .execute();
  return new Map(rows.map(({ campaign_id, open }) => [campaign_id, open]));
}

async function singleSequences(ctx: ReadContext, ids: string[]) {
  const rows = await ctx.trx
    .selectFrom('sequences')
    .select(['campaign_id', 'id'])
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', 'in', ids)
    .execute();
  const byCampaign = new Map<string, string[]>();
  for (const row of rows) {
    if (row.campaign_id === null) continue;
    const list = byCampaign.get(row.campaign_id) ?? [];
    list.push(row.id);
    byCampaign.set(row.campaign_id, list);
  }
  return new Map(
    [...byCampaign.entries()].map(([campaignId, sequenceIds]) => [
      campaignId,
      sequenceIds.length === 1 ? (sequenceIds[0] ?? null) : null,
    ]),
  );
}

const confirmerOf = (row: CampaignRow): ActorRef => ({
  by: row.confirmed_by,
  via: row.confirmed_via_login_id,
});
const pauserOf = (row: CampaignRow): ActorRef => ({ by: row.paused_by, via: row.paused_via_login_id });
const discarderOf = (row: CampaignRow): ActorRef => ({
  by: row.discarded_by,
  via: row.discarded_via_login_id,
});

export async function showCampaigns(ctx: ReadContext, rows: readonly CampaignRow[]) {
  if (rows.length === 0) return [];
  const ids = rows.map(({ id }) => id);
  const audiences = await byIds(
    rows.map(({ audience_id }) => audience_id),
    (wanted) =>
      ctx.trx
        .selectFrom('audiences')
        .select(['id', 'name', 'state'])
        .where('org_id', '=', ctx.orgId)
        .where('id', 'in', wanted)
        .execute(),
  );
  const venues = await byIds(
    rows.flatMap((row) => venuesOf(row).map(({ venue_id }) => venue_id)),
    (wanted) =>
      ctx.trx
        .selectFrom('venues')
        .select(['id', 'name', 'network', 'community'])
        .where('id', 'in', wanted)
        .execute(),
  );
  const tasks = await tasksOf(ctx, ids);
  const results = await resultsOf(ctx, ids);
  const revisions = await openRevisions(ctx, ids);
  const sequences = await singleSequences(ctx, ids);
  const named = await actorsOf(
    ctx,
    rows.flatMap((row) => [proposerOf(row), confirmerOf(row), pauserOf(row), discarderOf(row)]),
  );
  const act = (ref: ActorRef, at: Date | null) => (at === null ? null : { by: named(ref), at });

  const shown: ShownCampaign[] = [];
  for (const row of rows) {
    const audience = audiences.get(row.audience_id);
    if (audience === undefined) throw new Error('A campaign has no audience');
    const counts = tasks.counts.get(row.id);
    const next = tasks.next.get(row.id);
    shown.push({
      id: row.id,
      product_id: row.product_id,
      name: row.name,
      short_name: row.short_name,
      kind: row.kind as ShownCampaign['kind'],
      state: row.state as CampaignState,
      ...(await showWaiting(ctx, 'campaign', row, () => whyCampaignWaits(ctx, row))),
      audience: { ...audience, state: audience.state as AudienceState },
      venues: venuesOf(row).flatMap(({ venue_id }) => {
        const venue = venues.get(venue_id);
        return venue === undefined ? [] : [refOf(venue)];
      }),
      sequence_id: sequences.get(row.id) ?? null,
      tasks: counts ?? { total: 0, open: 0, done: 0, needs_person: 0 },
      next_step:
        next === undefined
          ? null
          : { ...next, state: next.state as TaskState, route: next.route as TaskRoute | null },
      results: { ...results(row.id), first_due_on: next?.due_date ?? null },
      revisions_open: revisions.get(row.id) ?? 0,
      proposed: {
        by: named(proposerOf(row)),
        at: row.created_at,
        run_id: row.proposed_run_id,
        is_persons: row.proposed_by !== null,
      },
      confirmed: act(confirmerOf(row), row.confirmed_at),
      paused: act(pauserOf(row), row.paused_at),
      finished_at: row.finished_at,
      discarded: act(discarderOf(row), row.discarded_at),
      created_at: row.created_at,
      updated_at: row.updated_at,
    });
  }
  return shown;
}

type VenueShown = Wire<z.output<typeof campaignVenueSchema>>;

/** Each place with the account, the route, the pace and what covers it. Chapter 18a section 9.4. */
async function showVenues(ctx: ReadContext, row: CampaignRow): Promise<VenueShown[]> {
  const used = venuesOf(row);
  if (used.length === 0) return [];
  const venueIds = used.map(({ venue_id }) => venue_id);
  const entries = await ctx.trx.selectFrom('venues').selectAll().where('id', 'in', venueIds).execute();
  const places = new Map((await placesOf(ctx, entries)).map((place) => [place.entry.id, place]));
  const accounts = await byIds(
    used.map(({ account_id }) => account_id),
    (wanted) =>
      ctx.trx
        .selectFrom('accounts')
        .select(['id', 'handle', 'label', 'paused_at', 'removed_at'])
        .where('org_id', '=', ctx.orgId)
        .where('id', 'in', wanted)
        .execute(),
  );
  const changes = await changesSince(ctx, venueIds, row.confirmed_at ?? row.created_at);
  const placed = await ctx.trx
    .selectFrom('placements')
    .select(['venue_id', sql<number>`count(*)::int`.as('placements')])
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', '=', row.id)
    .groupBy('venue_id')
    .execute();
  const standing = await ctx.trx
    .selectFrom('standing_approvals')
    .select([
      'id',
      'kind',
      'venue_id',
      'ends_at',
      sql<string | null>`scope ->> 'directory_kind'`.as('directory_kind'),
    ])
    .where('org_id', '=', ctx.orgId)
    .where('product_id', '=', row.product_id)
    .where('state', '=', 'active')
    .where('ends_at', '>', ctx.now)
    // Where the scope says a campaign, it covers that one alone, or with an empty one only what has none.
    .where(sql<boolean>`(not jsonb_exists(scope, 'campaign') or scope ->> 'campaign' = ${row.id})`)
    .orderBy('ends_at')
    .orderBy('id')
    .execute();
  const shown: VenueShown[] = [];
  for (const one of used) {
    const place = places.get(one.venue_id);
    if (place === undefined) continue;
    const account = accounts.get(one.account_id ?? '');
    const changed = (changes.get(one.venue_id) ?? []).map(({ at }) => new Date(at).getTime());
    shown.push({
      venue: refOf(place.entry),
      account:
        account === undefined
          ? null
          : {
              id: account.id,
              handle: account.handle,
              label: account.label,
              is_paused: account.paused_at !== null,
              is_removed: account.removed_at !== null,
            },
      route: place.routes.post_route,
      text_tier: place.text_tier,
      pacing: place.limits,
      is_paused: place.is_paused,
      is_connected: await placesAreConnected(ctx, [one]),
      rules_changed_at: changed.length === 0 ? null : new Date(Math.max(...changed)),
      placements: placed.find(({ venue_id }) => venue_id === one.venue_id)?.placements ?? 0,
      standing_approvals: standing
        // One for directories names no place: it holds in every directory of its kind.
        .filter(({ kind, venue_id, directory_kind }) =>
          kind === 'directory_form'
            ? directory_kind !== null && directory_kind === place.entry.directory_kind
            : venue_id === one.venue_id,
        )
        .map(({ id, kind, ends_at }) => ({ id, kind: kind as StandingKind, ends_at })),
    });
  }
  return shown;
}

/** The newest revisions that a campaign brings with it. `revision.list` has them all. */
const mostRevisions = 20;

export async function showCampaignFull(ctx: ReadContext, id: string): Promise<ShownCampaignFull> {
  const row = await findCampaign(ctx, id);
  const [shown] = await showCampaigns(ctx, [row]);
  if (shown === undefined) throw refuse.notFound('campaign');
  const own = <Table extends 'tasks' | 'plan_items' | 'revisions'>(table: Table) =>
    ctx.trx
      .selectFrom(table as 'tasks')
      .where('org_id', '=', ctx.orgId)
      .where('campaign_id', '=', row.id);
  const states = await own('tasks')
    .select(['state', sql<number>`count(*)::int`.as('of')])
    .groupBy('state')
    .execute();
  const items = await own('plan_items').select(['id', 'title', 'state']).orderBy('created_at').execute();
  const revisions = await ctx.trx
    .selectFrom('revisions')
    .select(['id', 'subject', 'state'])
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', '=', row.id)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(mostRevisions)
    .execute();
  const spent = await ctx.trx
    .selectFrom('model_calls')
    .select([
      sql<string>`coalesce(sum(cost_micros), 0)`.as('micros'),
      sql<number>`count(distinct run_id)::int`.as('runs'),
    ])
    .where('org_id', '=', ctx.orgId)
    .where('campaign_id', '=', row.id)
    .executeTakeFirstOrThrow();
  return {
    ...shown,
    brief: row.brief,
    language: row.language,
    goal: row.goal,
    audience: await showAudience(ctx, row.audience_id),
    venues: await showVenues(ctx, row),
    tasks_by_state: Object.fromEntries(states.map(({ state, of }) => [state, of])),
    plan_items: items.map((item) => ({ ...item, state: item.state as PlanItemState })),
    revisions: revisions.map((one) => ({ ...one, state: one.state as RevisionState })),
    budget: {
      budgets: await readShownBudgets(ctx, sql`b.campaign_id = ${row.id}`),
      spent_micros: Number(spent.micros),
      runs: spent.runs,
    },
  };
}
