/** Every timer of the manifest: nothing a minute before its time, and the job or the change at its time. */
import { job } from '@superseo/api-contract/manifest/jobs';
import { type TimerKey, timers } from '@superseo/api-contract/manifest/timers';
import type { QueuedJob } from '@superseo/api-contract/ports';
import { SAMPLE_NOW } from '@superseo/api-contract/primitives';
import { DummyDriver, Kysely, PostgresAdapter, PostgresIntrospector, PostgresQueryCompiler } from 'kysely';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { heldOverPace, launchNotMade } from '../tasks_drafts/hold-reasons.ts';
import { finders, type StoredTime } from './finders.ts';
import { platformFinders } from './platform-finders.ts';
import { createSweep, type Sweep, type SweepParts, whenOf } from './sweep.ts';
import { createWorld, idOf, orgId, type World } from './world.fixture.ts';

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;
const start = new Date(SAMPLE_NOW);
/** From Tuesday 12 January 2027, 09:00 UTC, which is 10:00 in Berlin. */
const at = (ms: number) => new Date(start.getTime() + ms);
const due = at(hour);
const ago = (ms: number) => new Date(due.getTime() - ms);
const hash = Buffer.alloc(32);
const account = idOf('account');
const venue = idOf('venue');

let world: World;
let sweep: Sweep;
const added: QueuedJob[] = [];

beforeAll(async () => {
  world = await createWorld();
  const { api, system, admin } = world.db;
  sweep = createSweep({
    app: api,
    system,
    admin,
    clock: world.clock,
    ids: world.ids,
    machines: world.machines,
    jobs: {
      async add(_trx, one) {
        added.push(one);
      },
    },
  });
});
afterAll(() => world?.close());
beforeEach(() => {
  world.clock.set(start);
  added.length = 0;
});
afterEach(async () => {
  await world.query('update identities set time_zone = null');
  await world.reset();
});

interface Expected {
  /** Kind, payload without the organization, and queue. */
  readonly jobs?: readonly (readonly [string, Record<string, unknown>, string?])[];
  readonly row?: Record<string, unknown>;
  readonly events?: readonly string[];
  /** The kind of the task that was raised for the record. */
  readonly task?: string;
}
interface Case {
  readonly timer: TimerKey | StoredTime;
  readonly name?: string;
  readonly table: string;
  readonly due?: Date;
  readonly make: (world: World) => Promise<string>;
  readonly expected: (id: string) => Expected;
  /** Its record is of the platform. */
  readonly platform?: true;
  readonly and?: (id: string) => Promise<void>;
}

const record =
  (table: string, values: Record<string, unknown>) =>
  (one: World): Promise<string> =>
    one.insert(table, values);

const approval = { state: 'approved', use_by: at(3 * day), leaves_at: due, ...decided() };
function decided() {
  return {
    decided_at: start,
    decided_by: idOf('membership'),
    decided_session_id: idOf('session'),
    decided_channel: 'app',
  };
}
const by_hand = { state: 'needs_person', queue_group: 'post_by_hand' };
const mailbox = {
  state: 'sending',
  last_synced_at: at(2 * hour),
  last_full_check_at: start,
  checked_at: start,
};
const sending = {
  state: 'running',
  mailbox_id: idOf('mailbox'),
  approval_id: idOf('approval'),
  payload_hash: hash,
  not_after: at(30 * day),
};
const session = {
  kind: 'signed_in',
  account_id: account,
  place: 'cloud',
  state: 'running',
  running_at: start,
  last_progress_at: start,
  deadline_at: at(3 * hour),
};
const standing = {
  state: 'active',
  examples: '[{}, {}, {}]',
  given_at: ago(2 * day),
  given_by: idOf('membership'),
  starts_at: ago(2 * day),
};
const readOnGitHub = {
  product_id: idOf('product'),
  source: 'github',
  metric_key: 'github.stars',
  day: '2027-01-12',
  time_zone: 'UTC',
};
/** The job that sends for one person of the sequence, and closes what is over. */
const stepOf = (enrollment_id: string) =>
  [
    'send.sequence_message',
    { sequence_id: idOf('sequence'), enrollment_id },
    `mailbox:${idOf('mailbox')}`,
  ] as const;
const connected = {
  state: 'healthy',
  consent_expires_at: null,
  connected_at: start,
  next_check_at: at(9 * day),
};
const nextDecision = (
  table: string,
  kind: string,
  values: Record<string, unknown>,
  timer: TimerKey,
): Case => ({
  timer,
  name: kind,
  table,
  make: record(table, { answer_by: due, ...values }),
  expected: (id) => ({ jobs: [['decision.default', { record_kind: kind, record_id: id }]] }),
});
const nudge = (timer: TimerKey, values: Record<string, unknown>): Case => ({
  timer,
  table: 'notifications',
  make: record('notifications', { next_nudge_at: at(9 * day), created_at: start, ...values }),
  expected: (id) => ({ jobs: [['notify.nudge', { notification_id: id }]] }),
});
const mailJob = (timer: TimerKey, kind: string, values: Record<string, unknown>, when = due): Case => ({
  timer,
  table: 'mailboxes',
  due: when,
  make: record('mailboxes', { ...mailbox, ...values }),
  expected: (id) => ({ jobs: [[kind, { mailbox_id: id }, `mailbox:${id}`]] }),
});
const ramp = (
  timer: TimerKey,
  name: string,
  values: Record<string, unknown>,
  row: Record<string, unknown>,
): Case => ({
  timer,
  name,
  table: 'mailboxes',
  async make(one) {
    await one.insert('connections', { id: idOf('connection'), provider: 'gmail' });
    const id = await one.insert('mailboxes', {
      connection_id: idOf('connection'),
      ...mailbox,
      state: 'ramping',
      ramp_started_at: ago(7 * day),
      ramp_week_started_at: ago(7 * day),
      ...values,
    });
    if (name === 'a clean week under the cap of the plan') {
      await one.insert('plan_limits', { source: 'own', key: 'emails_a_day', value: 6, reason: 'As agreed' });
    }
    if (name !== 'a week in which nothing was sent') {
      await one.insert('approvals', { ...approval, state: 'used', mailbox_id: id, used_at: ago(day) });
    }
    if (name === 'a week in which it paused itself') {
      await one.insert('events', {
        name: 'mailbox.paused_itself',
        record_kind: 'mailbox',
        record_id: id,
        at: ago(day),
        product_id: null,
      });
    }
    return id;
  },
  expected: () => ({ row }),
});

async function sessionWith(one: World, handoff: Record<string, unknown>): Promise<string> {
  const profile_id = await one.insert('browser_profiles', {
    account_id: account,
    state: 'signing_in',
    signed_in_at: ago(9 * day),
  });
  const session_id = await one.insert('browser_sessions', { ...session, state: 'handoff', profile_id });
  return one.insert('handoffs', { session_id, opened_at: start, ...handoff });
}
async function sessionClosed(id: string): Promise<void> {
  const { session_id } = await world.row('handoffs', id);
  const held = await world.row('browser_sessions', String(session_id));
  expect(held).toMatchObject({ state: 'closing', ends_as: 'stopped' });
  expect((await world.row('browser_profiles', String(held.profile_id))).state).toBe('needs_sign_in');
}

const cases: readonly Case[] = [
  {
    timer: 'product_question_reminder',
    table: 'products',
    async make(one) {
      const id = await one.insert('products', { state: 'profile_proposed', profile_reminder_at: due });
      const questions = JSON.stringify([{ id: idOf('q'), question: 'Who is it for?', answered_at: null }]);
      await one.insert('product_profile', { product_id: id, questions });
      await one.insert('notifications', {
        id: idOf('notice of the profile'),
        event: 'product.profile_proposed',
        product_id: id,
        urgency: 'needs_you',
      });
      return id;
    },
    expected: () => ({
      jobs: [['notify.nudge', { notification_id: idOf('notice of the profile') }]],
      row: { state: 'profile_proposed', profile_reminder_at: null },
    }),
  },
  {
    timer: 'product_planning_goes_on',
    table: 'products',
    make: record('products', { state: 'profile_proposed', profile_go_on_at: due }),
    expected: () => ({
      row: { state: 'planning', profile_go_on_at: null },
      events: ['product.planning_started'],
    }),
  },
  {
    timer: 'task_daily_queue_turn',
    name: 'the supervisor, at 06:00 of the organization',
    table: 'agents',
    due: new Date('2027-01-13T05:00:00Z'),
    make: (one) =>
      one.insert('agents', {
        kind: 'supervisor',
        agent_type: 'supervisor',
        product_id: one.productId,
        next_turn_at: '2027-01-13T05:00:00Z',
      }),
    expected: () => ({
      jobs: [['run.supervisor_turn', { product_id: idOf('product') }, `supervisor:${idOf('product')}`]],
      row: { next_turn_at: new Date('2027-01-14T05:00:00Z') },
    }),
  },
  {
    timer: 'task_daily_queue_turn',
    name: 'the Orchestrator, at 05:00',
    table: 'agents',
    due: new Date('2027-01-13T04:00:00Z'),
    make: record('agents', { next_turn_at: '2027-01-13T04:00:00Z', product_id: null }),
    expected: () => ({
      jobs: [['run.orchestrator_turn', {}]],
      row: { next_turn_at: new Date('2027-01-14T04:00:00Z') },
    }),
  },
  {
    timer: 'task_by_hand_reminder',
    table: 'tasks',
    make: record('tasks', { ...by_hand, needs_person_at: ago(day) }),
    expected: () => ({ row: { state: 'needs_person', reminded_at: due }, events: ['task.due'] }),
  },
  {
    timer: 'task_by_hand_reminder',
    name: 'half of the life of a conversation that is short',
    table: 'tasks',
    async make(one) {
      await one.insert('venues', { id: venue, stale_after_hours: 12 });
      return one.insert('tasks', { ...by_hand, venue_id: venue, needs_person_at: ago(6 * hour) });
    },
    expected: () => ({ row: { reminded_at: due }, events: ['task.due'] }),
  },
  {
    timer: 'task_snooze',
    table: 'tasks',
    make: record('tasks', { ...by_hand, needs_person_at: start, remind_at: due }),
    expected: () => ({ row: { remind_at: null }, events: ['task.due'] }),
  },
  {
    timer: 'task_by_hand_stale',
    table: 'tasks',
    make: record('tasks', { ...by_hand, needs_person_at: ago(2 * day), reminded_at: ago(day) }),
    expected: () => ({ row: { state: 'not_posted' }, events: ['task.not_posted'] }),
  },
  {
    timer: 'check_result_retry',
    table: 'guardrail_checks',
    make: record('guardrail_checks', {
      result: 'not_run',
      not_run_reason: 'No answer',
      not_run_since: start,
      retry_at: at(59 * minute),
      draft_version_id: idOf('version'),
    }),
    due: at(59 * minute),
    expected: () => ({
      jobs: [['draft.run_checks', { draft_version_id: idOf('version') }]],
      row: { result: 'pending', retry_at: null },
    }),
  },
  {
    timer: 'check_result_retry',
    name: 'an hour later a person is asked',
    table: 'guardrail_checks',
    make: record('guardrail_checks', {
      result: 'not_run',
      not_run_reason: 'No answer',
      not_run_since: ago(hour),
      retry_at: due,
    }),
    expected: () => ({ row: { result: 'not_run', retry_at: null }, task: 'communities.venue_review' }),
  },
  {
    timer: 'approval_expiry',
    table: 'approvals',
    async make(one) {
      const draft_id = await one.insert('drafts', { state: 'waiting_approval' });
      const draft_version_id = await one.insert('draft_versions', { draft_id });
      const task_id = await one.insert('tasks', {
        state: 'needs_person',
        queue_group: 'approve',
        needs_person_at: start,
      });
      return one.insert('approvals', { draft_version_id, task_id, expires_at: due });
    },
    expected: () => ({ row: { state: 'expired', expired_at: due }, events: ['approval.expired'] }),
    async and(id) {
      const held = await world.row('approvals', id);
      expect((await world.row('tasks', String(held.task_id))).state).toBe('not_posted');
      const version = await world.row('draft_versions', String(held.draft_version_id));
      expect((await world.row('drafts', String(version.draft_id))).state).toBe('ready');
    },
  },
  {
    timer: 'approval_leaves_at',
    table: 'approvals',
    make: record('approvals', { ...approval, account_id: account }),
    expected: (id) => ({ jobs: [['send.approved', { approval_id: id }, `account:${account}`]] }),
  },
  {
    timer: 'approval_leaves_at',
    name: 'an item that a breakpoint caught is sent like any other',
    table: 'approvals',
    make: record('approvals', {
      ...approval,
      kind: 'breakpoint',
      waits_because: 'breakpoint',
      breakpoint: 'new_venue',
      standing_kind: 'post_api',
      account_id: account,
    }),
    expected: (id) => ({ jobs: [['send.approved', { approval_id: id }, `account:${account}`]] }),
  },
  {
    timer: 'approval_use_by',
    table: 'approvals',
    make: record('approvals', { ...approval, use_by: due, leaves_at: at(day) }),
    expected: () => ({ row: { state: 'expired' }, events: ['approval.expired'] }),
  },
  {
    timer: 'approval_use_by',
    name: 'the yes for a sequence is used up',
    table: 'approvals',
    make: record('approvals', { ...approval, use_by: due, operation: 'outreach.sequence_start' }),
    expected: () => ({ row: { state: 'used', used_at: due }, events: ['approval.used'] }),
  },
  {
    timer: 'second_reader_retry',
    table: 'drafts',
    async make(one) {
      const id = await one.insert('drafts', {
        state: 'waiting_approval',
        second_reader_since: start,
        second_reader_retry_at: at(59 * minute),
      });
      await one.insert('draft_versions', { id: idOf('read'), draft_id: id });
      await one.insert('approvals', {
        draft_version_id: idOf('read'),
        held_under_id: idOf('standing'),
        waits_because: 'second_reader',
        second_reader: 'not_run',
      });
      return id;
    },
    due: at(59 * minute),
    expected: () => ({
      jobs: [
        ['release.second_reader', { draft_version_id: idOf('read'), standing_approval_id: idOf('standing') }],
      ],
      row: { second_reader_retry_at: at(64 * minute) },
    }),
  },
  {
    timer: 'second_reader_retry',
    name: 'an hour later a person is asked',
    table: 'drafts',
    async make(one) {
      const id = await one.insert('drafts', {
        state: 'waiting_approval',
        second_reader_since: start,
        second_reader_retry_at: due,
      });
      const draft_version_id = await one.insert('draft_versions', { draft_id: id });
      await one.insert('approvals', {
        draft_version_id,
        held_under_id: idOf('standing'),
        waits_because: 'second_reader',
        second_reader: 'not_run',
      });
      return id;
    },
    expected: () => ({ row: { second_reader_retry_at: null }, task: 'communities.venue_review' }),
  },
  {
    timer: 'standing_approval_end',
    table: 'standing_approvals',
    make: record('standing_approvals', { ...standing, ends_at: due, ending_soon_at: ago(3 * day) }),
    expected: (id) => ({ jobs: [['standing.expire', { standing_approval_id: id }]] }),
  },
  {
    timer: 'standing_approval_ending_soon',
    table: 'standing_approvals',
    make: record('standing_approvals', { ...standing, ends_at: new Date(due.getTime() + 3 * day) }),
    expected: (id) => ({ jobs: [['standing.expire', { standing_approval_id: id }]] }),
  },
  {
    timer: 'standing_approval_proposal',
    table: 'standing_approvals',
    make: record('standing_approvals', { created_at: ago(28 * day) }),
    expected: () => ({ row: { state: 'ended' }, events: ['standing.ended'] }),
  },
  {
    timer: 'standing_recheck',
    table: 'standing_approvals',
    make: record('standing_approvals', { ...standing, given_at: due }),
    expected: (id) => ({ jobs: [['release.recheck', { standing_approval_id: id }]] }),
  },
  nextDecision('plan_items', 'plan_item', {}, 'decision_wait'),
  nextDecision('campaigns', 'campaign', {}, 'decision_wait'),
  nextDecision('audiences', 'audience', { default_action: 'accept' }, 'decision_wait'),
  {
    ...nextDecision('product_profile', 'product_profile', {}, 'decision_wait'),
    make: record('product_profile', {
      next_answer_by: due,
      questions: JSON.stringify([
        { id: idOf('q'), answered_at: null, default_action: 'write_without', answer_by: due.toISOString() },
      ]),
    }),
  },
  nextDecision('revisions', 'revision', {}, 'revision_answer_by'),
  nextDecision(
    'org_lessons',
    'org_lesson',
    { default_action: 'apply', rests_on_outside_text: false },
    'lesson_answer_by',
  ),
  nextDecision(
    'prompt_sets',
    'prompt_set',
    { state: 'waiting_release', default_action: 'release' },
    'prompt_set_answer_by',
  ),
  nudge('approval_nudge', { urgency: 'needs_you', record_kind: 'approval', next_nudge_at: due }),
  nudge('notice_needs_you_nudge', { urgency: 'needs_you', record_kind: 'plan_item', next_nudge_at: due }),
  nudge('notice_stop_nudge', { next_nudge_at: due }),
  nudge('notice_stop_nudge_daily', { next_nudge_at: due, nudge_count: 2, state: 'nudged' }),
  {
    ...nudge('notice_escalation_backup', { created_at: ago(4 * hour) }),
    async make(one) {
      await one.query('update org_settings set backup_person_id = $1', [one.membershipId]);
      return one.insert('notifications', { created_at: ago(4 * hour) });
    },
  },
  nudge('notice_escalation_owners', { created_at: ago(day) }),
  nudge('notice_snooze', { state: 'snoozed', snoozed_until: due, next_nudge_at: null }),
  nudge('handoff_reminder', { event: 'handoff.opened', record_kind: 'handoff', next_nudge_at: due }),
  {
    timer: 'handoff_reminder',
    name: 'the times of the hand-off itself',
    table: 'handoffs',
    make: record('handoffs', { opened_at: ago(5 * minute), next_reminder_at: due, lapses_at: at(2 * hour) }),
    expected: () => ({
      row: { state: 'open', next_reminder_at: new Date(due.getTime() + 15 * minute) },
      events: ['handoff.reminded'],
    }),
  },
  {
    timer: 'notice_digest',
    table: 'memberships',
    due: new Date('2027-01-13T06:00:00Z'),
    make: async (one) => one.membershipId,
    expected: (id) => ({ jobs: [['notify.digest', { membership_id: id }]] }),
  },
  {
    timer: 'notice_digest',
    name: 'in the zone of the profile, where no schedule names one',
    table: 'memberships',
    due: new Date('2027-01-12T12:00:00Z'),
    async make(one) {
      await one.query("update identities set time_zone = 'America/New_York'");
      return one.membershipId;
    },
    expected: (id) => ({ jobs: [['notify.digest', { membership_id: id }]] }),
  },
  {
    timer: 'notice_digest',
    name: 'in the zone of the organization, where the own one is not known',
    table: 'memberships',
    due: new Date('2027-01-13T06:00:00Z'),
    async make(one) {
      await one.query("update identities set time_zone = 'Mars/Phobos'");
      return one.membershipId;
    },
    expected: (id) => ({ jobs: [['notify.digest', { membership_id: id }]] }),
  },
  {
    timer: 'weekly_review_day',
    name: 'on the day and at the time of the person',
    table: 'memberships',
    due: new Date('2027-01-13T12:15:00Z'),
    async make(one) {
      await one.insert('notification_schedules', {
        membership_id: one.membershipId,
        time_zone: 'America/New_York',
        digest_at: '07:15',
        digest_on: true,
        review_day: 'wednesday',
      });
      return one.membershipId;
    },
    expected: (id) => ({ jobs: [['notify.digest', { membership_id: id }]] }),
  },
  {
    timer: 'runway_compute',
    table: 'organizations',
    due: new Date('2027-01-12T23:00:00Z'),
    make: async () => orgId,
    expected: () => ({ jobs: [['runway.compute', {}]] }),
  },
  {
    timer: 'runway_low',
    table: 'products',
    make: record('products', { first_stop_at: new Date(due.getTime() + 2 * day), state: 'planned' }),
    expected: () => ({ jobs: [['runway.compute', {}]] }),
  },
  {
    timer: 'placement_live_check',
    table: 'placements',
    make: record('placements', {
      posted_at: ago(9 * day),
      created_at: ago(2 * hour),
      next_check_at: due,
    }),
    expected: (id) => ({
      jobs: [['placement.check_live', { placement_id: id }]],
      row: { next_check_at: new Date(due.getTime() + 22 * hour) },
    }),
  },
  {
    timer: 'lead_snooze',
    table: 'leads',
    make: record('leads', { stage: 'qualified', snoozed_until: due }),
    expected: () => ({
      row: { stage: 'qualified', snoozed_until: null },
      events: ['lead.woke'],
      task: 'outreach.list_review',
    }),
  },
  {
    timer: 'lead_close',
    table: 'leads',
    async make(one) {
      const lead_id = await one.insert('leads', { stage: 'in_sequence' });
      const enrollment_id = await one.insert('sequence_enrollments', { lead_id, state: 'done' });
      await one.insert('sequence_messages', {
        enrollment_id,
        state: 'sent',
        sent_at: ago(14 * day),
        frozen_at: ago(14 * day),
        message_hash: hash,
        gmail_message_id: 'a',
      });
      return lead_id;
    },
    expected: () => ({ row: { stage: 'closed', closed_reason: 'no_reply' }, events: ['lead.closed'] }),
  },
  mailJob('mail_thread_poll', 'mail.sync', { last_synced_at: ago(10 * minute) }),
  mailJob('mail_thread_full_check', 'mail.full_check', {}, new Date('2027-01-13T01:00:00Z')),
  mailJob('mailbox_sending_checks', 'mail.check_sending', { checked_at: ago(day) }),
  ramp(
    'mailbox_ramp_step',
    'a clean week',
    { ramp_step: 1, cap_today: 5 },
    { ramp_step: 2, cap_today: 8, state: 'ramping', ramp_week_started_at: due },
  ),
  ramp(
    'mailbox_ramp_step',
    'a clean week under the cap of the plan',
    { ramp_step: 1, cap_today: 5 },
    { ramp_step: 2, cap_today: 6, state: 'sending' },
  ),
  ramp(
    'mailbox_ramp_step',
    'the week that reaches the ceiling',
    { ramp_step: 7, cap_today: 18 },
    { ramp_step: 8, cap_today: 20, state: 'sending' },
  ),
  ramp(
    'mailbox_ramp_step',
    'a clean week at the ceiling',
    { state: 'sending', ramp_step: 8, cap_today: 20, clean_weeks_at_ceiling: 1 },
    { cap_today: 20, clean_weeks_at_ceiling: 2 },
  ),
  ramp(
    'mailbox_ramp_step',
    'a clean week at a lowered ceiling',
    { state: 'sending', ramp_step: 8, cap_today: 10, cap_ceiling: 10, clean_weeks_at_ceiling: 1 },
    { cap_today: 10, clean_weeks_at_ceiling: 1 },
  ),
  ramp(
    'mailbox_ramp_step',
    'a clean week under a ceiling that a person raised',
    { state: 'sending', ramp_step: 8, cap_today: 20, cap_ceiling: 30 },
    { cap_today: 22, clean_weeks_at_ceiling: 0 },
  ),
  ramp(
    'mailbox_ramp_step',
    'a week in which it paused itself',
    { ramp_step: 3, cap_today: 10 },
    { ramp_step: 3, cap_today: 10, ramp_week_started_at: due },
  ),
  ramp(
    'mailbox_ramp_step',
    'a week in which nothing was sent',
    { ramp_step: 3, cap_today: 10 },
    { ramp_step: 3, cap_today: 10, ramp_week_started_at: due },
  ),
  {
    timer: 'sequence_soft_bounce_retry',
    table: 'sequence_messages',
    async make(one) {
      await one.insert('sequences', { id: idOf('sequence'), ...sending });
      await one.insert('sequence_enrollments', { id: idOf('enrollment'), sequence_id: idOf('sequence') });
      return one.insert('sequence_messages', {
        sequence_id: idOf('sequence'),
        enrollment_id: idOf('enrollment'),
        state: 'retrying',
        next_try_at: due,
      });
    },
    expected: () => ({
      jobs: [
        [
          'send.sequence_message',
          { sequence_id: idOf('sequence'), enrollment_id: idOf('enrollment') },
          `mailbox:${idOf('mailbox')}`,
        ],
      ],
    }),
  },
  {
    timer: 'sequence_next_send',
    table: 'sequence_enrollments',
    async make(one) {
      await one.insert('sequences', { id: idOf('sequence'), ...sending });
      return one.insert('sequence_enrollments', { sequence_id: idOf('sequence'), next_send_at: due });
    },
    expected: (id) => ({
      jobs: [
        [
          'send.sequence_message',
          { sequence_id: idOf('sequence'), enrollment_id: id },
          `mailbox:${idOf('mailbox')}`,
        ],
      ],
    }),
  },
  {
    timer: 'sequence_next_send',
    name: 'the wait after the last step is over',
    table: 'sequence_enrollments',
    async make(one) {
      await one.insert('sequences', { id: idOf('sequence'), ...sending });
      return one.insert('sequence_enrollments', {
        sequence_id: idOf('sequence'),
        state: 'waiting',
        step_sent: 3,
        next_send_at: due,
      });
    },
    expected: (id) => ({ jobs: [stepOf(id)] }),
  },
  {
    timer: 'sequence_end',
    name: 'its last day passed',
    table: 'sequences',
    async make(one) {
      const id = await one.insert('sequences', { ...sending, id: idOf('sequence'), not_after: due });
      // Held for longer than the sequence lasts, so nothing else would look at it again.
      await one.insert('sequence_enrollments', {
        id: idOf('enrollment'),
        sequence_id: id,
        state: 'held',
        held_reason: 'out_of_office',
        held_until: at(9 * day),
      });
      return id;
    },
    expected: () => ({ jobs: [stepOf(idOf('enrollment'))] }),
  },
  {
    timer: 'sequence_end',
    name: 'every person reached an end',
    table: 'sequences',
    async make(one) {
      const id = await one.insert('sequences', { id: idOf('sequence'), ...sending });
      const ended = { sequence_id: id, state: 'stopped', stopped_reason: 'unsubscribe' };
      await one.insert('sequence_enrollments', { ...ended, id: idOf('enrollment'), state_changed_at: due });
      return id;
    },
    expected: () => ({ jobs: [stepOf(idOf('enrollment'))] }),
  },
  {
    timer: 'sequence_end',
    name: 'nobody is in it',
    table: 'sequences',
    make: record('sequences', { ...sending, started_at: due }),
    expected: () => ({ row: { state: 'finished', finished_at: due }, events: ['sequence.finished'] }),
  },
  {
    timer: 'sequence_out_of_office_hold',
    table: 'sequence_enrollments',
    make: record('sequence_enrollments', { state: 'held', held_until: due }),
    expected: () => ({ row: { state: 'scheduled', next_send_at: due, held_until: null } }),
  },
  {
    timer: 'browser_no_progress',
    table: 'browser_sessions',
    make: record('browser_sessions', { ...session, last_progress_at: ago(3 * minute) }),
    expected: () => ({ row: { state: 'closing', end_reason: 'no_progress', ends_as: 'stopped' } }),
  },
  {
    timer: 'browser_session_length',
    table: 'browser_sessions',
    make: record('browser_sessions', { ...session, last_progress_at: due, deadline_at: due }),
    expected: () => ({ row: { state: 'closing', end_reason: 'deadline', ends_as: 'stopped' } }),
  },
  {
    timer: 'handoff_pick_up',
    table: 'handoffs',
    make: (one) => sessionWith(one, { lapses_at: due }),
    expected: () => ({ row: { state: 'lapsed', ended_at: due }, events: ['handoff.lapsed'] }),
    and: sessionClosed,
  },
  {
    timer: 'handoff_idle_person',
    table: 'handoffs',
    make: (one) =>
      sessionWith(one, {
        state: 'taken',
        taken_at: ago(20 * minute),
        taken_by: one.membershipId,
        last_input_at: ago(10 * minute),
        lapses_at: at(9 * hour),
      }),
    expected: () => ({ row: { state: 'lapsed', ended_at: due }, events: ['handoff.lapsed'] }),
    and: sessionClosed,
  },
  {
    timer: 'runner_offline',
    table: 'browser_sessions',
    async make(one) {
      const account_id = await one.insert('accounts', { runs_on: 'runner_first' });
      const runner_id = await one.insert('runners', { offline_since: ago(5 * minute) });
      await one.insert('browser_profiles', { account_id, place: 'runner', runner_id });
      const ready = { state: 'ready', file_key: 'a', wrapped_key: hash, signed_in_at: start };
      await one.insert('browser_profiles', { account_id, ...ready });
      return one.insert('browser_sessions', { kind: 'signed_in', account_id, waits_for: 'runner' });
    },
    expected: () => ({ row: { waits_for: 'cloud_slot', runner_offline_since: ago(5 * minute) } }),
  },
  {
    timer: 'task_retry_after_handoff',
    table: 'tasks',
    due: new Date('2027-01-13T05:00:00Z'),
    async make(one) {
      const id = await one.insert('tasks', {
        state: 'needs_person',
        queue_group: 'unblock',
        needs_person_at: start,
        handoff_tries: 1,
      });
      const session_id = await one.insert('browser_sessions', { task_id: id });
      await one.insert('handoffs', { session_id, state: 'lapsed', ended_at: due });
      return id;
    },
    expected: () => ({ row: { state: 'scheduled', handoff_tries: 2 }, events: ['task.retried'] }),
  },
  {
    timer: 'task_retry_after_handoff',
    name: 'retries up to handoff_tries = 3 (Ruling #1)',
    table: 'tasks',
    due: new Date('2027-01-13T05:00:00Z'),
    async make(one) {
      const id = await one.insert('tasks', {
        state: 'needs_person',
        queue_group: 'unblock',
        needs_person_at: start,
        handoff_tries: 2,
      });
      const session_id = await one.insert('browser_sessions', { task_id: id });
      await one.insert('handoffs', { session_id, state: 'lapsed', ended_at: due });
      return id;
    },
    expected: () => ({ row: { state: 'scheduled', handoff_tries: 3 }, events: ['task.retried'] }),
  },
  {
    timer: 'keep_alive_visit',
    table: 'browser_profiles',
    make: record('browser_profiles', {
      account_id: account,
      state: 'ready',
      file_key: 'a',
      wrapped_key: hash,
      signed_in_at: start,
      keep_alive_due_at: due,
    }),
    expected: () => ({ jobs: [['browser.keep_alive', { account_id: account }, `account:${account}`]] }),
  },
  {
    timer: 'run_wait_deadline',
    table: 'runs',
    make: record('runs', { state: 'waiting', wait_until: due }),
    expected: (id) => ({
      // One turn after another, as whoever starts a run queues it.
      jobs: [['run.step', { run_id: id }, `orchestrator:${orgId}`]],
    }),
  },
  {
    timer: 'connection_health_check',
    table: 'connections',
    make: record('connections', {
      state: 'healthy',
      consent_expires_at: null,
      connected_at: start,
      next_check_at: due,
      renews_itself: true,
    }),
    expected: (id) => ({
      jobs: [['connection.health_check', { connection_id: id }]],
      row: { next_check_at: new Date(due.getTime() + hour) },
    }),
  },
  {
    timer: 'connection_unfinished_consent',
    table: 'connections',
    make: record('connections', { consent_expires_at: due }),
    expected: () => ({ row: { state: 'removed' }, events: ['connection.abandoned'] }),
  },
  {
    timer: 'connection_consent_ending',
    table: 'connections',
    make: record('connections', {
      state: 'healthy',
      consent_expires_at: null,
      connected_at: start,
      next_check_at: at(9 * day),
      renews_itself: false,
      access_ends_at: new Date(due.getTime() + 2 * day),
    }),
    expected: () => ({ row: { lapse_task_at: due, state: 'healthy' }, task: 'oss.connect' }),
  },
  {
    timer: 'credential_renewal',
    table: 'connections',
    make: record('connections', {
      state: 'healthy',
      consent_expires_at: null,
      connected_at: start,
      next_check_at: at(9 * day),
      renews_itself: true,
      access_ends_at: new Date(due.getTime() + 10 * minute),
    }),
    expected: (id) => ({ jobs: [['connection.renew_credential', { connection_id: id }]] }),
  },
  {
    timer: 'install_path_entry_bar',
    table: 'install_paths',
    async make(one) {
      await one.insert('metric_snapshots', { ...readOnGitHub, value: 74, fetched_at: due });
      return one.insert('install_paths', { kind: 'homebrew_core', name: 'pad', state: 'planned' });
    },
    expected: () => ({ row: { state: 'gate_not_met' } }),
  },
  ...(['operate', 'administer'] as const).map(
    (level): Case => ({
      timer: level === 'operate' ? 'agent_login_renewal' : 'agent_login_administer',
      table: 'mcp_logins',
      async make(one) {
        const id = await one.insert('mcp_logins', {
          state: 'active',
          level,
          identity_id: idOf('identity'),
          approved_at: start,
          expires_at: due,
        });
        return id;
      },
      expected: () => ({ row: { state: 'expired' }, events: ['login.expired'] }),
    }),
  ),
  {
    timer: 'sample_round_opening',
    name: 'on the day of the product, at 00:00 UTC',
    table: 'prompt_sets',
    due: new Date('2027-01-18T00:00:00Z'),
    async make(one) {
      const id = await one.insert('prompt_sets', { ...released(), id: idOf('set') });
      // The round of the week before was made.
      await one.insert('sample_rounds', { prompt_set_id: id, opens_at: '2027-01-11T00:00:00Z' });
      return id;
    },
    expected: (id) => ({
      jobs: [['sample.round_plan', { product_id: idOf('product'), prompt_set_id: id }]],
    }),
  },
  {
    timer: 'sample_round_closing',
    table: 'sample_rounds',
    make: record('sample_rounds', { state: 'open', opened_at: ago(2 * day) }),
    expected: (id) => ({ jobs: [['sample.round_close', { round_id: id }]] }),
  },
  {
    timer: 'prompt_set_renewal',
    table: 'prompt_sets',
    due: new Date('2027-01-14T00:00:00Z'),
    async make(one) {
      const prompt = await one.insert('prompts', { text: 'What is the best plan checker?' });
      const approvalId = await one.insert('approvals', {
        ...approval,
        operation: 'sample.set_release',
        leaves_at: start,
      });
      return one.insert('prompt_sets', {
        ...released(),
        version: 1,
        engines: ['chatgpt'],
        prompt_ids: [prompt],
        ends_on: '2027-01-21',
        approval_id: approvalId,
      });
    },
    expected: () => ({ row: { state: 'released' } }),
  },
  {
    timer: 'prompt_set_end',
    table: 'prompt_sets',
    due: new Date('2027-01-14T00:00:00Z'),
    make: record('prompt_sets', { ...released(), ends_on: '2027-01-14' }),
    expected: () => ({ row: { state: 'retired' } }),
  },
  {
    timer: 'reading_due',
    table: 'revisions',
    due: new Date('2027-01-14T00:00:00Z'),
    async make(one) {
      await one.insert('readings', { due_on: '2027-01-14', run_id: idOf('run'), state: 'due' });
      return one.insert('revisions', { default_action: 'wait', created_at: start, answer_by: start });
    },
    expected: () => ({ row: { state: 'expired' }, events: ['revision.expired'] }),
  },
  {
    timer: 'reading_made',
    table: 'readings',
    due: new Date('2027-01-14T00:00:00Z'),
    make: record('readings', { due_on: '2027-01-14' }),
    expected: (id) => ({
      jobs: [['run.analyst_reading', { product_id: idOf('product'), reading_id: id }]],
    }),
  },
  {
    timer: 'lesson_expiry',
    table: 'org_lessons',
    make: record('org_lessons', { default_action: 'wait', expires_at: due }),
    expected: () => ({ row: { state: 'expired' }, events: ['lesson.expired'] }),
  },
  {
    timer: 'knowledge_proposal_expiry',
    table: 'learning_proposals',
    make: record('learning_proposals', { expires_at: due }),
    expected: () => ({ row: { state: 'expired' } }),
  },
  {
    timer: 'webhook_delivery_tries',
    table: 'webhook_deliveries',
    async make(one) {
      await one.insert('webhooks', { id: idOf('webhook') });
      return one.insert('webhook_deliveries', {
        webhook_id: idOf('webhook'),
        event_number: 7,
        state: 'retrying',
        // Its own job has a minute before the sweep asks for it.
        next_try_at: ago(minute),
      });
    },
    expected: () => ({ jobs: [['webhook.deliver', { webhook_id: idOf('webhook'), event_number: 7 }]] }),
  },
  {
    timer: 'experiment_read_after',
    table: 'store_experiments',
    due: new Date('2027-01-14T00:00:00Z'),
    make: record('store_experiments', {
      state: 'running',
      started_at: '2026-12-31T00:00:00Z',
      read_after: '2027-01-14',
    }),
    expected: () => ({ row: { state: 'running' }, task: 'stores.experiment_read' }),
  },
  {
    timer: 'experiment_extension',
    name: 'another 7 days',
    table: 'store_experiments',
    due: new Date('2027-01-14T00:00:00Z'),
    make: record('store_experiments', {
      state: 'running',
      started_at: '2026-12-24T00:00:00Z',
      read_after: '2027-01-07',
    }),
    expected: () => ({
      row: { state: 'running', read_after: '2027-01-14' },
      task: 'stores.experiment_read',
    }),
  },
  {
    timer: 'experiment_extension',
    name: 'no difference shown after 42 days',
    table: 'store_experiments',
    due: new Date('2027-01-14T00:00:00Z'),
    make: record('store_experiments', {
      state: 'running',
      started_at: '2026-12-03T00:00:00Z',
      read_after: '2027-01-14',
    }),
    expected: () => ({ row: { state: 'ended' }, events: ['experiment.ended'] }),
  },
  {
    timer: 'metric_source_retry',
    table: 'metric_sources',
    make: record('metric_sources', { source: 'search_console', next_run_at: due }),
    expected: (id) => ({ jobs: [['collect.search_console', { metric_source_id: id }]] }),
  },
  {
    timer: 'metric_source_at_risk',
    table: 'metric_sources',
    make: record('metric_sources', {
      source: 'other',
      expires_after_days: 40,
      last_ok_at: ago(10 * day),
      state: 'ok',
    }),
    expected: () => ({
      row: { state: 'at_risk' },
      events: ['metric_source.at_risk'],
      task: 'measure.repair',
    }),
  },
  {
    timer: 'opportunity_expiry',
    table: 'opportunities',
    make: record('opportunities', { state: 'new', stale_at: due }),
    expected: () => ({
      row: { state: 'expired', freshness: 'stale' },
      events: ['opportunity.expired'],
    }),
  },
  {
    timer: 'api_token_expiry',
    table: 'api_tokens',
    make: record('api_tokens', { kind: 'script', login_id: null, label: 'The build', expires_at: due }),
    expected: () => ({ row: { state: 'expired' } }),
  },
  {
    timer: 'plan_item_gate_opens',
    table: 'plan_items',
    // Midnight in Berlin, where the day of the gate begins.
    due: new Date('2027-01-13T23:00:00Z'),
    make: record('plan_items', {
      state: 'accepted',
      gate_state: 'blocked_until',
      blocked_until: '2027-01-14',
    }),
    expected: () => ({
      row: { gate_state: 'open', blocked_until: null, state: 'accepted' },
      jobs: [['run.supervisor_turn', { product_id: idOf('product') }, `supervisor:${idOf('product')}`]],
    }),
  },
  {
    timer: 'listening_next_poll',
    table: 'listening_queries',
    make: record('listening_queries', { network: 'hacker_news', next_poll_at: due }),
    expected: (id) => ({ jobs: [['listen.search', { listening_query_id: id }]] }),
  },
  {
    timer: 'listening_next_poll',
    name: 'the monitor of a signed-in account',
    table: 'listening_queries',
    async make(one) {
      await one.insert('venues', { id: venue, network: 'reddit', listen_route: 'browser' });
      await one.insert('accounts', { id: account, venue_id: venue });
      return one.insert('listening_queries', { venue_id: venue, network: 'reddit', next_poll_at: due });
    },
    expected: (id) => ({
      jobs: [
        ['listen.keyword_monitor', { listening_query_id: id, account_id: account }, `account:${account}`],
      ],
    }),
  },
  {
    timer: 'listening_next_poll',
    name: 'the monitor and the alert service that is connected beside it',
    table: 'listening_queries',
    async make(one) {
      await one.insert('venues', { id: venue, network: 'reddit', listen_route: 'browser' });
      await one.insert('accounts', { id: account, venue_id: venue });
      await one.insert('connections', { ...connected, provider: 'reddit_alert_service' });
      return one.insert('listening_queries', { venue_id: venue, network: 'reddit', next_poll_at: due });
    },
    expected: (id) => ({
      jobs: [
        ['listen.keyword_monitor', { listening_query_id: id, account_id: account }, `account:${account}`],
        ['listen.search', { listening_query_id: id }],
      ],
    }),
  },
  {
    timer: 'listening_next_poll',
    name: 'a community of Reddit that the organization reads by its API',
    table: 'listening_queries',
    async make(one) {
      await one.insert('venues', { id: venue, network: 'reddit', listen_route: 'browser' });
      await one.insert('org_venue_overrides', { venue_id: venue, listen_route: 'api' });
      return one.insert('listening_queries', { venue_id: venue, network: 'reddit', next_poll_at: due });
    },
    expected: (id) => ({ jobs: [['listen.search', { listening_query_id: id }]] }),
  },
  {
    timer: 'export_next_run',
    table: 'export_schedules',
    make: record('export_schedules', { format: 'csv', every: 'week', next_run_at: due }),
    expected: () => ({
      row: { last_run_at: due, next_run_at: new Date(due.getTime() + 7 * day) },
    }),
    async and(id) {
      const [file] = await world.query<{ id: string; content_type: string }>(
        'select id, content_type from files where export_schedule_id = $1',
        [id],
      );
      expect(file?.content_type).toBe('text/csv');
      expect(added).toContainEqual(
        expect.objectContaining({ kind: 'data.export', payload: { org_id: orgId, file_id: file?.id } }),
      );
    },
  },
  {
    timer: 'export_next_run',
    name: 'a repeating jsonl export with a moving window computes from and to in org time',
    table: 'export_schedules',
    make: record('export_schedules', {
      format: 'jsonl',
      every: 'day',
      next_run_at: due,
      holds: { records: ['drafts', 'leads'], window_days: 7 },
    }),
    expected: () => ({
      row: { last_run_at: due, next_run_at: new Date(due.getTime() + day) },
    }),
    async and(id) {
      const [file] = await world.query<{ id: string; content_type: string; holds: Record<string, unknown> }>(
        'select id, content_type, holds from files where export_schedule_id = $1',
        [id],
      );
      const to = due.toISOString().slice(0, 10);
      const from = new Date(due.getTime() - 6 * day).toISOString().slice(0, 10);
      expect(file?.content_type).toBe('application/x-ndjson');
      expect(file?.holds).toEqual({ records: ['drafts', 'leads'], window_days: 7, from, to });
      expect(added).toContainEqual(
        expect.objectContaining({ kind: 'data.export', payload: { org_id: orgId, file_id: file?.id } }),
      );
    },
  },
  {
    timer: 'export_expiry',
    table: 'files',
    make: record('files', { state: 'ready', size_bytes: 1, ready_at: start, expires_at: due }),
    expected: () => ({ row: { state: 'deleted', deleted_at: due } }),
  },
  {
    timer: 'invitation_expiry',
    table: 'invitations',
    make: record('invitations', { expires_at: due }),
    expected: () => ({ row: { state: 'expired' } }),
  },

  // The platform's own
  {
    timer: 'knowledge_verification',
    platform: true,
    table: 'knowledge_items',
    make: record('knowledge_items', { state: 'live', last_verified_at: start, verify_due_at: due }),
    expected: (id) => ({
      jobs: [['research.verify', { knowledge_item_id: id }]],
      row: { state: 'due' },
    }),
  },
  {
    timer: 'knowledge_dated_change_watch',
    platform: true,
    table: 'knowledge_items',
    due: new Date('2027-01-14T00:00:00Z'),
    make: record('knowledge_items', {
      state: 'live',
      last_verified_at: start,
      verify_due_at: at(90 * day),
      effective_on: '2027-02-13',
    }),
    expected: (id) => ({ jobs: [['research.watch', { knowledge_item_id: id }]] }),
  },
  {
    timer: 'knowledge_proposal_expiry',
    name: 'of the platform',
    platform: true,
    table: 'learning_proposals',
    make: record('learning_proposals', { org_id: null, scope: 'platform', expires_at: due }),
    expected: () => ({ row: { state: 'expired' } }),
  },
  {
    timer: 'playbook_shadow',
    platform: true,
    table: 'playbook_versions',
    make: record('playbook_versions', { state: 'in_shadow', shadow_ends_at: due }),
    expected: () => ({ row: { state: 'in_evaluation', shadow_ends_at: null } }),
  },
  {
    timer: 'venue_verification',
    platform: true,
    table: 'venues',
    make: record('venues', {
      verify_state: 'verified',
      last_verified_at: ago(30 * day),
      verify_every_days: 30,
    }),
    expected: (id) => ({ jobs: [['research.verify', { venue_id: id }]], row: { verify_state: 'due' } }),
  },
  {
    timer: 'venue_overdue',
    platform: true,
    table: 'venues',
    make: record('venues', {
      verify_state: 'due',
      last_verified_at: ago(104 * day),
      due_at: ago(14 * day),
      verify_every_days: 90,
    }),
    expected: () => ({ row: { verify_state: 'unverified' } }),
  },
  {
    timer: 'draft_open_slots_expiry',
    table: 'drafts',
    async make(one) {
      const task_id = await one.insert('tasks', { state: 'needs_person', queue_group: 'approve' });
      const id = await one.insert('drafts', { task_id, state: 'ready' });
      await one.insert('draft_versions', {
        draft_id: id,
        version: 1,
        open_slots: JSON.stringify(['{{price}}']),
        created_at: new Date(due.getTime() - 14 * day),
      });
      return id;
    },
    expected: () => ({ jobs: [] }),
    async and(id) {
      const draft = await world.row('drafts', id);
      const task = await world.row('tasks', String(draft.task_id));
      expect(task).toMatchObject({
        state: 'cancelled',
        cancel_reason: 'Open slots went unfilled for 14 days; returned to the plan.',
      });
    },
  },
];
function released() {
  return {
    state: 'released',
    released_at: ago(20 * day),
    release_requested_at: ago(20 * day),
    approval_id: idOf('approval'),
  };
}

async function sweepAt(when: Date, platform = false) {
  world.clock.set(when);
  const since = new Date(when.getTime() - minute);
  const swept = await (platform ? sweep.platform(since) : sweep.organization(orgId, since));
  expect(swept.failed.map(({ timer, error }) => `${timer}: ${String(error)}`)).toEqual([]);
  return swept.due;
}

describe.each(
  cases.map((one) => [one.name === undefined ? one.timer : `${one.timer}: ${one.name}`, one] as const),
)('%s', (_name, one) => {
  it('does nothing a minute before, and acts at its time', async () => {
    const id = await one.make(world);
    const time = one.due ?? due;
    const about = async (when: Date) =>
      (await sweepAt(when, one.platform)).filter(
        (found) => found.timer === one.timer && found.record.id === id,
      );
    expect(await about(new Date(time.getTime() - minute))).toEqual([]);
    const found = await about(time);
    expect(found).toHaveLength(1);
    expect(found[0]?.due_at).toEqual(time);

    const { jobs, row, events, task } = one.expected(id);
    if (jobs !== undefined) {
      expect(found[0]?.jobs.map((job) => [job.kind, job.payload, job.queue])).toEqual(
        jobs.map(([kind, payload, queue]) => [kind, payload, queue]),
      );
    }
    for (const queued of found[0]?.jobs ?? []) {
      const allowed = job(queued.kind).payload as readonly string[];
      expect(allowed).toEqual(expect.arrayContaining(Object.keys(queued.payload ?? {})));
      expect(queued.key).toBeTruthy();
    }
    if (row !== undefined) {
      const held = await world.row(one.table, id);
      // A date column is read as its day.
      expect(held).toMatchObject(row);
    }
    if (events !== undefined) expect((await world.events(id)).map(({ name }) => name)).toEqual(events);
    const raised = await world.query<{ kind: string; queue_group: string | null }>(
      'select kind, queue_group from tasks where record_id = $1',
      [id],
    );
    expect(raised.map(({ kind }) => kind)).toEqual(task === undefined ? [] : [task]);
    await one.and?.(id);
  });
});

/** Timers with no job: an operation or a program reads the time by itself when it needs it. */
const readWhereNeeded: readonly TimerKey[] = [
  'lead_write_again',
  'mailbox_gmail_limit_wait',
  'browser_pass',
  'sign_in_code_message',
  'agent_login_code',
  'agent_login_access_token',
  'webhook_answer',
  'file_address',
];

it('has a finder and a test for every timer of the manifest that a job acts on', () => {
  const found = new Set<string>([
    ...finders.map((finder) => finder.timer),
    ...platformFinders.map((finder) => finder.timer),
    'venue_verification',
    'venue_overdue',
  ]);
  const tested = new Set<string>(cases.map((one) => one.timer));
  const missing = timers.filter((timer) => !found.has(timer.key) || !tested.has(timer.key));
  expect(missing.map((timer) => timer.key).sort()).toEqual([...readWhereNeeded].sort());
  expect(missing.filter((timer) => timer.job !== null)).toEqual([]);
  expect([...found].filter((key) => !tested.has(key))).toEqual([]);
});

describe('the sweep', () => {
  it('queues each job in the transaction of its record, with the organization in the payload', async () => {
    const id = await world.insert('plan_items', { answer_by: due });
    world.clock.set(due);
    const swept = await sweep.run({ since: ago(minute) });
    expect(swept.failed).toEqual([]);
    expect(added).toContainEqual({
      kind: 'decision.default',
      payload: { org_id: orgId, record_kind: 'plan_item', record_id: id },
      key: `decision.default:plan_item:${id}`,
      queue: null,
      run_at: null,
      keep_later: true,
    });
  });

  it('goes on after a record that it could not change', async () => {
    const [bad, good] = [
      await world.insert('invitations', { expires_at: ago(hour) }),
      await world.insert('invitations', { expires_at: ago(minute) }),
    ];
    const { transition } = world.machines;
    const { api, system, admin } = world.db;
    const failing = createSweep({
      app: api,
      system,
      admin,
      clock: world.clock,
      ids: world.ids,
      jobs: { add: async () => undefined },
      machines: {
        ...world.machines,
        transition: (call, change) =>
          change.id === bad ? Promise.reject(new Error('broken')) : transition(call, change),
      },
    });
    world.clock.set(due);
    const swept = await failing.organization(orgId, ago(minute));
    expect(swept.failed).toMatchObject([{ timer: 'invitation_expiry', record_id: bad }]);
    expect((await world.row('invitations', good)).state).toBe('expired');
    expect((await world.row('invitations', bad)).state).toBe('open');
  });

  it('names the organization in the query of every timer', () => {
    const when = whenOf(orgId, 'Europe/Berlin', due, ago(minute));
    const compiler = new Kysely<unknown>({
      dialect: {
        createAdapter: () => new PostgresAdapter(),
        createDriver: () => new DummyDriver(),
        createIntrospector: (db) => new PostgresIntrospector(db),
        createQueryCompiler: () => new PostgresQueryCompiler(),
      },
    });
    for (const finder of finders) {
      const { sql: text, parameters } = finder.query(when).compile(compiler);
      const own = [...text.matchAll(/(?:org_id|\bo\.id) = \$(\d+)/g)].map(
        ([, n]) => parameters[Number(n) - 1],
      );
      expect(own, finder.timer).toContain(orgId);
      expect(new Set(own), finder.timer).toEqual(new Set([orgId]));
    }
  });

  it('knows which timers look back to the sweep before, and so have to be kept when they fail', () => {
    for (const finder of [...finders, ...platformFinders]) {
      let looks = false;
      const when = { ...whenOf(orgId, 'Europe/Berlin', due, ago(minute)) };
      Object.defineProperty(when, 'since', {
        get() {
          looks = true;
          return ago(minute);
        },
      });
      finder.query(when);
      expect(finder.looksBack ?? false, finder.timer).toBe(looks);
    }
  });

  it('keeps from when a time of day is open that it could not act on, and nothing of what it did', async () => {
    const other = await world.insert('memberships', {
      id: idOf('second member'),
      identity_id: idOf('nobody'),
    });
    const digestAt = new Date('2027-01-13T06:00:00Z');
    const since = new Date(digestAt.getTime() - minute);
    const got: unknown[] = [];
    let broken: string | null = other;
    const { api, system, admin } = world.db;
    const parts: SweepParts = {
      app: api,
      system,
      admin,
      clock: world.clock,
      ids: world.ids,
      machines: world.machines,
      jobs: {
        async add(_trx, { kind, payload }) {
          if (kind !== 'notify.digest') return;
          if (payload.membership_id === broken) throw new Error('broken');
          got.push(payload.membership_id);
        },
      },
    };
    const own = createSweep(parts);
    world.clock.set(digestAt);
    const first = await own.organization(orgId, since);
    expect(got).toEqual([world.membershipId]);
    expect(first.behind).toEqual([{ timer: 'notice_digest', org_id: orgId, record_id: other, since }]);

    // It is kept for as long as it fails, and is taken up alone.
    const next = (minutes: number) => new Date(digestAt.getTime() + minutes * minute);
    world.clock.set(next(1));
    const second = await own.organization(orgId, next(0), first.behind);
    expect(second.behind).toEqual(first.behind);
    broken = null;
    world.clock.set(next(2));
    const third = await own.organization(orgId, next(1), second.behind);
    expect(got).toEqual([world.membershipId, other]);
    expect(third).toMatchObject({ failed: [], behind: [] });
    await world.query('delete from memberships where id = $1', [other]);
  });

  it('does not decide for a person while the agents or the product are paused', async () => {
    const id = await world.insert('plan_items', { answer_by: due });
    const decisions = async () => (await sweepAt(due)).filter((found) => found.record.id === id).length;
    await world.query('update org_settings set agents_paused = true, agents_paused_at = $1', [start]);
    expect(await decisions()).toBe(0);
    await world.query('update org_settings set agents_paused = false, agents_paused_at = null');
    expect(await decisions()).toBe(1);
  });

  it('does not decide for a person about a product that was archived', async () => {
    const id = await world.insert('plan_items', { answer_by: due });
    const decisions = async () => (await sweepAt(due)).filter((found) => found.record.id === id).length;
    const { state } = await world.row('products', idOf('product'));
    await world.query("update products set state = 'archived' where id = $1", [idOf('product')]);
    expect(await decisions()).toBe(0);
    await world.query('update products set state = $2 where id = $1', [idOf('product'), state]);
    expect(await decisions()).toBe(1);
  });

  it('removes a mailbox with the connection whose consent nobody finished', async () => {
    const connection_id = await world.insert('connections', { consent_expires_at: due });
    const id = await world.insert('mailboxes', { connection_id });
    await sweepAt(due);
    expect((await world.row('mailboxes', id)).state).toBe('removed');
    expect((await world.events(id)).map(({ name }) => name)).toEqual(['mailbox.removed']);
  });

  it('gives a conversation back when nobody answered the request about its answer', async () => {
    const record_id = await world.insert('mail_threads', { state: 'answer_waiting' });
    await world.insert('approvals', { record_kind: 'mail_thread', record_id, expires_at: due });
    await sweepAt(due);
    expect((await world.row('mail_threads', record_id)).state).toBe('needs_answer');
  });

  it.each([
    ['nobody posted it', { ...by_hand, route: 'by_hand', needs_person_at: ago(2 * day) }, 'scheduled'],
    [
      'its request ran out',
      { state: 'needs_person', queue_group: 'approve', needs_person_at: start },
      'held',
    ],
  ])('handles followers of a launch when %s', async (_why, values, expectedFollower) => {
    const launch = await world.insert('tasks', {
      ...values,
      engine: 'communities',
      kind: 'communities.launch_post',
    });
    if (values.queue_group === 'approve') {
      await world.insert('approvals', { task_id: launch, expires_at: due });
    }
    const id = await world.insert('tasks', { state: 'scheduled', after_task_id: launch });
    await sweepAt(due);
    expect((await world.row('tasks', launch)).state).toBe('not_posted');
    if (expectedFollower === 'held') {
      expect(await world.row('tasks', id)).toMatchObject({ state: 'held', held_reason: launchNotMade });
    } else {
      expect((await world.row('tasks', id)).state).toBe('scheduled');
    }
  });

  it('lets go what was held over the pace of a place on the day that has room again', async () => {
    await world.insert('venues', { id: venue, network: 'reddit', community: 'r/selfhosted' });
    await world.insert('accounts', { id: account, venue_id: venue });
    const post = { venue_id: venue, account_id: account, is_promotional: true };
    await world.insert('placements', { ...post, posted_at: start, created_at: start });
    const id = await world.insert('tasks', {
      engine: 'communities',
      kind: 'communities.community_post',
      state: 'held',
      held_reason: heldOverPace,
      venue_id: venue,
      account_id: account,
    });
    const turn = { kind: 'supervisor', agent_type: 'supervisor', product_id: idOf('product') };
    const agent = await world.insert('agents', { ...turn, next_turn_at: at(day) });
    await sweepAt(at(day));
    expect((await world.row('tasks', id)).state).toBe('held');
    // One post in 14 days is the pace of a community whose entry names none (23 section 8).
    await world.query('update agents set next_turn_at = $2 where id = $1', [agent, at(14 * day)]);
    await sweepAt(at(14 * day));
    expect(await world.row('tasks', id)).toMatchObject({ state: 'scheduled', held_reason: null });
  });

  it('leaves a conversation to the task that somebody works on, and lets it go when the task ends', async () => {
    const id = await world.insert('opportunities', { state: 'queued', stale_at: due });
    const task = await world.insert('tasks', { ...by_hand, opportunity_id: id });
    await sweepAt(due);
    expect((await world.row('opportunities', id)).state).toBe('queued');
    await world.query(
      "update tasks set state = 'cancelled', queue_group = null, cancel_reason = 'Too late' where id = $1",
      [task],
    );
    await sweepAt(due);
    expect((await world.row('opportunities', id)).state).toBe('expired');
  });

  it('holds a path into a registry until the numbers of its repository reach the bar, and plans it then', async () => {
    const path = (kind: string) =>
      world.insert('install_paths', { kind, name: `${kind}-of-pad`, state: 'planned' });
    const [core, scoop, tap] = [
      await path('homebrew_core'),
      await path('scoop_main'),
      await path('homebrew_tap'),
    ];
    const states = async () =>
      Promise.all([core, scoop, tap].map(async (id) => (await world.row('install_paths', id)).state));
    const read = (metric_key: string, day: string, value: number) =>
      world.insert('metric_snapshots', { ...readOnGitHub, metric_key, day, value, fetched_at: start });
    // Nobody read the repository yet, so nothing is known of the bar.
    await sweepAt(due);
    expect(await states()).toEqual(['planned', 'planned', 'planned']);

    // 230 stars are enough for Homebrew, and a repository of ten days is not.
    await read('github.stars', '2027-01-02', 230);
    await sweepAt(due);
    expect(await states()).toEqual(['gate_not_met', 'gate_not_met', 'planned']);
    await sweepAt(due);
    expect(await states()).toEqual(['gate_not_met', 'gate_not_met', 'planned']);

    await read('github.stars', '2026-12-01', 1);
    await sweepAt(due);
    expect(await states()).toEqual(['planned', 'gate_not_met', 'planned']);
    // The main bucket of Scoop asks for the forks as well.
    await read('github.stars', '2027-01-03', 640);
    await sweepAt(due);
    expect((await states())[1]).toBe('gate_not_met');
    await read('github.forks', '2027-01-03', 151);
    await sweepAt(due);
    expect((await states())[1]).toBe('planned');
  });

  it('never queues a default for a decision that is told to wait', async () => {
    const id = await world.insert('plan_items', { answer_by: due, default_action: 'wait' });
    expect((await sweepAt(at(30 * day))).filter((found) => found.record.id === id)).toEqual([]);
  });

  it('opens an unchanged next version and renewal approval one round before prompt_sets.ends_on', async () => {
    const prompt = await world.insert('prompts', { text: 'Which tool checks plan sets?' });
    const priorApproval = await world.insert('approvals', {
      ...approval,
      operation: 'sample.set_release',
      leaves_at: start,
    });
    const current = await world.insert('prompt_sets', {
      ...released(),
      version: 1,
      setting: JSON.stringify({ country: 'US', language: 'en' }),
      engines: ['chatgpt'],
      prompt_ids: [prompt],
      ends_on: '2027-01-21',
      approval_id: priorApproval,
    });
    const renewalDue = new Date('2027-01-14T00:00:00Z');
    await sweepAt(new Date(renewalDue.getTime() - minute));
    expect(
      await world.query('select id from prompt_sets where product_id = $1 and version = 2', [
        idOf('product'),
      ]),
    ).toEqual([]);

    await sweepAt(renewalDue);
    const [next] = await world.query<{
      id: string;
      version: number;
      state: string;
      default_action: string;
      prompt_ids: string[];
    }>('select id, version, state, default_action, prompt_ids from prompt_sets where version = 2');
    expect(next).toMatchObject({
      version: 2,
      state: 'waiting_release',
      default_action: 'release',
      prompt_ids: [prompt],
    });
    const [pending] = await world.query<{ operation: string; state: string; record_id: string }>(
      "select operation, state, record_id from approvals where record_kind = 'prompt_set' and record_id = $1",
      [next?.id],
    );
    expect(pending).toMatchObject({
      operation: 'sample.set_release',
      state: 'pending',
      record_id: next?.id,
    });
    expect((await world.row('prompt_sets', current)).state).toBe('released');

    // Running again does not create version 3.
    await sweepAt(new Date(renewalDue.getTime() + hour));
    expect(
      await world.query('select version from prompt_sets where product_id = $1 order by version', [
        idOf('product'),
      ]),
    ).toEqual([{ version: 1 }, { version: 2 }]);
  });
});
