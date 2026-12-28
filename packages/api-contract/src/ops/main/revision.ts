/** `revision` of the main registry: Proposed changes to a campaign */
import { z } from 'zod';
import { textTierSchema } from '../../manifest/guardrails.ts';
import { campaignStateSchema } from '../../manifest/machines/campaign.ts';
import { revisionStateSchema } from '../../manifest/machines/revision.ts';
import { taskStateSchema } from '../../manifest/machines/task.ts';
import { confidenceSchema } from '../../manifest/metrics.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { pageFields, pageOf } from '../fields.ts';
import { insightSchema } from './insight.ts';
import { doneSchema, proposedSchema, waitingFields } from './plan.ts';
import { placeRefSchema, taskRouteSchema } from './task.ts';

const count = z.int().nonnegative();
const words = (most: number) => z.string().trim().min(1).max(most);

/**
 * One line of a diff: a setting, a place or a task of the campaign, as it is and as it would be. What the line names
 * by its id is checked before it reaches the person, and shows in what changes in their queue.
 */
export const revisionLineSchema = z.strictObject({
  what: words(500),
  /** Null: it is not there now. */
  from: z.string().trim().max(2000).nullable().default(null),
  /** Null: it goes. */
  to: z.string().trim().max(2000).nullable().default(null),
  part: z.enum(['setting', 'place', 'task']).default('setting'),
  /** The place that comes, goes or gets the task. */
  venue_id: idSchema.nullable().default(null),
  /** The task that goes or changes. */
  task_id: idSchema.nullable().default(null),
  /** Facts that the change needs on the sheet. */
  fact_ids: z.array(idSchema).max(20).default([]),
  /** Of a task: how it would leave, when, and what it would take of a person's time. */
  route: taskRouteSchema.nullable().default(null),
  text_tier: textTierSchema.nullable().default(null),
  due_date: dateSchema.nullable().default(null),
  minutes: z.int().min(0).max(10_080).nullable().default(null),
});
export type RevisionLine = z.infer<typeof revisionLineSchema>;

const lines = z.array(revisionLineSchema).max(50).default([]);
export const revisionDiffSchema = z.strictObject({ added: lines, removed: lines, changed: lines });
export type RevisionDiff = z.infer<typeof revisionDiffSchema>;

const revisionFields = {
  id: idSchema,
  product_id: idSchema,
  campaign: z.strictObject({ id: idSchema, name: z.string(), state: campaignStateSchema }),
  /** What it changes: a page, a listing or a setting. One open revision for each in a campaign. */
  subject: z.string(),
  state: revisionStateSchema,
  ...waitingFields,
  /** Who stands behind it: the platform, a person, or a person's coding agent. */
  origin: z.enum(['platform', 'person', 'coding_agent']),
  expected_effect: z.string(),
  risk: z.string(),
  /** It ends the whole campaign. It is accepted through `campaign.discard`, by a person. */
  discards_campaign: z.boolean(),
  /** How many lines its diff has. */
  changes: z.strictObject({ added: count, removed: count, changed: count }),
  insight_ids: z.array(idSchema),
  reading_id: idSchema.nullable(),
  proposed: proposedSchema,
  /** Null while it waits, and for one that was accepted by default. */
  decided: doneSchema.nullable(),
  rejected_reason: z.string().nullable(),
  applied_at: timestampSchema.nullable(),
  /** Why the supervisor could not apply it yet. */
  not_applied_reason: z.string().nullable(),
  /** The open revision on the same subject whose place it took. */
  replaces_id: idSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
};

export const revisionSchema = z.strictObject(revisionFields);
export type Revision = z.infer<typeof revisionSchema>;

/** One insight that a revision rests on, with where its numbers come from: what a person reads before they accept it. */
export const revisionEvidenceSchema = z.strictObject({
  insight_id: idSchema,
  /** With its numbers filled in, as they are now. */
  sentence: z.string(),
  confidence: confidenceSchema,
  /** The names of the sources of its evidence, such as `Search Console`. */
  sources: z.array(z.string()),
  /** The days that its numbers cover, from the first to the last. Null: it rests on no number of a window. */
  window: z.strictObject({ from: dateSchema, to: dateSchema }).nullable(),
});

/**
 * What was looked at before a person decides, read again each time the revision is read:
 *
 *   rulebook     the places it names take what it would do there
 *   one_change   nothing else changes the same page, listing or setting in the same 28 days
 *   budget       the budgets of the campaign, the product and the organization still have money
 *   fact_sheet   the facts it needs are confirmed
 */
export const revisionCheckSchema = z.strictObject({
  check: z.enum(['rulebook', 'one_change', 'budget', 'fact_sheet']),
  passed: z.boolean(),
  /** One sentence for each thing that is missing. Empty: it passed. */
  missing: z.array(
    z.strictObject({
      says: z.string(),
      record: z.strictObject({ kind: z.string(), id: idSchema }).nullable(),
    }),
  ),
  /** How many places, facts or budgets it looked at. 0: the revision names none, so nothing speaks against it. */
  looked_at: count,
});

const queueTaskSchema = z.strictObject({
  /** Null: the task is not made yet. */
  task_id: idSchema.nullable(),
  title: z.string(),
  state: taskStateSchema.nullable(),
  venue: placeRefSchema.nullable(),
  route: taskRouteSchema.nullable(),
  text_tier: textTierSchema.nullable(),
  due_date: dateSchema.nullable(),
  /** Of a task that moves: the day that it has now. */
  due_date_now: dateSchema.nullable(),
  minutes: count,
});

export const revisionFullSchema = z.strictObject({
  ...revisionFields,
  reasoning: z.string(),
  diff: revisionDiffSchema,
  /** The insights behind it, each with how sure it is. */
  insights: z.array(insightSchema),
  reading: z.strictObject({ id: idSchema, block_start: dateSchema, block_end: dateSchema }).nullable(),
  /** Empty once it is decided: what was looked at then no longer says anything. */
  checks: z.array(revisionCheckSchema),
  /** What changes in the person's queue. `made`: the tasks that were made for it, once it was accepted. */
  queue: z.strictObject({
    added: z.array(queueTaskSchema),
    removed: z.array(queueTaskSchema),
    moved: z.array(queueTaskSchema),
    made: z.array(queueTaskSchema),
    /** What it adds to the person's minutes, or takes away when it is below zero. */
    minutes: z.int(),
  }),
  /** The newest chat thread about it that the caller may read. */
  thread_id: idSchema.nullable(),
  /** The revision that took its place. */
  replaced_by_id: idSchema.nullable(),
  /** A person took the default back. */
  undone: doneSchema.extend({ reason: z.string().nullable() }).nullable(),
});
export type RevisionFull = z.infer<typeof revisionFullSchema>;

export default mainContracts('revision', {
  'revision.list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      reading_id: idSchema.optional(),
      /** The revisions that rest on this insight. */
      insight_id: idSchema.optional(),
      states: z.array(revisionStateSchema).min(1).optional(),
    }),
    /** The newest first. */
    output: pageOf(revisionSchema.extend({ rests_on: z.array(revisionEvidenceSchema) })),
  }),

  'revision.get': operation({
    input: z.strictObject({ revision_id: idSchema }),
    output: revisionFullSchema,
  }),

  'revision.propose': operation({
    input: z.strictObject({
      campaign_id: idSchema,
      /** That of the campaign, where it is given. */
      product_id: idSchema.optional(),
      /** The one page, listing or setting that it changes. */
      subject: words(300),
      insight_ids: z.array(idSchema).min(1, 'A revision rests on at least one insight').max(20),
      reasoning: words(8000),
      diff: revisionDiffSchema,
      /** The mechanism and the outcome to read, with the reading that will judge it. */
      expected_effect: words(4000),
      risk: z.string().trim().max(4000).default(''),
      discards_campaign: z.boolean().default(false),
      /** The reading that proposes it. */
      reading_id: idSchema.nullable().optional(),
      /** The Analyst's run. Only the platform's agents name one. */
      run_id: idSchema.nullable().optional(),
    }),
    output: revisionFullSchema,
  }),

  'revision.accept': operation({
    input: z
      .strictObject({
        revision_id: idSchema.optional(),
        /** The same id under the name that a decision by default gives it (21 section 26). */
        id: idSchema.optional(),
      })
      .refine((input) => (input.revision_id === undefined) !== (input.id === undefined), {
        path: ['revision_id'],
        error: 'Give revision_id',
      }),
    output: revisionFullSchema,
  }),

  'revision.reject': operation({
    input: z.strictObject({ revision_id: idSchema, reason: words(4000) }),
    output: revisionFullSchema,
  }),

  /** `thread_id` of the answer is the caller's own chat with the supervisor about it. */
  'revision.discuss': operation({
    input: z.strictObject({ revision_id: idSchema }),
    output: revisionFullSchema,
  }),
});
