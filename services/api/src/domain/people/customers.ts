/**
 * The organizations as the platform sees them: names, dates, states and counts, never content. Chapter 18b
 * section 5.2, chapter 24 sections 3 and 12.
 */
import { type MainRole, mainRoles } from '@superseo/api-contract/manifest/access';
import type { AdminInput, Wire } from '@superseo/api-contract/ops';
import type {
  customerDetailSchema,
  customerSchema,
  customerSignSchema,
} from '@superseo/api-contract/ops/admin/customer';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { ReadContext } from '../../context.ts';
import { isAfter, readCursor, toPage } from '../../page.ts';
import { billingStateSchema } from '../controls/billing-shapes.ts';
import { readCeiling } from '../controls/ceiling.ts';
import { readCustomerPlan } from '../controls/customer-plan.ts';
import {
  emptyOutbound,
  firstDay,
  type OrgFacts,
  type PlatformStop,
  readHealthRows,
  readOutbound,
  readStops,
  sumOf,
} from '../controls/health.ts';
import { readPlans } from '../controls/plans.ts';
import { scopeOf } from '../controls/scope.ts';
import { readSwitchStates, switchKeys } from '../switches.ts';
import { readNotes } from './notes.ts';
import { namesOfPeople } from './team.ts';

export type Customer = Wire<z.output<typeof customerSchema>>;
export type CustomerDetail = Wire<z.output<typeof customerDetailSchema>>;
type Person = CustomerDetail['members'][number];
type Sign = z.output<typeof customerSignSchema>;

const peopleShown = 5;
const notesShown = 50;
const daysCounted = 28;
const rankOf = (role: MainRole): number => mainRoles.find(({ key }) => key === role)?.rank ?? 0;

/** What one statement counts for each organization. The tables of the second part take the function's way in. */
interface CountRow {
  readonly id: string;
  readonly name: string;
  readonly plan: string;
  readonly time_zone: string;
  readonly today: string;
  readonly created_at: Date;
  readonly billing_state: unknown;
  readonly runs_alone_until: Date | null;
  readonly first_stop_at: Date | null;
  readonly ceiling: Customer['ceiling'];
  readonly product_limit: string | null;
  readonly spend_limit: string | null;
  readonly spent_today: string;
  readonly runners: number;
  readonly runners_online: number;
  readonly open_flags: number;
  readonly mailboxes: number;
  readonly mailboxes_paused: number;
  readonly standing_paused: number;
  readonly requests_waiting: number;
  readonly products: number;
  readonly runs_today: number;
  readonly items_waiting: number;
  readonly connections_failing: number;
  readonly open_invitations: number;
  readonly day_budget_micros: string | null;
}

/** The limit in force: its own, its copy of the plan's, the plan's. The order is that of `readLimits`. */
const limitOf = (key: 'products' | 'model_spend_day') => sql`(
  select l.value from plan_limits l
  where l.key = ${key} and (l.org_id = o.id or (l.source = 'plan' and l.plan = o.plan))
  order by array_position(array['own', 'assigned', 'plan'], l.source) limit 1)`;

async function readCounts(ctx: ReadContext, ids: readonly string[]): Promise<CountRow[]> {
  const { rows } = await sql<CountRow>`
    select o.id, o.name, o.plan, o.time_zone, o.created_at, o.billing_state, o.runs_alone_until, o.first_stop_at,
      to_char(${ctx.now}::timestamptz at time zone o.time_zone, 'YYYY-MM-DD') as today,
      (select s.level_ceiling from org_settings s where s.org_id = o.id) as ceiling,
      ${limitOf('products')} as product_limit, ${limitOf('model_spend_day')} as spend_limit,
      (select coalesce(sum(m.cost_micros), 0) from model_calls m where m.org_id = o.id and m.created_at >=
        date_trunc('day', ${ctx.now}::timestamptz at time zone o.time_zone) at time zone o.time_zone) as spent_today,
      (select count(*)::int from runners r where r.org_id = o.id and r.state = 'enrolled') as runners,
      (select count(*)::int from runners r where r.org_id = o.id and r.state = 'enrolled'
        and r.online_since is not null and r.refused_at is null) as runners_online,
      (select count(*)::int from abuse_flags f where f.org_id = o.id and f.state = 'open') as open_flags,
      (select count(*)::int from mailboxes b where b.org_id = o.id and b.state <> 'removed') as mailboxes,
      (select count(*)::int from mailboxes b where b.org_id = o.id and b.state = 'paused_itself')
        as mailboxes_paused,
      (select count(*)::int from standing_approvals a where a.org_id = o.id and a.state = 'paused')
        as standing_paused,
      (select count(*)::int from platform_approvals p where p.org_id = o.id and p.state = 'pending'
        and p.expires_at > ${ctx.now}) as requests_waiting,
      c.products, c.runs_today, c.items_waiting, c.connections_failing, c.open_invitations, c.day_budget_micros
    from unnest(${[...ids]}::uuid[]) with ordinality as asked (id, place)
      join organizations o on o.id = asked.id
      join app.customer_counts(${[...ids]}::uuid[]) c on c.org_id = o.id
    order by asked.place`.execute(ctx.trx);
  return rows;
}

/** The active members of each, by role and then by when they joined. */
async function readPeople(ctx: ReadContext, ids: readonly string[]): Promise<ReadonlyMap<string, Person[]>> {
  const rows = await ctx.trx
    .selectFrom('memberships')
    .select(['id', 'org_id', 'identity_id', 'role'])
    .where('org_id', 'in', [...ids])
    .where('state', '=', 'active')
    .orderBy('joined_at')
    .orderBy('id')
    .execute();
  const names = await namesOfPeople(
    ctx,
    rows.map(({ identity_id }) => identity_id),
  );
  const people = new Map<string, Person[]>(ids.map((id) => [id, []]));
  for (const { id, org_id, identity_id, role } of rows) {
    const one = { membership_id: id, name: names.get(identity_id) ?? '', role: role as MainRole };
    people.get(org_id)?.push(one);
  }
  for (const list of people.values()) list.sort((a, b) => rankOf(b.role) - rankOf(a.role));
  return people;
}

type Stops = Awaited<ReturnType<typeof readStops>>;

function healthOf(row: CountRow, stops: Stops): Customer['health'] {
  const isSet = (stop: PlatformStop | null) => (stop === null ? 0 : 1);
  const counted: Readonly<Record<Sign, number>> = {
    suspended: isSet(stops.everything(row.id)),
    sending_stopped: isSet(stops.sending(row.id)),
    abuse_flags: row.open_flags,
    mailboxes_paused_themselves: row.mailboxes_paused,
    connections_failing: row.connections_failing,
    runners_offline: row.runners - row.runners_online,
    standing_approvals_paused: row.standing_paused,
  };
  const signs = Object.entries(counted)
    .filter(([, count]) => count > 0)
    .map(([sign, count]) => ({ sign: sign as Sign, count }));
  return { state: signs.length === 0 ? 'ok' : 'look', signs };
}

const numberOr = (value: string | null): number | null => (value === null ? null : Number(value));

/** These organizations, in the order in which they are given. */
async function readRows(ctx: ReadContext, ids: readonly string[]) {
  if (ids.length === 0) return [];
  const counts = await readCounts(ctx, ids);
  const people = await readPeople(ctx, ids);
  const stops = await readStops(ctx, ids);
  const plans = new Map((await readPlans(ctx)).map(({ key, name }) => [key, name]));
  return counts.map((row) => {
    const members = people.get(row.id) ?? [];
    const customer: Customer = {
      id: row.id,
      name: row.name,
      state: stops.everything(row.id) === null ? 'active' : 'suspended',
      plan: { key: row.plan, name: plans.get(row.plan) ?? row.plan },
      created_at: row.created_at,
      people: { count: members.length, first: members.slice(0, peopleShown) },
      products: { count: row.products, limit: numberOr(row.product_limit) },
      model_spend_today: {
        spent_micros: Number(row.spent_today),
        budget_micros: numberOr(row.day_budget_micros),
        limit_micros: numberOr(row.spend_limit),
      },
      ceiling: row.ceiling,
      runners: { enrolled: row.runners, online: row.runners_online },
      health: healthOf(row, stops),
      runs_alone_until: row.runs_alone_until,
      requests_waiting: row.requests_waiting,
    };
    return { row, customer, members, stops };
  });
}

export async function listCustomers(ctx: ReadContext, input: AdminInput<'customer.list'>) {
  const { cursor, limit = 50, plan = null, state = null } = input;
  const scope = scopeOf(ctx);
  const seen = sql<boolean>`(${scope}::uuid[] is null or o.id = any (${scope}::uuid[]))`;
  const suspended = sql<boolean>`exists (select from feature_switches s
    where s.org_id = o.id and s.is_on and s.key = 'abuse.suspend')`;
  const { rows } = await sql<{ id: string; place: Date }>`
    select own.id, own.place from (
      select o.id, o.plan, date_trunc('milliseconds', o.created_at) as place, ${suspended} as suspended
      from organizations o where ${seen}
    ) as own
    where (${plan}::text is null or own.plan = ${plan})
      and (${state}::text is null or own.suspended = (${state} = 'suspended'))
      and ${isAfter('own.place', 'own.id', readCursor(cursor))}
    order by own.place desc, own.id desc limit ${limit + 1}`.execute(ctx.trx);
  const page = toPage(
    rows,
    limit,
    ({ place, id }) => [place, id],
    ({ id }) => id,
  );
  const { rows: totals } = await sql<{ organizations: number; suspended: number; owner_invitations: number }>`
    select count(*)::int as organizations, count(*) filter (where ${suspended})::int as suspended,
      coalesce(sum(c.owner_invitations), 0)::int as owner_invitations
    from organizations o
      left join app.customer_counts(array(select o.id from organizations o where ${seen})) c on c.org_id = o.id
    where ${seen}`.execute(ctx.trx);
  return {
    items: (await readRows(ctx, page.items)).map(({ customer }) => customer),
    next_cursor: page.next_cursor,
    totals: totals[0] ?? { organizations: 0, suspended: 0, owner_invitations: 0 },
    read_at: ctx.now,
  };
}

/** Counts of the standing approvals and of what left under them, as 28 section 2 lets the platform see it. */
async function readRunningAlone(ctx: ReadContext, row: CountRow): Promise<CustomerDetail['running_alone']> {
  const { orgId } = ctx;
  const since = sql`(${firstDay(row.today, daysCounted)}::timestamp at time zone ${row.time_zone})`;
  type Standing = CustomerDetail['running_alone']['standing_approvals'];
  const { rows: standing } = await sql<{
    kind: Standing['by_kind'][number]['kind'];
    state: Standing['by_state'][number]['state'];
    count: number;
  }>`
    select kind, state, count(*)::int as count from standing_approvals where org_id = ${orgId}
    group by kind, state order by kind, state`.execute(ctx.trx);
  const of = (kind: string, state: string) =>
    standing.find((one) => one.kind === kind && one.state === state)?.count ?? 0;
  const states = [...new Set(standing.map(({ state }) => state))].sort();
  const kinds = [
    ...new Set(
      standing.filter(({ state }) => state === 'active' || state === 'paused').map(({ kind }) => kind),
    ),
  ];
  // The row forgets its trip when it is resumed, and the event does not.
  const { rows: trips } = await sql<Standing['paused_themselves'][number]>`
    select e.params->>'trip' as trip, count(*)::int as count from events e
    where e.org_id = ${orgId} and e.name = 'standing.paused' and e.params->>'trip' is not null
      and e.at >= ${since} group by 1 order by 2 desc, 1`.execute(ctx.trx);
  // The same rows as ops.released_standing, ops.held_for_person and ops.decided_by_default (15 section 7.9).
  const { rows: totals } = await sql<{ released: number; held: number; defaulted: number; undone: number }>`
    select
      (select count(*)::int from approvals a where a.org_id = ${orgId} and a.kind = 'standing'
        and a.state = 'used' and a.used_at >= ${since}) as released,
      (select count(*)::int from approvals a where a.org_id = ${orgId} and a.held_under_id is not null
        and a.waits_because in ('check', 'second_reader', 'agent_text') and a.created_at >= ${since}) as held,
      (select count(*)::int from events e where e.org_id = ${orgId} and e.name = 'decision.defaulted'
        and e.at >= ${since}) as defaulted,
      (select count(*)::int from events e where e.org_id = ${orgId} and e.name = 'decision.undone'
        and e.at >= ${since}) as undone`.execute(ctx.trx);
  return {
    until: row.runs_alone_until,
    first_stop_at: row.first_stop_at,
    days: daysCounted,
    standing_approvals: {
      by_state: states.map((state) => ({
        state,
        count: standing.reduce((sum, one) => sum + (one.state === state ? one.count : 0), 0),
      })),
      by_kind: kinds.map((kind) => ({ kind, active: of(kind, 'active'), paused: of(kind, 'paused') })),
      paused_themselves: trips,
    },
    released_standing: totals[0]?.released ?? 0,
    held_for_person: totals[0]?.held ?? 0,
    decided_by_default: totals[0]?.defaulted ?? 0,
    decided_by_default_undone: totals[0]?.undone ?? 0,
  };
}

async function readAgents(ctx: ReadContext, row: CountRow): Promise<CustomerDetail['agents']> {
  type Agents = CustomerDetail['agents'];
  const { rows: by_type } = await sql<Agents['by_type'][number]>`
    select agent_type as type, count(*)::int as count, (count(*) filter (where paused))::int as paused
    from agents where org_id = ${ctx.orgId} and removed_at is null group by 1 order by 1`.execute(ctx.trx);
  const { rows: logins } = await sql<Agents['logins'][number]>`
    select level, count(*)::int as count from mcp_logins
    where org_id = ${ctx.orgId} and server = 'main' and state = 'active' and expires_at > ${ctx.now}
    group by 1 order by array_position(array['read_only', 'operate', 'administer'], level)`.execute(ctx.trx);
  return { by_type, logins, runs_today: row.runs_today, items_waiting: row.items_waiting };
}

/**
 * The last change of plan: by the platform, by an owner who pays, or by the end of what was paid, which is written
 * as `billing.cancel`. Without one: since it was made.
 */
async function planSince(ctx: ReadContext, created: Date): Promise<Date> {
  const { rows } = await sql<{ at: Date }>`
    select at from audit_log
    where org_id = ${ctx.orgId} and operation in ('plan.assign', 'billing.plan_change', 'billing.cancel')
      and outcome in ('ok', 'released') and details->>'before' is distinct from details->>'after'
    order by at desc limit 1`.execute(ctx.trx);
  return rows[0]?.at ?? created;
}

/** The organization that the call names. */
export async function readCustomer(ctx: ReadContext): Promise<CustomerDetail> {
  const [found] = await readRows(ctx, [ctx.orgId]);
  if (found === undefined) throw new Error('The pipeline found the organization, and it is not there');
  const { row, customer, members, stops } = found;
  const products = await ctx.trx
    .selectFrom('products')
    .select(['id', 'name', 'type', 'state', 'paused as is_paused'])
    .where('org_id', '=', ctx.orgId)
    .where('state', '!=', 'archived')
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const { rows: walled } = await sql<CustomerDetail['behind_walls']>`
    select * from app.customer_walled_counts()`.execute(ctx.trx);
  const org: OrgFacts = {
    id: row.id,
    name: row.name,
    plan: row.plan,
    time_zone: row.time_zone,
    today: row.today,
  };
  const outbound = (await readOutbound(ctx, [org], daysCounted)).get(row.id) ?? emptyOutbound();
  const email = sumOf(await readHealthRows(ctx, [row.id], daysCounted), 'sent');
  const { count: notes_count } = await ctx.trx
    .selectFrom('customer_notes')
    .select(sql<number>`count(*)::int`.as('count'))
    .where('org_id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const [behind_walls] = walled;
  if (behind_walls === undefined) throw new Error('The counts behind the walls are for a named organization');
  const state = billingStateSchema.nullable().parse(row.billing_state);
  return {
    ...customer,
    time_zone: row.time_zone,
    suspended: stops.everything(row.id),
    sending_stopped: stops.sending(row.id),
    members,
    invitations_open: row.open_invitations,
    product_list: products as CustomerDetail['product_list'],
    agents: await readAgents(ctx, row),
    sent: {
      days: daysCounted,
      counts: { ...outbound, email },
      mailboxes: row.mailboxes,
      mailboxes_paused_themselves: row.mailboxes_paused,
    },
    behind_walls,
    running_alone: await readRunningAlone(ctx, row),
    limits: await readCustomerPlan(ctx),
    plan_since: await planSince(ctx, row.created_at),
    billing_connected: state !== null && !state.deleted && state.subscription !== null,
    level: await readCeiling(ctx),
    switches: await readSwitchStates(ctx, switchKeys, ctx.orgId),
    notes: await readNotes(ctx, notesShown),
    notes_count,
  };
}
