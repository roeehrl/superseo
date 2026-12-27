/** `abuse` of the admin registry: Sending health and suspension */
import { z } from 'zod';
import { guardrailCheckSchema } from '../../manifest/guardrails.ts';
import { abuseFlagStateSchema } from '../../manifest/machines/abuse_flag.ts';
import { mailboxStateSchema } from '../../manifest/machines/mailbox.ts';
import { providerNoticeStateSchema } from '../../manifest/machines/provider_notice.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { planKeySchema } from '../main/billing.ts';
import { switchStateSchema } from './switch.ts';

const count = z.int().min(0);
/** From 0 to 1. Null: nothing was sent, so there is no share. */
const share = z.number().min(0).nullable();
/** `abuse_flags.kind`. Chapter 27 section 18. */
export const abuseFlagKindSchema = z.enum(['bounces', 'complaints', 'outbound_volume', 'mailboxes_paused']);

/**
 * The platform's levels for warnings and pauses, for every organization (23 section 18). It is `pauseCounts` of
 * the manifest until `abuse.limit_set` changes it, with the one line the mockup AdminAbuse adds: how often one
 * mailbox pauses itself before a suspension is suggested.
 */
export const sendingLevelsSchema = z.strictObject({
  hard_bounce: z.strictObject({
    warn_in_day: count,
    pause_in_day: count,
    pause_in_days: z.strictObject({ count, days: count }),
    pause_rate_percent_over: z.number(),
    rate_days: count,
    /** The rate is judged only once so many were sent. */
    rate_sent_least: count,
  }),
  policy_block: z.strictObject({ pause_count: count }),
  complaint: z.strictObject({
    sequence_count: count,
    mailbox_in_days: z.strictObject({ count, days: count }),
  }),
  google_spam_rate_percent: z.strictObject({ warn: z.number(), pause: z.number() }),
  unsubscribes: z.strictObject({ warn: count, pause_sequence: count }),
  provider_limit_resume_after_hours: count,
  no_sync_unhealthy_after_hours: count,
  self_pauses: z.strictObject({ count, days: count }),
});

const line = z.int().min(1).max(1000);
/** `mail_health` is read as far back as the longest line. */
const lineDays = z.int().min(1).max(90);
const hours = z.int().min(1).max(168);
const percent = z.number().gt(0).max(100);

/** What `abuse.limit_set` takes: the parts that change, each given whole. Nothing can be set to never pause. */
const newLevelsSchema = z.strictObject({
  hard_bounce: z
    .strictObject({
      warn_in_day: line,
      pause_in_day: line,
      pause_in_days: z.strictObject({ count: line, days: lineDays }),
      pause_rate_percent_over: percent,
      rate_days: lineDays,
      rate_sent_least: line,
    })
    .optional(),
  policy_block: z.strictObject({ pause_count: line }).optional(),
  complaint: z
    .strictObject({
      sequence_count: line,
      mailbox_in_days: z.strictObject({ count: line, days: lineDays }),
    })
    .optional(),
  google_spam_rate_percent: z.strictObject({ warn: percent, pause: percent }).optional(),
  unsubscribes: z.strictObject({ warn: line, pause_sequence: line }).optional(),
  provider_limit_resume_after_hours: hours.optional(),
  no_sync_unhealthy_after_hours: hours.optional(),
  self_pauses: z.strictObject({ count: line, days: lineDays }).optional(),
});

/** Counts of `mail_health` over the days that were asked for. */
export const mailCountsSchema = z.strictObject({
  sent: count,
  hard_bounces: count,
  /** Deferrals: the receiving server put the message off. */
  soft_bounces: count,
  policy_blocks: count,
  complaints: count,
  unsubscribes: count,
  hard_bounce_share: share,
  complaint_share: share,
});

/** What left, by its way out. `by_hand` was posted by a person, not by the platform, and is there for scale. */
export const outboundCountsSchema = z.strictObject({
  email: count,
  api: count,
  pull_request: count,
  browser: count,
  by_hand: count,
});

/** One line of the levels, with what a mailbox has against it as of today. */
export const lineSchema = z.strictObject({
  key: z.enum([
    'hard_bounces_day',
    'hard_bounces_days',
    'hard_bounce_rate',
    'policy_blocks_day',
    'complaints_days',
    'google_spam_rate',
  ]),
  /** The days that are counted, today included. */
  days: count,
  unit: z.enum(['count', 'percent']),
  /** Null: too few were sent for a rate, or Google reported none. */
  value: z.number().nullable(),
  warns_at: z.number().nullable(),
  pauses_at: z.number(),
  state: z.enum(['under', 'warning', 'passed']),
});

/**
 * What one mailbox sends in a day, against what holds it: its own cap, which the ramp moves, and the most that the
 * plan of its organization lets any mailbox send. No other way out has a level: the pacing of its place holds it.
 */
export const mailVolumeSchema = z.strictObject({
  sent_today: count,
  cap_today: count,
  /** Over the days that were asked for. */
  most_in_a_day: count,
  /** `emails_a_day` of the organization's limits. Null: its plan sets none. */
  plan_limit: count.nullable(),
  /** `reached`: nothing more leaves today. `passed`: more left in a day than one of the two lets through. */
  state: z.enum(['under', 'reached', 'passed']),
});

/** A stop that the platform set. */
export const platformStopStateSchema = z.strictObject({
  at: timestampSchema,
  reason: z.string(),
  by: z.string().nullable(),
});

/** Released emails that have not left because of a stop. Nothing is lost, and nothing is sent late in a burst. */
export const heldMailSchema = z.strictObject({ sequences: count, messages: count });

const mailboxNameSchema = z.strictObject({ id: idSchema, label: z.string() });

export const abuseFlagSchema = z.strictObject({
  id: idSchema,
  org_id: idSchema,
  org_name: z.string(),
  kind: abuseFlagKindSchema,
  /** Null: it is about the organization as a whole. */
  mailbox: mailboxNameSchema.nullable(),
  /** What was counted, and the level it passed, by name. */
  counts: z.record(z.string(), z.number()),
  level_passed: z.record(z.string(), z.number()),
  raised_at: timestampSchema,
  /** What waits because of it now. */
  held: heldMailSchema,
  /** True while the platform has stopped this mailbox, all sending for the organization, or suspended the organization. */
  stopped_by_platform: z.boolean(),
  state: abuseFlagStateSchema,
  resolved_at: timestampSchema.nullable(),
  resolved_by: z.string().nullable(),
  note: z.string().nullable(),
});

/** One organization's sending in counts. */
export const sendingHealthSchema = z.strictObject({
  org_id: idSchema,
  org_name: z.string(),
  plan: planKeySchema,
  counts: mailCountsSchema,
  outbound: outboundCountsSchema,
  /** Each line, with the mailbox that is nearest to it or over it. Empty: it has no mailbox. */
  against: z.array(lineSchema.extend({ mailbox: mailboxNameSchema })),
  /** The mailbox that is nearest to what it may send in a day. Null: it has no mailbox. */
  volume: mailVolumeSchema.extend({ mailbox: mailboxNameSchema }).nullable(),
  mailboxes: z.strictObject({
    all: count,
    /** Those that may send now. */
    sending: count,
    paused_itself: count,
    stopped_by_platform: count,
  }),
  sending_stopped: platformStopStateSchema.nullable(),
  suspended: platformStopStateSchema.nullable(),
});

const rangeDays = z.union([z.literal(7), z.literal(28), z.literal(90)]).default(28);

const mailboxHealthSchema = z.strictObject({
  id: idSchema,
  label: z.string(),
  state: mailboxStateSchema,
  state_changed_at: timestampSchema,
  /** When it was connected. */
  since: timestampSchema,
  cap_today: count,
  cap_ceiling: count,
  /** When the sending checks last ran. */
  checked_at: timestampSchema.nullable(),
  counts: mailCountsSchema,
  against: z.array(lineSchema),
  volume: mailVolumeSchema,
  /** How often it paused itself in the days of the line `self_pauses`. */
  self_pauses: count,
  stopped_by_platform: platformStopStateSchema.nullable(),
  held: heldMailSchema,
});

const healthDaySchema = z.strictObject({
  day: dateSchema,
  sent: count,
  hard_bounces: count,
  complaints: count,
  /** Over as many days as were asked for, ending with this one. */
  hard_bounce_share: share,
  complaint_share: share,
  /** The emails of each mailbox, and the rest by its way out. */
  by_mailbox: z.array(z.strictObject({ mailbox_id: idSchema, sent: count })),
  outbound: outboundCountsSchema,
});

const wayOutSchema = z.strictObject({
  route: z.enum(['email', 'api', 'pull_request', 'browser', 'by_hand']),
  sent: count,
  most_in_a_day: count,
  /** How many of them a standing approval released. For an email, null: its sequence was released once. */
  under_standing: count.nullable(),
  networks: z.array(z.strictObject({ network: z.string(), sent: count })),
});

const mailboxInput = z.strictObject({ org_id: idSchema, mailbox_id: idSchema, reason: typedReasonSchema });
const mailboxStopSchema = switchStateSchema.extend({
  mailbox: mailboxNameSchema.extend({ state: mailboxStateSchema }),
});
const orgInput = z.strictObject({ org_id: idSchema, reason: typedReasonSchema });
const showOrg = { result: { screen: 'AdminAbuse', params: { org: 'input.org_id' } } } as const;

export default adminContracts('abuse', {
  'abuse.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Up to today, in each organization's own time zone. */
      days: rangeDays,
      /** Only organizations with an open flag. */
      flagged: z.boolean().default(false),
    }),
    /** Those with an open flag first, the newest flag on top. */
    output: pageOf(sendingHealthSchema.extend({ flags: z.array(abuseFlagSchema) })).extend({
      days: z.int(),
      levels: sendingLevelsSchema,
      /** Of every organization that the caller may see. */
      totals: z.strictObject({
        organizations: count,
        suspended: count,
        sending_stopped: count,
        open_flags: count,
        mailboxes: count,
        mailboxes_paused_themselves: count,
        counts: mailCountsSchema,
      }),
      read_at: timestampSchema,
    }),
    show: { result: { screen: 'AdminAbuse' } },
  }),
  'abuse.get': operation({
    input: z.strictObject({ org_id: idSchema, days: rangeDays }),
    output: sendingHealthSchema.extend({
      from: dateSchema,
      to: dateSchema,
      time_zone: z.string(),
      levels: sendingLevelsSchema,
      /** The open ones first, then the newest 50 that were closed. */
      flags: z.array(abuseFlagSchema),
      mailbox_list: z.array(mailboxHealthSchema),
      /** The oldest first. */
      by_day: z.array(healthDaySchema),
      ways_out: z.array(wayOutSchema),
      /** Versions of drafts that a check did not let through, by check. */
      stopped_before_leaving: z.array(z.strictObject({ check: guardrailCheckSchema, versions: count })),
      /** The history reaches back to here: events are kept for 14 days. */
      history_from: timestampSchema,
      /** What happened to its mailboxes and to its sending since then, the newest 50 first. */
      history: z.array(
        z.strictObject({ at: timestampSchema, event: z.string(), mailbox: mailboxNameSchema.nullable() }),
      ),
      /** What would speak for a suspension. */
      signs: z.strictObject({
        complaint_share: share,
        complaint_share_line: z.number(),
        provider_notices: count,
        most_self_pauses: count,
        self_pauses_line: count,
      }),
      read_at: timestampSchema,
    }),
    show: showOrg,
  }),
  'abuse.notice_list': operation({
    input: z.strictObject({
      ...pageFields,
      org_id: idSchema.optional(),
      state: providerNoticeStateSchema.optional(),
      provider: z.string().max(100).optional(),
    }),
    /** The newest first. One that a person of the platform had not seen before is `new`, and is `read` from then on. */
    output: pageOf(
      z.strictObject({
        id: idSchema,
        provider: z.string(),
        kind: z.string(),
        noticed_on: dateSchema,
        org_id: idSchema.nullable(),
        org_name: z.string().nullable(),
        mailbox: mailboxNameSchema.nullable(),
        state: providerNoticeStateSchema,
        read_at: timestampSchema.nullable(),
        read_by: z.string().nullable(),
      }),
    ),
    show: { result: { screen: 'AdminAbuse' } },
  }),
  'abuse.flag_resolve': operation({
    input: z.strictObject({
      org_id: idSchema,
      flag_id: idSchema,
      note: z.string().trim().min(3).max(1000),
    }),
    output: abuseFlagSchema,
    show: { result: { screen: 'AdminAbuse', params: { org: 'input.org_id', flag: 'input.flag_id' } } },
  }),
  'abuse.sending_suspend': operation({ input: orgInput, output: switchStateSchema, show: showOrg }),
  'abuse.sending_resume': operation({ input: orgInput, output: switchStateSchema, show: showOrg }),
  'abuse.mailbox_suspend': operation({ input: mailboxInput, output: mailboxStopSchema, show: showOrg }),
  'abuse.mailbox_resume': operation({ input: mailboxInput, output: mailboxStopSchema, show: showOrg }),
  'abuse.suspend': operation({ input: orgInput, output: switchStateSchema, show: showOrg }),
  'abuse.unsuspend': operation({ input: orgInput, output: switchStateSchema, show: showOrg }),
  'abuse.limit_set': operation({
    input: z.strictObject({ levels: newLevelsSchema, reason: typedReasonSchema }),
    output: z.strictObject({
      levels: sendingLevelsSchema,
      changed_by: z.string().nullable(),
      /** Null: the levels were never changed. */
      changed_at: timestampSchema.nullable(),
    }),
    show: { result: { screen: 'AdminAbuse' } },
  }),
});
