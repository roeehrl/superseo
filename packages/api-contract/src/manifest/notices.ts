/**
 * The notifier's rules. Chapter 28 section 8 and chapter 05 section 6, with the life of a notice in chapter
 * 21 section 27. `noticeRules` holds the rows of `notification_rules`, in the names of its columns: the seed
 * is made from them. An event that has no row here makes no notice.
 *
 * Chapter 05 and chapter 28 give no names to wording. The keys are `notice.<event>.<part>`, for the parts
 * that chapter 28 section 8.3 says a notice holds, and their texts belong to the string catalogs
 * (chapter 05 section 7).
 */
import { type Urgency, urgencySchema } from '../primitives/scalars.ts';
import type { EventName } from './events.ts';

/** The three urgencies. Chapter 28 section 8.1. */
export const urgencies = urgencySchema.options;

/** The values of `notification_rules.channels`. Chapter 27 section 2. */
export const noticeChannels = ['in_app', 'push', 'email', 'digest'] as const;
export type NoticeChannel = (typeof noticeChannels)[number];

/** The channels a person can switch off in `notification_prefs`. Chapter 05 section 6.5. */
export const switchableChannels = ['push', 'email', 'in_app'] as const;

const urgencyChannels = {
  stop: ['in_app', 'push', 'email'],
  needs_you: ['in_app', 'push', 'email', 'digest'],
  fyi: ['in_app', 'digest'],
} as const satisfies Record<Urgency, readonly NoticeChannel[]>;

/** When a channel of an urgency sends. Chapter 05 section 6.1. */
type Timing =
  'at_once' | 'at_once_outside_quiet_hours' | 'at_once_if_ends_within_window' | 'in_digest' | 'never';

interface UrgencyEntry {
  key: Urgency;
  chip: string;
  when: string;
  in_app: Timing;
  push: Timing;
  email: Timing;
  held_by_quiet_hours: boolean;
  can_be_snoozed: boolean;
  source: string;
}

/** What each urgency does. Chapter 28 section 8.1, chapter 05 section 6.1. */
export const urgencyTimings = [
  {
    key: 'stop',
    chip: 'Stop',
    when: 'Work has stopped, or will within 2 days (48 hours)',
    in_app: 'at_once',
    push: 'at_once',
    email: 'at_once',
    held_by_quiet_hours: false,
    can_be_snoozed: true,
    source: '28 §8.1',
  },
  {
    key: 'needs_you',
    chip: 'Needs you',
    when: "A person's yes is asked",
    in_app: 'at_once',
    push: 'at_once_outside_quiet_hours',
    email: 'at_once_if_ends_within_window',
    held_by_quiet_hours: true,
    can_be_snoozed: true,
    source: '28 §8.1',
  },
  {
    key: 'fyi',
    chip: 'For your information',
    when: 'Something went out or was decided by itself, or a result came in',
    in_app: 'at_once',
    push: 'never',
    email: 'in_digest',
    held_by_quiet_hours: false,
    can_be_snoozed: false,
    source: '28 §8.1',
  },
] as const satisfies readonly UrgencyEntry[];

/** The times that are not a column of a rule. */
export const noticeTimes = {
  /** A needs_you is mailed at once when the thing expires or is decided within this. 28 §8.1. */
  email_at_once_within_hours: 48,
  /** The longest "Leave it until". 28 §8.2. */
  snooze_max_days: 28,
  /** Every channel of a notice is tried; a stop that reaches nobody is the platform's alarm. 05 §6.8. */
  alarm_urgency_when_undelivered: 'stop',
} as const;

/** Quiet hours, as data. Chapter 05 section 6.4 and 6.8. */
export const quietHours = {
  on_by_default: false,
  time_zone: 'person',
  time_zone_when_unknown: 'organization',
  holds_urgencies: ['needs_you'],
  holds_channels: ['push', 'email'],
  held_are_sent: 'when_the_hours_end',
  drop_held_when_thing_expired: true,
  source: '05 §6.4',
} as const satisfies Record<string, unknown>;

/** The digest and the review day. Chapter 05 section 6.4, chapter 28 section 8.3, chapter 18b section 3.9. */
export const digestRules = {
  per_day: 1,
  default_at: '07:00',
  default_review_day: 'monday',
  can_be_switched_off: true,
  send_when_nothing_to_tell: false,
  /** Proposed, 18b section 3.9: the weekly review's email goes on its day all the same. */
  review_day_sends_when_nothing_to_tell: true,
  review_day_replaces_digest: true,
  repeat_in_digest_as_line_only: true,
  stop_is_never_left_to_digest: true,
  parts: ['needs_you', 'went_out_by_itself', 'decided_without_you', 'runs_alone_until'],
  source: '05 §6.4, 28 §8.3',
  note: '05 §6.4 and 18b §3.6/§3.9 say the digest is at 07:00 until the person chooses',
} as const;

/** Rules for how notices are made. Chapter 21 section 27, chapter 05 section 6.4 and 6.5. */
export const noticeMaking = {
  one_open_notice_per: ['event', 'record'],
  one_push_and_one_email_per: ['turn', 'person', 'urgency'],
  stop_keeps_at_least_one_channel: true,
  acting_stops_all_nudges: true,
  opening_is_not_acting: true,
  source: '21 §27, 05 §6.4, 05 §6.5',
} as const;

/** The parts of a notice that have a text. Chapter 28 section 8.3. */
export const wordingParts = ['subject', 'line', 'why', 'if_nobody_acts', 'action'] as const;
export type WordingPart = (typeof wordingParts)[number];
export type WordingKeys = Record<WordingPart, string>;

function wording(name: string): WordingKeys {
  return {
    subject: `notice.${name}.subject`,
    line: `notice.${name}.line`,
    why: `notice.${name}.why`,
    if_nobody_acts: `notice.${name}.if_nobody_acts`,
    action: `notice.${name}.action`,
  };
}

interface NoticeRuleEntry {
  event: EventName;
  urgency: Urgency;
  channels: readonly NoticeChannel[];
  /** Minutes after the notice. */
  nudge_after_minutes: readonly number[];
  /** And then every so many minutes until someone acts. */
  nudge_every_minutes: number | null;
  /** One nudge this long before the thing expires or is decided without the person. */
  nudge_before_end_minutes: number | null;
  /** Who is told first (05 §6.2). Where nobody is that person: whoever may approve by the approver rule. */
  reaches: 'record_owner' | 'asked_person' | 'approvers' | 'record_owner_and_owners';
  backup_after_minutes: number | null;
  owners_after_minutes: number | null;
  /** The case of the event that is told. Null: every one. */
  when: string | null;
  wording: WordingKeys;
  source: string;
  note?: string;
}

/** The platform's rule for each event that reaches a person: the rows of `notification_rules`. */
export const noticeRules = [
  // stop
  {
    event: 'standing.paused',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: 'A trip paused it, or the person who gave it may no longer approve. A pause that a person pressed is not told',
    wording: wording('standing.paused'),
    source: '28 §8.1, 05 §6.1, 21 §8.1',
  },
  {
    event: 'mailbox.paused_itself',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'record_owner_and_owners',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: null,
    wording: wording('mailbox.paused_itself'),
    source: '28 §8.2, 21 §13',
  },
  {
    event: 'mailbox.health_warned',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: null,
    reaches: 'record_owner_and_owners',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: 'Level 1 email warning (1 hard bounce/day, 0.1% Google spam rate, or 2 unsubscribes in one sequence)',
    wording: wording('mailbox.health_warned'),
    source: '23 §18',
  },
  {
    event: 'linkedin.comments_check',
    urgency: 'fyi',
    channels: urgencyChannels.fyi,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: 'For 3 days after a LinkedIn post, ask the person to check comments',
    wording: wording('linkedin.comments_check'),
    source: '13 §5.10',
  },
  {
    event: 'sequence.paused_itself',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: null,
    wording: wording('sequence.paused_itself'),
    source: '21 §12',
    note: '21 §12 asks for a stop notice; the event list of 21 §27 does not name it',
  },
  {
    event: 'handoff.opened',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [5, 20],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: null,
    wording: wording('handoff.opened'),
    source: '28 §8.1, 21 §14',
    note: 'The session closes after 60 minutes. A member named with browser.handoff_assign is told instead, and gets the nudges',
  },
  {
    event: 'handoff.lapsed',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: 'After the fourth lapse (once all 3 retries are used, when handoff_tries is 3) and the task stays needs_person',
    wording: wording('handoff.lapsed'),
    source: '21 §4, 05 §6.1',
    note: 'The chapters ask for this stop notice and name no event for it; handoff.lapsed is what is written at that moment',
  },
  {
    event: 'connection.lost',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: null,
    wording: wording('connection.lost'),
    source: '28 §8.1, 21 §16',
  },
  {
    event: 'mailbox.access_lost',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: null,
    wording: wording('mailbox.access_lost'),
    source: '28 §8.1, 21 §13',
  },
  {
    event: 'pause.started',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'approvers',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: 'What is paused is outbound work',
    wording: wording('pause.started'),
    source: '28 §8.1, 21 §27',
  },
  {
    event: 'runway.low',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'approvers',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: null,
    wording: wording('runway.low'),
    source: '28 §6, 21 §28',
  },
  {
    event: 'webhook.paused_itself',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: null,
    wording: wording('webhook.paused_itself'),
    source: '01 §8, 21 §25',
    note: '01 §8 says the person who made it is told, with the last answer of the address, and gives no urgency. It is a stop by the rule of 28 §8.1: work has stopped',
  },
  {
    event: 'approval.void',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'record_owner_and_owners',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: null,
    wording: wording('approval.void'),
    source: '19 §7, 19 §8',
    note: 'A payload hash mismatch voids the approval, writes a security event, sends nothing, and pages the owner immediately',
  },
  {
    event: 'task.send_refused',
    urgency: 'stop',
    channels: urgencyChannels.stop,
    nudge_after_minutes: [60, 240],
    nudge_every_minutes: 1440,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: 240,
    owners_after_minutes: 1440,
    when: null,
    wording: wording('task.send_refused'),
    source: '28 §8, 19 §7, 21 §4',
    note: 'A provider refusal or unknown send outcome hands the task back to a person under unblock',
  },
  // needs_you
  {
    event: 'approval.requested',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: 1440,
    reaches: 'record_owner',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('approval.requested'),
    source: '28 §8.1, 05 §6.1',
    note: 'Never decided by default, except the request of a later prompt set version. It replaces the reminders after 2 and after 5 days',
  },
  {
    event: 'standing.proposed',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: 1440,
    reaches: 'record_owner',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('standing.proposed'),
    source: '28 §8.1',
  },
  {
    event: 'standing.ending_soon',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: 1440,
    reaches: 'record_owner',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('standing.ending_soon'),
    source: '28 §8.1, 21 §8.1',
    note: 'Written 3 days before ends_at. The thing that ends is the standing approval',
  },
  {
    event: 'thread.reply_sorted',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: 1440,
    reaches: 'record_owner',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: 'The thread is needs_answer',
    wording: wording('thread.reply_sorted'),
    source: '28 §8.1, 21 §11, 14 §8.2',
  },
  {
    event: 'thread.needs_reading',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: 1440,
    reaches: 'record_owner',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('thread.needs_reading'),
    source: '21 §11',
  },
  {
    event: 'product.profile_proposed',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: 1440,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('product.profile_proposed'),
    source: '28 §8.1, 03 §5, 18a',
    note: 'The profile waits for a yes and carries the open questions about facts. It is never confirmed by default',
  },
  {
    event: 'plan_item.proposed',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: 1440,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('plan_item.proposed'),
    source: '28 §8.1, 21 §26',
  },
  {
    event: 'campaign.proposed',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: 1440,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('campaign.proposed'),
    source: '28 §8.1, 21 §26',
    note: 'Also covers a proposed audience, which has no event of its own',
  },
  {
    event: 'revision.proposed',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: 1440,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('revision.proposed'),
    source: '28 §8.1, 21 §26, 15 §12',
  },
  {
    event: 'lesson.proposed',
    urgency: 'needs_you',
    channels: urgencyChannels.needs_you,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: 1440,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('lesson.proposed'),
    source: '28 §8.1, 21 §26, 16 §7.3',
  },
  // fyi
  {
    event: 'standing.released',
    urgency: 'fyi',
    channels: urgencyChannels.fyi,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('standing.released'),
    source: '28 §8.1, 05 §6.1',
  },
  {
    event: 'decision.defaulted',
    urgency: 'fyi',
    channels: urgencyChannels.fyi,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: null,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('decision.defaulted'),
    source: '28 §8.1, 21 §26',
    note: 'Told in a new notice, with Undo where undo is still open',
  },
  {
    event: 'task.needs_person',
    urgency: 'fyi',
    channels: urgencyChannels.fyi,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: null,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: 'A by-hand post or a brief was prepared (queue_group post_by_hand)',
    wording: wording('task.needs_person'),
    source: '28 §8.1, 18b §6',
    note: 'A task that waits for an approval is told by approval.requested. 09 §3 and 12 §5 ask for needs_you for an open pull request and an issue reply: see unnamedNotices',
  },
  {
    event: 'task.due',
    urgency: 'fyi',
    channels: urgencyChannels.fyi,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: null,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: 'The one reminder of a by-hand task',
    wording: wording('task.due'),
    source: '28 §8.1, 13 §5.8',
  },
  {
    event: 'placement.live',
    urgency: 'fyi',
    channels: urgencyChannels.fyi,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: null,
    reaches: 'record_owner',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('placement.live'),
    source: '05 §6.1',
  },
  {
    event: 'insight.saved',
    urgency: 'fyi',
    channels: urgencyChannels.fyi,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: null,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('insight.saved'),
    source: '05 §6.1',
  },
  {
    event: 'experiment.read',
    urgency: 'fyi',
    channels: urgencyChannels.fyi,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: null,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('experiment.read'),
    source: '28 §8.1',
    note: 'A result came in',
  },
  {
    event: 'budget.warned',
    urgency: 'fyi',
    channels: urgencyChannels.fyi,
    nudge_after_minutes: [],
    nudge_every_minutes: null,
    nudge_before_end_minutes: null,
    reaches: 'approvers',
    backup_after_minutes: null,
    owners_after_minutes: null,
    when: null,
    wording: wording('budget.warned'),
    source: '22 §16.7, 23 §16',
    note: 'The chapters say an event and a notice, and give no urgency. Nothing has stopped yet, so it is for information',
  },
] as const satisfies readonly NoticeRuleEntry[];

export type NoticeEventName = (typeof noticeRules)[number]['event'];

const ruleByEvent = new Map<string, NoticeRuleEntry>(noticeRules.map((rule) => [rule.event, rule]));

/** The rule of an event, or undefined for an event that makes no notice. */
export function noticeRule(name: EventName): NoticeRuleEntry | undefined {
  return ruleByEvent.get(name);
}

interface UnnamedNoticeEntry {
  key: string;
  /** What the platform writes when it happens. The notice is about its record. */
  event: EventName;
  urgency: Urgency;
  wording: WordingKeys;
  source: string;
  note?: string;
}

/**
 * Things a chapter says a person is told about and for which no chapter names an event: `event` is our name for it.
 * They are not rows of `notification_rules`. `key` is only the name of the entry here.
 */
export const unnamedNotices = [
  {
    key: 'agent_question',
    event: 'chat.question_asked',
    urgency: 'needs_you',
    wording: wording('agent_question'),
    source: '28 §8.1, 03 §5, 05 §5, 14 §9',
  },
  {
    key: 'pull_request_open',
    event: 'pull_request.opened',
    urgency: 'needs_you',
    wording: wording('pull_request_open'),
    source: '09 §5.3, 28 §8.1',
    note: '28 §8.1: one nudge, 24 hours before the thing ends, which is day 30',
  },
  {
    key: 'maintainer_reply_prepared',
    event: 'issue_reply.prepared',
    urgency: 'needs_you',
    wording: wording('maintainer_reply_prepared'),
    source: '12 §5.5',
  },
  {
    key: 'search_manual_action',
    event: 'search.manual_action',
    urgency: 'stop',
    wording: wording('search_manual_action'),
    source: '09 §9',
  },
  {
    key: 'metric_source_at_risk',
    event: 'metric_source.at_risk',
    urgency: 'stop',
    wording: wording('metric_source_at_risk'),
    source: '15 §4',
    note: 'The mockup Notifications lists a source that lost its health under needs_you; the chapter says stop',
  },
] as const satisfies readonly UnnamedNoticeEntry[];

const timingByUrgency = new Map<Urgency, UrgencyEntry>(urgencyTimings.map((entry) => [entry.key, entry]));

export function urgencyTiming(urgency: Urgency): UrgencyEntry {
  const entry = timingByUrgency.get(urgency);
  if (entry === undefined) throw new Error(`Not in the manifest: ${urgency}`);
  return entry;
}
