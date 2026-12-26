/** The stored times of approvals and of standing approvals, for the job `sweep.timers`. Chapter 21 section 22. */
import { standingLimits } from '@superseo/api-contract/manifest/standing-kinds';
import { type Desk, follow } from './desk.ts';
import { type ApprovalRow, recordsReturn } from './rows.ts';
import { closeUsed } from './sender.ts';
import { endItself } from './standing-stop.ts';

const day = 86_400_000;
const back = (from: Date, days: number): Date => new Date(from.getTime() - days * day);

/** What covers sends until a last day of its own: at that day it is used up, and not expired. */
const runsToItsEnd = ({ record_kind }: ApprovalRow): boolean =>
  record_kind === 'sequence' || record_kind === 'prompt_set';

async function expire(desk: Desk, row: ApprovalRow): Promise<void> {
  await follow(desk, 'approvals', row.id, {
    from: ['pending', 'approved'],
    to: 'expired',
    event: 'approval.expired',
  });
  await recordsReturn(desk, row, 'expired');
}

const due = (desk: Desk, state: 'pending' | 'approved') =>
  desk.trx
    .selectFrom('approvals')
    .selectAll()
    .where('org_id', '=', desk.orgId)
    .where('state', '=', state)
    .where(state === 'pending' ? 'expires_at' : 'use_by', '<=', desk.now)
    .where('sending_since', 'is', null)
    .orderBy('created_at')
    .forUpdate()
    .skipLocked()
    .execute();

/** One standing approval that is due: `standing.ending_soon` 3 days before its end, and its end. */
export async function expireStanding(desk: Desk, id: string): Promise<'ended' | 'ending_soon' | null> {
  const row = await desk.trx
    .selectFrom('standing_approvals')
    .select(['id', 'state', 'ends_at', 'ending_soon_at', 'product_id'])
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .where('state', 'in', ['active', 'paused'])
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) return null;
  if (row.ends_at <= desk.now) {
    await endItself(desk, id, { reason: 'Its date passed' });
    return 'ended';
  }
  if (row.ending_soon_at !== null || back(row.ends_at, standingLimits.ending_soon_days) > desk.now)
    return null;
  await desk.trx
    .updateTable('standing_approvals')
    .set({ ending_soon_at: desk.now })
    .where('org_id', '=', desk.orgId)
    .where('id', '=', id)
    .execute();
  await desk.call.emit({
    name: 'standing.ending_soon',
    record: { kind: 'standing_approval', id },
    product_id: row.product_id,
    state_before: row.state,
    state_after: row.state,
    params: { ends_at: row.ends_at.toISOString() },
  });
  return 'ending_soon';
}

export interface Swept {
  readonly requests_expired: string[];
  readonly approvals_expired: string[];
  readonly approvals_used: string[];
  readonly standing_ending_soon: string[];
  readonly standing_ended: string[];
  readonly proposals_ended: string[];
}

/** Everything of one organization that is due now. Nothing here is ever approved, given or renewed. */
export async function sweepReleases(desk: Desk): Promise<Swept> {
  const swept: Swept = {
    requests_expired: [],
    approvals_expired: [],
    approvals_used: [],
    standing_ending_soon: [],
    standing_ended: [],
    proposals_ended: [],
  };
  for (const row of await due(desk, 'pending')) {
    await expire(desk, row);
    swept.requests_expired.push(row.id);
  }
  for (const row of await due(desk, 'approved')) {
    if (runsToItsEnd(row)) {
      await closeUsed(desk, row);
      swept.approvals_used.push(row.id);
    } else {
      await expire(desk, row);
      swept.approvals_expired.push(row.id);
    }
  }
  const soon = new Date(desk.now.getTime() + standingLimits.ending_soon_days * day);
  const standing = await desk.trx
    .selectFrom('standing_approvals')
    .select('id')
    .where('org_id', '=', desk.orgId)
    .where('state', 'in', ['active', 'paused'])
    .where('ends_at', '<=', soon)
    .execute();
  for (const { id } of standing) {
    const did = await expireStanding(desk, id);
    if (did === 'ended') swept.standing_ended.push(id);
    if (did === 'ending_soon') swept.standing_ending_soon.push(id);
  }
  const unanswered = await desk.trx
    .selectFrom('standing_approvals')
    .select('id')
    .where('org_id', '=', desk.orgId)
    .where('state', '=', 'proposed')
    .where('created_at', '<=', back(desk.now, standingLimits.proposal_ends_after_days))
    .execute();
  for (const { id } of unanswered) {
    if (await endItself(desk, id, { reason: 'Nobody answered in 28 days' })) swept.proposals_ended.push(id);
  }
  return swept;
}
