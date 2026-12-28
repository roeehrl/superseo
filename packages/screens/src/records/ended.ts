/**
 * What became of the thing that a notice was about. Chapter 18b section 6.8: a notice about what was decided
 * shows the outcome, and one that was decided without the person says so.
 */
import type { EventName } from '@superseo/api-contract/manifest/events';
import type { MessageKey } from '@superseo/i18n';

/** The words for each event that ends a notice (chapter 21, by the record's machine). */
export const endedBy = {
  'approval.approved': 'state.approvals.approved',
  'approval.used': 'state.approvals.used',
  'approval.sent_back': 'state.approvals.sent_back',
  'approval.expired': 'state.approvals.expired',
  'approval.cancelled': 'state.approvals.cancelled',
  'approval.void': 'state.approvals.void',
  'standing.given': 'shell.bell.end.given',
  'standing.declined': 'state.standing_approvals.declined',
  'standing.ended': 'state.standing_approvals.ended',
  'standing.renewed': 'shell.bell.end.renewed',
  'standing.tightened': 'shell.bell.end.tightened',
  'standing.resumed': 'shell.bell.end.resumed',
  'standing.released': 'shell.bell.end.released',
  'decision.defaulted': 'shell.bell.end.defaulted',
  'mailbox.connected': 'state.mailboxes.connecting',
  'mailbox.checks_passed': 'state.mailboxes.ramping',
  'mailbox.check_failed': 'state.mailboxes.checks_failing',
  'mailbox.at_ceiling': 'state.mailboxes.sending',
  'mailbox.paused': 'state.mailboxes.paused',
  'mailbox.reconnected': 'shell.bell.end.reconnected',
  'mailbox.resumed': 'shell.bell.end.resumed',
  'mailbox.removed': 'state.mailboxes.removed',
  'connection.healthy': 'state.connections.healthy',
  'connection.degraded': 'shell.bell.end.reconnected',
  'connection.paused': 'state.connections.paused',
  'connection.abandoned': 'state.connections.removed',
  'connection.removed': 'state.connections.removed',
  'sequence.started': 'state.sequences.running',
  'sequence.resumed': 'shell.bell.end.resumed',
  'sequence.stopped': 'state.sequences.stopped',
  'sequence.finished': 'state.sequences.finished',
  'handoff.taken': 'state.handoffs.taken',
  'handoff.returned': 'state.handoffs.returned',
  'handoff.lapsed': 'state.handoffs.lapsed',
  'session.failed': 'state.handoffs.cancelled',
  'webhook.resumed': 'shell.bell.end.resumed',
  'pause.ended': 'shell.bell.end.resumed',
  'thread.answered': 'shell.bell.end.answered',
  'thread.answered_by_hand': 'shell.bell.end.answered',
  'thread.closed': 'state.mail_threads.closed',
  'campaign.confirmed': 'shell.bell.end.accepted',
  'campaign.discarded': 'state.campaigns.discarded',
  'plan_item.accepted': 'state.plan_items.accepted',
  'plan_item.disputed': 'state.plan_items.disputed',
  'plan_item.withdrawn': 'state.plan_items.withdrawn',
  'revision.accepted': 'state.revisions.accepted',
  'revision.rejected': 'state.revisions.rejected',
  'revision.expired': 'state.revisions.expired',
  'lesson.applied': 'state.org_lessons.applied',
  'lesson.review_done': 'state.org_lessons.applied',
  'lesson.rejected': 'state.org_lessons.rejected',
  'lesson.expired': 'state.org_lessons.expired',
  'task.done': 'state.tasks.done',
  'task.skipped': 'state.tasks.skipped',
  'task.not_posted': 'state.tasks.not_posted',
  'task.cancelled': 'state.tasks.cancelled',
} as const satisfies Partial<Record<EventName, MessageKey>>;

type Word = (typeof endedBy)[keyof typeof endedBy];

export const wordOfEnd = (event: string | null): Word | null =>
  event !== null && Object.hasOwn(endedBy, event) ? endedBy[event as keyof typeof endedBy] : null;

/** The machine of each kind of record that a person decides: how it stands is what they answered. */
export const decided = {
  approval: 'approvals',
  standing_approval: 'standing_approvals',
  plan_item: 'plan_items',
  campaign: 'campaigns',
  revision: 'revisions',
  org_lesson: 'org_lessons',
} as const;

export const machineOf = (kind: string) =>
  Object.hasOwn(decided, kind) ? decided[kind as keyof typeof decided] : null;
