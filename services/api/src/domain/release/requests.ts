/**
 * A person's yes for one item, and the ways a request ends without one. For the handlers of `approval`.
 * Chapter 21 section 8, chapter 23 section 12, chapter 24 section 7.
 */
import { refuse } from '@superseo/api-contract/ops';
import type { ReleasePayload } from '@superseo/api-contract/ports';
import { checkFreshSignIn } from '../../pipeline/access.ts';
import { ChangedApprovalError } from '../../pipeline/release.ts';
import { checkApprover, signedIn } from './approvers.ts';
import { type Act, byWhom, type Desk } from './desk.ts';
import { readFacts } from './facts.ts';
import { checkFit } from './fit.ts';
import { shownHash, storedAs, timesOf, useBy } from './payload.ts';
import { type ApprovalRow, aboutRow, cancelRow, lockApproval, recordsLeave, recordsReturn } from './rows.ts';
import { paceSlot } from './slots.ts';

const words = (state: string): string => state.replaceAll('_', ' ');

/** Whether the fingerprint that a page showed is that of the stored hash: whole, or as a screen shows it. */
export function showsHash(shown: string, hash: string): boolean {
  const given = shown.replaceAll(/\s/g, '').toLowerCase();
  return given === hash || given === shownHash(hash).replaceAll(' ', '');
}

function mustWait(row: ApprovalRow, next: string): void {
  if (row.kind === 'standing') {
    throw refuse.state(
      words(row.state),
      'It was released under a standing approval and never waited. Stop it instead.',
      'approval.cancel',
    );
  }
  if (row.state !== 'pending') throw refuse.state(words(row.state), next, 'approval.request');
}

/**
 * A person approves exactly this payload. The handler of `approval.give` then calls `ctx.runApproved(id)`,
 * which runs what was asked for in the same transaction.
 */
export async function giveApproval(
  desk: Desk,
  yes: { readonly approval_id: string; readonly fingerprint: string },
): Promise<ApprovalRow> {
  const person = signedIn(desk, 'ApprovalDetail');
  const row = await lockApproval(desk, yes.approval_id);
  mustWait(row, 'It no longer waits. Ask for the approval again.');
  if (row.expires_at !== null && row.expires_at <= desk.now) {
    throw refuse.expired('The request has expired. Ask for the approval again.', {
      operation: 'approval.request',
      screen: 'Approvals',
    });
  }
  if (!showsHash(yes.fingerprint, row.payload_hash)) {
    throw new ChangedApprovalError(
      row.id,
      'The page showed another fingerprint. Open the request again.',
      'approval.get',
    );
  }
  const is = storedAs({ operation: row.operation, payload: row.payload, payload_hash: row.payload_hash });
  if (is === null) {
    throw new ChangedApprovalError(
      row.id,
      'What is stored is not what was asked for, so nobody can approve it. Ask for the approval again.',
    );
  }
  await checkApprover(desk, person, row);

  const payload = row.payload as ReleasePayload;
  checkFreshSignIn({ name: row.operation }, desk.call.caller, payload, desk.now);
  let leavesAt = desk.now;
  if (is === 'item') {
    const item = aboutRow(row);
    const facts = await readFacts(desk.trx, desk.orgId, item);
    await checkFit(desk.trx, desk.orgId, item, facts, desk.now, { holds: true });
    const { send_at } = timesOf(payload);
    const from = new Date(Math.max(desk.now.getTime(), send_at?.getTime() ?? 0));
    leavesAt = await paceSlot(desk.trx, desk.orgId, { ...item, approval_id: row.id }, facts, from);
    if (leavesAt >= useBy(payload, desk.now)) {
      throw refuse.guardrail(
        'pacing',
        `The next free slot in this place is ${leavesAt.toISOString()}. Approve it closer to that time.`,
        { operation: 'approval.request', screen: 'ApprovalDetail' },
      );
    }
  }
  const { row: approved } = await desk.transition({
    table: 'approvals',
    id: row.id,
    from: ['pending'],
    to: 'approved',
    set: {
      decided_at: desk.now,
      decided_by: person.id,
      decided_session_id: person.sessionId,
      decided_channel: person.channel,
      leaves_at: leavesAt,
      use_by: useBy(payload, desk.now),
    },
  });
  if (is === 'item') await recordsLeave(desk, row);
  return approved as unknown as ApprovalRow;
}

/** A person returns it with a note. Whoever may approve it may send it back. */
export async function sendBackApproval(
  desk: Desk,
  back: { readonly approval_id: string; readonly note: string },
): Promise<ApprovalRow> {
  const person = signedIn(desk, 'ApprovalDetail');
  const note = back.note.trim();
  if (note === '') throw refuse.invalid('note', 'Say what has to change.');
  const row = await lockApproval(desk, back.approval_id);
  mustWait(row, 'It no longer waits, so it cannot be sent back.');
  await checkApprover(desk, person, row);
  const { row: returned } = await desk.transition({
    table: 'approvals',
    id: row.id,
    from: ['pending'],
    to: 'sent_back',
    set: {
      decided_at: desk.now,
      decided_by: person.id,
      decided_session_id: person.sessionId,
      decided_channel: person.channel,
      decision_note: note,
    },
  });
  await recordsReturn(desk, row, 'sent_back');
  return returned as unknown as ApprovalRow;
}

/**
 * Withdraws a request, or stops an approved or a released item of which nothing left. An agent may do it as
 * well as a member. What left, or leaves at this moment, is past stopping.
 */
export async function cancelApproval(
  desk: Desk,
  stop: { readonly approval_id: string; readonly reason?: string },
): Promise<ApprovalRow> {
  const row = await lockApproval(desk, stop.approval_id);
  if (row.state !== 'pending' && row.state !== 'approved') {
    throw refuse.state(words(row.state), 'It is over, so there is nothing to stop.', 'approval.get');
  }
  if (row.sending_since !== null) {
    throw refuse.state('sending', 'It is leaving at this moment and cannot be stopped.', 'approval.get');
  }
  if (row.sends_done > 0) {
    throw refuse.state(
      'sending',
      'A part of it already left. Stop what sends the rest.',
      row.record_kind === 'sequence' ? 'outreach.sequence_stop' : 'approval.get',
    );
  }
  const reason = stop.reason?.trim() || (row.state === 'pending' ? 'Withdrawn' : 'Stopped before it left');
  const { by, via } = byWhom(desk);
  const { row: cancelled } = await desk.transition({
    table: 'approvals',
    id: row.id,
    from: ['pending', 'approved'],
    to: 'cancelled',
    set: { cancel_reason: reason, cancelled_at: desk.now, cancelled_by: by, cancelled_via_login_id: via },
  });
  await recordsReturn(desk, row, row.state === 'approved' ? 'stopped' : 'withdrawn');
  return cancelled as unknown as ApprovalRow;
}

/** What makes a request pointless when it changes: its draft, its task, its thread, its sequence. */
export type AboutRequest =
  | { readonly draft_id: string }
  | { readonly task_id: string }
  | { readonly campaign_id: string }
  | { readonly record: { readonly kind: string; readonly id: string } };

/**
 * For the handler or the job that ends what a request is about: `draft.discard`, `task.cancel`,
 * `campaign.discard`, a new message in a thread, a lost recipient, `outreach.sequence_update`. It cancels
 * each request that waits, and each approved row of which nothing left. Answers their ids. With `keepsRecords`, the
 * records of the request are left alone, because the caller changes them itself.
 */
export async function cancelAbout(
  desk: Act,
  about: AboutRequest,
  why: { readonly reason: string; readonly approved?: boolean; readonly keepsRecords?: boolean },
): Promise<string[]> {
  const states = why.approved === false ? ['pending'] : ['pending', 'approved'];
  const rows = await desk.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('state', 'in', states)
    .where('sends_done', '=', 0)
    .where('sending_since', 'is', null)
    .where((eb) => {
      if ('task_id' in about) return eb('task_id', '=', about.task_id);
      if ('campaign_id' in about) return eb('campaign_id', '=', about.campaign_id);
      if ('record' in about) {
        return eb.and([eb('record_kind', '=', about.record.kind), eb('record_id', '=', about.record.id)]);
      }
      return eb(
        'draft_version_id',
        'in',
        eb
          .selectFrom('draft_versions')
          .select('id')
          .where('org_id', '=', desk.orgId)
          .where('draft_id', '=', about.draft_id),
      );
    })
    .forUpdate()
    .execute();
  for (const row of rows) {
    await cancelRow(desk, row, {
      reason: why.reason,
      ...(why.keepsRecords === undefined ? {} : { keepsRecords: why.keepsRecords }),
    });
  }
  return rows.map((row) => row.id);
}

/** The newer version that a request does not hold, for the line on its page. Null: it holds the newest. */
export async function newerVersion(desk: Pick<Desk, 'trx' | 'orgId'>, row: ApprovalRow) {
  if (row.draft_version_id === null) return null;
  const newest = await desk.trx
    .selectFrom('draft_versions as held')
    .innerJoin('draft_versions as newer', (join) =>
      join
        .onRef('newer.draft_id', '=', 'held.draft_id')
        .onRef('newer.org_id', '=', 'held.org_id')
        .onRef('newer.version', '>', 'held.version'),
    )
    .select([
      'newer.id',
      'newer.version',
      'newer.author_kind',
      'newer.author_id',
      'newer.author_agent_type',
      'newer.check_state',
      'newer.created_at',
    ])
    .where('held.org_id', '=', desk.orgId)
    .where('held.id', '=', row.draft_version_id)
    .orderBy('newer.version', 'desc')
    .limit(1)
    .executeTakeFirst();
  return newest ?? null;
}
