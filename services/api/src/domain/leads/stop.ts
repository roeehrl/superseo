/** What ends when a lead moves on: its emails that had not left, its conversations and its open answers. */
import { refuse } from '@superseo/api-contract/ops';
import { sql } from 'kysely';
import type { WriteContext } from '../../context.ts';
import {
  keepTextsOfFewer,
  openStates,
  type StoppedReason,
  stopPeople,
  withdrawEmpty,
} from '../outreach/index.ts';
import { type Act, deskOf, follow } from '../release/desk.ts';
import { cancelAbout } from '../release/requests.ts';
import type { ThreadRow } from './threads.ts';

/** The states of a draft that a person or a rule can still drop. */
export const droppable = [
  'drafting',
  'flagged',
  'ready',
  'waiting_approval',
  'sent_back',
  'approved',
  'stale',
] as const;

type About = Pick<ThreadRow, 'id' | 'draft_id'>;

/** The open requests for an answer in a thread, whichever of its texts they hold. */
export async function openRequests(desk: Act, thread: About) {
  const { rows } = await sql<{ id: string; state: string; is_leaving: boolean }>`
    select a.id, a.state, (a.sending_since is not null or a.sends_done > 0) as is_leaving
    from approvals a left join draft_versions v on v.org_id = a.org_id and v.id = a.draft_version_id
    where a.org_id = ${desk.orgId} and a.state in ('pending', 'approved')
      and ((a.record_kind = 'mail_thread' and a.record_id = ${thread.id}) or v.draft_id = ${thread.draft_id})
    order by a.created_at, a.id`.execute(desk.trx);
  return rows;
}

export const refuseLeaving = () =>
  refuse.state('sending', 'The answer is leaving at this moment and cannot be stopped.', 'thread.get');

/**
 * Withdraws the request for an answer that has not left, and puts the thread back among those that need one.
 * Answers how many were withdrawn.
 */
export async function withdrawAnswer(desk: Act, thread: About, reason: string): Promise<number> {
  const open = await openRequests(desk, thread);
  if (open.some(({ is_leaving }) => is_leaving)) {
    throw refuseLeaving();
  }
  await cancelAbout(desk, { record: { kind: 'mail_thread', id: thread.id } }, { reason });
  if (thread.draft_id !== null) await cancelAbout(desk, { draft_id: thread.draft_id }, { reason });
  await follow(desk, 'mail_threads', thread.id, { from: ['answer_waiting'], to: 'needs_answer' });
  return open.length;
}

/** Drops a text that nobody will send. What was measured against it is measured again (chapter 23 section 9). */
export async function dropDraft(ctx: WriteContext, id: string): Promise<boolean> {
  const dropped = await follow(deskOf(ctx), 'drafts', id, {
    from: droppable,
    to: 'discarded',
    event: 'draft.discarded',
  });
  if (dropped === null) return false;
  await ctx.guardrails.sheetChanged(ctx.port, {
    record: { kind: 'draft', id },
    product_id: String(dropped.product_id),
  });
  return true;
}

/**
 * Closes the threads of a lead that closes (chapter 21 section 11 row 11). With `leavesHandled` those stay whose
 * reply needed nobody: a standing approval may still let the short thanks to a decline go (chapter 14 section 8.5).
 */
export async function closeThreads(
  ctx: WriteContext,
  leadId: string,
  given: { readonly reason: string; readonly leavesHandled: boolean },
): Promise<number> {
  const threads = await ctx.trx
    .selectFrom('mail_threads')
    .select(['id', 'state', 'draft_id'])
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('state', '<>', 'closed')
    .orderBy('id')
    .forUpdate()
    .execute();
  const desk = deskOf(ctx);
  let closed = 0;
  for (const thread of threads) {
    if (given.leavesHandled && thread.state === 'handled') continue;
    await withdrawAnswer(desk, thread, given.reason);
    if (thread.draft_id !== null) await dropDraft(ctx, thread.draft_id);
    const moved = await follow(desk, 'mail_threads', thread.id, {
      from: ['awaiting_reply', 'needs_reading', 'needs_answer', 'handled'],
      to: 'closed',
      event: 'thread.closed',
    });
    if (moved !== null) closed += 1;
  }
  return closed;
}

export interface StoppedLead {
  readonly people_stopped: number;
  readonly messages_cancelled: number;
}

/** Nobody at the lead gets anything more: not from a sequence, and no single note that waits for its yes. */
export async function stopLead(
  ctx: WriteContext,
  leadId: string,
  given: { readonly as: StoppedReason; readonly reason: string },
): Promise<StoppedLead> {
  const desk = deskOf(ctx);
  const places = await ctx.trx
    .selectFrom('sequence_enrollments')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .where('state', 'in', openStates)
    .orderBy('id')
    .execute();
  const { people, messages, sequence_ids } = await stopPeople(
    desk,
    places.map(({ id }) => id),
    given.as,
    given.reason,
  );
  await withdrawEmpty(desk, sequence_ids, given.reason);
  await keepTextsOfFewer(ctx, sequence_ids);
  const known = await ctx.trx
    .selectFrom('lead_people')
    .select('id')
    .where('org_id', '=', ctx.orgId)
    .where('lead_id', '=', leadId)
    .execute();
  for (const { id } of known) {
    await cancelAbout(desk, { record: { kind: 'lead_person', id } }, { reason: given.reason });
  }
  return { people_stopped: people, messages_cancelled: messages };
}
