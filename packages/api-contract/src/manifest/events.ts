/**
 * Every event the platform writes to the event hub. An event is named `record.what_happened` (chapter 21
 * section 1). Chapter 01 section 8, chapter 21 (the Event column of each machine, sections 25.1 to 28),
 * chapter 04 section 7 and chapter 28 section 8. The entries are in the order of chapter 21.
 *
 * `records` names the tables of chapter 27 whose row the event is about: the first is the usual one.
 * `payload` holds what a chapter says the event carries beyond `eventCarries`.
 * `subject` is the observability subject of chapter 16 section 13.2, for the two records that are the
 * platform's own material; an organization's own records have none.
 *
 * Job kinds (`notify.send`, `standing.expire`), task kinds, model tasks and metrics are also written with a
 * dot and are not events (chapter 27 section 21). Security events are rows of `security_events`.
 */
import { z } from 'zod';

interface EventEntry {
  key: string;
  records: readonly [string, ...string[]];
  payload: readonly string[];
  subject: 'shared_knowledge' | 'platform_learning' | null;
  source: string;
  note?: string;
}

/**
 * What every event carries: the record's id, the state before and after, and who caused it. Chapter 21
 * section 1 and chapter 27, the `events` table.
 */
export const eventCarries = ['record_id', 'state_before', 'state_after', 'caused_by'] as const;

/** How long events are kept, which is how far back a cursor reaches. Chapter 01 section 8. */
export const eventKeptDays = 14;

/** The events, in the order of chapter 21. */
export const events = [
  // Product
  { key: 'product.registered', records: ['products'], payload: [], subject: null, source: '21 §2' },
  { key: 'product.learning_started', records: ['products'], payload: [], subject: null, source: '21 §2' },
  { key: 'product.profile_proposed', records: ['products'], payload: [], subject: null, source: '21 §2' },
  { key: 'product.learning_failed', records: ['products'], payload: [], subject: null, source: '21 §2' },
  { key: 'product.profile_confirmed', records: ['products'], payload: [], subject: null, source: '21 §2' },
  { key: 'product.planning_started', records: ['products'], payload: [], subject: null, source: '21 §2' },
  { key: 'product.plan_proposed', records: ['products'], payload: [], subject: null, source: '21 §2' },
  { key: 'product.planned', records: ['products'], payload: [], subject: null, source: '21 §2' },
  { key: 'product.archived', records: ['products'], payload: [], subject: null, source: '21 §2' },
  { key: 'product.restored', records: ['products'], payload: [], subject: null, source: '21 §2' },
  { key: 'product.deleted', records: ['products'], payload: [], subject: null, source: '21 §2' },
  // Plan item
  { key: 'plan_item.proposed', records: ['plan_items'], payload: [], subject: null, source: '21 §3' },
  { key: 'plan_item.accepted', records: ['plan_items'], payload: [], subject: null, source: '21 §3' },
  { key: 'plan_item.disputed', records: ['plan_items'], payload: [], subject: null, source: '21 §3' },
  { key: 'plan_item.revised', records: ['plan_items'], payload: [], subject: null, source: '21 §3' },
  { key: 'plan_item.started', records: ['plan_items'], payload: [], subject: null, source: '21 §3' },
  { key: 'plan_item.done', records: ['plan_items'], payload: [], subject: null, source: '21 §3' },
  { key: 'plan_item.withdrawn', records: ['plan_items'], payload: [], subject: null, source: '21 §3' },
  // Task
  { key: 'task.created', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.preparing', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.held', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.released', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.needs_person', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.sending', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.returned', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.done', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.send_refused', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.skipped', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.not_posted', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  {
    key: 'issue_reply.prepared',
    records: ['tasks'],
    payload: ['draft_id'],
    subject: null,
    source: '12 §5.5',
    note: 'The chapter says that the maintainer gets a notice, and gives no name',
  },
  {
    key: 'task.retried',
    records: ['tasks'],
    payload: [],
    subject: null,
    source: '21 §4',
    note: 'Named in 21 §28; chapter 28 describes the change without naming the event',
  },
  { key: 'task.reopened', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  { key: 'task.cancelled', records: ['tasks'], payload: [], subject: null, source: '21 §4' },
  {
    key: 'task.due',
    records: ['tasks'],
    payload: [],
    subject: null,
    source: '21 §4',
    note: 'Written by the sweep when a snoozed task comes back and for the one reminder of a by-hand task. No state changes',
  },
  // Campaign
  { key: 'campaign.proposed', records: ['campaigns'], payload: [], subject: null, source: '21 §5' },
  { key: 'campaign.confirmed', records: ['campaigns'], payload: [], subject: null, source: '21 §5' },
  { key: 'campaign.paused', records: ['campaigns'], payload: [], subject: null, source: '21 §5' },
  { key: 'campaign.resumed', records: ['campaigns'], payload: [], subject: null, source: '21 §5' },
  { key: 'campaign.finished', records: ['campaigns'], payload: [], subject: null, source: '21 §5' },
  { key: 'campaign.discarded', records: ['campaigns'], payload: [], subject: null, source: '21 §5' },
  {
    key: 'campaign.revised',
    records: ['campaigns'],
    payload: [],
    subject: null,
    source: '21 §5',
    note: 'An accepted revision changes an active campaign without changing its state',
  },
  // Draft, its versions and its checks
  { key: 'draft.version_saved', records: ['drafts'], payload: [], subject: null, source: '21 §6' },
  { key: 'draft.ready', records: ['drafts'], payload: [], subject: null, source: '21 §6' },
  { key: 'draft.flagged', records: ['drafts'], payload: [], subject: null, source: '21 §6' },
  { key: 'draft.stale', records: ['drafts'], payload: [], subject: null, source: '21 §6' },
  { key: 'draft.discarded', records: ['drafts'], payload: [], subject: null, source: '21 §6' },
  { key: 'draft.check_done', records: ['guardrail_checks'], payload: [], subject: null, source: '21 §7' },
  { key: 'draft.check_not_run', records: ['guardrail_checks'], payload: [], subject: null, source: '21 §7' },
  {
    key: 'draft.check_overridden',
    records: ['guardrail_checks'],
    payload: [],
    subject: null,
    source: '21 §7',
  },
  { key: 'draft.check_stale', records: ['guardrail_checks'], payload: [], subject: null, source: '21 §7' },
  // Approval request
  { key: 'approval.requested', records: ['approvals'], payload: [], subject: null, source: '21 §8' },
  { key: 'approval.approved', records: ['approvals'], payload: [], subject: null, source: '21 §8' },
  { key: 'approval.sent_back', records: ['approvals'], payload: [], subject: null, source: '21 §8' },
  { key: 'approval.cancelled', records: ['approvals'], payload: [], subject: null, source: '21 §8' },
  { key: 'approval.expired', records: ['approvals'], payload: [], subject: null, source: '21 §8' },
  { key: 'approval.used', records: ['approvals'], payload: [], subject: null, source: '21 §8' },
  {
    key: 'approval.void',
    records: ['approvals'],
    payload: [],
    subject: null,
    source: '21 §8',
    note: 'A security event is written with it, in security_events',
  },
  // Standing approval
  {
    key: 'standing.proposed',
    records: ['standing_approvals'],
    payload: [],
    subject: null,
    source: '21 §8.1',
  },
  { key: 'standing.given', records: ['standing_approvals'], payload: [], subject: null, source: '21 §8.1' },
  {
    key: 'standing.declined',
    records: ['standing_approvals'],
    payload: [],
    subject: null,
    source: '21 §8.1',
    note: 'Named in 21 §28, not in chapter 28',
  },
  {
    key: 'standing.tightened',
    records: ['standing_approvals'],
    payload: [],
    subject: null,
    source: '21 §8.1',
    note: 'Named in 21 §28, not in chapter 28',
  },
  {
    key: 'standing.released',
    records: ['approvals', 'standing_approvals'],
    payload: ['approval_id', 'standing_approval_id'],
    subject: null,
    source: '21 §8.1',
  },
  {
    key: 'standing.paused',
    records: ['standing_approvals'],
    payload: ['trip'],
    subject: null,
    source: '21 §8.1',
    note: 'The trip stays empty when a person paused it, or when the person who gave it may no longer approve',
  },
  { key: 'standing.resumed', records: ['standing_approvals'], payload: [], subject: null, source: '21 §8.1' },
  {
    key: 'standing.renewed',
    records: ['standing_approvals'],
    payload: [],
    subject: null,
    source: '21 §8.1',
    note: 'Named in 21 §28, not in chapter 28',
  },
  {
    key: 'standing.ending_soon',
    records: ['standing_approvals'],
    payload: [],
    subject: null,
    source: '21 §8.1',
  },
  { key: 'standing.ended', records: ['standing_approvals'], payload: [], subject: null, source: '21 §8.1' },
  // Placement
  { key: 'placement.recorded', records: ['placements'], payload: [], subject: null, source: '21 §9' },
  { key: 'placement.live', records: ['placements'], payload: [], subject: null, source: '21 §9' },
  { key: 'placement.not_found', records: ['placements'], payload: [], subject: null, source: '21 §9' },
  { key: 'placement.removed', records: ['placements'], payload: [], subject: null, source: '21 §9' },
  {
    key: 'pull_request.opened',
    records: ['placements'],
    payload: ['number', 'closes_at'],
    subject: null,
    source: '09 §5.3',
    note: 'Step 9 says a notice, and gives no name. The placement itself is told by placement.recorded',
  },
  // Lead
  { key: 'lead.found', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.qualified', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.in_sequence', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.replied', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.in_conversation', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.won', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.closed', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.reopened', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.stage_changed', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.snoozed', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.woke', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.suppressed', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  { key: 'lead.unsuppressed', records: ['leads'], payload: [], subject: null, source: '21 §10' },
  // Mail thread
  { key: 'thread.opened', records: ['mail_threads'], payload: [], subject: null, source: '21 §11' },
  { key: 'thread.reply_sorted', records: ['mail_threads'], payload: [], subject: null, source: '21 §11' },
  { key: 'thread.needs_reading', records: ['mail_threads'], payload: [], subject: null, source: '21 §11' },
  { key: 'thread.answered', records: ['mail_threads'], payload: [], subject: null, source: '21 §11' },
  { key: 'thread.answered_by_hand', records: ['mail_threads'], payload: [], subject: null, source: '21 §11' },
  { key: 'thread.closed', records: ['mail_threads'], payload: [], subject: null, source: '21 §11' },
  { key: 'thread.reopened', records: ['mail_threads'], payload: [], subject: null, source: '21 §11' },
  // Sequence
  { key: 'sequence.created', records: ['sequences'], payload: [], subject: null, source: '21 §12' },
  { key: 'sequence.started', records: ['sequences'], payload: [], subject: null, source: '21 §12' },
  { key: 'sequence.returned', records: ['sequences'], payload: [], subject: null, source: '21 §12' },
  { key: 'sequence.paused', records: ['sequences'], payload: [], subject: null, source: '21 §12' },
  { key: 'sequence.resumed', records: ['sequences'], payload: [], subject: null, source: '21 §12' },
  { key: 'sequence.paused_itself', records: ['sequences'], payload: [], subject: null, source: '21 §12' },
  { key: 'sequence.finished', records: ['sequences'], payload: [], subject: null, source: '21 §12' },
  { key: 'sequence.stopped', records: ['sequences'], payload: [], subject: null, source: '21 §12' },
  // Mailbox
  { key: 'mailbox.connected', records: ['mailboxes'], payload: [], subject: null, source: '21 §13' },
  { key: 'mailbox.checks_passed', records: ['mailboxes'], payload: [], subject: null, source: '21 §13' },
  { key: 'mailbox.check_failed', records: ['mailboxes'], payload: [], subject: null, source: '21 §13' },
  { key: 'mailbox.at_ceiling', records: ['mailboxes'], payload: [], subject: null, source: '21 §13' },
  { key: 'mailbox.paused_itself', records: ['mailboxes'], payload: [], subject: null, source: '21 §13' },
  {
    key: 'mailbox.health_warned',
    records: ['mailboxes'],
    payload: ['level', 'reason'],
    subject: null,
    source: '23 §18',
  },
  {
    key: 'account.standing_changed',
    records: ['accounts'],
    payload: ['from', 'to', 'reason'],
    subject: null,
    source: '22 §2',
  },
  {
    key: 'linkedin.comments_check',
    records: ['placements'],
    payload: ['placement_id', 'url'],
    subject: null,
    source: '13 §5.10',
  },
  { key: 'mailbox.paused', records: ['mailboxes'], payload: [], subject: null, source: '21 §13' },
  { key: 'mailbox.resumed', records: ['mailboxes'], payload: [], subject: null, source: '21 §13' },
  { key: 'mailbox.access_lost', records: ['mailboxes'], payload: [], subject: null, source: '21 §13' },
  { key: 'mailbox.reconnected', records: ['mailboxes'], payload: [], subject: null, source: '21 §13' },
  { key: 'mailbox.removed', records: ['mailboxes'], payload: [], subject: null, source: '21 §13' },
  // Browser session and hand-off
  { key: 'session.queued', records: ['browser_sessions'], payload: [], subject: null, source: '21 §14' },
  { key: 'session.starting', records: ['browser_sessions'], payload: [], subject: null, source: '21 §14' },
  { key: 'session.running', records: ['browser_sessions'], payload: [], subject: null, source: '21 §14' },
  {
    key: 'browser.code_entered',
    records: ['browser_sessions'],
    payload: ['account_id', 'site', 'source', 'at'],
    subject: null,
    source: '04 §7, 21 §14',
    note: 'Never carries the code, the secret or the message',
  },
  { key: 'handoff.opened', records: ['handoffs'], payload: [], subject: null, source: '21 §14' },
  { key: 'handoff.assigned', records: ['handoffs'], payload: [], subject: null, source: '21 §14' },
  { key: 'handoff.reminded', records: ['handoffs'], payload: [], subject: null, source: '21 §14' },
  { key: 'handoff.taken', records: ['handoffs'], payload: [], subject: null, source: '21 §14' },
  { key: 'handoff.returned', records: ['handoffs'], payload: [], subject: null, source: '21 §14' },
  { key: 'handoff.lapsed', records: ['handoffs'], payload: [], subject: null, source: '21 §14' },
  { key: 'session.closing', records: ['browser_sessions'], payload: [], subject: null, source: '21 §14' },
  { key: 'session.finished', records: ['browser_sessions'], payload: [], subject: null, source: '21 §14' },
  { key: 'session.stopped', records: ['browser_sessions'], payload: [], subject: null, source: '21 §14' },
  { key: 'session.failed', records: ['browser_sessions'], payload: [], subject: null, source: '21 §14' },
  // Run
  { key: 'run.queued', records: ['runs'], payload: [], subject: null, source: '21 §15' },
  { key: 'run.started', records: ['runs'], payload: [], subject: null, source: '21 §15' },
  { key: 'run.waiting', records: ['runs'], payload: [], subject: null, source: '21 §15' },
  { key: 'run.resumed', records: ['runs'], payload: [], subject: null, source: '21 §15' },
  { key: 'run.done', records: ['runs'], payload: [], subject: null, source: '21 §15' },
  { key: 'run.failed', records: ['runs'], payload: [], subject: null, source: '21 §15' },
  { key: 'run.stopped_budget', records: ['runs'], payload: [], subject: null, source: '21 §15' },
  { key: 'run.stopped', records: ['runs'], payload: [], subject: null, source: '21 §15' },
  // Budget
  {
    key: 'budget.warned',
    records: ['budgets'],
    payload: ['subject', 'period', 'period_start', 'amount_micros', 'spent_micros'],
    subject: null,
    source: '22 §16.7, 23 §16',
    note: 'At 80%. The chapters say an event and a notice, and give no name',
  },
  {
    key: 'budget.spent',
    records: ['budgets'],
    payload: ['subject', 'period', 'period_start', 'amount_micros', 'spent_micros'],
    subject: null,
    source: '22 §16.7, 22 §2, 23 §16',
    note: 'At 100%. The Orchestrator is started by both. The chapters give no name',
  },
  // What the numbers and an agent ask a person
  {
    key: 'metric_source.at_risk',
    records: ['metric_sources'],
    payload: ['source'],
    subject: null,
    source: '15 §4.1',
    note: 'The chapter says a notice, and gives no name',
  },
  {
    key: 'search.manual_action',
    records: ['products'],
    payload: ['thread_id'],
    subject: null,
    source: '09 §9',
    note: 'The chapter says a thread and a notice, and gives no name',
  },
  {
    key: 'chat.question_asked',
    records: ['chat_threads'],
    payload: ['owner_identity_id', 'told_by'],
    subject: null,
    source: '28 §8.1, 14 §9',
    note: 'The Orchestrator or a supervisor asks a person. The chapters say a notice, and give no name. `told_by` names the event that tells the person in its place',
  },
  // Connection
  { key: 'connection.started', records: ['connections'], payload: [], subject: null, source: '21 §16' },
  { key: 'connection.healthy', records: ['connections'], payload: [], subject: null, source: '21 §16' },
  { key: 'connection.abandoned', records: ['connections'], payload: [], subject: null, source: '21 §16' },
  { key: 'connection.degraded', records: ['connections'], payload: [], subject: null, source: '21 §16' },
  { key: 'connection.lost', records: ['connections'], payload: [], subject: null, source: '21 §16' },
  { key: 'connection.paused', records: ['connections'], payload: [], subject: null, source: '21 §16' },
  { key: 'connection.removed', records: ['connections'], payload: [], subject: null, source: '21 §16' },
  // Agent login
  { key: 'login.approved', records: ['mcp_logins'], payload: [], subject: null, source: '21 §17' },
  { key: 'login.refused', records: ['mcp_logins'], payload: [], subject: null, source: '21 §17' },
  { key: 'login.expired', records: ['mcp_logins'], payload: [], subject: null, source: '21 §17' },
  { key: 'login.ended', records: ['mcp_logins'], payload: [], subject: null, source: '21 §17' },
  // Sample round
  { key: 'round.planned', records: ['sample_rounds'], payload: [], subject: null, source: '21 §18' },
  { key: 'round.opened', records: ['sample_rounds'], payload: [], subject: null, source: '21 §18' },
  { key: 'round.skipped', records: ['sample_rounds'], payload: [], subject: null, source: '21 §18' },
  { key: 'round.closed', records: ['sample_rounds'], payload: [], subject: null, source: '21 §18' },
  { key: 'round.stopped', records: ['sample_rounds'], payload: [], subject: null, source: '21 §18' },
  // Insight and revision
  { key: 'insight.saved', records: ['insights'], payload: [], subject: null, source: '21 §19' },
  { key: 'insight.disputed', records: ['insights'], payload: [], subject: null, source: '21 §19' },
  { key: 'insight.dismissed', records: ['insights'], payload: [], subject: null, source: '21 §19' },
  { key: 'insight.superseded', records: ['insights'], payload: [], subject: null, source: '21 §19' },
  { key: 'revision.proposed', records: ['revisions'], payload: [], subject: null, source: '21 §19' },
  { key: 'revision.discussed', records: ['revisions'], payload: [], subject: null, source: '21 §19' },
  { key: 'revision.accepted', records: ['revisions'], payload: [], subject: null, source: '21 §19' },
  { key: 'revision.applied', records: ['revisions'], payload: [], subject: null, source: '21 §19' },
  { key: 'revision.rejected', records: ['revisions'], payload: [], subject: null, source: '21 §19' },
  { key: 'revision.expired', records: ['revisions'], payload: [], subject: null, source: '21 §19' },
  // Lesson
  { key: 'lesson.proposed', records: ['org_lessons'], payload: [], subject: null, source: '21 §20' },
  { key: 'lesson.applied', records: ['org_lessons'], payload: [], subject: null, source: '21 §20' },
  { key: 'lesson.rejected', records: ['org_lessons'], payload: [], subject: null, source: '21 §20' },
  { key: 'lesson.expired', records: ['org_lessons'], payload: [], subject: null, source: '21 §20' },
  { key: 'lesson.shared', records: ['org_lessons'], payload: [], subject: null, source: '21 §20' },
  { key: 'lesson.review_done', records: ['org_lessons'], payload: [], subject: null, source: '21 §20' },
  { key: 'lesson.rolled_back', records: ['org_lessons'], payload: [], subject: null, source: '21 §20' },
  // Knowledge proposal and item
  {
    key: 'proposal.proposed',
    records: ['learning_proposals'],
    payload: [],
    subject: 'platform_learning',
    source: '21 §21',
  },
  {
    key: 'proposal.comparing',
    records: ['learning_proposals'],
    payload: [],
    subject: 'platform_learning',
    source: '21 §21',
  },
  {
    key: 'proposal.compared',
    records: ['learning_proposals'],
    payload: [],
    subject: 'platform_learning',
    source: '21 §21',
  },
  {
    key: 'proposal.approved',
    records: ['learning_proposals'],
    payload: [],
    subject: 'platform_learning',
    source: '21 §21',
  },
  {
    key: 'proposal.rejected',
    records: ['learning_proposals'],
    payload: [],
    subject: 'platform_learning',
    source: '21 §21',
  },
  {
    key: 'proposal.asked',
    records: ['learning_proposals'],
    payload: [],
    subject: 'platform_learning',
    source: '21 §21',
  },
  {
    key: 'proposal.expired',
    records: ['learning_proposals'],
    payload: [],
    subject: 'platform_learning',
    source: '21 §21',
  },
  {
    key: 'proposal.rolled_back',
    records: ['learning_proposals'],
    payload: [],
    subject: 'platform_learning',
    source: '21 §21',
  },
  {
    key: 'knowledge.changed',
    records: ['knowledge_items'],
    payload: [],
    subject: 'shared_knowledge',
    source: '21 §21',
  },
  {
    key: 'knowledge.due',
    records: ['knowledge_items'],
    payload: [],
    subject: 'shared_knowledge',
    source: '21 §21',
  },
  {
    key: 'knowledge.verified',
    records: ['knowledge_items'],
    payload: [],
    subject: 'shared_knowledge',
    source: '21 §21',
  },
  {
    key: 'knowledge.retired',
    records: ['knowledge_items'],
    payload: [],
    subject: 'shared_knowledge',
    source: '21 §21',
  },
  // Store listing experiment
  { key: 'experiment.saved', records: ['store_experiments'], payload: [], subject: null, source: '21 §25.1' },
  {
    key: 'experiment.started',
    records: ['store_experiments'],
    payload: [],
    subject: null,
    source: '21 §25.1',
  },
  { key: 'experiment.read', records: ['store_experiments'], payload: [], subject: null, source: '21 §25.1' },
  { key: 'experiment.ended', records: ['store_experiments'], payload: [], subject: null, source: '21 §25.1' },
  {
    key: 'experiment.applied',
    records: ['store_experiments'],
    payload: [],
    subject: null,
    source: '21 §25.1',
  },
  {
    key: 'experiment.stopped',
    records: ['store_experiments'],
    payload: [],
    subject: null,
    source: '21 §25.1',
  },
  // Opportunity
  { key: 'opportunity.found', records: ['opportunities'], payload: [], subject: null, source: '21 §25.1' },
  { key: 'opportunity.queued', records: ['opportunities'], payload: [], subject: null, source: '21 §25.1' },
  {
    key: 'opportunity.dismissed',
    records: ['opportunities'],
    payload: [],
    subject: null,
    source: '21 §25.1',
  },
  { key: 'opportunity.expired', records: ['opportunities'], payload: [], subject: null, source: '21 §25.1' },
  { key: 'opportunity.answered', records: ['opportunities'], payload: [], subject: null, source: '21 §25.1' },
  // Rulebook entry: written once for the platform and once in every organization tied to the venue
  { key: 'venue.check_due', records: ['venues'], payload: [], subject: null, source: '21 §25.1' },
  { key: 'venue.verified', records: ['venues'], payload: [], subject: null, source: '21 §25.1' },
  { key: 'venue.provisional', records: ['venues'], payload: [], subject: null, source: '21 §25.1' },
  { key: 'venue.changed', records: ['venues'], payload: [], subject: null, source: '21 §25.1' },
  { key: 'venue.unverified', records: ['venues'], payload: [], subject: null, source: '21 §25.1' },
  // Webhook
  { key: 'webhook.failing', records: ['webhooks'], payload: [], subject: null, source: '01 §8, 21 §25.1' },
  {
    key: 'webhook.paused_itself',
    records: ['webhooks'],
    payload: [],
    subject: null,
    source: '01 §8, 21 §25.1',
  },
  { key: 'webhook.resumed', records: ['webhooks'], payload: [], subject: null, source: '01 §8, 21 §25.1' },
  // A pause
  {
    key: 'pause.started',
    records: ['org_settings', 'products', 'feature_switches'],
    payload: ['paused', 'product_id', 'kind_of_work'],
    subject: null,
    source: '21 §25.1',
    note: 'paused is agents, outbound, product (with product_id) or platform (with kind_of_work)',
  },
  {
    key: 'pause.ended',
    records: ['org_settings', 'products', 'feature_switches'],
    payload: ['paused', 'product_id', 'kind_of_work'],
    subject: null,
    source: '21 §25.1',
    note: 'paused is agents, outbound, product (with product_id) or platform (with kind_of_work)',
  },
  // Decision taken by default. The record is the one that was decided
  {
    key: 'decision.defaulted',
    records: ['plan_items', 'campaigns', 'revisions', 'org_lessons', 'prompt_sets', 'audiences'],
    payload: [],
    subject: null,
    source: '21 §26',
  },
  {
    key: 'decision.undone',
    records: ['plan_items', 'campaigns', 'revisions', 'org_lessons', 'prompt_sets', 'audiences'],
    payload: [],
    subject: null,
    source: '21 §26',
    note: 'Named in 21 §28, not in chapter 28',
  },
  // Notice
  { key: 'notice.sent', records: ['notifications'], payload: [], subject: null, source: '21 §27' },
  { key: 'notice.nudged', records: ['notifications'], payload: [], subject: null, source: '21 §27' },
  { key: 'notice.escalated', records: ['notifications'], payload: [], subject: null, source: '21 §27' },
  {
    key: 'notice.snoozed',
    records: ['notifications'],
    payload: ['snoozed_by', 'snoozed_until'],
    subject: null,
    source: '21 §27',
    note: 'Named in 21 §28, not in the list of 28 §8.4',
  },
  { key: 'notice.acted', records: ['notifications'], payload: ['acted_by'], subject: null, source: '21 §27' },
  {
    key: 'notice.closed',
    records: ['notifications'],
    payload: [],
    subject: null,
    source: '21 §27',
    note: 'Named in 21 §28, not in the list of 28 §8.4',
  },
  // A stream of one product
  {
    key: 'runway.low',
    records: ['products'],
    payload: ['stream'],
    subject: null,
    source: '21 §28, 28 §6',
    note: 'Written once for a stream, and not again while its date stays less than 2 days away',
  },
] as const satisfies readonly EventEntry[];

export type EventName = (typeof events)[number]['key'];
export const eventNameSchema = z.enum(events.map((event) => event.key));

const eventByName = new Map<string, EventEntry>(events.map((event) => [event.key, event]));

export function event(name: EventName): EventEntry {
  const entry = eventByName.get(name);
  if (entry === undefined) throw new Error(`Not in the manifest: ${name}`);
  return entry;
}

/** Whether a text is the name of an event, such as one that a webhook asks for. */
export function isEventName(name: string): name is EventName {
  return eventByName.has(name);
}
