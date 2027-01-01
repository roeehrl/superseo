/** `task` of the main registry: Single pieces of work */
import { z } from 'zod';
import { postingRouteSchema, textTierSchema } from '../../manifest/guardrails.ts';
import { draftStateSchema } from '../../manifest/machines/draft.ts';
import { opportunityStateSchema } from '../../manifest/machines/opportunity.ts';
import { taskStateSchema } from '../../manifest/machines/task.ts';
import { taskGateStateSchema } from '../../manifest/machines/task_gate.ts';
import { engineKeySchema, queueGroupSchema, taskKindSchema, taskRoutes } from '../../manifest/task-kinds.ts';
import { dateSchema, idSchema, timeOfDaySchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { acceptedLabelsSchema } from './source.ts';

export const taskRouteSchema = z.enum(taskRoutes);

/** A record of the organization by its kind, the name of its table in the singular, and its id. */
export const aboutRecordSchema = z.strictObject({
  kind: z.string().regex(/^[a-z][a-z_]{1,60}$/, 'The kind is the name of a record, such as mail_thread'),
  id: idSchema,
});

/**
 * What a gate checks. `person` is a gate that only a person can see: its state is what they answered. Every
 * other one is read by code. Chapter 08 section 2, chapter 11 section 5.1, chapter 12 section 5.7 and chapter
 * 13 section 5.11.
 */
export const gateKeys = [
  { key: 'date', reads: 'The day of the organization', takes: 'opens_on' },
  {
    key: 'release_tagged',
    reads: 'The published release of the repository with the tag',
    takes: 'value: the tag. Left out: that of the release notes of its campaign',
  },
  { key: 'demo_recorded', reads: 'The demo recording and that the README links it', takes: null },
  {
    key: 'install_tested',
    reads: 'The test of the install line on three systems, on the tag of the release',
    takes: 'value: the tag. Left out: that of the other gate on the release',
  },
  { key: 'account_age', reads: 'The age of the account of the task', takes: 'value: days' },
  { key: 'account_may_post', reads: 'What the person saw at the place', takes: null },
  {
    key: 'no_experiment_running',
    reads: 'The experiments and changes of the listing: one store in one language',
    takes: null,
  },
  { key: 'fact_confirmed', reads: 'The state of a fact', takes: 'record: fact' },
  { key: 'connection_works', reads: 'The state of a connection', takes: 'record: connection' },
  { key: 'asset_ready', reads: 'The state of an asset and its demo-data check', takes: 'record: asset' },
  { key: 'person', reads: 'What a person answered', takes: null },
] as const satisfies readonly { key: string; reads: string; takes: string | null }[];
export const gateKeySchema = z.enum(gateKeys.map(({ key }) => key));
export type GateKey = z.infer<typeof gateKeySchema>;

/** One gate of a task, as `tasks.gates` holds it and as it is answered. */
export const taskGateSchema = z.strictObject({
  id: idSchema,
  key: gateKeySchema,
  /** What has to hold, in one sentence. */
  says: z.string(),
  state: taskGateStateSchema,
  /** What would meet it. */
  needs: z.string(),
  /** The day it opens, where that is known. */
  opens_on: dateSchema.nullable(),
  /** The tag of a release, or a number of days. */
  value: z.string().nullable(),
  record: aboutRecordSchema.nullable(),
  /** What the state rests on. */
  evidence: z.string().nullable(),
  checked_at: timestampSchema.nullable(),
  /** The membership of the person who answered it. Null: code read it, or nobody has looked. */
  answered_by: idSchema.nullable(),
});
export type TaskGate = z.infer<typeof taskGateSchema>;

/** Only a person can say whether it holds. */
export const isPersonGate = (key: GateKey): boolean => key === 'person' || key === 'account_may_post';

/** A gate as `task.create` takes it. Its state is read when the task is made. */
export const gateInputSchema = z.strictObject({
  key: gateKeySchema.default('person'),
  says: z.string().trim().min(1).max(500),
  needs: z.string().trim().max(500).optional(),
  opens_on: dateSchema.optional(),
  value: z.string().trim().min(1).max(200).optional(),
  record: aboutRecordSchema.optional(),
});

/** A place, as a row of work names it. */
export const placeRefSchema = z.strictObject({
  id: idSchema,
  name: z.string(),
  network: z.string(),
  community: z.string().nullable(),
});

export const repositorySettingsSchema = z.object({
  state: z.enum(['suggested', 'queued', 'refused', 'done']),
  fields: z.object({
    repository: z.string(),
    homepage: z.string(),
    description: z.string(),
    topics: z.array(z.string()),
  }),
  error: z.string().nullable(),
});
const folderTotals = z.strictObject({ files: z.int().positive(), bytes: z.int().nonnegative() });
export const measurementSchema = folderTotals.extend({ at: timestampSchema });
const taskFields = {
  folder_measurement: measurementSchema.optional(),
  repository_settings: repositorySettingsSchema.optional(),
  id: idSchema,
  product_id: idSchema,
  campaign_id: idSchema.nullable(),
  plan_item_id: idSchema.nullable(),
  opportunity_id: idSchema.nullable(),
  /** The task that has to be done first. */
  after_task_id: idSchema.nullable(),
  kind: taskKindSchema,
  engine: engineKeySchema,
  title: z.string(),
  /** Why it is worth doing. */
  reason: z.string(),
  state: taskStateSchema,
  /** The group of the queue it is in, or was last in. */
  group: queueGroupSchema.nullable(),
  route: taskRouteSchema.nullable(),
  text_tier: textTierSchema.nullable(),
  language: z.string().nullable(),
  venue_id: idSchema.nullable(),
  venue: placeRefSchema.nullable(),
  account_id: idSchema.nullable(),
  /** The address of the conversation it answers. */
  url: z.string().nullable(),
  record: aboutRecordSchema.nullable(),
  /** The newest draft or brief that was made for it and not discarded. */
  draft_id: idSchema.nullable(),
  /** Minutes of a person's time. 0: none, or not known. */
  minutes: z.int(),
  due_date: dateSchema,
  due_time: timeOfDaySchema.nullable(),
  /** When the conversation is too old to answer. */
  window_ends_at: timestampSchema.nullable(),
  /** The last move of its date. */
  moved: z.strictObject({ from: dateSchema, at: timestampSchema, reason: z.string().nullable() }).nullable(),
  /** Null: whoever may do it. */
  owner: actorSchema.nullable(),
  owner_id: idSchema.nullable(),
  needs_person_at: timestampSchema.nullable(),
  /** Snoozed until then. */
  remind_at: timestampSchema.nullable(),
  /** Read-only preparation. This does not authorize a release or prove completion. */
  preparation: z.object({ text: z.string(), at: timestampSchema }).optional(),
  held_reason: z.string().nullable(),
  /** Gates that are not met. */
  gates_unmet: z.int(),
  completed_at: timestampSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
};

/** A task as every answer names it. */
export const taskSchema = z.strictObject(taskFields);

/**
 * How a task gets out: `by_itself` under the standing approval that is named, after a yes that was given
 * (`approved`) or that it still needs (`needs_yes`), by a person's own hand, or it sends nothing out.
 */
export const leavesHowSchema = z.enum(['by_itself', 'approved', 'needs_yes', 'by_hand', 'nothing']);
/** Of a task that is done: how it got out. Null: it was closed and never left. */
export const leavesSchema = z
  .strictObject({ how: leavesHowSchema, standing_approval_id: idSchema.nullable() })
  .nullable();

/** A task in a list. */
export const taskListedSchema = taskSchema.extend({ leaves: leavesSchema });

/** The place of a task as the rulebook has it, made stricter by the organization's own settings. */
export const placeRulesSchema = placeRefSchema.extend({
  url: z.string().nullable(),
  text_tier: textTierSchema,
  /** Why no text, or only a suggestion, is written for it. */
  tier_reason: z.string(),
  post_route: postingRouteSchema,
  reply_route: postingRouteSchema,
  self_promotion: z.enum(['welcome', 'case_by_case', 'limited', 'banned']).nullable(),
  /** How to say that one is the maker, and that a machine helped. Null: no rule is known. */
  disclosure: z.strictObject({ maker: z.string().nullable(), ai: z.string().nullable() }),
  rules: z.array(z.strictObject({ text: z.string(), source_url: z.string().nullable() })),
  works_there: z.string(),
  gets_removed: z.string(),
  title_form: z.string().nullable(),
  links_max: z.int().nullable(),
  paused: z.boolean(),
  /** Null: nobody has read its rules yet. */
  verified_at: timestampSchema.nullable(),
});

const historySchema = z.strictObject({
  at: timestampSchema,
  /** The event: `task.held`. */
  what: z.string(),
  from: taskStateSchema.nullable(),
  to: taskStateSchema.nullable(),
  by: actorSchema.nullable(),
});

/** A task with everything a person needs to do it. */
export const taskFullSchema = taskSchema.extend({
  note: z.string().nullable(),
  gates: z.array(taskGateSchema),
  gates_checked_at: timestampSchema.nullable(),
  place: placeRulesSchema.nullable(),
  draft: z
    .strictObject({
      id: idSchema,
      kind: z.enum(['text', 'brief']),
      title: z.string(),
      state: draftStateSchema,
      /** The number of its newest version. */
      version: z.int().nullable(),
      check_state: z.enum(['checking', 'passed', 'flagged', 'not_run']).nullable(),
    })
    .nullable(),
  /** For labels on issues of the repository: what was asked of GitHub and what came of it. Left out: nothing was. */
  labels: z
    .strictObject({
      state: z.enum(['queued', 'done', 'refused']),
      issues: z.array(
        z.strictObject({
          number: z.int(),
          add: z.array(z.string()),
          remove: z.array(z.string()),
          /** All that the issue has since. Null until they were set. */
          labels: z.array(z.string()).nullable(),
          /** Why GitHub did not set them. */
          error: z.string().nullable(),
        }),
      ),
    })
    .optional(),
  /** The conversation it answers. Its words are in `outside`. */
  opportunity: z
    .strictObject({
      id: idSchema,
      url: z.string(),
      state: opportunityStateSchema,
      /** 0 to 100. Null: not scored. */
      fit: z.int().nullable(),
      posted_at: timestampSchema.nullable(),
      stale_at: timestampSchema.nullable(),
    })
    .nullable(),
  /** How to do it by one's own hand, in order, with the place to post. Empty: the platform does it. */
  steps: z.array(z.strictObject({ says: z.string(), url: z.string().nullable() })),
  /** What the agents do once it is live, or done. */
  after: z.array(z.string()),
  handoff_tries: z.int(),
  /** Why it was skipped, cancelled or not posted. */
  closed_reason: z.string().nullable(),
  /** What a person gave as proof that it is done. */
  proof: z.record(z.string(), z.unknown()).nullable(),
  created: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  completed: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  /** The newest first. */
  history: z.array(historySchema),
});

/** What the calls that change a task answer. */
export const taskChangedSchema = taskSchema.extend({
  note: z.string().nullable(),
  gates: z.array(taskGateSchema),
  gates_checked_at: timestampSchema.nullable(),
});

export const languageSchema = z
  .string()
  .trim()
  .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, 'A language tag, such as en or pt-BR');

/**
 * What a person gives with `task.complete`, by what the task asks for. An experiment that was started by hand
 * asks for `started_on` (chapter 11 section 5.3), the list of issues for newcomers for the labels that the
 * maintainer accepted (chapter 12 section 5.1), and the review of a list for words in `answer`: that the person
 * read who qualified, and whom they removed (chapter 14 section 5). Every other task takes words in `answer`,
 * and asks for nothing.
 */
export const startedProofSchema = z.strictObject({
  /** The day the experiment was started in the store's console. */
  started_on: dateSchema,
});
export const answerProofSchema = z.strictObject({
  /** What was answered, decided or found. */
  answer: z.string().trim().min(1).max(4000),
});
export const taskProofSchema = z.union([startedProofSchema, acceptedLabelsSchema, answerProofSchema]);
export type TaskProof = z.infer<typeof taskProofSchema>;

export default mainContracts('task', {
  'task.list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      plan_item_id: idSchema.optional(),
      venue_id: idSchema.optional(),
      /** The membership of the person it is for. */
      owner_id: idSchema.optional(),
      states: z.array(taskStateSchema).min(1).optional(),
      engine: engineKeySchema.optional(),
      kind: taskKindSchema.optional(),
      /** Due on this day or later. */
      due_from: dateSchema.optional(),
      /** Due on this day or before. */
      due_to: dateSchema.optional(),
    }),
    /** The newest first. */
    output: pageOf(taskListedSchema),
  }),

  'task.get': operation({
    input: z.strictObject({ task_id: idSchema }),
    output: taskFullSchema,
  }),

  'task.create': operation({
    input: z.strictObject({
      product_id: idSchema,
      /**
       * `other`: something that has no kind of its own, such as a run that could not finish. It takes the kind of
       * the record it is about, and with none of its own that of a look by the person.
       */
      kind: z.union([taskKindSchema, z.literal('other')]).optional(),
      /** It waits for a person at once, in this group of the queue. Left out: the platform takes it up on its day. */
      group: queueGroupSchema.optional(),
      /** Left out: that of the plan item. */
      title: z.string().trim().min(1).max(300).optional(),
      /** Left out: the reasoning of the plan item. */
      why: z.string().trim().min(1).max(4000).optional(),
      /** What it is about. */
      record: aboutRecordSchema.optional(),
      plan_item_id: idSchema.optional(),
      opportunity_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      venue_id: idSchema.optional(),
      account_id: idSchema.optional(),
      after_task_id: idSchema.optional(),
      /** Left out: that of the plan item, of the conversation or of the place. */
      route: taskRouteSchema.optional(),
      /** The stricter of this and the tier of the place holds. */
      text_tier: textTierSchema.optional(),
      language: languageSchema.optional(),
      minutes: z.int().min(0).max(10_080).optional(),
      /** Left out: today, or the day its gate opens. */
      due_date: dateSchema.optional(),
      due_time: timeOfDaySchema.optional(),
      window_ends_at: timestampSchema.optional(),
      owner_id: idSchema.optional(),
      note: z.string().trim().min(1).max(4000).optional(),
      gates: z.array(gateInputSchema).max(20).default([]),
    }),
    output: taskChangedSchema,
  }),

  'task.update': operation({
    input: z.strictObject({
      folder_totals: folderTotals.optional(),
      task_id: idSchema,
      due_date: dateSchema.optional(),
      /** Null: any time of the day. */
      due_time: timeOfDaySchema.nullable().optional(),
      /** Why the date moves. */
      reason: typedReasonSchema.optional(),
      /** Null: nobody in particular. */
      owner_id: idSchema.nullable().optional(),
      note: z.string().trim().max(4000).nullable().optional(),
      /** For the supervisor: what it waits for. The task is held. */
      hold: typedReasonSchema.optional(),
    }),
    output: taskChangedSchema,
  }),

  'task.gate_check': operation({
    input: z.strictObject({
      task_id: idSchema,
      /** What the person saw, for the gates that only a person can see, and the tag of a release. */
      answers: z
        .array(
          z
            .strictObject({
              gate_id: idSchema,
              met: z.boolean().optional(),
              /** For a gate on a release that is not named yet: its tag. The platform then looks for it. */
              tag: z.string().trim().min(1).max(200).optional(),
              note: z.string().trim().min(1).max(500).optional(),
            })
            .refine(({ met, tag }) => (met === undefined) !== (tag === undefined), {
              message: 'Give met, or for a release its tag',
              path: ['met'],
            }),
        )
        .max(20)
        .default([]),
    }),
    output: taskChangedSchema,
  }),

  'task.skip': operation({
    input: z.strictObject({
      task_id: idSchema,
      /** The supervisor reads it. */
      reason: typedReasonSchema,
    }),
    output: taskChangedSchema,
  }),

  'task.snooze': operation({
    input: z.strictObject({
      task_id: idSchema,
      /** The task is out of the queue until then. Null: it comes back now. */
      until: timestampSchema.nullable(),
    }),
    output: taskChangedSchema,
  }),

  'task.complete': operation({
    input: z.strictObject({
      task_id: idSchema,
      proof: taskProofSchema.optional(),
    }),
    output: taskChangedSchema,
  }),

  'task.reopen': operation({
    input: z.strictObject({ task_id: idSchema }),
    output: taskChangedSchema,
  }),

  'task.cancel': operation({
    input: z.strictObject({ task_id: idSchema, reason: typedReasonSchema }),
    output: taskChangedSchema,
  }),
});
