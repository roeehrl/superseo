/** Reading sequences for the screens Sequences and SequenceDetail. Chapter 14 sections 6 and 12, 18a section 11. */
import type { MailboxState } from '@superseo/api-contract/manifest/machines/mailbox';
import {
  type SequenceEnrollmentState,
  type SequenceState,
  sequenceEnrollmentStateSchema,
} from '@superseo/api-contract/manifest/machines/sequence';
import { refuse, type Wire } from '@superseo/api-contract/ops';
import type {
  sequenceDetailSchema,
  sequencePersonSchema,
  sequenceReleaseSchema,
  sequenceSchema,
} from '@superseo/api-contract/ops/main/outreach';
import type { Sequences } from '@superseo/db';
import { wallClock } from '@superseo/guardrails/sending';
import { sendingHoursShape } from '@superseo/guardrails/shapes';
import { type Selectable, sql } from 'kysely';
import type { z } from 'zod';
import { type ActorRef, actorsOf } from '../../actors.ts';
import type { ReadContext } from '../../context.ts';
import { shownHash } from '../release/payload.ts';
import { factsUsedShape, leftOutShape } from './shapes.ts';
import { wordsIn } from './text.ts';

export type SequenceRow = Selectable<Sequences>;
export type ShownSequence = Wire<z.output<typeof sequenceSchema>>;
export type SequenceDetail = Wire<z.output<typeof sequenceDetailSchema>>;
type ShownPerson = Wire<z.output<typeof sequencePersonSchema>>;
type ShownRelease = Wire<z.output<typeof sequenceReleaseSchema>>;
type Named = Awaited<ReturnType<typeof actorsOf>>;

/** The row, for a caller who may see its product. A change locks it. */
export async function findSequence(ctx: ReadContext, id: string, lock = false): Promise<SequenceRow> {
  let query = ctx.trx
    .selectFrom('sequences')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('id', '=', id);
  if (lock) query = query.forUpdate();
  const row = await query.executeTakeFirst();
  if (row === undefined) throw refuse.notFound('sequence');
  ctx.inScope(row.product_id);
  return row;
}

const ids = (rows: readonly { id: string }[]) => sql`${rows.map(({ id }) => id)}::uuid[]`;
const numbers = <Key extends string>(row: Readonly<Record<Key, unknown>> | undefined, key: Key): number =>
  Number(row?.[key] ?? 0);

/** What stands around the rows of sequences, read once for all of them. */
async function readAround(ctx: ReadContext, rows: readonly SequenceRow[]) {
  const { trx, orgId } = ctx;
  const given = ids(rows);
  const { rows: counts } = await sql<{
    id: string;
    steps: string;
    written_to: string;
    unsubscribed: string;
    sent: string;
    planned: string;
    bounced: string;
    replied: string;
  }>`
    select s.id,
      (select count(*) from sequence_steps t where t.org_id = s.org_id and t.sequence_id = s.id) as steps,
      e.written_to, e.unsubscribed, m.sent, m.planned, m.bounced,
      (select count(*) from mail_threads t where t.org_id = s.org_id and t.sequence_id = s.id
        and exists (select from mail_messages x where x.org_id = t.org_id and x.thread_id = t.id
          and x.direction = 'inbound' and x.reply_kind is distinct from 'bounce')) as replied
    from sequences s
    cross join lateral (select count(*) filter (where step_sent > 0) as written_to,
        count(*) filter (where stopped_reason = 'unsubscribe') as unsubscribed
      from sequence_enrollments where org_id = s.org_id and sequence_id = s.id) e
    cross join lateral (select count(*) filter (where state in ('sent', 'bounced')) as sent,
        count(*) filter (where state in ('planned', 'retrying')) as planned,
        count(*) filter (where state = 'bounced') as bounced
      from sequence_messages where org_id = s.org_id and sequence_id = s.id) m
    where s.org_id = ${orgId} and s.id = any (${given})`.execute(trx);
  const { rows: people } = await sql<{ id: string; state: SequenceEnrollmentState; count: string }>`
    select sequence_id as id, state, count(*) as count from sequence_enrollments
    where org_id = ${orgId} and sequence_id = any (${given}) group by sequence_id, state`.execute(trx);
  const { rows: names } = await sql<{
    id: string;
    campaign: string | null;
    audience_id: string | null;
    audience: string | null;
    address: string | null;
    mailbox_state: MailboxState | null;
  }>`
    select s.id, c.name as campaign, a.id as audience_id, a.name as audience, m.address::text as address, m.state as mailbox_state
    from sequences s
      left join campaigns c on c.org_id = s.org_id and c.id = s.campaign_id
      left join lateral (select case when count(distinct l.audience_id) = 1 and count(*) = count(l.audience_id)
          then min(l.audience_id::text)::uuid end as audience_id
        from sequence_enrollments e join leads l on l.org_id = e.org_id and l.id = e.lead_id
        where e.org_id = s.org_id and e.sequence_id = s.id) p on true
      left join audiences a on a.org_id = s.org_id and a.id = coalesce(c.audience_id, p.audience_id)
      left join mailboxes m on m.org_id = s.org_id and m.id = s.mailbox_id
    where s.org_id = ${orgId} and s.id = any (${given})`.execute(trx);
  const held = rows.flatMap(({ approval_id }) => (approval_id === null ? [] : [approval_id]));
  const approvals =
    held.length === 0
      ? []
      : await trx
          .selectFrom('approvals as a')
          .leftJoin('standing_approvals as s', (join) =>
            join.onRef('s.org_id', '=', 'a.org_id').onRef('s.id', '=', 'a.standing_approval_id'),
          )
          .select([
            'a.id',
            'a.kind',
            'a.state',
            'a.payload_hash',
            'a.asked_by',
            'a.asked_via_login_id',
            'a.asked_run_id',
            'a.created_at',
            'a.decided_by',
            'a.decided_at',
            'a.expires_at',
            'a.leaves_at',
            'a.sends_done',
            'a.sends_total',
            's.id as standing_id',
            's.ends_at',
          ])
          .where('a.org_id', '=', orgId)
          .where('a.id', 'in', held)
          .execute();
  return { counts, people, names, approvals };
}
type Around = Awaited<ReturnType<typeof readAround>>;
type HeldApproval = Around['approvals'][number];

const createdBy = (row: SequenceRow): ActorRef => ({
  by: row.created_by,
  via: row.created_via_login_id,
  run: row.created_run_id,
});
const askedBy = (row: HeldApproval): ActorRef => ({
  by: row.asked_by,
  via: row.asked_via_login_id,
  run: row.asked_run_id,
});

const showRelease = (row: HeldApproval, named: Named): ShownRelease => ({
  approval_id: row.id,
  state: row.state,
  kind: row.kind as ShownRelease['kind'],
  standing_approval:
    row.standing_id === null || row.ends_at === null ? null : { id: row.standing_id, ends_at: row.ends_at },
  approved: row.decided_at === null ? null : { by: named({ by: row.decided_by }), at: row.decided_at },
  asked: { by: named(askedBy(row)), at: row.created_at },
  expires_at: row.expires_at,
  leaves_at: row.leaves_at,
  fingerprint: shownHash(row.payload_hash),
  sends_done: row.sends_done,
  sends_most: row.sends_total,
});

function showOne(row: SequenceRow, around: Around, named: Named): ShownSequence {
  const counts = around.counts.find(({ id }) => id === row.id);
  const names = around.names.find(({ id }) => id === row.id);
  const by_state = Object.fromEntries(
    sequenceEnrollmentStateSchema.options.map((state) => [
      state,
      numbers(
        around.people.find((one) => one.id === row.id && one.state === state),
        'count',
      ),
    ]),
  ) as Record<SequenceEnrollmentState, number>;
  const approval = around.approvals.find(({ id }) => id === row.approval_id);
  return {
    id: row.id,
    name: row.name,
    product_id: row.product_id,
    campaign: row.campaign_id === null ? null : { id: row.campaign_id, name: names?.campaign ?? '' },
    audience: names?.audience_id == null ? null : { id: names.audience_id, name: names.audience ?? '' },
    lead_kind: row.lead_kind as ShownSequence['lead_kind'],
    mailbox:
      row.mailbox_id === null || names?.mailbox_state == null
        ? null
        : { id: row.mailbox_id, address: names.address ?? '', state: names.mailbox_state },
    state: row.state as SequenceState,
    state_reason: row.state_reason,
    state_since: row.state_changed_at,
    cap_per_day: row.cap_per_day,
    sending_hours: row.sending_hours === null ? null : sendingHoursShape.parse(row.sending_hours),
    not_before: row.not_before,
    not_after: row.not_after,
    steps: numbers(counts, 'steps'),
    people: {
      all: Object.values(by_state).reduce((all, some) => all + some, 0),
      written_to: numbers(counts, 'written_to'),
      by_state,
    },
    messages: {
      sent: numbers(counts, 'sent'),
      planned: numbers(counts, 'planned'),
      bounced: numbers(counts, 'bounced'),
    },
    replied: numbers(counts, 'replied'),
    unsubscribed: numbers(counts, 'unsubscribed'),
    release: approval === undefined ? null : showRelease(approval, named),
    created: { by: named(createdBy(row)), at: row.created_at },
    started_at: row.started_at,
    ended_at: row.stopped_at ?? row.finished_at,
  };
}

export async function showSequences(
  ctx: ReadContext,
  rows: readonly SequenceRow[],
): Promise<ShownSequence[]> {
  if (rows.length === 0) return [];
  const around = await readAround(ctx, rows);
  const named = await actorsOf(ctx, [
    ...rows.map(createdBy),
    ...around.approvals.flatMap((row) => [askedBy(row), { by: row.decided_by }]),
  ]);
  return rows.map((row) => showOne(row, around, named));
}

/**
 * The public facts by which leads qualified: what settled a trait of the audience or gave a reason to write now
 * (chapter 14 sections 5.2 and 5.4). A fact that was taken away, or that its page says no more, is not one.
 */
export async function qualifyingFacts(ctx: ReadContext, leadIds: readonly string[]) {
  if (leadIds.length === 0) return [];
  return ctx.trx
    .selectFrom('lead_facts as f')
    .innerJoin('leads as l', (join) =>
      join.onRef('l.org_id', '=', 'f.org_id').onRef('l.id', '=', 'f.lead_id'),
    )
    .select([
      'f.id',
      'f.lead_id',
      'l.name as lead_name',
      'f.claim',
      'f.criterion',
      'f.source_url',
      'f.read_at',
    ])
    .where('f.org_id', '=', ctx.orgId)
    .where('f.lead_id', 'in', [...leadIds])
    .where('f.used_for', 'in', ['trait', 'signal'])
    .where((eb) => eb.or([eb('f.result', 'is', null), eb('f.result', '=', 'met')]))
    .where('f.removed_at', 'is', null)
    .where('f.changed_at', 'is', null)
    .orderBy(sql`f.used_for = 'signal'`)
    .orderBy('f.created_at')
    .orderBy('f.id')
    .execute();
}

/** The people, each with where they stand, their own sentence and the public fact behind it. */
async function readPeople(
  ctx: ReadContext,
  sequenceId: string,
  release: ShownRelease | null,
): Promise<ShownPerson[]> {
  const rows = await ctx.trx
    .selectFrom('sequence_enrollments as e')
    .innerJoin('lead_people as p', (join) =>
      join.onRef('p.org_id', '=', 'e.org_id').onRef('p.id', '=', 'e.lead_person_id'),
    )
    .innerJoin('leads as l', (join) =>
      join.onRef('l.org_id', '=', 'e.org_id').onRef('l.id', '=', 'e.lead_id'),
    )
    .leftJoin('sequence_messages as m', (join) =>
      join.onRef('m.org_id', '=', 'e.org_id').onRef('m.enrollment_id', '=', 'e.id').on('m.position', '=', 1),
    )
    .leftJoin('lead_facts as f', (join) =>
      join.onRef('f.org_id', '=', 'm.org_id').onRef('f.id', '=', 'm.lead_fact_id'),
    )
    .leftJoin('mail_threads as t', (join) =>
      join.onRef('t.org_id', '=', 'e.org_id').onRef('t.id', '=', 'e.thread_id'),
    )
    .select([
      'e.id',
      'e.lead_id',
      'e.lead_person_id',
      'e.state',
      'e.state_changed_at',
      'e.step_sent',
      'e.next_send_at',
      'e.held_reason',
      'e.held_until',
      'e.stopped_reason',
      'e.thread_id',
      'e.added_by',
      'e.added_via_login_id',
      'e.created_at',
      'p.name',
      'p.role',
      'p.email',
      'l.name as lead_name',
      'l.fit_summary',
      'm.variable_line',
      'm.sent_at',
      'f.id as fact_id',
      'f.claim',
      'f.source_url',
      'f.read_at',
      't.reply_kind',
    ])
    .where('e.org_id', '=', ctx.orgId)
    .where('e.sequence_id', '=', sequenceId)
    .orderBy('e.created_at')
    .orderBy('p.name')
    .orderBy('e.id')
    .execute();
  const named = await actorsOf(
    ctx,
    rows.map((row) => ({ by: row.added_by, via: row.added_via_login_id })),
  );
  const facts = await qualifyingFacts(ctx, [...new Set(rows.map(({ lead_id }) => lead_id))]);
  return rows.map((row) => ({
    enrollment_id: row.id,
    person_id: row.lead_person_id,
    name: row.name,
    role: row.role,
    address: row.email,
    lead: { id: row.lead_id, name: row.lead_name },
    state: row.state as SequenceEnrollmentState,
    state_since: row.state_changed_at,
    step_sent: row.step_sent,
    first_sent_at: row.sent_at,
    next_send_at: row.next_send_at,
    held:
      row.state === 'held'
        ? {
            reason: row.held_reason as NonNullable<ShownPerson['held']>['reason'],
            until: row.held_until,
          }
        : null,
    stopped_reason: row.stopped_reason as ShownPerson['stopped_reason'],
    reply: row.reply_kind as ShownPerson['reply'],
    thread_id: row.thread_id,
    personal_line: row.variable_line,
    lead_fact:
      row.fact_id === null || row.claim === null || row.source_url === null || row.read_at === null
        ? null
        : { id: row.fact_id, claim: row.claim, source_url: row.source_url, read_at: row.read_at },
    fit_summary: row.fit_summary,
    qualified_by: facts
      .filter(({ lead_id }) => lead_id === row.lead_id)
      .map(({ id, claim, criterion, source_url, read_at }) => ({
        id,
        claim,
        criterion,
        source_url,
        read_at,
      })),
    added: { by: named({ by: row.added_by, via: row.added_via_login_id }), at: row.created_at },
    // Nobody joins one that runs, so all entered with its release but those who were taken out before it.
    standing_approval_id:
      release === null || (row.state === 'stopped' && row.state_changed_at < new Date(release.asked.at))
        ? null
        : (release.standing_approval?.id ?? null),
  }));
}

async function readSteps(ctx: ReadContext, sequenceId: string): Promise<SequenceDetail['step_texts']> {
  const steps = await ctx.trx
    .selectFrom('sequence_steps')
    .selectAll()
    .where('org_id', '=', ctx.orgId)
    .where('sequence_id', '=', sequenceId)
    .orderBy('position')
    .execute();
  // An answer belongs to the newest step that had left when it came.
  const { rows } = await sql<{
    position: number;
    sent: string;
    bounced: string;
    planned: string;
    replies: string;
  }>`
    select m.position, count(*) filter (where m.state in ('sent', 'bounced')) as sent,
      count(*) filter (where m.state = 'bounced') as bounced,
      count(*) filter (where m.state in ('planned', 'retrying')) as planned,
      count(*) filter (where answered.at >= m.sent_at
        and not exists (select from sequence_messages later where later.org_id = m.org_id
          and later.enrollment_id = m.enrollment_id and later.position > m.position
          and later.sent_at <= answered.at)) as replies
    from sequence_messages m
      join sequence_enrollments e on e.org_id = m.org_id and e.id = m.enrollment_id
      left join lateral (select min(x.happened_at) as at from mail_messages x
        where x.org_id = e.org_id and x.thread_id = e.thread_id and x.direction = 'inbound'
          and x.reply_kind is distinct from 'bounce') answered on true
    where m.org_id = ${ctx.orgId} and m.sequence_id = ${sequenceId} group by m.position`.execute(ctx.trx);
  return steps.map((step) => {
    const counts = rows.find(({ position }) => position === step.position);
    return {
      id: step.id,
      position: step.position,
      subject: step.subject,
      body: step.body,
      wait_days: step.wait_days,
      author_kind: step.author_kind as SequenceDetail['step_texts'][number]['author_kind'],
      suggested_body: step.suggested_body,
      words: wordsIn(step.body),
      sent: numbers(counts, 'sent'),
      bounced: numbers(counts, 'bounced'),
      replies: numbers(counts, 'replies'),
      planned: numbers(counts, 'planned'),
    };
  });
}

async function readResults(ctx: ReadContext, row: SequenceRow): Promise<SequenceDetail['results']> {
  const { rows: threads } = await sql<
    Record<
      'interested' | 'not_now' | 'unsubscribe' | 'bounce' | 'out_of_office' | 'not_sorted' | 'complaints',
      string
    >
  >`
    select count(*) filter (where kind = 'interested') as interested,
      count(*) filter (where kind = 'not_now') as not_now,
      count(*) filter (where kind = 'unsubscribe') as unsubscribe,
      count(*) filter (where kind = 'bounce') as bounce,
      count(*) filter (where kind = 'out_of_office') as out_of_office,
      count(*) filter (where kind is null) as not_sorted, coalesce(sum(complaints), 0) as complaints
    from (select (array_agg(x.reply_kind order by x.happened_at desc, x.id desc))[1] as kind,
        count(*) filter (where x.is_complaint) as complaints
      from mail_threads t join mail_messages x on x.org_id = t.org_id and x.thread_id = t.id
      where t.org_id = ${ctx.orgId} and t.sequence_id = ${row.id} and x.direction = 'inbound'
      group by t.id) answered`.execute(ctx.trx);
  // An outcome that names no sequence counts for the one that wrote to the lead before it.
  const { rows: outcomes } = await sql<{ type: string; count: string; last_on: string }>`
    select v.outcome_type as type, count(*) as count,
      to_char(max(coalesce(v.outcome_on, v.happened_at::date)), 'YYYY-MM-DD') as last_on
    from lead_events v
    where v.org_id = ${ctx.orgId} and v.kind = 'outcome_recorded' and (v.sequence_id = ${row.id}
      or (v.sequence_id is null and v.happened_at >= ${row.started_at}
        and exists (select from sequence_enrollments e where e.org_id = v.org_id and e.lead_id = v.lead_id
          and e.sequence_id = ${row.id} and e.step_sent > 0)))
    group by v.outcome_type order by v.outcome_type`.execute(ctx.trx);
  const [replies] = threads;
  return {
    replies: {
      interested: numbers(replies, 'interested'),
      not_now: numbers(replies, 'not_now'),
      unsubscribe: numbers(replies, 'unsubscribe'),
      bounce: numbers(replies, 'bounce'),
      out_of_office: numbers(replies, 'out_of_office'),
    },
    replies_not_sorted: numbers(replies, 'not_sorted'),
    complaints: numbers(replies, 'complaints'),
    outcomes: outcomes.map(({ type, count, last_on }) => ({
      type: type as SequenceDetail['results']['outcomes'][number]['type'],
      count: Number(count),
      last_on,
    })),
  };
}

async function readDays(ctx: ReadContext, sequenceId: string): Promise<SequenceDetail['days']> {
  const { time_zone } = await ctx.trx
    .selectFrom('organizations')
    .select('time_zone')
    .where('id', '=', ctx.orgId)
    .executeTakeFirstOrThrow();
  const rows = await ctx.trx
    .selectFrom('sequence_messages')
    .select(['state', 'sent_at', 'next_try_at', 'scheduled_at'])
    .where('org_id', '=', ctx.orgId)
    .where('sequence_id', '=', sequenceId)
    .where('state', 'in', ['planned', 'retrying', 'sent', 'bounced'])
    .execute();
  const days = new Map<string, { sent: number; planned: number }>();
  for (const { state, sent_at, next_try_at, scheduled_at } of rows) {
    const left = state === 'sent' || state === 'bounced';
    const at = left ? sent_at : (next_try_at ?? scheduled_at);
    if (at === null) continue;
    const { day } = wallClock(at, time_zone);
    const counted = days.get(day) ?? { sent: 0, planned: 0 };
    counted[left ? 'sent' : 'planned'] += 1;
    days.set(day, counted);
  }
  return [...days].map(([day, counted]) => ({ day, ...counted })).sort((a, b) => a.day.localeCompare(b.day));
}

/**
 * What finding and qualifying its people and writing its texts cost. A run that found fifty leads, of whom ten are in this
 * sequence, counts for a fifth: the whole of it would be counted again in the next sequence. A turn of a supervisor
 * is no preparation of one sequence, and is left out.
 */
async function preparedCost(ctx: ReadContext, row: SequenceRow): Promise<number | null> {
  const { rows } = await sql<{ cost: string | null }>`
    with lines as (
      select distinct coalesce((v.details->>'run_id')::uuid, v.run_id) as run_id, v.lead_id,
        exists (select from sequence_enrollments e where e.org_id = v.org_id and e.lead_id = v.lead_id
          and e.sequence_id = ${row.id}) as is_in
      from lead_events v where v.org_id = ${ctx.orgId} and v.kind in ('found', 'qualified')),
    parts as (
      select run_id, count(*) filter (where is_in)::numeric / count(*) as part from lines
      where run_id is not null group by run_id having bool_or(is_in)
      union all select ${row.created_run_id}::uuid, 1),
    most as (select run_id, max(part) as part from parts group by run_id)
    select round(sum(r.spent_micros * m.part)) as cost from most m
      join runs r on r.org_id = ${ctx.orgId} and r.id = m.run_id
    where r.agent_type not in ('supervisor', 'orchestrator')`.execute(ctx.trx);
  const cost = rows[0]?.cost ?? null;
  return cost === null ? null : Number(cost);
}

/** One sequence, whole: `outreach.sequence_get`, and the answer of whatever changes one. */
export async function sequenceDetail(ctx: ReadContext, row: SequenceRow): Promise<SequenceDetail> {
  const [shown] = await showSequences(ctx, [row]);
  if (shown === undefined) throw new Error(`The sequence ${row.id} is gone`);
  const people_in_it = await readPeople(ctx, row.id, shown.release);
  return {
    ...shown,
    release:
      shown.release === null
        ? null
        : {
            ...shown.release,
            people_entered: people_in_it.filter((one) => one.standing_approval_id !== null).length,
          },
    prepared_cost_micros: await preparedCost(ctx, row),
    opt_out_line: row.opt_out_line,
    language: row.language,
    note: row.note,
    facts_used: factsUsedShape.parse(row.facts_used),
    claims_left_out: leftOutShape.parse(row.claims_left_out),
    step_texts: await readSteps(ctx, row.id),
    people_in_it,
    results: await readResults(ctx, row),
    days: await readDays(ctx, row.id),
  };
}
