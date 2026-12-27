/** Leads as the screens Leads and LeadDetail draw them. Chapter 18a, mockups Leads and LeadDetail. */
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type {
  leadFactSchema,
  leadFullSchema,
  leadPersonSchema,
  leadPlaceSchema,
  leadSchema,
} from '@superseo/api-contract/ops/main/lead';
import type { LeadEvents } from '@superseo/db';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import { actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { type EntryRow, entriesFor, openStates } from '../outreach/index.ts';
import { openRunOn } from './runs.ts';
import {
  findLead,
  fromStoredSource,
  isAddressListed,
  isDomainListed,
  type LeadRow,
  type PersonRow,
} from './shared.ts';

export type ShownLead = Wire<z.output<typeof leadSchema>>;
export type FullLead = Wire<z.output<typeof leadFullSchema>>;
export type ShownPerson = Wire<z.output<typeof leadPersonSchema>>;
type ShownFact = Wire<z.output<typeof leadFactSchema>>;
type Place = Wire<z.output<typeof leadPlaceSchema>>;

/** Of a long history only the last lines are shown. */
const mostEvents = 200;

const uuids = (ids: readonly string[]) => sql`${[...ids]}::uuid[]`;

/**
 * What waits for a person about the lead `l`: a reply to read or to answer, an answer that waits for a yes, or a
 * task. An answer that leaves by itself waits for nobody.
 */
const threadWaits = sql`(select t.id from mail_threads t
  where t.org_id = l.org_id and t.lead_id = l.id and (t.state in ('needs_reading', 'needs_answer')
    or (t.state = 'answer_waiting' and exists (select from approvals a where a.org_id = t.org_id
      and a.state = 'pending' and (a.id = t.approval_id
        or (a.record_kind = 'mail_thread' and a.record_id = t.id)))))
  order by t.last_message_at desc nulls last, t.id limit 1)`;
const taskWaits = sql`(select k.id from tasks k
  where k.org_id = l.org_id and k.record_kind = 'lead' and k.record_id = l.id and k.state = 'needs_person'
  order by k.created_at desc, k.id limit 1)`;
/** Over `leads l`. */
export const needsYou = sql<boolean>`(${threadWaits} is not null or ${taskWaits} is not null)`;

interface PlaceRow {
  readonly key: string;
  readonly sequence_id: string;
  readonly sequence_name: string;
  readonly sequence_state: string;
  readonly state: string;
  readonly step_sent: number;
  readonly steps: number;
  readonly next_send_at: Date | null;
  readonly held_reason: string | null;
  readonly held_until: Date | null;
  readonly stopped_reason: string | null;
}

/** Of each lead or person the place they are in, or the one they had last. */
async function placesOf(
  ctx: ReadContext,
  of: 'lead_id' | 'lead_person_id',
  ids: readonly string[],
): Promise<ReadonlyMap<string, Place>> {
  const { rows } = await sql<PlaceRow>`
    select distinct on (e.${sql.ref(of)}) e.${sql.ref(of)} as key, s.id as sequence_id, s.name as sequence_name,
      s.state as sequence_state, e.state, e.step_sent, e.next_send_at, e.held_reason, e.held_until,
      e.stopped_reason, (select count(*)::int from sequence_steps t
        where t.org_id = s.org_id and t.sequence_id = s.id) as steps
    from sequence_enrollments e join sequences s on s.org_id = e.org_id and s.id = e.sequence_id
    where e.org_id = ${ctx.orgId} and e.${sql.ref(of)} = any(${uuids(ids)})
    order by e.${sql.ref(of)}, (e.state = any(${[...openStates]}::text[])) desc, e.created_at desc, e.id`.execute(
    ctx.trx,
  );
  return new Map(
    rows.map((row) => [
      row.key,
      {
        sequence: {
          id: row.sequence_id,
          name: row.sequence_name,
          state: row.sequence_state as Place['sequence']['state'],
        },
        state: row.state as Place['state'],
        step_sent: row.step_sent,
        steps: row.steps,
        next_send_at: row.next_send_at,
        held:
          row.state === 'held'
            ? { reason: row.held_reason as NonNullable<Place['held']>['reason'], until: row.held_until }
            : null,
        stopped_reason: row.stopped_reason as Place['stopped_reason'],
      },
    ]),
  );
}

interface Around {
  readonly id: string;
  readonly campaign_name: string | null;
  readonly audience_name: string | null;
  readonly referred_name: string | null;
  readonly do_not_contact: boolean;
  readonly fact_id: string | null;
  readonly claim: string | null;
  readonly source_url: string | null;
  readonly read_at: Date | null;
  readonly person_id: string | null;
  readonly person_name: string | null;
  readonly person_role: string | null;
  readonly has_address: boolean | null;
  readonly email_check: string | null;
  readonly reply_thread_id: string | null;
  readonly reply_kind: string | null;
  readonly reply_detail: string | null;
  readonly reply_at: Date | null;
  readonly touch_kind: string | null;
  readonly touch_at: Date | null;
  readonly waiting_thread_id: string | null;
  readonly waiting_state: string | null;
  readonly waiting_draft_id: string | null;
  readonly waiting_task_id: string | null;
}

async function readAround(ctx: ReadContext, ids: readonly string[]): Promise<ReadonlyMap<string, Around>> {
  const { rows } = await sql<Around>`
    select l.id, c.name as campaign_name, a.name as audience_name, r.name as referred_name,
      (l.domain is not null and ${isDomainListed(sql`l.domain`, ctx.orgId)})
        or (coalesce(reach.addresses, 0) > 0 and reach.addresses = reach.listed) as do_not_contact,
      f.id as fact_id, f.claim, f.source_url, f.read_at,
      p.id as person_id, p.name as person_name, p.role as person_role, p.email is not null as has_address,
      p.email_check, m.thread_id as reply_thread_id, m.reply_kind, m.reply_detail, m.happened_at as reply_at,
      v.kind as touch_kind, v.happened_at as touch_at,
      w.id as waiting_thread_id, w.state as waiting_state, w.draft_id as waiting_draft_id,
      ${taskWaits} as waiting_task_id
    from leads l
      left join campaigns c on c.org_id = l.org_id and c.id = l.campaign_id
      left join audiences a on a.org_id = l.org_id and a.id = l.audience_id
      left join leads r on r.org_id = l.org_id and r.id = l.referred_from_lead_id
      left join lateral (select count(*) as addresses,
          count(*) filter (where ${isAddressListed(sql`q.email`, ctx.orgId)}) as listed
        from lead_people q where q.org_id = l.org_id and q.lead_id = l.id and q.removed_at is null
          and q.email is not null) reach on true
      left join lateral (select * from lead_facts x where x.org_id = l.org_id and x.lead_id = l.id
          and x.removed_at is null and x.changed_at is null and x.used_for <> 'disqualifier'
          and x.result is distinct from 'not_met' and x.result is distinct from 'unknown'
        order by array_position(array['signal', 'trait', 'observation'], x.used_for), x.read_at desc, x.id
        limit 1) f on true
      left join lateral (select * from lead_people q where q.org_id = l.org_id and q.lead_id = l.id
          and q.removed_at is null
        order by q.is_primary desc, q.created_at, q.id limit 1) p on true
      left join lateral (select n.thread_id, n.reply_kind, n.reply_detail, n.happened_at
        from mail_threads t join mail_messages n on n.org_id = t.org_id and n.thread_id = t.id
        where t.org_id = l.org_id and t.lead_id = l.id and n.direction = 'inbound'
        order by n.happened_at desc, n.id desc limit 1) m on true
      left join lateral (select e.kind, e.happened_at from lead_events e
        where e.org_id = l.org_id and e.lead_id = l.id
        order by e.happened_at desc, e.created_at desc, e.id desc limit 1) v on true
      left join mail_threads w on w.org_id = l.org_id and w.id = ${threadWaits}
    where l.org_id = ${ctx.orgId} and l.id = any(${uuids(ids)})`.execute(ctx.trx);
  return new Map(rows.map((row) => [row.id, row]));
}

const namedOr = (id: string | null, name: string | null | undefined) =>
  id === null ? null : { id, name: name ?? '' };

/** In the order of `rows`. */
export async function showLeads(ctx: ReadContext, rows: readonly LeadRow[]): Promise<ShownLead[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(({ id }) => id);
  const around = await readAround(ctx, ids);
  const places = await placesOf(ctx, 'lead_id', ids);
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.owner_member_id })),
  );
  return rows.map((row) => {
    const held = around.get(row.id);
    if (held === undefined) throw new Error(`The lead ${row.id} went away while it was read`);
    return {
      id: row.id,
      product_id: row.product_id,
      campaign: namedOr(row.campaign_id, held.campaign_name),
      audience: namedOr(row.audience_id, held.audience_name),
      kind: row.kind as ShownLead['kind'],
      editor_type: row.editor_type as ShownLead['editor_type'],
      name: row.name,
      domain: row.domain,
      country: row.country,
      city: row.city,
      city_source_url: row.city_source_url,
      people_count: row.people_count,
      people_count_source_url: row.people_count_source_url,
      source: {
        kind: fromStoredSource(row.source),
        url: row.source_url,
        referred_from: namedOr(row.referred_from_lead_id, held.referred_name),
      },
      stage: row.stage as ShownLead['stage'],
      stage_since: row.stage_changed_at,
      conversation_step: row.conversation_step as ShownLead['conversation_step'],
      closed:
        row.closed_reason === null
          ? null
          : {
              reason: row.closed_reason as NonNullable<ShownLead['closed']>['reason'],
              note: row.closed_note,
            },
      snoozed_until: row.snoozed_until,
      do_not_contact: held.do_not_contact,
      fit: { score: row.fit_score, summary: row.fit_summary },
      why:
        held.fact_id === null || held.read_at === null
          ? null
          : {
              id: held.fact_id,
              claim: held.claim ?? '',
              source_url: held.source_url ?? '',
              read_at: held.read_at,
            },
      person:
        held.person_id === null
          ? null
          : {
              id: held.person_id,
              name: held.person_name ?? '',
              role: held.person_role,
              has_address: held.has_address === true,
              email_check: held.email_check as NonNullable<ShownLead['person']>['email_check'],
            },
      owner: named({ by: row.owner_member_id }),
      next_step: row.next_step === null ? null : { text: row.next_step, due: row.next_step_due },
      place: places.get(row.id) ?? null,
      last_reply:
        held.reply_thread_id === null || held.reply_at === null
          ? null
          : {
              thread_id: held.reply_thread_id,
              kind: held.reply_kind as NonNullable<ShownLead['last_reply']>['kind'],
              detail: held.reply_detail as NonNullable<ShownLead['last_reply']>['detail'],
              at: held.reply_at,
            },
      last_touch:
        held.touch_kind === null || held.touch_at === null
          ? null
          : { kind: held.touch_kind as NonNullable<ShownLead['last_touch']>['kind'], at: held.touch_at },
      waits:
        held.waiting_thread_id === null && held.waiting_task_id === null
          ? null
          : {
              thread_id: held.waiting_thread_id,
              thread_state: held.waiting_state as NonNullable<ShownLead['waits']>['thread_state'],
              draft_id: held.waiting_draft_id,
              task_id: held.waiting_task_id,
            },
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  });
}

export async function showLead(ctx: ReadContext, id: string): Promise<ShownLead> {
  const [shown] = await showLeads(ctx, [await findLead(ctx, id)]);
  if (shown === undefined) throw refuse.notFound('lead');
  return shown;
}

/** The people of these rows, with where they stand and whether anybody may write to them at all. */
export async function showPeople(ctx: ReadContext, rows: readonly PersonRow[]): Promise<ShownPerson[]> {
  if (rows.length === 0) return [];
  const ids = rows.map(({ id }) => id);
  const places = await placesOf(ctx, 'lead_person_id', ids);
  const listed = await sql<{ id: string }>`
    select p.id from lead_people p where p.org_id = ${ctx.orgId} and p.id = any(${uuids(ids)})
      and p.email is not null and ${isAddressListed(sql`p.email`, ctx.orgId)}`.execute(ctx.trx);
  const onList = new Set(listed.rows.map(({ id }) => id));
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.known_contact_by })),
  );
  return rows.map((row) => ({
    id: row.id,
    lead_id: row.lead_id,
    name: row.name,
    role: row.role,
    email: row.email,
    email_source_url: row.email_source_url,
    email_read_at: row.email_read_at,
    email_check: row.email_check as ShownPerson['email_check'],
    timezone: row.timezone,
    language: row.language,
    is_primary: row.is_primary,
    known_contact:
      row.known_contact_at === null
        ? null
        : { by: named({ by: row.known_contact_by }), at: row.known_contact_at },
    last_written_at: row.last_written_at,
    do_not_contact: onList.has(row.id),
    place: places.get(row.id) ?? null,
  }));
}

const readPeople = (ctx: ReadContext, leadId: string) =>
  ctx.trx
    .selectFrom('lead_people')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('removed_at', 'is', null)
    .orderBy('is_primary', 'desc')
    .orderBy('created_at')
    .orderBy('id')
    .execute();

/** The facts, and beside them the words of their pages as text from outside. */
async function readFacts(ctx: ReadContext, leadId: string): Promise<ShownFact[]> {
  const rows = await ctx.trx
    .selectFrom('lead_facts')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('removed_at', 'is', null)
    .orderBy('read_at', 'desc')
    .orderBy('created_at', 'desc')
    .orderBy('id')
    .execute();
  for (const { id, quote, source_url, read_at } of rows) {
    if (quote !== null) ctx.outside({ from: source_url, source: `lead_fact ${id}`, read_at, text: quote });
  }
  return rows.map((row) => ({
    id: row.id,
    claim: row.claim,
    source_url: row.source_url,
    read_at: row.read_at,
    has_quote: row.quote !== null,
    capture_file_id: row.capture_file_id,
    used_for: row.used_for as ShownFact['used_for'],
    criterion: row.criterion,
    result: row.result as ShownFact['result'],
    changed_at: row.changed_at,
  }));
}

const plain = (text: string): string => text.trim().toLowerCase();

/** The traits and the disqualifiers of its audience that no fact settles. */
async function unknownOf(ctx: ReadContext, row: LeadRow, facts: readonly ShownFact[]): Promise<string[]> {
  if (row.audience_id === null) return [];
  const audience = await ctx.trx
    .selectFrom('audiences')
    .select(['traits', 'disqualifiers'])
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', row.audience_id)
    .executeTakeFirst();
  const settled = new Set(
    facts
      .filter(({ result, changed_at }) => (result === 'met' || result === 'not_met') && changed_at === null)
      .flatMap(({ criterion }) => (criterion === null ? [] : [plain(String(criterion))])),
  );
  return [...(audience?.traits ?? []), ...(audience?.disqualifiers ?? [])].filter(
    (criterion) => !settled.has(plain(criterion)),
  );
}

type ShownEvent = FullLead['events'][number];

async function showEvents(ctx: ReadContext, rows: readonly Selectable<LeadEvents>[]): Promise<ShownEvent[]> {
  const refOf = (row: (typeof rows)[number]) =>
    row.actor_kind === 'recipient' ? {} : { by: row.done_by, via: row.done_via_login_id, run: row.run_id };
  const named = await actorsOf(ctx, rows.map(refOf));
  return rows.map(
    (row): ShownEvent => ({
      id: row.id,
      kind: row.kind as ShownEvent['kind'],
      at: row.happened_at,
      actor_kind: row.actor_kind as ShownEvent['actor_kind'],
      by: named(refOf(row)),
      from_stage: row.from_stage as ShownEvent['from_stage'],
      to_stage: row.to_stage as ShownEvent['to_stage'],
      reply_kind: row.reply_kind as ShownEvent['reply_kind'],
      outcome:
        row.outcome_type === null
          ? null
          : { type: row.outcome_type as NonNullable<ShownEvent['outcome']>['type'], on: row.outcome_on },
      note: row.note,
      sequence_id: row.sequence_id,
      thread_id: row.thread_id,
      task_id: row.task_id,
      run_id: row.run_id,
    }),
  );
}

/** One line of the timeline that was just written, or was there. */
export async function showEvent(ctx: ReadContext, id: string): Promise<ShownEvent> {
  const row = await ctx.trx
    .selectFrom('lead_events')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
  const [shown] = await showEvents(ctx, [row]);
  return shown as ShownEvent;
}

async function readEvents(ctx: ReadContext, leadId: string) {
  const { count } = await ctx.trx
    .selectFrom('lead_events')
    .select(({ fn }) => fn.countAll<string>().as('count'))
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .executeTakeFirstOrThrow();
  const newest = await ctx.trx
    .selectFrom('lead_events')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .orderBy('happened_at', 'desc')
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(mostEvents)
    .execute();
  return { events: await showEvents(ctx, newest.reverse()), total: Number(count) };
}

/** When it came to each stage for the first time. What is older than the timeline began as `found`. */
async function stagesOf(ctx: ReadContext, row: LeadRow): Promise<FullLead['stages']> {
  const { rows } = await sql<{ stage: string; at: Date }>`
    select to_stage as stage, min(happened_at) as at from lead_events
    where org_id = ${ctx.orgId} and lead_id = ${row.id} and to_stage is not null
    group by to_stage`.execute(ctx.trx);
  const at = new Map(rows.map((one) => [one.stage, one.at]));
  if (!at.has('found')) at.set('found', row.created_at);
  if (!at.has(row.stage)) at.set(row.stage, row.stage_changed_at);
  return [...at]
    .map(([stage, when]) => ({ stage: stage as ShownLead['stage'], at: when }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
}

async function readThreads(ctx: ReadContext, leadId: string): Promise<FullLead['threads']> {
  const rows = await ctx.trx
    .selectFrom('mail_threads as t')
    .select((eb) => [
      't.id',
      't.state',
      't.subject',
      't.lead_person_id',
      't.reply_kind',
      't.draft_id',
      't.last_message_at',
      eb
        .selectFrom('mail_messages as m')
        .select(({ fn }) => fn.countAll<string>().as('count'))
        .whereRef('m.org_id', '=', 't.org_id')
        .whereRef('m.thread_id', '=', 't.id')
        .as('messages'),
    ])
    .where('t.org_id', '=', ctx.orgId)
    .where('t.lead_id', '=', leadId)
    .orderBy(sql`t.last_message_at desc nulls last`)
    .orderBy('t.id')
    .execute();
  type Shown = FullLead['threads'][number];
  return rows.map((row) => ({
    id: row.id,
    state: row.state as Shown['state'],
    subject: row.subject,
    person_id: row.lead_person_id,
    reply_kind: row.reply_kind as Shown['reply_kind'],
    draft_id: row.draft_id,
    messages: Number(row.messages),
    last_message_at: row.last_message_at,
  }));
}

/** The entries of the do-not-contact list that hold for its domain or for one of its people. */
async function entriesOf(ctx: ReadContext, row: LeadRow, people: readonly PersonRow[]): Promise<EntryRow[]> {
  const found = new Map<string, EntryRow>();
  const look = async (kind: 'address' | 'domain', value: string) => {
    for (const entry of await entriesFor(ctx.trx, ctx.orgId, { kind, value: value.toLowerCase() })) {
      found.set(entry.id, entry);
    }
  };
  if (row.domain !== null) await look('domain', row.domain);
  for (const { email } of people) if (email !== null) await look('address', email);
  return [...found.values()];
}

/** The whole lead. The words of public pages go out beside it, as text from outside. */
export async function showWholeLead(ctx: ReadContext, row: LeadRow): Promise<FullLead> {
  const [shown] = await showLeads(ctx, [row]);
  if (shown === undefined) throw refuse.notFound('lead');
  const people = await readPeople(ctx, row.id);
  const facts = await readFacts(ctx, row.id);
  const { events, total } = await readEvents(ctx, row.id);
  const added = { by: row.created_by, via: row.created_via_login_id };
  const found = events.find(({ kind }) => kind === 'found');
  const named = await actorsOf(ctx, [added]);
  const entries = await entriesOf(ctx, row, people);
  return {
    ...shown,
    added: { by: named(added) ?? found?.by ?? null, at: row.created_at },
    reference_permission: {
      given: row.reference_permission as FullLead['reference_permission']['given'],
      at: row.reference_permission_at,
    },
    stages: await stagesOf(ctx, row),
    people: await showPeople(ctx, people),
    facts,
    unknown: await unknownOf(ctx, row, facts),
    events,
    events_total: total,
    threads: await readThreads(ctx, row.id),
    do_not_contact_entries: entries.map((entry) => ({
      id: entry.id,
      kind: entry.kind as 'address' | 'domain',
      value: entry.value,
      at: entry.added_at,
    })),
    refresh_run_id: await openRunOn(ctx, { lead_id: row.id }),
  };
}
