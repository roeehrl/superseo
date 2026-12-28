/**
 * What changes beside the state: who and when, the stored times of the timers, and what is emptied when a
 * record leaves a state. Chapter 21, the notes of each machine and section 22, and chapter 27.
 *
 * A value that the handler gives in `set` wins over the one from here.
 */
import { timer } from '@superseo/api-contract/manifest/timers';

export type Values = Readonly<Record<string, unknown>>;

export interface Entering {
  /** Null for a record that was just made. */
  readonly from: string | null;
  readonly to: string;
  readonly row: Values;
  /** What the handler writes in the same statement. */
  readonly set: Values;
  readonly now: Date;
  readonly operation: string;
  /** The person behind the change. All empty for a job and for a platform agent. */
  readonly who: {
    readonly membershipId: string | null;
    readonly identityId: string | null;
    readonly loginId: string | null;
    /** The person's own session. An agent has none. */
    readonly sessionId?: string | null;
  };
}

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
export const after = (from: Date, ms: number): Date => new Date(from.getTime() + ms);

/** `accepted` is `accepted_at`, `accepted_by` and `accepted_via_login_id`, as far as the table has them. */
export const stamps: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  plan_items: {
    accepted: ['accepted'],
    disputed: ['disputed'],
    withdrawn: ['withdrawn'],
    done: ['done'],
  },
  tasks: { needs_person: ['needs_person'], done: ['completed'] },
  campaigns: { paused: ['paused'], finished: ['finished'], discarded: ['discarded'] },
  drafts: { sent: ['sent'], discarded: ['discarded'], stale: ['stale'] },
  guardrail_checks: { pass: ['ran'], warn: ['ran'], fail: ['ran'], overridden: ['overridden'] },
  approvals: {
    used: ['used'],
    cancelled: ['cancelled'],
    void: ['voided'],
    expired: ['expired'],
  },
  standing_approvals: { declined: ['declined'], paused: ['paused'], ended: ['ended'] },
  placements: { live: ['live_verified'], removed: ['removed'] },
  mail_threads: { closed: ['closed'] },
  sequences: { paused: ['paused'], paused_itself: ['paused'], finished: ['finished'], stopped: ['stopped'] },
  sequence_messages: { sent: ['sent'], bounced: ['bounced'] },
  mailboxes: { paused: ['paused'], paused_itself: ['paused'] },
  browser_sessions: {
    starting: ['starting'],
    closing: ['closing'],
    finished: ['ended'],
    stopped: ['ended'],
    failed: ['ended'],
  },
  handoffs: { taken: ['taken'], returned: ['ended'], lapsed: ['ended'], cancelled: ['ended'] },
  runs: {
    done: ['finished'],
    failed: ['finished'],
    stopped_budget: ['finished'],
    stopped: ['finished', 'stopped'],
  },
  run_steps: { done: ['finished'], failed: ['finished'] },
  connections: { paused: ['paused'], removed: ['removed'] },
  mcp_logins: { ended: ['ended'] },
  api_tokens: { revoked: ['revoked'] },
  sample_rounds: { open: ['opened'], closed: ['closed'], stopped: ['closed'], skipped: ['closed'] },
  prompt_sets: { waiting_release: ['release_requested'], released: ['released'] },
  insights: { disputed: ['disputed'], dismissed: ['dismissed'], superseded: ['superseded'] },
  revisions: { rejected: ['decided'], applied: ['applied'] },
  org_lessons: {
    rejected: ['rejected'],
    rolled_back: ['rolled_back'],
    expired: ['expired'],
    waiting_review: ['shared'],
  },
  knowledge_items: { retired: ['retired'] },
  learning_proposals: { approved: ['decided'], rejected: ['decided'], rolled_back: ['rolled_back'] },
  facts: { confirmed: ['confirmed'], rejected: ['rejected'], retired: ['retired'] },
  audit_findings: { dismissed: ['dismissed'] },
  page_sets: { pilot: ['pilot_started'] },
  prompts: { retired: ['retired'] },
  store_experiments: { ended: ['ended'], applied: ['applied'], stopped: ['stopped'] },
  opportunities: { dismissed: ['dismissed'] },
  readings: { read: ['read'], read_again: ['read_again'] },
  playbook_versions: { live: ['promoted'], retired: ['retired'] },
  instruction_versions: { current: ['made_current'] },
  webhooks: { failing: ['failing_since'], paused: ['paused'] },
  notifications: { acted: ['acted'], closed: ['closed'] },
  invitations: { accepted: ['accepted'] },
  files: { ready: ['ready'], deleted: ['deleted'] },
  abuse_flags: { resolved: ['resolved'] },
  platform_staff: { active: ['joined'], removed: ['removed'] },
  platform_approvals: { approved: ['decided'], rejected: ['decided'], used: ['used'] },
  provider_notices: { read: ['read'] },
  releases: { withdrawn: ['withdrawn'] },
};

/** The columns that a table sets at every change of its state. */
export const movedAt: Readonly<Record<string, string>> = {
  leads: 'stage_changed_at',
  mail_threads: 'state_changed_at',
  sequences: 'state_changed_at',
  sequence_enrollments: 'state_changed_at',
  mailboxes: 'state_changed_at',
  browser_profiles: 'state_at',
  connections: 'state_at',
  accounts: 'standing_at',
  metric_sources: 'state_changed_at',
};

const pause = ['paused_at', 'paused_by', 'paused_via_login_id'];

/** What is emptied when the record leaves a state for another one. */
export const emptied: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  products: { profile_proposed: ['profile_reminder_at', 'profile_go_on_at'], registered: ['state_reason'] },
  tasks: {
    needs_person: ['remind_at', 'reminded_at'],
    held: ['held_reason'],
    skipped: ['skip_reason'],
    not_posted: ['not_posted_reason'],
  },
  campaigns: { paused: pause },
  drafts: { stale: ['stale_at', 'stale_reason'] },
  guardrail_checks: {
    not_run: ['retry_at', 'not_run_reason'],
    stale: ['stale_reason'],
    overridden: ['overridden_at', 'overridden_by', 'overridden_via_login_id', 'override_reason'],
  },
  standing_approvals: {
    paused: [...pause, 'pause_reason', 'trip', 'trip_record_kind', 'trip_record_id'],
  },
  placements: { removed: ['removed_at', 'removed_reason', 'removed_by_whom', 'removed_rule'] },
  leads: { closed: ['closed_reason', 'closed_note'] },
  mail_threads: { closed: ['closed_at', 'closed_by', 'closed_via_login_id'] },
  sequences: { paused: [...pause, 'state_reason'], paused_itself: [...pause, 'state_reason'] },
  sequence_enrollments: { held: ['held_until', 'held_reason'] },
  sequence_messages: { retrying: ['next_try_at'] },
  mailboxes: { paused: pause, paused_itself: [...pause, 'state_reason', 'resume_not_before'] },
  browser_sessions: { queued: ['waits_for'] },
  runs: { waiting: ['wait_until', 'waits_for'] },
  run_steps: { waiting: ['wait_until'] },
  connections: {
    connecting: ['consent_expires_at', 'consent_state_hash'],
    lost: ['state_reason', 'first_refused_at'],
    degraded: ['state_reason', 'first_refused_at'],
    paused: pause,
  },
  revisions: { applied: ['applied_at'] },
  audit_findings: {
    dismissed: ['dismissed_at', 'dismissed_by', 'dismissed_via_login_id', 'dismissed_reason'],
  },
  insights: { disputed: ['disputed_at', 'disputed_by', 'disputed_via_login_id', 'objection'] },
  knowledge_items: { retired: ['retired_at', 'retired_note', 'retired_reason', 'superseded_by'] },
  playbook_versions: { in_shadow: ['shadow_ends_at'], retired: ['retired_at'] },
  webhooks: { failing: ['failing_since'], paused: ['paused_at', 'failing_since'] },
  notifications: { snoozed: ['snoozed_until', 'snoozed_by', 'snoozed_via_login_id'] },
  files: { failed: ['failed_reason'] },
  venues: { due: ['due_at'] },
  metric_sources: { late: ['state_reason'], at_risk: ['state_reason'] },
};

/** Tables whose `<verb>_by` is a person of the platform and not a member of the organization. */
const byIdentity = new Set([
  'mcp_logins',
  'api_tokens',
  'abuse_flags',
  'platform_staff',
  'platform_approvals',
  'provider_notices',
  'releases',
]);

type Rule = (change: Entering) => Values;

const moved = ({ from, to }: Entering) => from !== to;
/** What the row holds after the change, as far as the handler said. */
const held = ({ row, set }: Entering, column: string): unknown => (column in set ? set[column] : row[column]);
const asDate = (value: unknown): Date | null =>
  value instanceof Date ? value : typeof value === 'string' ? new Date(value) : null;

/** An agent login that is not used lasts 30 days, and one of the level Administer 8 hours in all. */
const loginLasts = (change: Entering): number =>
  held(change, 'level') === 'administer' ? 8 * hour : 30 * day;

/** The day in UTC, for a date column. */
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);

/** What the convention of the names above cannot say. */
const rules: Readonly<Record<string, Rule>> = {
  products: (change) =>
    change.to === 'profile_proposed' && moved(change)
      ? { profile_reminder_at: after(change.now, 2 * day), profile_go_on_at: after(change.now, 5 * day) }
      : {},
  plan_items: ({ to }) => (to === 'disputed' ? { default_action: 'wait' } : {}),
  campaigns: ({ to, from, now, who }) =>
    to === 'active' && from === 'proposed'
      ? { confirmed_at: now, confirmed_by: who.membershipId, confirmed_via_login_id: who.loginId }
      : to === 'proposed'
        ? { confirmed_at: null, confirmed_by: null, confirmed_via_login_id: null }
        : {},
  guardrail_checks: ({ to, row, now }) => {
    if (to === 'not_run')
      return { not_run_since: row.not_run_since ?? now, retry_at: after(now, 5 * minute) };
    return to === 'pending' ? {} : { not_run_since: null, retry_at: null };
  },
  approvals: ({ to, from, row, now, who }) => {
    if (from !== 'pending' || !['approved', 'sent_back'].includes(to)) return {};
    return {
      decided_at: now,
      decided_by: who.membershipId,
      // The approval page and the phone name themselves in `set`.
      ...(who.sessionId ? { decided_session_id: who.sessionId, decided_channel: 'app' } : {}),
      ...(to === 'approved'
        ? { leaves_at: row.leaves_at ?? now, use_by: row.use_by ?? after(now, 72 * hour) }
        : {}),
    };
  },
  standing_approvals: ({ to, from, operation, now, who }) => {
    if (operation === 'standing.renew') {
      return { renewed_at: now, renewed_by: who.membershipId, ending_soon_at: null };
    }
    if (operation === 'standing.tighten') {
      return { tightened_at: now, tightened_by: who.membershipId, tightened_via_login_id: who.loginId };
    }
    if (to !== 'active') return {};
    return from === 'paused'
      ? { resumed_at: now, resumed_by: who.membershipId }
      : { given_at: now, given_by: who.membershipId, starts_at: now };
  },
  placements: ({ to, from, row, now }) => {
    if (from === null) return { next_check_at: nextPlacementCheck(asDate(row.created_at) ?? now, now) };
    return to === 'live' ? { missed_checks: 0, first_missed_at: null } : {};
  },
  leads: ({ operation, to, from, now, row }) => {
    if (operation === 'lead.snooze') return { snoozed_until: after(now, 90 * day) };
    return operation === 'sweep.timers' && to === 'qualified' && row.snoozed_until !== null && from !== null
      ? { snoozed_until: null }
      : {};
  },
  sequences: ({ to, row, now }) => (to === 'running' ? { started_at: row.started_at ?? now } : {}),
  sequence_enrollments: ({ to }) =>
    ['done', 'replied', 'stopped'].includes(to) ? { next_send_at: null, held_until: null } : {},
  mailboxes: ({ to, from }) => {
    // One that was paused when its access was lost is paused again, and what it did before that is gone.
    if (from === 'reconnect_needed' && to === 'paused') return { state_before: null };
    return to === 'paused' || to === 'reconnect_needed' ? { state_before: from } : {};
  },
  browser_sessions: ({ to, row, now }) =>
    to === 'running'
      ? {
          running_at: row.running_at ?? now,
          last_progress_at: now,
          deadline_at: row.deadline_at ?? after(now, 15 * minute),
        }
      : {},
  handoffs: (change) => {
    const { to, from, now, row, operation, who } = change;
    if (from === null) return { next_reminder_at: after(asDate(row.opened_at) ?? now, 5 * minute) };
    if (to === 'taken') return { last_input_at: now, next_reminder_at: null };
    if (to !== 'open') return { next_reminder_at: null };
    if (operation === 'browser.handoff_assign') {
      return { assigned_at: now, assigned_by: who.membershipId, assigned_via_login_id: who.loginId };
    }
    const told = Array.isArray(row.reminded_at) ? (row.reminded_at as Date[]) : [];
    const second = after(asDate(row.opened_at) ?? now, 20 * minute);
    return {
      reminded_at: [...told, now],
      next_reminder_at: told.length === 0 && second > now ? second : null,
    };
  },
  browser_profiles: ({ to, from, now, who }) =>
    to === 'ready' && from === 'signing_in' ? { signed_in_at: now, signed_in_by: who.membershipId } : {},
  runs: (change) => {
    const { to, row, now } = change;
    if (to === 'waiting') return { wait_until: after(now, 7 * day) };
    return to === 'running' ? { started_at: row.started_at ?? now } : {};
  },
  run_steps: ({ to }) => (to === 'running' ? { finished_at: null, failed_reason: null } : {}),
  connections: ({ to, from, row, now, who }) => {
    if (to === 'healthy') {
      return {
        connected_at: row.connected_at ?? now,
        last_checked_at: now,
        last_ok_at: now,
        next_check_at: after(now, hour),
        first_refused_at: null,
        ...(from === 'lost'
          ? { reconnected_at: now, reconnected_by: who.membershipId, lapse_task_at: null }
          : {}),
      };
    }
    if (to === 'degraded') return { last_checked_at: now, next_check_at: after(now, hour) };
    return from === null ? {} : { next_check_at: null };
  },
  mcp_logins: (change) => {
    const { to, from, now } = change;
    if (to !== 'active') return {};
    if (from !== 'active') return { approved_at: now, expires_at: after(now, loginLasts(change)) };
    // A refresh does not make a login of the level Administer last longer.
    return held(change, 'level') === 'administer'
      ? { renewed_at: now }
      : { renewed_at: now, expires_at: after(now, 30 * day) };
  },
  prompt_sets: ({ to, from }) => {
    if (from === 'released' && to === 'waiting_release') return { released_at: null, approval_id: null };
    return {};
  },
  revisions: ({ to, from, now, who, operation }) => {
    if (to === 'in_discussion') return { default_action: 'wait' };
    if (to === 'accepted' && from !== 'applied' && operation !== 'decision.default') {
      return { decided_at: now, decided_by: who.membershipId, decided_via_login_id: who.loginId };
    }
    if (operation === 'decision.undo') {
      return {
        undone_at: now,
        undone_by: who.membershipId,
        undone_via_login_id: who.loginId,
        applied_at: null,
        decided_at: null,
        not_applied_reason: null,
      };
    }
    return {};
  },
  org_lessons: ({ to, from, row, now, who }) => {
    if (to === 'applied' && from === 'proposed') {
      return { applied_at: now, applied_by: who.membershipId, applied_via_login_id: who.loginId };
    }
    if (to !== 'proposed') return {};
    return {
      expires_at: after(from === null ? (asDate(row.created_at) ?? now) : now, 28 * day),
      ...(from === null
        ? {}
        : {
            applied_at: null,
            applied_by: null,
            applied_via_login_id: null,
            instruction_version_id: null,
            shared_at: null,
          }),
    };
  },
  knowledge_items: (change) => {
    const { to, now } = change;
    const every = Number(held(change, 'verify_every_days') ?? 0);
    if (to === 'live')
      return { last_verified_at: now, verify_due_at: every > 0 ? after(now, every * day) : null };
    return to === 'retired' ? { verify_due_at: null } : {};
  },
  learning_proposals: ({ to, from, row, now, operation }) => {
    if (from === null) return { expires_at: after(asDate(row.created_at) ?? now, 90 * day) };
    return operation === 'review.ask' && to === 'proposed' ? { asked_at: now } : {};
  },
  store_experiments: (change) => {
    if (change.to !== 'running') return {};
    const started = asDate(held(change, 'started_at')) ?? change.now;
    const read = dayOf(after(started, 14 * day));
    return { started_at: started, read_after: read, last_day: read };
  },
  playbook_versions: ({ to, now }) => (to === 'in_shadow' ? { shadow_ends_at: after(now, 7 * day) } : {}),
  webhooks: ({ to, row, now, who, operation }) => {
    if (to === 'paused') return { failing_since: row.failing_since ?? now };
    return to === 'active' && operation === 'event.webhook_resume'
      ? { resumed_at: now, resumed_by: who.membershipId, resumed_via_login_id: who.loginId }
      : {};
  },
  metric_sources: ({ to, now }) => (to === 'ok' ? { last_ok_at: now } : {}),
  venues: ({ to, from, now }) => {
    if (to === 'due' && from !== 'due') return { due_at: now };
    return to === 'verified' ? { last_verified_at: now, provisional_since: null } : {};
  },
  notifications: ({ to, now, who }) => {
    if (to === 'acted' || to === 'closed') return { next_nudge_at: null };
    return to === 'snoozed'
      ? { snoozed_by: who.membershipId, snoozed_via_login_id: who.loginId, next_nudge_at: null }
      : to === 'nudged'
        ? {}
        : { updated_at: now };
  },
  invitations: ({ from, to, now }) =>
    from === 'open' && to === 'open' ? { sent_at: now, expires_at: after(now, 7 * day) } : {},
};

/** 10 minutes, 2, 24 and 48 hours after it was recorded (21 section 9), then day 7 and day 28. Null after the last one. */
export function nextPlacementCheck(recordedAt: Date, now: Date): Date | null {
  return (
    (timer('placement_live_check').lasts?.counts ?? [])
      .map((minutes) => after(recordedAt, minutes * minute))
      .find((at) => at > now) ?? null
  );
}

function stamped(table: string, word: string, { row, now, who }: Entering): Values {
  const by = byIdentity.has(table) ? who.identityId : who.membershipId;
  const values: Record<string, unknown> = {
    [word === 'failing_since' ? word : `${word}_at`]: now,
    [`${word}_by`]: by,
    [`${word}_by_identity_id`]: who.identityId,
    [`${word}_via_login_id`]: who.loginId,
  };
  return Object.fromEntries(Object.entries(values).filter(([column]) => column in row));
}

/** The columns to write with a change of state, without the state itself. */
export function sideFields(table: string, change: Entering): Values {
  const { from, to, row, set, now, operation } = change;
  const values: Record<string, unknown> = {};
  if (moved(change)) {
    for (const column of emptied[table]?.[from ?? ''] ?? []) values[column] = null;
    for (const word of stamps[table]?.[to] ?? []) Object.assign(values, stamped(table, word, change));
    const at = movedAt[table];
    if (at !== undefined) values[at] = now;
  }
  Object.assign(values, rules[table]?.(change));
  if (operation === 'decision.undo') Object.assign(values, { defaulted_at: null, default_action: 'wait' });
  const known = Object.entries(values).filter(([column]) => column in row);
  return { ...Object.fromEntries(known), ...set };
}

/** The columns of the timers and dates that a record gets when it is made, where its insert left them empty. */
export function firstFields(table: string, change: Omit<Entering, 'from' | 'set'>): Values {
  const values = sideFields(table, { ...change, from: null, set: {} });
  return Object.fromEntries(Object.entries(values).filter(([column]) => change.row[column] === null));
}

/** The column that holds the reason, where a change asks for one. */
export const reasonOf: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  plan_items: { disputed: 'dispute_reason', withdrawn: 'withdrawn_reason' },
  tasks: { held: 'held_reason', skipped: 'skip_reason', cancelled: 'cancel_reason' },
  drafts: { stale: 'stale_reason' },
  guardrail_checks: { overridden: 'override_reason', not_run: 'not_run_reason' },
  approvals: { sent_back: 'decision_note', cancelled: 'cancel_reason' },
  standing_approvals: { declined: 'decline_reason', ended: 'end_reason' },
  leads: { closed: 'closed_reason' },
  sequence_enrollments: { stopped: 'stopped_reason' },
  browser_sessions: { closing: 'end_reason', failed: 'end_reason' },
  sample_rounds: { skipped: 'state_reason', stopped: 'state_reason' },
  samples: { failed: 'failed_reason' },
  insights: { disputed: 'objection' },
  revisions: { rejected: 'rejected_reason' },
  learning_proposals: { rejected: 'decision_reason' },
  facts: { rejected: 'reject_reason' },
  audit_findings: { dismissed: 'dismissed_reason' },
  opportunities: { dismissed: 'dismissal_reason' },
  mcp_logins: { ended: 'ended_reason' },
  files: { failed: 'failed_reason' },
  abuse_flags: { resolved: 'note' },
  platform_approvals: { rejected: 'decided_reason' },
};
