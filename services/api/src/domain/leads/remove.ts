/** Deletes a lead with its people, its facts and its conversations. Chapter 20 `lead.delete`, chapter 14 section 14. */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { ReadContext, WriteContext } from '../../context.ts';
import { deskOf, follow } from '../release/desk.ts';
import { onlyFactsUse } from './captures.ts';
import type { LeadRow } from './shared.ts';
import { dropDraft, droppable, type StoppedLead, stopLead, withdrawAnswer } from './stop.ts';

export interface Held {
  readonly people: number;
  readonly threads: number;
  readonly places: number;
  readonly messages: number;
  readonly entries: number;
}

/** What a deletion would take, and the entries of the do-not-contact list that stay. */
export async function countHeld(ctx: ReadContext, lead: LeadRow): Promise<Held> {
  const { rows } = await sql<Held>`
    select (select count(*)::int from lead_people p where p.org_id = l.org_id and p.lead_id = l.id
        and p.removed_at is null) as people,
      (select count(*)::int from mail_threads t where t.org_id = l.org_id and t.lead_id = l.id) as threads,
      (select count(*)::int from sequence_enrollments e where e.org_id = l.org_id and e.lead_id = l.id
        and e.state in ('scheduled', 'waiting', 'held')) as places,
      (select count(*)::int from sequence_enrollments e
        join sequence_messages m on m.org_id = e.org_id and m.enrollment_id = e.id
        where e.org_id = l.org_id and e.lead_id = l.id and e.state in ('scheduled', 'waiting', 'held')
          and m.state = 'planned') as messages,
      (select count(*)::int from suppression x where x.org_id = l.org_id and x.lifted_at is null
        and ((x.kind = 'domain' and x.value = l.domain) or (x.kind = 'address' and x.value in
          (select p.email from lead_people p where p.org_id = l.org_id and p.lead_id = l.id)))) as entries
    from leads l where l.org_id = ${ctx.orgId} and l.id = ${lead.id}`.execute(ctx.trx);
  const [held] = rows;
  if (held === undefined) throw refuse.notFound('lead');
  return held;
}

/** Refuses while a single note to this person is on its way: it has to be recorded with somebody who is there. */
export async function checkNoNoteLeaves(ctx: ReadContext, personId: string): Promise<void> {
  const leaving = await ctx.trx
    .selectFrom('approvals')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('state', '=', 'approved')
    .where('sending_since', 'is not', null)
    .where('record_kind', '=', 'lead_person')
    .where('record_id', '=', personId)
    .limit(1)
    .executeTakeFirst();
  if (leaving !== undefined) {
    throw refuse.state('being written to', 'An email to them leaves at this moment. Try again in a minute.');
  }
}

/** An email that is on its way at this moment has to have a place to be recorded in. */
export async function checkNothingLeaves(ctx: ReadContext, lead: LeadRow): Promise<void> {
  const { rows } = await sql`
    select from approvals a
    where a.org_id = ${ctx.orgId} and a.state = 'approved' and a.sending_since is not null
      and ((a.record_kind = 'mail_thread' and a.record_id in
          (select t.id from mail_threads t where t.org_id = a.org_id and t.lead_id = ${lead.id}))
        or (a.record_kind = 'lead_person' and a.record_id in
          (select p.id from lead_people p where p.org_id = a.org_id and p.lead_id = ${lead.id})))
    limit 1`.execute(ctx.trx);
  if (rows.length > 0) {
    throw refuse.state('being written to', 'An email to it leaves at this moment. Try again in a minute.');
  }
}

/**
 * The texts of its mails and the captures behind its facts. The rows are marked, and `retention.purge` removes the
 * bytes, as it does for a file that a person deletes.
 */
async function dropFiles(ctx: WriteContext, leadId: string): Promise<number> {
  const { rows } = await sql<{ id: string }>`
    select m.body_file_id as id from mail_messages m
      join mail_threads t on t.org_id = m.org_id and t.id = m.thread_id
      where t.org_id = ${ctx.orgId} and t.lead_id = ${leadId} and m.body_file_id is not null
    union
    select f.capture_file_id from lead_facts f
      where f.org_id = ${ctx.orgId} and f.lead_id = ${leadId} and f.capture_file_id is not null
        and not exists (select from lead_facts o where o.org_id = f.org_id and o.lead_id <> f.lead_id
          and o.capture_file_id = f.capture_file_id)
        and ${onlyFactsUse(sql`f.capture_file_id`)}`.execute(ctx.trx);
  let dropped = 0;
  for (const { id } of rows) {
    const gone = await follow(deskOf(ctx), 'files', id, { from: ['ready', 'failed'], to: 'deleted' });
    if (gone !== null) dropped += 1;
  }
  return dropped;
}

/** What had not left is cancelled first. The entries of the do-not-contact list name no lead, so they stay. */
export async function deleteLead(ctx: WriteContext, lead: LeadRow): Promise<StoppedLead & { files: number }> {
  const reason = 'Its lead was deleted';
  const desk = deskOf(ctx);
  const stopped = await stopLead(ctx, lead.id, { as: 'removed', reason });
  const threads = await ctx.trx
    .selectFrom('mail_threads')
    .select(['id', 'draft_id'])
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', lead.id)
    .orderBy('id')
    .forUpdate()
    .execute();
  for (const thread of threads) await withdrawAnswer(desk, thread, reason);
  const drafts = await ctx.trx
    .selectFrom('drafts')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('state', 'in', droppable)
    .where((eb) =>
      eb.or([
        eb(
          'lead_person_id',
          'in',
          eb
            .selectFrom('lead_people')
            .select('id')
            .where('org_id', '=', ctx.orgId)
            .where('lead_id', '=', lead.id),
        ),
        eb(
          'mail_thread_id',
          'in',
          eb
            .selectFrom('mail_threads')
            .select('id')
            .where('org_id', '=', ctx.orgId)
            .where('lead_id', '=', lead.id),
        ),
      ]),
    )
    .orderBy('id')
    .execute();
  for (const { id } of drafts) await dropDraft(ctx, id);
  const { rows: tasks } = await sql<{ id: string }>`
    select id from tasks where org_id = ${ctx.orgId}
      and ((record_kind = 'lead' and record_id = ${lead.id}) or (record_kind = 'mail_thread' and record_id in
        (select id from mail_threads where org_id = ${ctx.orgId} and lead_id = ${lead.id})))`.execute(
    ctx.trx,
  );
  for (const { id } of tasks) {
    await follow(desk, 'tasks', id, {
      from: ['suggested', 'preparing', 'needs_person', 'held'],
      to: 'cancelled',
      set: { cancel_reason: reason },
      event: 'task.cancelled',
    });
  }
  const files = await dropFiles(ctx, lead.id);
  await ctx.trx.deleteFrom('leads').where('org_id', '=', ctx.orgId).where('id', '=', lead.id).execute();
  return { ...stopped, files };
}
