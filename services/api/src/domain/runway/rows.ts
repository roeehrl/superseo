/** Reads what "Runs alone until" is worked out from. It changes nothing. Chapter 21 section 28. */
import type { TaskRoute } from '@superseo/api-contract/manifest/task-kinds';
import type { Trx } from '@superseo/db';
import { sql } from 'kysely';
import { z } from 'zod';
import type { HardSwitches } from '../../pipeline/switches.ts';
import { adapters } from '../connections/adapters.ts';
import { platformApps } from '../connections/apps.ts';
import { pauseOn } from '../release/pauses.ts';
import { isInOwnThread, readPlaces } from '../release/place.ts';
import { localTime } from '../release/zone.ts';
import type { AccountRow, EnrollmentRow, Rows, SequenceRow, TaskRow } from './types.ts';

const microsPerCent = 10_000;
/** How far back the cost of a day is taken from. */
const paceDays = 28;

export interface At {
  readonly orgId: string;
  readonly now: Date;
  readonly hard: HardSwitches;
}

const byId = <Row extends { readonly id: string }>(rows: readonly Row[]): ReadonlyMap<string, Row> =>
  new Map(rows.map((row) => [row.id, row]));

const nowhere = { product_id: null, venue_id: null, account_id: null, mailbox_id: null, route: null };

export async function readRows(trx: Trx, { orgId, now, hard }: At): Promise<Rows> {
  const { time_zone } = await trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', orgId)
    .executeTakeFirstOrThrow();
  const settings = await trx
    .selectFrom('org_settings')
    .select(['outbound_paused', 'signin_from_vault'])
    .where('org_id', '=', orgId)
    .executeTakeFirstOrThrow();
  const paused = await pauseOn(trx, orgId, hard, nowhere);
  const browser = await pauseOn(trx, orgId, hard, { ...nowhere, route: 'browser' });

  const products = await trx
    .selectFrom('products')
    .select(['id', 'name', 'paused'])
    .where('org_id', '=', orgId)
    .where('state', '!=', 'archived')
    .orderBy('name')
    .orderBy('id')
    .execute();
  const connections = await trx
    .selectFrom('connections')
    .select([
      'id',
      'provider',
      'host',
      'label',
      'owner_id',
      'state',
      'access_ends_at',
      'grant_ends_at',
      'renews_itself',
    ])
    .where('org_id', '=', orgId)
    .execute();
  const apps = await platformApps({ trx }, await adapters());
  const standing = await trx
    .selectFrom('standing_approvals')
    .selectAll()
    .where('org_id', '=', orgId)
    .where('state', 'in', ['proposed', 'active', 'paused'])
    .orderBy('ends_at')
    .orderBy('id')
    .execute();
  const tasks = await readTasks(trx, orgId);
  const accounts = await readAccounts(trx, orgId, settings.signin_from_vault);
  const listings = await trx
    .selectFrom('product_sources')
    .select(['id', 'product_id', 'connection_id'])
    .where('org_id', '=', orgId)
    .where('removed_at', 'is', null)
    .where('connection_id', 'is not', null)
    .execute();
  const collected = await trx
    .selectFrom('metric_sources')
    .select(['product_id', 'connection_id'])
    .where('org_id', '=', orgId)
    .where('is_on', '=', true)
    .where('connection_id', 'is not', null)
    .execute();
  const sources = new Map(
    [...collected, ...listings].flatMap(({ product_id, connection_id }) =>
      connection_id === null
        ? []
        : [[`${product_id}:${connection_id}`, { product_id, connection_id }] as const],
    ),
  );
  const promptSets = await trx
    .selectFrom('prompt_sets')
    .select([
      'id',
      'product_id',
      'version',
      'state',
      'ends_on',
      'default_action',
      'created_via_login_id',
      'created_by_agent',
      'engines',
    ])
    .where('org_id', '=', orgId)
    .where('state', 'in', ['waiting_release', 'released'])
    .orderBy('version', 'desc')
    .execute();

  const overdueExperiments = await readOverdueExperiments(trx, orgId, now, time_zone);

  return {
    now,
    time_zone,
    outbound_paused_by: paused === null ? null : settings.outbound_paused ? 'organization' : 'platform',
    browser_stopped: browser !== null && paused === null,
    products,
    places: byId(
      await readPlaceRows(trx, orgId, [
        ...standing.map((row) => row.venue_id),
        ...tasks.map((row) => row.venue_id),
        ...overdueExperiments.map((row) => row.venue_id),
      ]),
    ),
    connections: byId(
      connections.map(({ access_ends_at, grant_ends_at, renews_itself, host, ...row }) => ({
        ...row,
        switched_off: apps.isOff(row.provider, host),
        ends_at: grant_ends_at ?? (renews_itself ? null : access_ends_at),
      })),
    ),
    accounts: byId(accounts),
    mailboxes: byId(await readMailboxes(trx, orgId, hard, paused === null)),
    standing: standing.flatMap(({ product_id, budget_cents, spent_cents, spent_part_micros, ...row }) =>
      product_id === null
        ? []
        : [
            {
              ...row,
              product_id,
              budget_micros: Number(budget_cents) * microsPerCent,
              spent_micros: Number(spent_cents) * microsPerCent + Number(spent_part_micros),
            },
          ],
    ),
    tasks,
    sequences: await readSequences(trx, orgId),
    budgets: await readBudgets(trx, orgId, now, time_zone),
    decisions: await readDecisions(trx, orgId),
    prompt_sets: promptSets.map(({ default_action, created_via_login_id, created_by_agent, ...row }) => ({
      ...row,
      waits: default_action === 'wait',
      by_agent: created_via_login_id !== null || created_by_agent,
    })),
    sources: [...sources.values()],
    listing_connections: new Map(listings.map((row) => [row.id, row.connection_id ?? ''])),
    overdue_experiments: overdueExperiments,
  };
}

async function readPlaceRows(trx: Trx, orgId: string, ids: readonly (string | null)[]) {
  const places = await readPlaces(trx, orgId, ids);
  return [...places.values()].map((place) => ({
    id: place.id,
    name: place.name,
    text_tier: place.text_tier,
    verified: place.verify_state !== 'unverified',
    directory_kind: place.directory_kind,
    paused: place.paused,
    posts_as: place.posts_as,
    own_channel_tier: place.own_channel_tier,
    own_channels: place.own_channels,
  }));
}

async function readAccounts(trx: Trx, orgId: string, signsIn: boolean): Promise<AccountRow[]> {
  const { rows } = await sql<{
    id: string;
    venue_id: string;
    network: string;
    handle: string;
    owner_id: string | null;
    connection_id: string | null;
    never_used: boolean;
    paused: boolean;
    runs_on: string;
    has_code: boolean;
  }>`
    select a.id, a.venue_id, v.network, a.handle, a.owner_id, a.connection_id,
      a.first_used_at is null as never_used, a.paused_at is not null as paused, a.runs_on,
      (
        exists (
          select from vault_entries pw
          where pw.org_id = a.org_id and pw.account_id = a.id and pw.kind = 'password'
            and (
              lower(pw.origin) = 'https://accounts.google.com'
              or exists (
                select from unnest(coalesce(nullif(v.hosts, '{}'::text[]), coalesce(nullif(net.hosts, '{}'::text[]), '{}'::text[]))) as h(host)
                where lower(split_part(split_part(split_part(pw.origin, '://', 2), '/', 1), ':', 1)) = lower(h.host)
                  or lower(split_part(split_part(split_part(pw.origin, '://', 2), '/', 1), ':', 1)) like '%.' || lower(h.host)
              )
            )
            and (
              (a.code_source in ('authenticator', 'both') and exists (
                select from vault_entries e
                where e.org_id = a.org_id and e.account_id = a.id and e.kind = 'totp_seed'
                  and e.origin = pw.origin))
              or (a.code_source in ('mailbox_rule', 'both')
                and coalesce(nullif(v.browser_rule ->> 'code_sender', ''), nullif(net.browser_rule ->> 'code_sender', '')) is not null
                and exists (
                  select from connections c
                  left join mailboxes m on m.org_id = c.org_id and m.connection_id = c.id
                  where c.org_id = a.org_id and c.provider = 'gmail' and c.state in ('healthy', 'degraded')
                    and (m.id is null or m.state not in ('reconnect_needed', 'removed'))
                    and (a.owner_id is null or m.owner_member_id = a.owner_id)))
            )
        )
        and not exists (
          select from browser_profiles bp
          where bp.org_id = a.org_id and bp.account_id = a.id and bp.state = 'needs_sign_in'
        )
      ) as has_code
    from accounts a
    join venues v on v.id = a.venue_id
    left join venues net on net.network = v.network and net.is_network and not v.is_network
    where a.org_id = ${orgId} and a.removed_at is null
    order by a.handle, a.id`.execute(trx);
  const profiles = await trx
    .selectFrom('browser_profiles')
    .select(['account_id', 'place', 'state', 'sign_in_ends_at'])
    .where('org_id', '=', orgId)
    .execute();
  return rows.map(({ has_code, ...row }) => ({
    ...row,
    signs_in_itself: signsIn && has_code,
    profiles: profiles
      .filter((profile) => profile.account_id === row.id)
      .map(({ place, state, sign_in_ends_at }) => ({ place, state, ends_at: sign_in_ends_at })),
  }));
}

const sendingDays = z.object({ days: z.array(z.int().min(1).max(7)) });

async function readMailboxes(trx: Trx, orgId: string, hard: HardSwitches, isOpen: boolean) {
  const rows = await trx
    .selectFrom('mailboxes')
    .select([
      'id',
      'address',
      'owner_member_id',
      'connection_id',
      'state',
      'consent_expires_at',
      'cap_today',
      'sending_hours',
    ])
    .where('org_id', '=', orgId)
    .where('state', '!=', 'removed')
    .execute();
  const mailboxes = [];
  for (const { owner_member_id, consent_expires_at, sending_hours, ...row } of rows) {
    const read = sendingDays.safeParse(sending_hours);
    mailboxes.push({
      ...row,
      owner_id: owner_member_id,
      consent_ends_at: consent_expires_at,
      days: read.success ? read.data.days : [],
      stopped_by_platform:
        isOpen && (await pauseOn(trx, orgId, hard, { ...nowhere, mailbox_id: row.id })) !== null,
    });
  }
  return mailboxes;
}

async function readTasks(trx: Trx, orgId: string): Promise<TaskRow[]> {
  const { rows } = await sql<{
    id: string;
    product_id: string;
    campaign_id: string | null;
    plan_item_id: string | null;
    venue_id: string | null;
    account_id: string | null;
    mailbox_id: string | null;
    kind: string;
    route: TaskRoute;
    due_date: string;
    due_minutes: number | null;
    state: string;
    queue_group: string | null;
    owner_id: string | null;
    sequence_id: string | null;
    text_kind: string | null;
    fields: string[] | null;
    written_by_agent: boolean | null;
    answers_url: string | null;
    stars: number | null;
    review_kind: string | null;
    hostile: boolean | null;
    approval_id: string | null;
    approval_state: string | null;
    after_id: string | null;
    after_owner_id: string | null;
  }>`
    select t.id, t.product_id, coalesce(t.campaign_id, d.campaign_id) as campaign_id, t.plan_item_id,
      coalesce(t.venue_id, d.venue_id) as venue_id, coalesce(t.account_id, d.account_id) as account_id,
      coalesce(d.mailbox_id, p.mailbox_id, s.mailbox_id, h.mailbox_id) as mailbox_id,
      t.kind, t.route, t.due_date,
      (extract(hour from t.due_time) * 60 + extract(minute from t.due_time))::integer as due_minutes,
      t.state, t.queue_group, t.owner_id,
      case when s.state in ('waiting_for_approval', 'running', 'paused_itself', 'paused') then s.id end
        as sequence_id,
      d.text_kind, d.fields, d.written_by_agent, coalesce(d.answers_url, o.url) as answers_url,
      r.stars, r.kind as review_kind, r.hostile,
      p.id as approval_id, p.state as approval_state,
      b.id as after_id, b.owner_id as after_owner_id
    from tasks t
    left join lateral (
      select draft.campaign_id, draft.venue_id, draft.account_id, draft.mailbox_id, draft.text_kind,
        draft.answers_url,
        version.author_kind = 'person_agent' as written_by_agent,
        (select array_agg(key) from jsonb_object_keys(coalesce(version.fields, draft.fields, '{}')) as key)
          as fields
      from drafts draft
      left join lateral (
        select v.author_kind, v.fields from draft_versions v
        where v.org_id = draft.org_id and v.draft_id = draft.id order by v.version desc limit 1) version on true
      where draft.org_id = t.org_id and draft.task_id = t.id and draft.state not in ('discarded', 'sent')
      order by draft.created_at desc, draft.id limit 1) d on true
    left join lateral (
      select a.id, a.state, a.mailbox_id from approvals a
      where a.org_id = t.org_id and a.task_id = t.id order by a.created_at desc, a.id limit 1) p on true
    left join opportunities o on o.org_id = t.org_id and o.id = t.opportunity_id
    left join sequences s on t.record_kind = 'sequence' and s.org_id = t.org_id and s.id = t.record_id
    left join mail_threads h on t.record_kind = 'mail_thread' and h.org_id = t.org_id and h.id = t.record_id
    left join lateral (
      select review.stars, review.kind, review.hostile from store_reviews review
      where review.org_id = t.org_id
        and (review.task_id = t.id or (t.record_kind = 'store_review' and review.id = t.record_id))
      limit 1) r on true
    -- A by-hand step that is offered, and not needed, ends by itself and holds nothing back.
    left join tasks b on b.org_id = t.org_id and b.id = t.after_task_id
      and b.route = 'by_hand' and b.queue_group is distinct from 'post_by_hand'
      and b.state in ('scheduled', 'preparing', 'needs_person', 'held')
    where t.org_id = ${orgId}
      and t.route in ('api', 'browser', 'pull_request')
      and t.state in ('scheduled', 'preparing', 'needs_person', 'held', 'sending')
    order by t.due_date, t.id`.execute(trx);
  const elsewhere = new Set<string>();
  for (const { id, route, answers_url: url, account_id } of rows) {
    // What is not known yet does not speak against it: a task that names no account may be of the own channel.
    if (route !== 'api' || url === null || account_id === null) continue;
    if (!(await isInOwnThread(trx, orgId, { url, account_id }))) elsewhere.add(id);
  }
  return rows.map(
    ({
      fields,
      written_by_agent,
      answers_url: _,
      stars,
      review_kind,
      hostile,
      approval_id,
      approval_state,
      after_id,
      after_owner_id,
      ...row
    }) => ({
      ...row,
      fields: fields ?? [],
      written_by_agent: written_by_agent === true,
      in_own_channel: !elsewhere.has(row.id),
      review: stars === null ? null : { stars, kind: review_kind, hostile: hostile === true },
      approval:
        approval_id === null || approval_state === null ? null : { id: approval_id, state: approval_state },
      after: after_id === null ? null : { id: after_id, owner_id: after_owner_id },
    }),
  );
}

async function readSequences(trx: Trx, orgId: string): Promise<SequenceRow[]> {
  const sequences = await trx
    .selectFrom('sequences')
    .select([
      'id',
      'product_id',
      'campaign_id',
      'mailbox_id',
      'name',
      'lead_kind',
      'state',
      'cap_per_day',
      'not_before',
      'not_after',
      'approval_id',
    ])
    .where('org_id', '=', orgId)
    .where('state', 'in', ['waiting_for_approval', 'running', 'paused_itself', 'paused'])
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const running = sequences.filter(({ state }) => state === 'running').map(({ id }) => id);
  if (running.length === 0) return sequences.map((row) => ({ ...row, waits: [], enrollments: [] }));
  const steps = await trx
    .selectFrom('sequence_steps')
    .select(['sequence_id', 'wait_days'])
    .where('org_id', '=', orgId)
    .where('sequence_id', 'in', running)
    .orderBy('position')
    .execute();
  const enrollments = await trx
    .selectFrom('sequence_enrollments')
    .select(['id', 'sequence_id', 'step_sent', 'next_send_at'])
    .where('org_id', '=', orgId)
    .where('sequence_id', 'in', running)
    // Whoever is held, such as a person who is away, is no part of the plan until the hold is over.
    .where('state', 'in', ['scheduled', 'waiting'])
    .orderBy('created_at')
    .orderBy('id')
    .execute();
  const messages = await trx
    .selectFrom('sequence_messages')
    .select(['enrollment_id', 'position', 'scheduled_at', 'next_try_at'])
    .where('org_id', '=', orgId)
    .where('sequence_id', 'in', running)
    .where('state', 'in', ['planned', 'retrying'])
    .execute();
  const planned = new Map<string, Map<number, Date>>();
  for (const { enrollment_id, position, scheduled_at, next_try_at } of messages) {
    const at = next_try_at ?? scheduled_at;
    if (at === null) continue;
    planned.set(enrollment_id, (planned.get(enrollment_id) ?? new Map<number, Date>()).set(position, at));
  }
  return sequences.map((row) => ({
    ...row,
    waits: steps.filter(({ sequence_id }) => sequence_id === row.id).map(({ wait_days }) => wait_days),
    enrollments: enrollments
      .filter(({ sequence_id }) => sequence_id === row.id)
      .map(
        ({ id, step_sent, next_send_at }): EnrollmentRow => ({
          step_sent,
          next_send_at,
          planned: planned.get(id) ?? new Map(),
        }),
      ),
  }));
}

/** The budgets of a month, with what was spent since the first and what a day cost lately. */
async function readBudgets(trx: Trx, orgId: string, now: Date, zone: string) {
  const { rows } = await sql<{
    id: string;
    subject: string;
    product_id: string | null;
    campaign_id: string | null;
    amount_micros: number;
    spent_micros: string;
    per_day_micros: string;
  }>`
    select b.id, b.subject, b.product_id, b.campaign_id, b.amount_micros,
      coalesce(sum(c.cost_micros) filter (where c.created_at >=
        date_trunc('month', ${now}::timestamptz at time zone ${zone}) at time zone ${zone}), 0) as spent_micros,
      -- A subject that is younger than the window is taken from its first call, and one day at the least.
      coalesce(sum(c.cost_micros) filter (where c.created_at >= ${now}::timestamptz - make_interval(days => ${paceDays}))
        / greatest(1, extract(epoch from ${now}::timestamptz - min(c.created_at)
          filter (where c.created_at >= ${now}::timestamptz - make_interval(days => ${paceDays}))) / 86400), 0)
        as per_day_micros
    from budgets b
    left join model_calls c on c.org_id = b.org_id
      and c.created_at >= ${now}::timestamptz - make_interval(days => 32) and c.created_at <= ${now}::timestamptz
      and (b.subject = 'organization'
        or (b.subject = 'product' and c.product_id = b.product_id)
        or (b.subject = 'campaign' and c.campaign_id = b.campaign_id))
    where b.org_id = ${orgId} and b.period = 'month' and b.subject in ('organization', 'product', 'campaign')
    group by b.id, b.org_id
    order by b.id`.execute(trx);
  return rows.map((row) => ({
    ...row,
    spent_micros: Number(row.spent_micros),
    per_day_micros: Number(row.per_day_micros),
  }));
}

/** What waits for a person and is not decided by default. What is decided by default moves no date. */
async function readDecisions(trx: Trx, orgId: string) {
  const { rows } = await sql<{
    kind: 'campaign' | 'plan_item' | 'audience';
    id: string;
    campaign_ids: string[];
  }>`
    select 'campaign' as kind, c.id, array[c.id] as campaign_ids from campaigns c
      where c.org_id = ${orgId} and c.state = 'proposed' and c.default_action = 'wait'
    union all
    select 'plan_item', i.id, '{}'::uuid[] from plan_items i
      where i.org_id = ${orgId} and (i.state = 'disputed' or (i.state = 'proposed' and i.default_action = 'wait'))
    union all
    select 'audience', a.id, coalesce((select array_agg(c.id) from campaigns c
        where c.org_id = a.org_id and c.audience_id = a.id and c.state in ('proposed', 'active')), '{}'::uuid[])
      from audiences a
      where a.org_id = ${orgId} and a.state = 'proposed' and a.default_action = 'wait'
    order by kind, id`.execute(trx);
  return rows;
}

/** Running store experiments past `read_after` whose by-hand `stores.experiment_read` task is still waiting. */
async function readOverdueExperiments(trx: Trx, orgId: string, now: Date, zone: string) {
  const today = localTime(now, zone).date;
  const { rows } = await sql<{
    id: string;
    product_id: string;
    store: string;
    venue_id: string | null;
    task_id: string;
    owner_id: string | null;
    read_after: string;
  }>`
    select e.id, e.product_id, e.store, t.venue_id, t.id as task_id, t.owner_id, e.read_after::text as read_after
    from store_experiments e
    join tasks t on t.org_id = e.org_id
      and t.record_kind = 'store_experiment'
      and t.record_id = e.id
      and t.kind = 'stores.experiment_read'
      and t.state in ('scheduled', 'preparing', 'needs_person', 'held', 'sending')
    where e.org_id = ${orgId}
      and e.state = 'running'
      and e.read_after is not null
      and e.read_after <= ${today}::date
    order by e.read_after, e.id, t.id`.execute(trx);
  return rows;
}
