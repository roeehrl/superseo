/** `outreach` of the main registry: Mailboxes and sequences. Chapter 14 sections 3 to 6. */
import { z } from 'zod';
import {
  emailPacing,
  guardrailCheckSchema,
  guardrailFlagSchema,
  pauseSignals,
  sendingChecks,
} from '../../manifest/guardrails.ts';
import { mailboxStateSchema } from '../../manifest/machines/mailbox.ts';
import { sequenceEnrollmentStateSchema, sequenceStateSchema } from '../../manifest/machines/sequence.ts';
import {
  dateSchema,
  idSchema,
  microsSchema,
  timeOfDaySchema,
  timestampSchema,
} from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';

const count = z.int().min(0);
const namedSchema = z.strictObject({ id: idSchema, name: z.string() });

/* -------------------------------------------------------------------------------------------- mailboxes */

/** The days (1 is Monday) and the hours in the recipient's own time zone. */
export const sendingHoursSchema = z
  .strictObject({
    days: z.array(z.int().min(1).max(7)).min(1).max(7),
    from: timeOfDaySchema,
    to: timeOfDaySchema,
  })
  .refine(({ from, to }) => from < to, { path: ['to'], error: 'The hours end after they begin.' });

export const sendingCheckKeySchema = z.enum(sendingChecks.map(({ key }) => key));

/** A record that the person adds where the domain is kept. The platform never edits DNS. */
export const dnsRecordSchema = z.strictObject({ type: z.string(), name: z.string(), value: z.string() });

/** One sending check of chapter 14 section 4.2. */
export const mailboxCheckSchema = z.strictObject({
  check: sendingCheckKeySchema,
  /** Nothing is sent while it fails. */
  gates: z.boolean(),
  result: z.enum(['passed', 'failed', 'warning', 'not_run']),
  /** What was found: the record as it stands, the key's length, the kind of account. */
  found: z.string().nullable(),
  /** What is wrong, in one sentence. */
  problem: z.string().nullable(),
  record_to_add: dnsRecordSchema.nullable(),
  checked_at: timestampSchema.nullable(),
});

/** What a mailbox has against one level at which it warns or pauses itself. Chapter 14 section 4.4. */
export const mailLevelSchema = z.strictObject({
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
  /** Null: too few were sent for a rate, or Google reported none, which does not mean zero. */
  value: z.number().nullable(),
  warns_at: z.number().nullable(),
  pauses_at: z.number(),
  state: z.enum(['under', 'warning', 'passed']),
});

/** One time that a mailbox stopped. Each ends when a named person has looked. */
export const mailboxPauseSchema = z.strictObject({
  at: timestampSchema,
  /** False: a person paused it. */
  by_itself: z.boolean(),
  by: actorSchema.nullable(),
  /** The signal that passed its level. Null for a pause by a person. */
  signal: z.enum(pauseSignals.map(({ key }) => key)).nullable(),
  why: z.string(),
  /** The messages behind it, by their ids in a sequence. */
  message_ids: z.array(idSchema),
  /** The people in sequences whom it held. */
  people_held: count,
  cap_before: count,
  /** Null: it is still paused. */
  resumed: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema, cap_after: count }).nullable(),
});

const mailCountsSchema = z.strictObject({
  sent: count,
  hard_bounces: count,
  /** From 0 to 100. Null: nothing was sent. */
  hard_bounce_percent: z.number().nullable(),
  complaints: count,
  unsubscribes: count,
  replies: count,
});

export const mailboxSchema = z.strictObject({
  id: idSchema,
  connection_id: idSchema.nullable(),
  provider: z.string().nullable(),
  address: z.string(),
  domain: z.string(),
  /** A free address is accepted and flagged. */
  is_free_address: z.boolean(),
  sender_name: z.string(),
  /** Whose mailbox it is: the member who connected it. */
  owner: actorSchema.nullable(),
  connected_at: timestampSchema.nullable(),
  /** Consent expiry of the backing connection, when known (e.g. a testing-status Google app). */
  access_ends_at: timestampSchema.nullable(),
  state: mailboxStateSchema,
  state_reason: z.string().nullable(),
  state_since: timestampSchema,
  /** The platform stopped it. Only the platform starts it again, whatever its state. */
  platform_hold: z.strictObject({ since: timestampSchema }).nullable(),
  cap: z.strictObject({
    today: count,
    ceiling: count,
    /** From 1 to 8. */
    ramp_step: count,
  }),
  sending_hours: sendingHoursSchema,
  /** Whether the header for one-click unsubscribing goes out with every message. */
  header_unsubscribe: z.boolean(),
  today: z.strictObject({ day: dateSchema, planned: count, sent: count }),
  last_28_days: mailCountsSchema,
  health: z.strictObject({
    level: z.enum(['good', 'warning', 'stopped']),
    /** What is behind it, a sentence each. */
    causes: z.array(z.string()),
  }),
  checked_at: timestampSchema.nullable(),
  failing_checks: z.array(sendingCheckKeySchema),
  last_synced_at: timestampSchema.nullable(),
});

const mailboxDetailSchema = mailboxSchema.extend({
  checks: z.array(mailboxCheckSchema),
  /** The opt-out link of a new message. On a host of the mailbox's own domain it looks like the sender. */
  opt_out: z.strictObject({
    host: z.string(),
    /** False: it is the platform's, until the record is there. */
    is_own: z.boolean(),
    /** The record to add at the domain. Null: it is there, or the address is a free one. */
    record_to_add: dnsRecordSchema.nullable(),
  }),
  /** Verified sendAs aliases and collaborative group inboxes discovered on the backing Gmail connection. */
  send_as_aliases: z
    .array(
      z.strictObject({
        address: z.string(),
        display_name: z.string(),
        is_primary: z.boolean(),
        is_connected: z.boolean(),
      }),
    )
    .optional(),
  ramp: z.strictObject({
    started_at: timestampSchema.nullable(),
    /** The caps of the steps, from the first to the default ceiling. */
    steps: z.array(count),
    clean_weeks_at_ceiling: count,
    /** The next step, if the week stays clean. Null: it is at its ceiling, or not sending. */
    next: z.strictObject({ cap: count, on: dateSchema.nullable() }).nullable(),
    /** The highest ceiling that an admin may set today, and why it is not more. */
    ceiling_may_be: count,
    ceiling_why: z.string().nullable(),
  }),
  levels: z.array(mailLevelSchema),
  /** One row for each day with mail since it was connected, 400 at most, the oldest first. */
  days: z.array(
    z.strictObject({
      day: dateSchema,
      /** Null: the cap of that day was not kept. */
      cap: count.nullable(),
      planned: count,
      sent: count,
      hard_bounces: count,
      complaints: count,
    }),
  ),
  /** The newest first. */
  pauses: z.array(mailboxPauseSchema),
  /** The sequences that leave from it and have not ended. */
  sequences: z.array(
    namedSchema.extend({
      state: sequenceStateSchema,
      cap_per_day: count,
      not_before: timestampSchema.nullable(),
      not_after: timestampSchema.nullable(),
    }),
  ),
  /** Null when it is not paused. */
  resume: z
    .strictObject({
      may_you: z.boolean(),
      why_not: z.string().nullable(),
      not_before: timestampSchema.nullable(),
      cap_after: count,
    })
    .nullable(),
});

const mailboxIdSchema = z.strictObject({ mailbox_id: idSchema });
const showMailbox = {
  result: { screen: 'Mailboxes', params: { mailbox: 'input.mailbox_id' } },
} as const;

/* -------------------------------------------------------------------------------------------- sequences */

/** Maintainers and contributors are never in a sequence. `sequences.lead_kind`. */
export const sequenceLeadKindSchema = z.enum([
  'buyer',
  'partner',
  'editor',
  'creator',
  'reviewer',
  'curator',
]);
const authorKindSchema = z.enum(['person', 'person_agent', 'platform_agent']);

/** What a step may hold that is filled in for each person, written `{{first_name}}`. */
export const stepTagSchema = z.enum(['first_name', 'lead_name', 'personal_line']);

/** One step as it is given. A step without a place of its own stands where it is in the list. */
export const sequenceStepInputSchema = z.strictObject({
  position: z.int().min(1).max(emailPacing.sequence_steps_most).optional(),
  /** The first step has one. A later one is a reply in its thread and keeps it. */
  subject: z.string().trim().min(1).max(200).nullable().default(null),
  body: z.string().trim().min(1).max(10_000),
  /** The days after the step before it, counted from the send. The first step waits for nothing. */
  wait_days: z.int().min(0).max(60).default(0),
});

const stepsInputSchema = z.array(sequenceStepInputSchema).max(emailPacing.sequence_steps_most);
const capSchema = z.int().min(1).max(emailPacing.sequence_people_most);
const claimSchema = z.strictObject({ claim: z.string().min(1).max(2000), fact_id: idSchema });
const leftOutSchema = z.strictObject({ claim: z.string().min(1).max(2000), why: z.string().max(2000) });

/** What stands behind the text of the steps. */
const restsOnFields = {
  language: z.string().trim().min(2).max(35),
  facts_used: z.array(claimSchema).max(100),
  claims_left_out: z.array(leftOutSchema).max(100),
  /** For the person who reads it. It is never sent. */
  note: z.string().trim().max(4000),
  /** The run in which a platform agent wrote the text, when another one of its team saves it. */
  run_id: idSchema,
};

export const sequenceStepSchema = z.strictObject({
  id: idSchema,
  position: z.int().min(1),
  subject: z.string().nullable(),
  body: z.string(),
  wait_days: count,
  /** Who wrote the text as it stands. */
  author_kind: authorKindSchema,
  /** What an agent had written before a person wrote over it. */
  suggested_body: z.string().nullable(),
  words: count,
  sent: count,
  bounced: count,
  /** People who answered after this step and before the next one. */
  replies: count,
  planned: count,
});

/** Why a person in a sequence is held, and why one was stopped. */
export const heldReasonSchema = z.enum([
  'out_of_office',
  'mailbox_stopped',
  'sequence_stopped_itself',
  'fact_removed',
  'outbound_stopped',
]);
export const enrollmentStoppedReasonSchema = z.enum([
  'bounce',
  'unsubscribe',
  'colleague_replied',
  'answered_by_hand',
  'removed',
  'stage_set',
  'suppressed',
  'sequence_stopped',
  'not_after',
]);
const replyKindSchema = z.enum(['interested', 'not_now', 'unsubscribe', 'bounce', 'out_of_office']);
const outcomeTypeSchema = z.enum([
  'demo_booked',
  'trial_started',
  'customer',
  'coverage_published',
  'review_published',
  'video_published',
  'listing_placed',
  'sponsorship_booked',
  'partner_active',
]);

export const sequencePersonSchema = z.strictObject({
  enrollment_id: idSchema,
  person_id: idSchema,
  name: z.string(),
  role: z.string().nullable(),
  /** Null: the person has no public address any more. */
  address: z.string().nullable(),
  lead: namedSchema,
  state: sequenceEnrollmentStateSchema,
  state_since: timestampSchema,
  step_sent: count,
  first_sent_at: timestampSchema.nullable(),
  next_send_at: timestampSchema.nullable(),
  held: z.strictObject({ reason: heldReasonSchema.nullable(), until: timestampSchema.nullable() }).nullable(),
  stopped_reason: enrollmentStoppedReasonSchema.nullable(),
  /** The kind of their latest reply. */
  reply: replyKindSchema.nullable(),
  thread_id: idSchema.nullable(),
  /** The one sentence that is written for this person, and the public fact it rests on. */
  personal_line: z.string().nullable(),
  lead_fact: z
    .strictObject({ id: idSchema, claim: z.string(), source_url: z.string(), read_at: timestampSchema })
    .nullable(),
  /** One sentence on why the lead fits, and the public facts by which it matched the audience rule. */
  fit_summary: z.string().nullable(),
  qualified_by: z.array(
    z.strictObject({
      id: idSchema,
      claim: z.string(),
      /** The trait or the signal that it settles, in the words of the audience. */
      criterion: z.string().nullable(),
      source_url: z.string(),
      read_at: timestampSchema,
    }),
  ),
  added: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  /** They entered under this standing approval: the sequence was released under it while they were in it. */
  standing_approval_id: idSchema.nullable(),
});

/** The approval that a sequence waits for, or under which it runs. Chapter 14 sections 6.4 and 6.7. */
export const sequenceReleaseSchema = z.strictObject({
  approval_id: idSchema,
  state: z.string(),
  /** `standing`: it was released under a standing approval, and no person was asked. */
  kind: z.enum(['item', 'standing', 'breakpoint']),
  standing_approval: z.strictObject({ id: idSchema, ends_at: timestampSchema }).nullable(),
  approved: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  asked: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  /** When an unanswered request ends. */
  expires_at: timestampSchema.nullable(),
  /** The first email waits until then. */
  leaves_at: timestampSchema.nullable(),
  /** The first characters of the hash of what was approved, in groups of four. */
  fingerprint: z.string(),
  sends_done: count,
  sends_most: count,
});

export const sequenceSchema = z.strictObject({
  id: idSchema,
  name: z.string(),
  product_id: idSchema,
  campaign: namedSchema.nullable(),
  /** Whom it is for: the audience of its campaign, and without one the audience that all its people belong to. */
  audience: namedSchema.nullable(),
  lead_kind: sequenceLeadKindSchema,
  /** Null: a draft may be made with none, and is not released without one. */
  mailbox: z.strictObject({ id: idSchema, address: z.string(), state: mailboxStateSchema }).nullable(),
  state: sequenceStateSchema,
  /** The guard that stopped it, when it paused itself. */
  state_reason: z.string().nullable(),
  state_since: timestampSchema,
  /** The new people it starts a day. */
  cap_per_day: count,
  /** The mailbox's hours stand where the sequence has none of its own. */
  sending_hours: sendingHoursSchema.nullable(),
  not_before: timestampSchema.nullable(),
  not_after: timestampSchema.nullable(),
  steps: count,
  people: z.strictObject({
    all: count,
    /** To whom at least one message went. */
    written_to: count,
    by_state: z.strictObject(
      Object.fromEntries(sequenceEnrollmentStateSchema.options.map((key) => [key, count])) as Record<
        z.infer<typeof sequenceEnrollmentStateSchema>,
        typeof count
      >,
    ),
  }),
  messages: z.strictObject({ sent: count, planned: count, bounced: count }),
  replied: count,
  unsubscribed: count,
  release: sequenceReleaseSchema.nullable(),
  created: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  started_at: timestampSchema.nullable(),
  ended_at: timestampSchema.nullable(),
});

export const sequenceDetailSchema = sequenceSchema.extend({
  release: sequenceReleaseSchema
    .extend({
      /** How many people entered under its standing approval. 0 for one that a person released. */
      people_entered: count,
    })
    .nullable(),
  /**
   * What agents cost to find and qualify its people and to write its texts. A run that worked on more leads than these
   * counts by its part. Null: no agent prepared it.
   */
  prepared_cost_micros: microsSchema.nullable(),
  /** The sentence at the end of every message. */
  opt_out_line: z.string().nullable(),
  language: z.string().nullable(),
  note: z.string().nullable(),
  facts_used: z.array(claimSchema),
  claims_left_out: z.array(leftOutSchema),
  step_texts: z.array(sequenceStepSchema),
  /** Everybody in it, in the order in which they were added: 50 at most, and those who were taken out. */
  people_in_it: z.array(sequencePersonSchema),
  results: z.strictObject({
    replies: z.strictObject(
      Object.fromEntries(replyKindSchema.options.map((key) => [key, count])) as Record<
        z.infer<typeof replyKindSchema>,
        typeof count
      >,
    ),
    /** Replies that nobody and nothing has sorted yet. */
    replies_not_sorted: count,
    complaints: count,
    outcomes: z.array(z.strictObject({ type: outcomeTypeSchema, count, last_on: dateSchema })),
  }),
  /** What left and what is planned, by the day of the organization. */
  days: z.array(z.strictObject({ day: dateSchema, sent: count, planned: count })),
});

const sequenceFields = {
  name: z.string().trim().min(1).max(200),
  /** Null: none yet. */
  mailbox_id: idSchema.nullable(),
  cap_per_day: capSchema,
  not_before: timestampSchema.nullable(),
  not_after: timestampSchema.nullable(),
  /** Null: the hours of the mailbox. */
  sending_hours: sendingHoursSchema.nullable(),
  opt_out_line: z.string().trim().min(1).max(500),
  steps: stepsInputSchema,
  ...restsOnFields,
};

/**
 * `outreach.sequence_remove`. The groups that call it with `ctx.call` give it this: a person of a lead, in one
 * sequence, or in whichever sequence they are.
 */
export const sequenceRemoveInputSchema = z.strictObject({
  person_id: idSchema,
  /** Left out: the sequence that the person is in now. */
  sequence_id: idSchema.optional(),
});

/* ---------------------------------------------------------------------------- people, plan and release */

const personalFields = {
  /** The one sentence that is written for this person. It rests on one public fact about the lead. */
  personal_line: z.string().trim().min(1).max(500).nullable().default(null),
  lead_fact_id: idSchema.nullable().default(null),
};
const enrollPersonSchema = z.strictObject({
  /** The lead's first person is taken, unless `person_id` names another one. */
  lead_id: idSchema.optional(),
  person_id: idSchema.optional(),
  ...personalFields,
});

/** One person, or `people`, up to a whole sequence of them at once. */
export const sequenceEnrollInputSchema = z.strictObject({
  sequence_id: idSchema,
  ...enrollPersonSchema.shape,
  people: z.array(enrollPersonSchema).min(1).max(emailPacing.sequence_people_most).optional(),
  /** The run in which a platform agent wrote the lines, when another one of its team saves them. */
  run_id: idSchema.optional(),
});

const checkResultSchema = z.strictObject({
  check: guardrailCheckSchema,
  state: z.enum(['pass', 'warn', 'fail', 'not_run']),
  flags: z.array(
    z.strictObject({
      flag: guardrailFlagSchema,
      /** The words it points at, as they stand in the text. */
      words: z.string(),
      text: z.string(),
    }),
  ),
});

/** One email of the payload, whole, as the sender builds it again. */
export const sequencePayloadMessageSchema = z.strictObject({
  enrollment_id: idSchema,
  position: z.int().min(1),
  to: z.string(),
  subject: z.string().nullable(),
  body: z.string(),
});

const payloadMailboxSchema = z.strictObject({ id: idSchema, address: z.string(), sender_name: z.string() });

/** What a person approves of a sequence, and what is hashed: chapter 14 section 6.4. */
export const sequencePayloadSchema = z.strictObject({
  sequence_id: idSchema,
  product_id: idSchema,
  lead_kind: sequenceLeadKindSchema,
  mailbox: payloadMailboxSchema,
  steps: z.array(
    z.strictObject({
      position: z.int().min(1),
      subject: z.string().nullable(),
      body: z.string(),
      wait_days: count,
    }),
  ),
  people: z.array(
    z.strictObject({
      person_id: idSchema,
      name: z.string(),
      lead: namedSchema,
      address: z.string(),
      personal_line: z.string().nullable(),
      /** The public reason why this person was chosen. */
      fact: z.strictObject({ id: idSchema, claim: z.string(), source_url: z.string() }).nullable(),
    }),
  ),
  cap_per_day: count,
  not_before: timestampSchema.nullable(),
  not_after: timestampSchema,
  sending_hours: sendingHoursSchema,
  /** What ends the emails to one person, and what stops everybody's. */
  stop_rules: z.array(z.string()),
  opt_out_line: z.string().nullable(),
  messages: z.array(sequencePayloadMessageSchema),
});

/** What a person approves of a single note: chapter 14 section 6.6. */
export const notePayloadSchema = z.strictObject({
  draft_version_id: idSchema,
  mailbox: payloadMailboxSchema,
  person: namedSchema,
  lead: namedSchema,
  to: z.string(),
  subject: z.string(),
  body: z.string(),
  /** The thread that a second note goes on in. */
  thread_id: idSchema.nullable(),
});

const releaseInputFields = {
  /** For the person who reads the request. It is not part of what is sent. */
  note: z.string().trim().max(1000).optional(),
};

const showSequence = {
  result: { screen: 'SequenceDetail', params: { sequence: 'input.sequence_id' } },
} as const;

export default mainContracts('outreach', {
  'outreach.mailbox_list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: every one that was not removed. */
      states: z.array(mailboxStateSchema).min(1).optional(),
    }),
    output: pageOf(mailboxSchema),
  }),

  'outreach.mailbox_get': operation({
    input: mailboxIdSchema,
    output: mailboxDetailSchema,
    show: showMailbox,
  }),

  'outreach.mailbox_check': operation({
    input: mailboxIdSchema,
    output: z.strictObject({
      mailbox_id: idSchema,
      /** The results that stand until the new ones are in, a few moments from now. */
      checks: z.array(mailboxCheckSchema),
      asked_at: timestampSchema,
    }),
    show: showMailbox,
  }),

  'outreach.mailbox_update': operation({
    input: mailboxIdSchema.extend({
      sending_hours: sendingHoursSchema.optional(),
      /** The name of a person, as recipients see it. */
      sender_name: z.string().trim().min(1).max(100).optional(),
      /** Messages a day. */
      cap_ceiling: z.int().min(1).max(emailPacing.ceiling_most).optional(),
      header_unsubscribe: z.boolean().optional(),
      /** Adds a verified Gmail sendAs alias or Google Group inbox from the same connection as an outreach mailbox. */
      add_send_as_address: z.email().max(254).optional(),
    }),
    output: mailboxSchema,
    show: showMailbox,
  }),

  'outreach.mailbox_pause': operation({
    input: mailboxIdSchema.extend({ reason: z.string().trim().max(1000).default('') }),
    output: z.strictObject({
      mailbox: mailboxSchema,
      /** The people in running sequences whom it holds. They keep their place. */
      people_held: count,
      /** The sequences that paused themselves with it. */
      sequences_paused: z.array(namedSchema),
    }),
    show: showMailbox,
  }),

  'outreach.mailbox_resume': operation({
    input: mailboxIdSchema,
    output: z.strictObject({
      mailbox: mailboxSchema,
      people_scheduled: count,
      /** Its sequences that paused themselves. Each goes on with `outreach.sequence_resume`, one by one. */
      sequences_waiting: z.array(namedSchema),
    }),
    show: showMailbox,
  }),

  'outreach.sequence_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      mailbox_id: idSchema.optional(),
      states: z.array(sequenceStateSchema).min(1).optional(),
    }),
    output: z.strictObject({
      ...pageOf(sequenceSchema).shape,
      /** How many there are in each state, under the other filters. */
      by_state: z.strictObject(
        Object.fromEntries(sequenceStateSchema.options.map((key) => [key, count])) as Record<
          z.infer<typeof sequenceStateSchema>,
          typeof count
        >,
      ),
    }),
  }),

  'outreach.sequence_get': operation({
    input: z.strictObject({ sequence_id: idSchema }),
    output: sequenceDetailSchema,
    show: showSequence,
  }),

  'outreach.sequence_create': operation({
    input: z.strictObject({
      product_id: idSchema,
      lead_kind: sequenceLeadKindSchema,
      campaign_id: idSchema.nullable().default(null),
      /** Left out: named after the campaign and the kind of lead. */
      name: sequenceFields.name.optional(),
      /** Left out: the organization's mailbox, when it has exactly one. */
      mailbox_id: sequenceFields.mailbox_id.optional(),
      /** Left out: what the mailbox sends today. */
      cap_per_day: capSchema.optional(),
      not_before: sequenceFields.not_before.default(null),
      not_after: sequenceFields.not_after.default(null),
      sending_hours: sequenceFields.sending_hours.default(null),
      opt_out_line: sequenceFields.opt_out_line.optional(),
      steps: stepsInputSchema.default([]),
      language: restsOnFields.language.optional(),
      facts_used: restsOnFields.facts_used.default([]),
      claims_left_out: restsOnFields.claims_left_out.default([]),
      note: restsOnFields.note.optional(),
      run_id: restsOnFields.run_id.optional(),
    }),
    output: sequenceDetailSchema,
    show: { result: { screen: 'SequenceDetail', params: { sequence: 'data.id' } } },
  }),

  'outreach.sequence_update': operation({
    input: z.strictObject({
      sequence_id: idSchema,
      name: sequenceFields.name.optional(),
      mailbox_id: sequenceFields.mailbox_id.optional(),
      cap_per_day: capSchema.optional(),
      not_before: sequenceFields.not_before.optional(),
      not_after: sequenceFields.not_after.optional(),
      sending_hours: sequenceFields.sending_hours.optional(),
      opt_out_line: sequenceFields.opt_out_line.optional(),
      /** All of the steps, as they are to be. One that is left out goes. */
      steps: stepsInputSchema.optional(),
      language: restsOnFields.language.optional(),
      facts_used: restsOnFields.facts_used.optional(),
      claims_left_out: restsOnFields.claims_left_out.optional(),
      note: restsOnFields.note.optional(),
      run_id: restsOnFields.run_id.optional(),
    }),
    output: z.strictObject({
      sequence: sequenceDetailSchema,
      /** It was released, or waited for it, and needs a new approval now. */
      needs_new_approval: z.boolean(),
    }),
    show: showSequence,
  }),

  'outreach.sequence_enroll': operation({
    input: sequenceEnrollInputSchema,
    output: z.strictObject({
      sequence_id: idSchema,
      /** Each person who is in it now by this call, or whose line was written over. */
      added: z.array(
        z.strictObject({
          enrollment_id: idSchema,
          person: namedSchema,
          lead: namedSchema,
          /** The person was in it before, and has a new line. */
          was_in: z.boolean(),
        }),
      ),
      /** Of `people`: who cannot be in it, and why. A single person is refused instead. */
      left_out: z.array(
        z.strictObject({
          lead_id: idSchema.nullable(),
          person_id: idSchema.nullable(),
          why: z.string(),
        }),
      ),
      people_in_it: count,
    }),
    show: showSequence,
  }),

  'outreach.sequence_remove': operation({
    input: sequenceRemoveInputSchema,
    output: z.strictObject({
      /** Null: the person was in no sequence. */
      sequence_id: idSchema.nullable(),
      person_id: idSchema,
      removed: z.boolean(),
      /** The emails that had not left and never will. */
      messages_cancelled: count,
    }),
  }),

  'outreach.sequence_preview': operation({
    input: z.strictObject({ sequence_id: idSchema }),
    output: z.strictObject({
      sequence_id: idSchema,
      state: sequenceStateSchema,
      people_count: count,
      message_count: count,
      /** What keeps it from being released, a sentence each. */
      problems: z.array(z.string()),
      may_start: z.boolean(),
      plan: z.strictObject({
        /** By the day of the organization. It assumes that nobody replies. */
        days: z.array(z.strictObject({ day: dateSchema, sends: count })),
        first_at: timestampSchema.nullable(),
        last_at: timestampSchema.nullable(),
        not_after: timestampSchema.nullable(),
        cap_per_day: count,
        mailbox_cap: count,
        /** People whose emails do not fit into the dates. */
        people_not_placed: count,
      }),
      messages: z.array(
        z.strictObject({
          message_id: idSchema,
          enrollment_id: idSchema,
          person: namedSchema,
          lead: namedSchema,
          to: z.string(),
          position: z.int().min(1),
          subject: z.string().nullable(),
          body: z.string(),
          planned_at: timestampSchema.nullable(),
          checks: z.array(checkResultSchema),
        }),
      ),
      /** The checks of the personal lines beside one another. */
      lines_check: checkResultSchema.nullable(),
      /** What to expect, as counts and never as a promise. */
      expect: z.strictObject({
        replies: z.strictObject({ least: count, most: count }),
        interested: count,
        /** `vendor`: figures of mail vendors, until three sequences of the organization have finished. */
        based_on: z.enum(['vendor', 'own']),
        sequences: count,
      }),
      /** Null while something that it needs is missing. */
      payload: sequencePayloadSchema.nullable(),
      /** Of the payload, as the approval page shows it. `outreach.sequence_start` takes it. */
      fingerprint: z.string().nullable(),
    }),
    show: showSequence,
  }),

  'outreach.sequence_start': operation({
    input: z.strictObject({
      sequence_id: idSchema,
      /** That of the preview. The start is refused when the plan is another one by now. */
      fingerprint: z.string().trim().min(12).max(80).optional(),
      ...releaseInputFields,
    }),
    output: z.strictObject({
      sequence_id: idSchema,
      state: sequenceStateSchema,
      approval_id: idSchema,
      people: count,
      messages: count,
      first_at: timestampSchema.nullable(),
      last_at: timestampSchema.nullable(),
      not_after: timestampSchema,
    }),
    show: { result: { screen: 'ApprovalDetail', params: { approval: 'data.approval_id' } } },
  }),

  'outreach.sequence_pause': operation({
    input: z.strictObject({ sequence_id: idSchema }),
    output: sequenceSchema,
    show: showSequence,
  }),

  'outreach.sequence_resume': operation({
    input: z.strictObject({ sequence_id: idSchema }),
    output: z.strictObject({
      sequence: sequenceSchema,
      /** What is planned from now on. Nothing is caught up. */
      messages_planned: count,
      next_at: timestampSchema.nullable(),
      last_at: timestampSchema.nullable(),
    }),
    show: showSequence,
  }),

  'outreach.sequence_stop': operation({
    input: z.strictObject({ sequence_id: idSchema }),
    output: z.strictObject({
      sequence: sequenceSchema,
      people_stopped: count,
      messages_cancelled: count,
    }),
    show: showSequence,
  }),

  'outreach.sequence_delete': operation({
    input: z.strictObject({ sequence_id: idSchema }),
    output: z.strictObject({ sequence_id: idSchema, name: z.string() }),
    show: { result: { screen: 'Sequences', params: {} } },
  }),

  'outreach.note_send': operation({
    input: z.strictObject({
      /** For a caller that wants to be told when the version is of another draft. */
      draft_id: idSchema.optional(),
      draft_version_id: idSchema,
      ...releaseInputFields,
      /** What the caller knows of a check that is not clean. The release step finds out itself why it waits. */
      waits_because: z.literal('check').optional(),
    }),
    output: z.strictObject({
      approval_id: idSchema,
      draft_id: idSchema,
      person: namedSchema,
      mailbox_id: idSchema,
      /** The send job takes it up then, inside the mailbox's hours and its cap. */
      leaves_at: timestampSchema,
    }),
    show: { result: { screen: 'ApprovalDetail', params: { approval: 'data.approval_id' } } },
  }),
});
