/** `weekly` of the main registry: The weekly review. Chapter 28 section 7, chapter 18a section 8.9. */
import { z } from 'zod';

import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema } from '../fields.ts';
import { approvalSchema, approvalWaitSchema, secondReadingSchema, standingRefSchema } from './approval.ts';
import { decisionSchema } from './decision.ts';
import { weekdaySchema } from './notification.ts';
import { firstStopSchema, queueOtherSchema, queueTaskSchema } from './queue.ts';
import { answeredSchema, standingApprovalSchema } from './standing.ts';
import { placeRefSchema } from './task.ts';

const count = z.int().min(0);

/** One item that left with no person's yes for it alone. */
export const weeklyItemSchema = z.strictObject({
  approval_id: idSchema,
  title: z.string(),
  product_id: idSchema.nullable(),
  place: placeRefSchema.nullable(),
  route: z.string().nullable(),
  text_kind: z.string().nullable(),
  left_at: timestampSchema,
  standing_approval: standingRefSchema.nullable(),
  /** What it became there. Null: it is not recorded yet, or it was an email. */
  placement: z
    .strictObject({
      id: idSchema,
      state: z.string(),
      url: z.string(),
      seen_live_at: timestampSchema.nullable(),
      removed: z
        .strictObject({
          at: timestampSchema,
          by_whom: z.string().nullable(),
          /**
           * The entry of `outside` with what the place's moderators said, and under which rule. Null: they gave no
           * words.
           */
          source: z.string().nullable(),
        })
        .nullable(),
    })
    .nullable(),
  /** How many people answered it. */
  answered: count,
});

/** One person's review of one week. */
export const weeklyReviewSchema = z.strictObject({
  day: weekdaySchema,
  opened_at: timestampSchema.nullable(),
  closed_at: timestampSchema.nullable(),
  closed_by: actorSchema.nullable(),
  /** From opening to closing. Null while either is missing. */
  minutes: count.nullable(),
  next_on: dateSchema,
});

const countsSchema = z.strictObject({
  went_out: count,
  decided_without: count,
  /** Open questions, and proposed standing approvals that wait for a yes. */
  asked: count,
});

const runsAloneSchema = z.strictObject({
  until: timestampSchema.nullable(),
  first_stop_at: timestampSchema.nullable(),
  first_stop: firstStopSchema.nullable(),
});

const spentSchema = { went_out: count, still_up: count, removed: count, answered: count, held: count };

export default mainContracts('weekly', {
  'weekly.get': operation({
    input: z.strictObject({
      /** The Monday of the week. Left out: the last whole week before the caller's review day. */
      week: dateSchema.optional(),
      product_id: idSchema.optional(),
      /**
       * The first reading of a person in their own session is kept as when they opened the week. False: what only
       * counts, such as the mark in the menu, opens nothing.
       */
      opens: z.boolean().default(true),
    }),
    output: z.strictObject({
      /** Its first and its last day, in `time_zone`. */
      week: dateSchema,
      ends_on: dateSchema,
      time_zone: z.string(),
      /** The caller's own review of the week. Null: an agent that works for nobody asks. */
      review: weeklyReviewSchema.nullable(),
      /** This week has a review and the caller did not close it. */
      is_due: z.boolean(),
      closed: timestampSchema.nullable(),
      /** The organization had no whole week before this one. What there is so far is shown. */
      is_first: z.boolean(),
      /** The day of the first review of a whole week. Null once it was. */
      first_full_review_on: dateSchema.nullable(),
      counts: countsSchema,
      went_out: z.strictObject({
        /** Every one, in the order they left. */
        items: z.array(weeklyItemSchema),
        /** Three for a closer look: the most answered, one that was removed, and one drawn. */
        opened: z.array(
          weeklyItemSchema.extend({
            why: z.enum(['most_answered', 'removed', 'drawn']),
            body: z.string().nullable(),
            fields: z.record(z.string(), z.unknown()).nullable(),
            answers_url: z.string().nullable(),
            /** Of an email. Null: it is none. */
            subject: z.string().nullable(),
            /** The review or the post that it answers, whose words are in `outside`. Null: it answers nothing. */
            answers: answeredSchema.nullable(),
            checks: z.strictObject({ passed: count, of: count }).nullable(),
            second_reader: secondReadingSchema.nullable(),
            /** Mechanism checks recorded for this item. */
            mechanism_checks: z
              .array(
                z.strictObject({
                  kind: z.string(),
                  state: z.string(),
                  due_by: dateSchema.nullable(),
                }),
              )
              .optional(),
            /** Tagged-link visits attributable to this item. */
            tagged_visits: count.optional(),
          }),
        ),
        /** One sentence where nothing went out by itself. */
        why_none: z.string().nullable(),
      }),
      how_it_did: z.strictObject({
        ...spentSchema,
        held_by_a_check: count,
        held_by_the_second_reader: count,
        /** Held because a coding agent supplied the text. */
        held_by_writer: count,
        /** Median hours approvals waited for a person this week, if any. */
        request_wait_hours: z.number().nonnegative().nullable(),
        /** Number of approval requests included in `request_wait_hours`. */
        request_wait_count: count.optional(),
        /** Complaints and hostile messages, and warnings of an account. */
        complaints: count,
        account_warnings: count,
        /** What the reading of the items cost in the week, of the budgets of the ones that work. */
        spent_micros: z.int().min(0),
        budget_cents: count,
        by_standing: z.array(z.strictObject({ standing_approval: standingRefSchema, ...spentSchema })),
        /** Lessons applied in the week, with evidence, instruction item changed, and prediction checks. */
        lessons_applied: z.array(
          z.strictObject({
            id: idSchema,
            statement: z.string(),
            applied_at: timestampSchema,
            evidence: z.string().nullable(),
            instruction_item: z.string().nullable(),
            prediction_check: z.string().nullable(),
          }),
        ),
        days: z.array(
          z.strictObject({
            date: dateSchema,
            went_out: count,
            held: count,
            removed: count,
            stopped: count,
            decided_without: count,
          }),
        ),
      }),
      /** What a standing approval covers and which waited for a person all the same. */
      held: z.array(
        z.strictObject({
          approval: approvalSchema,
          because: approvalWaitSchema,
          still_waits: z.boolean(),
        }),
      ),
      decided_without: z.strictObject({
        items: z.array(decisionSchema),
        default_wait_hours: count,
      }),
      standing: z.strictObject({
        working: z.array(standingApprovalSchema),
        paused: z.array(standingApprovalSchema),
        /** They work, and end before the next review is over: this is the sitting to renew them in. */
        ending: z.array(idSchema),
        proposed: z.array(standingApprovalSchema),
      }),
      /** The open questions of the products, waiting outside-text lessons, and lesson rollback tasks. */
      questions: z.array(queueOtherSchema),
      /** Outside-text lessons waiting for a person (with source named). */
      outside_lessons: z.array(
        z.strictObject({
          id: idSchema,
          statement: z.string(),
          source: z.string().nullable(),
          answer_by: timestampSchema.nullable(),
        }),
      ),
      /** Open knowledge.lesson_rollback tasks. */
      rollback_tasks: z.array(queueTaskSchema),
      /** Optional: posts by hand with their briefs, and what only a person can finish. */
      only_you: z.strictObject({ tasks: z.array(queueTaskSchema), others: z.array(queueOtherSchema) }),
      runs_alone: runsAloneSchema,
    }),
  }),
  'weekly.close': operation({
    /** The Monday of the week. Left out: the last whole week before the caller's review day. */
    input: z.strictObject({ week: dateSchema.optional() }),
    output: z.strictObject({
      week: dateSchema,
      review: weeklyReviewSchema,
      /** What the week showed when it was closed. They are kept with the review. */
      counts: countsSchema,
      runs_alone: runsAloneSchema,
    }),
  }),
});
