/** `queue` of the main registry: The daily queue */
import { z } from 'zod';
import { textTierSchema } from '../../manifest/guardrails.ts';
import { draftStateSchema } from '../../manifest/machines/draft.ts';
import { streamStopped, streamStopSchema } from '../../manifest/machines/runway.ts';
import { queueGroupSchema } from '../../manifest/task-kinds.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema } from '../fields.ts';
import { placeRefSchema, taskGateSchema, taskListedSchema, taskRouteSchema } from './task.ts';

/** A request that waits for a yes, as the queue names it. `approval.get` has the whole of it. */
export const waitingApprovalSchema = z.strictObject({
  id: idSchema,
  /** The operation that a yes runs. */
  operation: z.string(),
  /** Why it waits: `no_standing`, `check`, `second_reader` and the others of the request. */
  waits_because: z.string().nullable(),
  /** The check that stopped it, or the breakpoint that matched. */
  waits_check: z.string().nullable(),
  /** What the second reader found against it. */
  second_reader_reason: z.string().nullable(),
  /** A standing approval has it in its scope, and something else held it back. */
  held_under_id: idSchema.nullable(),
  asked_at: timestampSchema,
  expires_at: timestampSchema.nullable(),
});

/** A step in a browser that only a person can take, as the queue names it. */
export const waitingHandoffSchema = z.strictObject({
  id: idSchema,
  session_id: idSchema,
  /** `sign_in`, `sms_code`, `captcha` and the others of the hand-off. */
  reason: z.string(),
  /** What the page asks, in plain words. */
  detail: z.string(),
  state: z.enum(['open', 'taken']),
  opened_at: timestampSchema,
  lapses_at: timestampSchema,
});

/** What the account and the place still take, by the pace that holds there. */
const paceLeftSchema = z.strictObject({
  account_today: z.int(),
  account_this_week: z.int(),
  /** Null: the place has no limit of its own. */
  place: z.strictObject({ left: z.int(), of: z.int(), days: z.int() }).nullable(),
});

export const queueTaskSchema = taskListedSchema.extend({
  draft_kind: z.enum(['text', 'brief']).nullable(),
  draft_state: draftStateSchema.nullable(),
  /** What the brief says to cover. */
  points: z.array(z.string()),
  /** For a post by hand. Null: no account is named, or it is no post. */
  pace_left: paceLeftSchema.nullable(),
  approval: waitingApprovalSchema.nullable(),
  handoff: waitingHandoffSchema.nullable(),
});

const otherFields = {
  id: idSchema,
  title: z.string(),
  /** Null: it is about no one product. */
  product_id: idSchema.nullable(),
  /** Minutes of a person's time, those of its task. Null: not known. */
  minutes: z.int().nullable(),
};

/** What waits for a person and is no task of its own. */
export const queueOtherSchema = z.discriminatedUnion('what', [
  z.strictObject({
    ...otherFields,
    what: z.literal('approval'),
    task_id: idSchema.nullable(),
    venue: placeRefSchema.nullable(),
    route: taskRouteSchema.nullable(),
    text_tier: textTierSchema.nullable(),
    approval: waitingApprovalSchema,
  }),
  z.strictObject({
    ...otherFields,
    what: z.literal('handoff'),
    task_id: idSchema.nullable(),
    assigned_to: actorSchema.nullable(),
    route: taskRouteSchema.nullable(),
    text_tier: textTierSchema.nullable(),
    handoff: waitingHandoffSchema,
  }),
  z.strictObject({
    ...otherFields,
    /** Its id in the profile of the product, for the operation that answers it. */
    id: z.string(),
    what: z.literal('question'),
    /** The claim that its answer would settle. */
    claim: z.string().nullable(),
    choices: z.array(z.string()),
    answer_by: timestampSchema.nullable(),
    /** Its time passed: texts are written without the claim. */
    went_on: z.boolean(),
    /** The drafts that were written without the claim. */
    drafts: z.array(z.strictObject({ id: idSchema, title: z.string() })),
    /** Optional anchor for deep-linking straight to the chat thread and agent. */
    thread_id: idSchema.nullable().optional(),
    agent_id: idSchema.nullable().optional(),
  }),
  z.strictObject({
    ...otherFields,
    what: z.literal('gate'),
    /** The task that is held until a person looked. */
    task_id: idSchema,
    gate: taskGateSchema,
  }),
]);

const queueGroupListSchema = z.strictObject({
  key: queueGroupSchema,
  name: z.string(),
  /** Work that nothing waits for. */
  optional: z.boolean(),
  /** The most urgent first. */
  tasks: z.array(queueTaskSchema),
  others: z.array(queueOtherSchema),
});

/** The open tasks of this week, from Monday to Sunday, whoever they are for. */
const queueWeekSchema = z.strictObject({
  from: dateSchema,
  to: dateSchema,
  tasks: z.int(),
  /** Those that go out with no person: under a standing approval, or after a yes that was given. */
  by_itself: z.int(),
  /** Those that a person could move on now: a yes, a post by hand, or something only they can finish. */
  faster_with_you: z.int(),
  /** The next three. */
  first: z.array(taskListedSchema),
});

/** One day of the calendar. */
export const calendarDaySchema = z.strictObject({
  date: dateSchema,
  /** Those that were skipped or cancelled too, by their state. */
  tasks: z.array(taskListedSchema),
  /** What was released and is about to leave. */
  leaving: z.array(
    z.strictObject({
      approval_id: idSchema,
      title: z.string(),
      product_id: idSchema.nullable(),
      task_id: idSchema.nullable(),
      venue: placeRefSchema.nullable(),
      leaves_at: timestampSchema,
      standing_approval_id: idSchema.nullable(),
    }),
  ),
  /** Gates that are not met: on the day they open, or else on the day of the task they hold. */
  gates: z.array(
    taskGateSchema.extend({
      task_id: idSchema,
      product_id: idSchema,
      /** The title of the task it holds. */
      holds: z.string(),
    }),
  ),
  /** The readings of a block of 28 days that are due. */
  readings: z.array(
    z.strictObject({
      id: idSchema,
      product_id: idSchema,
      block_start: dateSchema,
      block_end: dateSchema,
      state: z.enum(['due', 'read', 'read_again']),
    }),
  ),
  /** The tasks whose date was moved on this day. */
  moves: z.array(
    z.strictObject({
      task_id: idSchema,
      product_id: idSchema,
      title: z.string(),
      from: dateSchema,
      to: dateSchema,
      at: timestampSchema,
      reason: z.string().nullable(),
    }),
  ),
  /** What places and providers announced for this day. */
  dated_changes: z.array(
    z.strictObject({
      id: idSchema,
      surface: z.string(),
      /** A plan item of the organization rests on it. */
      in_plans: z.boolean(),
      /**
       * The words of the item, when a plan rests on it. Otherwise null: they are the platform's own which
       * this group never holds (20 section 1), and `knowledge.get` gives them by the level.
       */
      what: z.strictObject({ title: z.string(), summary: z.string() }).nullable(),
    }),
  ),
});

/** Why a stream has stopped already. */
const streamStoppedSchema = z.enum(streamStopped.map(({ key }) => key));
const stopReasonSchema = z.union([streamStopSchema, streamStoppedSchema]);

/** The one thing that a person can do now to move a date, or to let what stopped go on. */
export const runwayMoveSchema = z.strictObject({
  words: z.string(),
  /** Null: nobody in the organization can do it. */
  operation: z.string().nullable(),
  record: z.strictObject({ kind: z.string(), id: idSchema }).nullable(),
});

/** One kind of planned outward work of one product in one place. Chapter 28 section 6. */
export const runwayStreamSchema = z.strictObject({
  key: z.string(),
  name: z.string(),
  /** The kind of work. */
  work: z.string(),
  /** The day it stops if nobody does anything. Null: it has stopped already, or no end of it is known. */
  until: timestampSchema.nullable(),
  stopped: z.boolean(),
  /** Why it stops then, or has stopped. */
  why: stopReasonSchema.nullable(),
  /** For a stream that has stopped: who it waits for. */
  waits_for: z.string().nullable(),
  venue_id: idSchema.nullable(),
  account_id: idSchema.nullable(),
  mailbox_id: idSchema.nullable(),
  move: runwayMoveSchema.nullable(),
  /** All that can stop it, the earliest first. */
  ends: z.array(z.strictObject({ why: streamStopSchema, at: timestampSchema })),
  /** The parts of it that do not go on now. */
  held: z.array(z.strictObject({ why: streamStoppedSchema, waits_for: z.string(), move: runwayMoveSchema })),
});

export const firstStopSchema = z.strictObject({
  product_id: idSchema,
  /** The key of the stream. */
  stream: z.string(),
  /** Its name. */
  name: z.string(),
  why: streamStopSchema,
  at: timestampSchema,
  move: runwayMoveSchema,
});

const runwayDates = {
  /** Null: nothing runs, or nothing that runs has an end. */
  runs_alone_until: timestampSchema.nullable(),
  first_stop_at: timestampSchema.nullable(),
  first_stop: firstStopSchema.nullable(),
};

/** The longest stretch of days that `queue.calendar` answers. */
export const calendarDaysMost = 92;

export default mainContracts('queue', {
  'queue.get': operation({
    input: z.strictObject({
      product_id: idSchema.optional(),
      /** The membership whose queue it is. Left out: the caller's. For an agent with no person: everybody's. */
      member_id: idSchema.optional(),
      group: queueGroupSchema.optional(),
    }),
    output: z.strictObject({
      day: dateSchema,
      member_id: idSchema.nullable(),
      groups: z.array(queueGroupListSchema),
      week: queueWeekSchema,
    }),
  }),

  'queue.calendar': operation({
    input: z.strictObject({
      product_id: idSchema.optional(),
      /** Left out: the Monday of this week. */
      from: dateSchema.optional(),
      /** Left out: five weeks from the first day. */
      to: dateSchema.optional(),
    }),
    output: z.strictObject({
      from: dateSchema,
      to: dateSchema,
      today: dateSchema,
      time_zone: z.string(),
      days: z.array(calendarDaySchema),
    }),
  }),

  'queue.refresh': operation({
    input: z.strictObject({
      /** Left out: every product. */
      product_id: idSchema.optional(),
    }),
    output: z.strictObject({
      /** The products whose supervisor prepares the queue again now. */
      products: z.array(z.strictObject({ id: idSchema, name: z.string() })),
      /** The products whose supervisor does nothing now, and why. */
      left_out: z.array(z.strictObject({ id: idSchema, name: z.string(), why: z.string() })),
      asked_at: timestampSchema,
    }),
  }),

  'queue.runway_get': operation({
    input: z.strictObject({
      /** Leaves out the other products. The two dates of the organization stay. */
      product_id: idSchema.optional(),
    }),
    output: z.strictObject({
      /** The dates are days of this zone. */
      time_zone: z.string(),
      /** `runs_alone_until` is the latest of the products' dates, and `first_stop_at` the earliest. */
      ...runwayDates,
      products: z.array(
        z.strictObject({
          product_id: idSchema,
          key: z.string(),
          name: z.string(),
          ...runwayDates,
          streams: z.array(runwayStreamSchema),
        }),
      ),
    }),
  }),
});
