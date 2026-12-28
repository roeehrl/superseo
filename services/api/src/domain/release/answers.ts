/** What a caller is told of a row: its fingerprint, its times and the link to its page. */
import type { ReleaseDecision, ReleasePayload } from '@superseo/api-contract/ports';
import type { Desk } from './desk.ts';
import { shownHash } from './payload.ts';
import { type ApprovalRow, recordOf } from './rows.ts';

export const approvalLink = (appOrigin: string, id: string): string => `${appOrigin}/approve/${id}`;

export const pendingAnswer = (row: ApprovalRow, appOrigin: string) => ({
  id: row.id,
  state: row.state as 'pending',
  fingerprint: shownHash(row.payload_hash),
  expires_at:
    (row.state === 'approved' ? (row.use_by ?? row.expires_at) : row.expires_at)?.toISOString() ?? '',
  link: approvalLink(appOrigin, row.id),
});

export const releaseAnswer =
  (desk: Desk, appOrigin: string) =>
  (row: ApprovalRow): ReleaseDecision => {
    if (row.kind !== 'standing' || row.standing_approval_id === null) {
      return { outcome: 'pending_approval', approval: pendingAnswer(row, appOrigin) };
    }
    const leavesAt = row.leaves_at ?? desk.now;
    return {
      outcome: 'released',
      released_under: {
        standing_approval_id: row.standing_approval_id,
        approval_id: row.id,
        fingerprint: shownHash(row.payload_hash),
        leaves_at: leavesAt.toISOString(),
        link: approvalLink(appOrigin, row.id),
      },
      item: {
        approval_id: row.id,
        kind: 'standing',
        standing_approval_id: row.standing_approval_id,
        payload: row.payload as ReleasePayload,
        payload_hash: row.payload_hash,
        product_id: row.product_id,
        record: recordOf(row),
        draft_version_id: row.draft_version_id,
        leaves_at: leavesAt,
      },
    };
  };
