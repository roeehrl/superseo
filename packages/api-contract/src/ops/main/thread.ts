/** `thread` of the main registry: Mail threads. Chapter 14 section 8, chapter 21 section 11. */
import { z } from 'zod';
import { approvalRequestStateSchema } from '../../manifest/machines/approval_request.ts';
import { draftStateSchema } from '../../manifest/machines/draft.ts';
import { leadStateSchema } from '../../manifest/machines/lead.ts';
import { mailThreadStateSchema } from '../../manifest/machines/mail_thread.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf } from '../fields.ts';
import draftContracts, { versionCheckStateSchema } from './draft.ts';
import { languageSchema } from './task.ts';

const count = z.int().min(0);
const namedSchema = z.strictObject({ id: idSchema, name: z.string() });

/** The details of each kind of reply. Chapter 14 section 8.2. */
export const replyDetails = {
  interested: ['wants_to_go_on', 'asks_question', 'names_terms', 'refers_someone', 'already_done'],
  not_now: ['later', 'declines', 'wrong_person'],
  unsubscribe: ['asks_to_stop', 'complaint'],
  bounce: ['hard', 'soft', 'policy_block'],
  out_of_office: ['away', 'automatic_acknowledgement', 'left_or_new_address', 'asks_for_proof'],
} as const;

export const replyKindSchema = z.enum(['interested', 'not_now', 'unsubscribe', 'bounce', 'out_of_office']);
export type ReplyKind = z.infer<typeof replyKindSchema>;

export const replyDetailSchema = z.enum([
  ...replyDetails.interested,
  ...replyDetails.not_now,
  ...replyDetails.unsubscribe,
  ...replyDetails.bounce,
  ...replyDetails.out_of_office,
]);
export type ReplyDetail = z.infer<typeof replyDetailSchema>;

/** A header rule, the Sorter's model, or a person who picked the kind. */
export const sortedBySchema = z.enum(['header_rule', 'model', 'person']);

/** What the sorting of a message holds. The words it rests on are text from outside, and stand there. */
const sortedFields = {
  /** Null: not sorted yet, or the Sorter was not sure. */
  reply_kind: replyKindSchema.nullable(),
  reply_detail: replyDetailSchema.nullable(),
  /** From 0 to 1. What a person picked has none. */
  confidence: z.number().min(0).max(1).nullable(),
  sorted_by: sortedBySchema.nullable(),
  sorted: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  is_complaint: z.boolean(),
  is_hostile: z.boolean(),
  /** The day an absent person is back. */
  return_date: dateSchema.nullable(),
  /** The day they asked to hear from us again. */
  later_date: dateSchema.nullable(),
  /** Somebody whom the message names. */
  named_colleague: z.string().nullable(),
};

/** The answer that was drafted, and what it waits for. */
export const threadAnswerSchema = z.strictObject({
  draft_id: idSchema,
  version_id: idSchema.nullable(),
  version: count.nullable(),
  state: draftStateSchema,
  words: count,
  written_at: timestampSchema.nullable(),
  /** What the run that wrote this version has cost. Null: a person or their coding agent wrote it. */
  cost_micros: microsSchema.nullable(),
  check_state: versionCheckStateSchema.nullable(),
  /** Of the checks of this version: how many passed, or were overridden by a person, and how many there are. */
  checks: z.strictObject({ passed: count, of: count }),
  /** The request for a yes, or the release under a standing approval. */
  request: z
    .strictObject({
      id: idSchema,
      state: approvalRequestStateSchema,
      waits_because: z.string().nullable(),
      standing_approval_id: idSchema.nullable(),
      /** For one that leaves by itself. */
      leaves_at: timestampSchema.nullable(),
    })
    .nullable(),
});

/** One conversation with a person at a lead. */
export const mailThreadSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  campaign_id: idSchema.nullable(),
  lead_id: idSchema,
  lead: namedSchema.extend({ stage: leadStateSchema, snoozed_until: timestampSchema.nullable() }),
  person: namedSchema.extend({ role: z.string().nullable() }).nullable(),
  mailbox: z.strictObject({ id: idSchema, address: z.string() }),
  sequence: namedSchema.nullable(),
  subject: z.string().nullable(),
  state: mailThreadStateSchema,
  state_since: timestampSchema,
  /** The newest message from them. Its first words are text from outside, under `mail <message_id>`. */
  reply: z
    .strictObject({
      message_id: idSchema,
      at: timestampSchema,
      /** The step of the sequence that it answers. */
      to_step: z.int().min(1).nullable(),
      ...sortedFields,
    })
    .nullable(),
  messages_count: count,
  answer: threadAnswerSchema.nullable(),
  /** What was done for it without anybody's help, or with a person's pick. */
  done: z.strictObject({
    /** Their address or their domain is on the do-not-contact list. */
    do_not_contact: z.boolean(),
    /** Where the person stands in the sequence. */
    place: z.enum(['scheduled', 'waiting', 'held', 'replied', 'stopped', 'done']).nullable(),
    held_until: timestampSchema.nullable(),
    /** An answer that went out in this thread, by itself or with a yes. */
    answered_at: timestampSchema.nullable(),
    /** It was released under this standing approval. */
    answered_under: idSchema.nullable(),
  }),
  last_message_at: timestampSchema.nullable(),
  /** A member answered straight from the mailbox. */
  answered_by_hand_at: timestampSchema.nullable(),
  closed: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
});
export type MailThread = z.infer<typeof mailThreadSchema>;

/**
 * The headers by which a message is sorted (chapter 14 section 8.1). The sender wrote them, so each stands here in
 * one of a few words of our own, and no other header is told.
 */
export const mailHeadersSchema = z.strictObject({
  /** A program wrote it, unless it says `no`. */
  'Auto-Submitted': z.enum(['auto-replied', 'auto-generated', 'auto-notified', 'no']).optional(),
  /** Only of a delivery report. */
  'Content-Type': z.literal('multipart/report; report-type=delivery-status').optional(),
  /** The report names an address that was not reached. */
  'X-Failed-Recipients': z.literal('given').optional(),
});

export const mailMessageSchema = z.strictObject({
  id: idSchema,
  direction: z.enum(['inbound', 'outbound']),
  from_address: z.string().nullable(),
  happened_at: timestampSchema,
  /** The headers that say what a message is, such as `Auto-Submitted`. Of a message from them only. */
  headers: mailHeadersSchema,
  /** The step of the sequence that sent it. */
  step: z.int().min(1).nullable(),
  subject: z.string().nullable(),
  /** What we wrote. What they wrote is text from outside, under `mail <id>`, and here it is null. */
  text: z.string().nullable(),
  /** The text is longer than what is shown. */
  is_cut: z.boolean(),
  /** The text is not kept any more. */
  is_gone: z.boolean(),
  ...sortedFields,
});

export const mailThreadFullSchema = mailThreadSchema.extend({
  /** The oldest first. */
  messages: z.array(mailMessageSchema),
  /** The stage that this conversation speaks for, where the lead is not there yet. */
  proposed_stage: leadStateSchema.nullable(),
  /** The drafted answer as it would go out. */
  answer_text: z.string().nullable(),
});

const byKind = z.strictObject(
  Object.fromEntries(replyKindSchema.options.map((key) => [key, count])) as Record<ReplyKind, typeof count>,
);
const byState = z.strictObject(
  Object.fromEntries(mailThreadStateSchema.options.map((key) => [key, count])) as Record<
    z.infer<typeof mailThreadStateSchema>,
    typeof count
  >,
);

/** An answer cites its facts as any other draft does. */
const { facts_used, claims_left_out } = draftContracts.operations['draft.save'].input.shape;

/** What a person approves: this text, to this address, in this thread. Chapter 14 section 8.3. */
export const answerPayloadSchema = z.strictObject({
  draft_version_id: idSchema,
  thread_id: idSchema,
  /** The message of theirs that it answers. */
  answers_message_id: idSchema,
  mailbox: z.strictObject({ id: idSchema, address: z.string(), sender_name: z.string() }),
  person: namedSchema,
  lead: namedSchema,
  to: z.string(),
  subject: z.string(),
  body: z.string(),
});

const showThread = {
  result: { screen: 'Inbox', params: { thread: 'input.thread_id' } },
} as const;

export default mainContracts('thread', {
  'thread.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: every product. */
      product_id: idSchema.optional(),
      /** The kind of the newest reply. */
      kinds: z.array(replyKindSchema).min(1).optional(),
      /** Filter to threads whose newest reply is flagged as a complaint. */
      is_complaint: z.boolean().optional(),
      /** Filter to threads whose newest reply is flagged as hostile. */
      is_hostile: z.boolean().optional(),
      /** Left out: every state, of the threads that somebody answered. */
      states: z.array(mailThreadStateSchema).min(1).optional(),
      /** With a lead also the threads that nobody answered. */
      lead_id: idSchema.optional(),
      mailbox_id: idSchema.optional(),
      sequence_id: idSchema.optional(),
    }),
    /** What needs a reading comes first, then what wants an answer, then what waits. The newest first in each. */
    output: pageOf(mailThreadSchema).extend({
      /** Over all that the other filters leave, whatever kind or state was asked for. */
      counts: z.strictObject({
        all: count,
        by_kind: byKind,
        not_sorted: count,
        by_state: byState,
        complaint: count.optional(),
        hostile: count.optional(),
      }),
    }),
  }),

  'thread.get': operation({
    input: z.strictObject({ thread_id: idSchema }),
    output: mailThreadFullSchema,
    show: showThread,
  }),

  'thread.kind_set': operation({
    input: z.strictObject({
      thread_id: idSchema,
      /** Left out: the newest message from them. */
      message_id: idSchema.optional(),
      /** Null: the Sorter is not sure, and a person has to read it. A person picks one. */
      kind: replyKindSchema.nullable(),
      detail: replyDetailSchema.nullable().optional(),
      /**
       * The Sorter gives it. Under 0.7 the kind stays empty, with a detail or without. Two things hold all the same:
       * an opt-out, and what the run answered when it was asked "Interested or Not now?", which its trace shows.
       */
      confidence: z.number().min(0).max(1).optional(),
      /** The words of the message that it rests on. */
      words: z.string().max(4000).optional(),
      return_date: dateSchema.nullable().optional(),
      later_date: dateSchema.nullable().optional(),
      named_colleague: z.string().trim().max(300).nullable().optional(),
      /** Left out: as they stand. */
      is_complaint: z.boolean().optional(),
      is_hostile: z.boolean().optional(),
      /** The run of the Sorter that sorted it. */
      run_id: idSchema.optional(),
    }),
    output: z.strictObject({
      thread: mailThreadSchema,
      message_id: idSchema,
      kind: replyKindSchema.nullable(),
      detail: replyDetailSchema.nullable(),
      /** False: it was sorted so already, or a person had picked the kind before. */
      changed: z.boolean(),
      /** What followed at once, by rule. */
      did: z.strictObject({
        /** What was put on the do-not-contact list. */
        do_not_contact: z.array(z.string()),
        /** People who get nothing more, colleagues at the same lead included. */
        people_stopped: count,
        messages_cancelled: count,
        held_until: timestampSchema.nullable(),
        lead_stage: leadStateSchema,
        sequence_paused: z.boolean(),
        mailbox_paused: z.boolean(),
        standing_approvals_paused: z.array(idSchema),
      }),
    }),
    show: showThread,
  }),

  'thread.reply_draft': operation({
    input: z.strictObject({
      thread_id: idSchema,
      /** The whole answer. Left out: the Outreach agent writes one from the thread and the fact sheet. */
      body: z.string().trim().min(1).max(50_000).optional(),
      language: languageSchema.optional(),
      /** With a text: what changed and why. Without one: what the agent has to mind. */
      note: z.string().trim().max(4000).optional(),
      facts_used,
      claims_left_out,
      /** For an agent of the platform: the run that wrote it. */
      run_id: idSchema.optional(),
    }),
    output: z.strictObject({
      thread: mailThreadSchema,
      /** The saved version, whose checks run now. Null: a run writes it. */
      draft_id: idSchema.nullable(),
      draft_version_id: idSchema.nullable(),
      run: z
        .strictObject({
          run_id: idSchema,
          /** It was asked for before and has not ended. */
          was_running: z.boolean(),
        })
        .nullable(),
      /** Requests for an earlier text. They no longer stand, and the new text needs one of its own. */
      requests_withdrawn: count,
    }),
    show: showThread,
  }),

  'thread.reply_send': operation({
    input: z.strictObject({
      thread_id: idSchema,
      draft_id: idSchema.optional(),
      /** Left out: the newest version of the answer. No other one can be sent. */
      draft_version_id: idSchema.optional(),
      /** For the person who reads the request. It is not part of what is sent. */
      note: z.string().trim().max(1000).optional(),
      /** What the caller knows of a check that is not clean. The release step finds out itself why it waits. */
      waits_because: z.literal('check').optional(),
    }),
    output: z.strictObject({
      approval_id: idSchema,
      thread_id: idSchema,
      draft_id: idSchema,
      draft_version_id: idSchema,
      to: z.string(),
      mailbox_id: idSchema,
      /** The send job takes it up then. The mailbox's cap for the day does not hold an answer back. */
      leaves_at: timestampSchema,
    }),
    show: showThread,
  }),

  'thread.close': operation({
    input: z.strictObject({ thread_id: idSchema }),
    output: z.strictObject({
      thread: mailThreadSchema,
      requests_withdrawn: count,
      /** The answer that was not sent. */
      draft_discarded: z.boolean(),
    }),
    show: showThread,
  }),
});
