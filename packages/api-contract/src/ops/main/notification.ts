/** `notification` of the main registry: Notices, their rules and deliveries, and devices */
import { z } from 'zod';
import { noticeStateSchema } from '../../manifest/machines/notice.ts';
import { noticeChannels, noticeRules, switchableChannels } from '../../manifest/notices.ts';
import { idSchema, timeOfDaySchema, timestampSchema, urgencySchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import { secret } from '../tags.ts';

/** An event that has a rule, and so makes a notice. */
export const noticeEventSchema = z.enum(noticeRules.map((rule) => rule.event));

/** The channels that a person switches. The email's switch holds for the digest too. */
export const switchableChannelSchema = z.enum(switchableChannels);

/** The page that a notice opens, with its address in the app. */
export const noticePageSchema = z.strictObject({
  screen: z.string(),
  params: z.record(z.string(), z.string()),
  path: z.string(),
});

/** What a notice says, in the reader's own language and time zone. */
export const noticeTextSchema = z.strictObject({
  subject: z.string(),
  /** One line about it. */
  line: z.string(),
  why: z.string(),
  /** What happens if nobody answers, and when. */
  if_nobody_acts: z.string(),
  /** The words of the button. It opens a page: nothing is approved from a notice. */
  action: z.string(),
});

export const noticeSchema = z.strictObject({
  id: idSchema,
  /** The event that raised it. */
  event: z.string(),
  urgency: urgencySchema,
  state: noticeStateSchema,
  product: z.strictObject({ id: idSchema, key: z.string(), name: z.string() }).nullable(),
  record: z.strictObject({
    kind: z.string(),
    id: idSchema,
    /** How the record stands now. Null where it has no state, and when it is gone. */
    state: z.string().nullable(),
    is_gone: z.boolean(),
  }),
  /** Null when the record is gone. */
  opens: noticePageSchema.nullable(),
  text: noticeTextSchema,
  at: timestampSchema,
  /** When the thing expires, or is decided without the person. */
  ends_at: timestampSchema.nullable(),
  /** The caller has not marked it as read, or it was sent to them again since. */
  is_new: z.boolean(),
  opened_at: timestampSchema.nullable(),
  /** The person it belongs to. Null: whoever may approve. */
  belongs_to: actorSchema.nullable(),
  nudged: z.strictObject({ count: z.int(), next_at: timestampSchema.nullable() }),
  /** Who was told beside the person it belongs to. */
  also_told: z.strictObject({
    backup_person_at: timestampSchema.nullable(),
    owners_at: timestampSchema.nullable(),
  }),
  /** "Leave it until". It holds while `is_on`; afterwards it says what was answered. */
  left: z.strictObject({ by: actorSchema.nullable(), until: timestampSchema, is_on: z.boolean() }).nullable(),
  acted: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  /** It ended with nobody acting. `event` is what ended it, such as `approval.expired`. */
  closed: z.strictObject({ event: z.string().nullable(), at: timestampSchema }).nullable(),
  /** Whether the caller can answer "Leave it until". */
  can_leave: z.boolean(),
  /**
   * Why the caller cannot, where somebody else could: the role it needs, such as `admin`, and a sentence. Null
   * when they can, and for a notice that has ended or is for information, which nobody leaves.
   */
  why_not_leave: z.strictObject({ needs: z.string(), text: z.string() }).nullable(),
});

/** When a channel carries a notice of an urgency. */
const sendsSchema = z.enum([
  'at_once',
  'at_once_outside_quiet_hours',
  'at_once_if_ends_within_window',
  'in_digest',
  'never',
]);

const channelSwitchSchema = z.strictObject({
  is_on: z.boolean(),
  /** What it is until the person switches it. */
  by_default: z.boolean(),
  sends: sendsSchema,
  /** It cannot be switched now, and `why_locked` says why. */
  is_locked: z.boolean(),
  why_locked: z.string().nullable(),
});

/** One event against each channel, for one person. */
export const eventSwitchesSchema = z.strictObject({
  event: noticeEventSchema,
  urgency: urgencySchema,
  channels: z.strictObject({
    push: channelSwitchSchema,
    /** The digest is an email, so this switch holds for both. */
    email: channelSwitchSchema,
    in_app: channelSwitchSchema,
  }),
  /** The newest notice of this event that reached the caller, and how many did in the last 7 days. */
  last_sent_at: timestampSchema.nullable(),
  last_7_days: z.int(),
});

const switchesSchema = z.strictObject({
  switches: z.array(eventSwitchesSchema),
  /** The caller's devices that take a push. With none, no push arrives whatever the switches say. */
  push_devices: z.int(),
});

export const weekdaySchema = z.enum([
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
]);

export const quietHoursSchema = z.strictObject({ from: timeOfDaySchema, until: timeOfDaySchema });

/** One person's own times. All of them are in `time_zone`. */
export const noticeScheduleSchema = z.strictObject({
  /** Null: off. They may pass midnight, and they never hold a `stop`. */
  quiet_hours: quietHoursSchema.nullable(),
  time_zone: z.string(),
  /** False: it is the person's or the organization's, because none was chosen for notices. */
  time_zone_is_own: z.boolean(),
  digest_on: z.boolean(),
  digest_at: timeOfDaySchema,
  /** False: the platform's starting value. */
  digest_at_is_own: z.boolean(),
  next_digest_at: timestampSchema.nullable(),
  review_day: weekdaySchema,
  review_day_is_own: z.boolean(),
  next_review_on: z.iso.date(),
  /** The newest weekly review that the person closed. */
  last_review: z
    .strictObject({ opened_at: timestampSchema.nullable(), closed_at: timestampSchema })
    .nullable(),
});

/** What an urgency does on each channel, as the screen explains it. */
export const urgencyRuleSchema = z.strictObject({
  urgency: urgencySchema,
  /** The words of its chip. */
  chip: z.string(),
  when: z.string(),
  sends: z.strictObject({ in_app: sendsSchema, push: sendsSchema, email: sendsSchema }),
  held_by_quiet_hours: z.boolean(),
  /** Whether "Leave it until" can answer it. */
  can_be_left: z.boolean(),
});

/** The platform's rule for one event. It changes with a release, and nobody sets it here. */
export const noticeRuleSchema = z.strictObject({
  event: noticeEventSchema,
  urgency: urgencySchema,
  channels: z.array(z.enum(noticeChannels)),
  /** The case of the event that is told. Null: every one. */
  when: z.string().nullable(),
  nudges: z.strictObject({
    /** Minutes after the notice. */
    after_minutes: z.array(z.int()),
    /** And then every so many minutes until someone acts. */
    every_minutes: z.int().nullable(),
    /** One, this long before the thing expires or is decided without the person. */
    before_end_minutes: z.int().nullable(),
  }),
  /** Who is told first. Where that person cannot act: whoever may approve. */
  reaches: z.enum(['record_owner', 'asked_person', 'approvers', 'record_owner_and_owners']),
  /** When one that nobody acted on goes further. Null: it does not. */
  backup_person_after_minutes: z.int().nullable(),
  owners_after_minutes: z.int().nullable(),
});

export const deviceKindSchema = z.enum(['ios', 'android', 'web']);

/** A phone, or a browser that allowed web push. Its push address is never shown again. */
export const deviceSchema = z.strictObject({
  id: idSchema,
  kind: deviceKindSchema,
  name: z.string(),
  /** False: the device refuses push. */
  push_on: z.boolean(),
  /** When a push service last took one for it. */
  last_push_at: timestampSchema.nullable(),
  last_seen_at: timestampSchema.nullable(),
  registered_at: timestampSchema,
  /** The caller is signed in on it now. */
  is_this_one: z.boolean(),
});

/**
 * What became of one send. `waiting`: it is held until its time, by quiet hours or for the digest. `dropped`:
 * nothing was left to say when its time came. `failed`: the channel could not deliver it.
 */
export const noticeDeliveryStateSchema = z.enum(['sent', 'waiting', 'dropped', 'failed']);

/** One send of one notice to one person on one channel. */
export const noticeDeliverySchema = z.strictObject({
  id: idSchema,
  notice: noticeSchema.pick({
    id: true,
    event: true,
    urgency: true,
    state: true,
    product: true,
    record: true,
    opens: true,
    text: true,
    left: true,
    acted: true,
    closed: true,
  }),
  to: actorSchema,
  channel: z.enum(noticeChannels),
  /** `escalation`: the copy for the backup person or an owner. */
  step: z.enum(['first', 'nudge', 'escalation']),
  state: noticeDeliveryStateSchema,
  due_at: timestampSchema,
  sent_at: timestampSchema.nullable(),
  opened_at: timestampSchema.nullable(),
  /** Why it was dropped or failed. */
  why_not: z.string().nullable(),
});

export default mainContracts('notification', {
  'notification.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** One notice alone, such as the one that an email names. */
      notification_id: idSchema.optional(),
      product_id: idSchema.optional(),
      /** The notices about one record, such as the standing approval that a page shows. */
      record_id: idSchema.optional(),
      urgencies: z.array(urgencySchema).min(1).optional(),
      /** True: only those that still wait. False: only those that were acted on or have ended. */
      is_open: z.boolean().optional(),
      /** True: only new ones. */
      is_new: z.boolean().optional(),
    }),
    /** A `stop` that nobody acted on comes first, and then the newest. */
    output: pageOf(noticeSchema).extend({
      /** Of all the caller's notices, whatever the filter. */
      counts: z.strictObject({
        new: z.int(),
        /** Those that nobody acted on. */
        open: z.strictObject({ stop: z.int(), needs_you: z.int() }),
      }),
    }),
  }),

  'notification.read_mark': operation({
    input: z.strictObject({
      /** These notices. Give this or `all`. */
      notification_ids: z.array(idSchema).min(1).max(200).optional(),
      all: z.literal(true).optional(),
    }),
    /** Reading is not acting: a `stop` goes on nudging. */
    output: z.strictObject({ marked: z.int(), new: z.int() }),
  }),

  'notification.pref_get': operation({ input: z.strictObject({}), output: switchesSchema }),

  'notification.pref_set': operation({
    input: z.strictObject({
      event: noticeEventSchema,
      channel: switchableChannelSchema,
      is_on: z.boolean(),
    }),
    output: eventSwitchesSchema,
  }),

  'notification.pref_reset': operation({ input: z.strictObject({}), output: switchesSchema }),

  'notification.schedule_get': operation({ input: z.strictObject({}), output: noticeScheduleSchema }),

  /** What is left out stays. Null goes back to the starting value, which for quiet hours is off. */
  'notification.schedule_set': operation({
    input: z.strictObject({
      quiet_hours: quietHoursSchema.nullable().optional(),
      /** The name of a time zone, such as "Europe/Berlin". */
      time_zone: z.string().min(1).max(100).nullable().optional(),
      digest_on: z.boolean().optional(),
      digest_at: timeOfDaySchema.nullable().optional(),
      review_day: weekdaySchema.nullable().optional(),
    }),
    output: noticeScheduleSchema,
  }),

  'notification.test_send': operation({
    input: z.strictObject({}),
    /** The caller's devices that it is on its way to. */
    output: z.strictObject({ devices: z.array(z.strictObject({ id: idSchema, name: z.string() })) }),
  }),

  'notification.device_list': operation({
    input: z.strictObject({ ...pageFields }),
    output: pageOf(deviceSchema),
  }),

  'notification.device_register': operation({
    input: z.strictObject({
      kind: deviceKindSchema,
      /** As the person knows it, such as "Dana's iPhone". */
      name: z.string().trim().min(1).max(80),
      /**
       * Of a phone: the token of Expo's push service, "ExponentPushToken[...]". Of a browser: the `endpoint`
       * of its push subscription.
       */
      push_address: secret(z.string().trim().min(1).max(2000)),
      /** The `keys` of a browser's push subscription. A phone has none. */
      web_push_keys: secret(
        z.strictObject({ p256dh: z.string().max(200), auth: z.string().max(100) }),
      ).optional(),
      /** False: the person took the permission back on the device, and no push goes to it. */
      push_on: z.boolean().default(true),
    }),
    output: deviceSchema,
  }),

  'notification.device_remove': operation({
    input: z.strictObject({ device_id: idSchema }),
    output: z.strictObject({ device_id: idSchema, removed: z.literal(true) }),
  }),

  'notification.rule_list': operation({
    input: z.strictObject({}),
    output: z.strictObject({ urgencies: z.array(urgencyRuleSchema), rules: z.array(noticeRuleSchema) }),
  }),

  'notification.delivery_list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Those to one member. Left out: the caller's own, or everyone's for an admin. */
      membership_id: idSchema.optional(),
      notification_id: idSchema.optional(),
      product_id: idSchema.optional(),
      urgencies: z.array(urgencySchema).min(1).optional(),
      channels: z.array(z.enum(noticeChannels)).min(1).optional(),
      /** What was sent, and what a channel could not deliver, until something else is asked for. */
      states: z.array(noticeDeliveryStateSchema).min(1).default(['sent', 'failed']),
    }),
    /** The newest first. They are kept for 90 days. */
    output: pageOf(noticeDeliverySchema),
  }),

  'notification.snooze': operation({
    input: z.strictObject({
      notification_id: idSchema,
      /**
       * The day on which the nudges start again, in the caller's own time zone and at the time of their
       * digest. 28 days ahead at most. Null or left out: the snooze ends now.
       */
      until: z.iso.date().nullable().default(null),
    }),
    output: noticeSchema,
  }),
});
