/** What the two operations around a yes answer, for the tests of what is done with one. */
import { fixedId } from '@superseo/testing/ids';
import type { DataOf } from '../src/define/types.ts';
import { ok } from '../src/testing/index.ts';

const at = '2027-01-12T09:00:00.000Z';
export const fingerprint = '4f1c 09ab 77e2';

/** A request that somebody took back before it left. */
export const cancelled: DataOf<'main', 'approval.cancel'> = {
  id: fixedId('approval', 'one'),
  kind: 'item',
  state: 'cancelled',
  operation: 'approval.request',
  title: 'A reply to a question',
  product_id: null,
  product: null,
  campaign_id: null,
  campaign: null,
  task_id: null,
  draft_id: null,
  draft_version_id: null,
  draft_version: null,
  newer_version: null,
  record: null,
  standing_kind: null,
  text_kind: null,
  language: null,
  route: 'api',
  venue_id: null,
  place: null,
  text_tier: null,
  account_id: null,
  account: null,
  mailbox_id: null,
  mailbox: null,
  author_kind: null,
  author: null,
  payload_hash: '4f1c09ab77e2'.padEnd(64, '0'),
  fingerprint,
  text: null,
  sends: { total: 1, done: 0 },
  asked: { kind: 'job', by: null, run_id: null, at, note: null },
  waits: null,
  second_reader: null,
  standing_approval: null,
  proposed_standing: null,
  checks: null,
  may_approve: null,
  expires_at: null,
  leaves_at: null,
  use_by: null,
  decided: null,
  decision_note: null,
  used_at: null,
  refused: null,
  cancelled: { at, by: null, reason: 'A person stopped it', replaced_by_id: null },
  voided: null,
  expired_at: null,
  placement: null,
  left_until: null,
  notice: null,
  created_at: at,
};

export const given = ok<DataOf<'main', 'approval.give'>>({
  approval: {
    ...cancelled,
    state: 'approved',
    cancelled: null,
    decided: { by: null, at, channel: 'phone', note: null },
  },
  starts: { operation: 'approval.request', leaves_at: at, paused: null, says: 'It leaves now.' },
});

/** A decision by default that a person took back. */
export const undone = ok<DataOf<'main', 'decision.undo'>>({
  id: fixedId('decision', 'one'),
  record_kind: 'plan_item',
  record_id: fixedId('plan_item', 'one'),
  title: 'Answer the question',
  product_id: null,
  record_state: 'proposed',
  decided_by: 'plan.item_accept',
  cancelled_tasks: [],
  used_by: { count: 0, runs: [] },
});
