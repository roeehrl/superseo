/** `plan` of the main registry: Plans and plan items with their decision records */
import { z } from 'zod';
import { postingRouteSchema, textTierSchema } from '../../manifest/guardrails.ts';
import { campaignStateSchema } from '../../manifest/machines/campaign.ts';
import { factStateSchema } from '../../manifest/machines/fact.ts';
import { lessonStateSchema } from '../../manifest/machines/lesson.ts';
import { planItemStateSchema } from '../../manifest/machines/plan_item.ts';
import { productStateSchema } from '../../manifest/machines/product.ts';
import { runStateSchema, runStepStateSchema } from '../../manifest/machines/run.ts';
import { standingKindSchema } from '../../manifest/standing-kinds.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, gateStandingSchema, pageFields, pageOf } from '../fields.ts';
import { audienceStateSchema } from './audience.ts';
import { knowledgeSurfaceSchema } from './knowledge.ts';
import { gateInputSchema, gateKeySchema, placeRefSchema, taskListedSchema } from './task.ts';

const count = z.int().nonnegative();

/* ------------------------------------------------------------------------------------------------------ */
/* What a decision that waits says, for a plan item, a campaign and a revision                            */
/* ------------------------------------------------------------------------------------------------------ */

/**
 * Why nothing is decided without the person (21 section 26, 28 section 4 and 15 section 12.3).
 *
 *   over_budget         it costs more than the budgets have left
 *   new_connection      it needs a connection or an account that is not there
 *   audience_waits      the audience of the campaign waits for a person itself
 *   discards_campaign   a discard cannot be undone
 *   not_ours            a person or their coding agent proposed the revision, so it is no recommendation of the platform
 *   insight_disputed    a person disputes an insight behind it
 *   in_discussion       a person opened a thread on it
 *   answered            a person answered before: they undid the default, disputed the item, or discussed or rejected
 *                       a revision on the same subject
 */
export const waitsBecauseSchema = z.enum([
  'over_budget',
  'new_connection',
  'audience_waits',
  'discards_campaign',
  'not_ours',
  'insight_disputed',
  'in_discussion',
  'answered',
]);
export type WaitsBecause = z.infer<typeof waitsBecauseSchema>;

/** The first three are set while it is proposed, and empty once it is decided. */
export const waitingFields = {
  answer_by: timestampSchema.nullable(),
  /** What the platform does at `answer_by` if nobody answered. `wait`: nothing, it waits for a person. */
  default_action: z.enum(['accept', 'wait']).nullable(),
  /** Empty unless `default_action` is `wait`. */
  waits_because: z.array(waitsBecauseSchema),
  /** "Decided without you": nobody answered, and the platform took its own recommendation then. */
  defaulted_at: timestampSchema.nullable(),
  can_undo: z.boolean(),
};

/** Who did something, and when. No actor: the platform did it. */
export const doneSchema = z.strictObject({ by: actorSchema.nullable(), at: timestampSchema });

/** Who proposed it, and the run in which an agent did. */
export const proposedSchema = doneSchema.extend({
  run_id: idSchema.nullable(),
  /** A person proposed it, by hand or through their coding agent. */
  is_persons: z.boolean(),
});

/* ------------------------------------------------------------------------------------------------------ */
/* A plan item                                                                                            */
/* ------------------------------------------------------------------------------------------------------ */

/** `gate_state` of an item: what its gates come to together. Chapter 21 section 3. */
export const planGateStateSchema = gateStandingSchema.shape.state;
export type PlanGateState = z.infer<typeof planGateStateSchema>;

/**
 * As it stands when it is read: a fact, a connection, a release and the like are looked up each time. `unknown`: nobody
 * said when or by what it opens, or it cannot be read yet, and `needs` says why.
 */
const shownGateSchema = gateStandingSchema.extend({
  /** What a task of the item will check. `person`: only a person can see whether it holds. */
  key: gateKeySchema,
});

/**
 * How it leaves (18a section 7.5): `alone` under the standing approval that is named, with a yes for each thing that
 * leaves, by a person's own hand and then optional, or it sends nothing out. A pull request on the customer's own
 * repository goes alone with none, because it needs none.
 */
export const itemRunsSchema = z.strictObject({
  how: z.enum(['alone', 'yes_each', 'by_hand', 'nothing']),
  /** The kind of standing approval that covers it, or that could. */
  standing_kind: standingKindSchema.nullable(),
  standing_approval_id: idSchema.nullable(),
  standing_ends_at: timestampSchema.nullable(),
});

/** Something the item needs to be known. A draft that lacks it is written without the claim (D61). */
const factNeededSchema = z.strictObject({
  question: z.string(),
  fact_id: idSchema.nullable(),
  /** `open`: nobody has answered. A named fact has its own state. */
  state: z.union([factStateSchema, z.enum(['open', 'answered'])]),
});

export const planItemSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  title: z.string(),
  /** What is done, in one paragraph. */
  detail: z.string(),
  /** Why it is proposed, in the words of whoever proposed it. */
  reason: z.string(),
  /**
   * The strongest class of evidence that it rests on, such as `documented` or `measured`: of its own evidence, and where
   * it has none, of the knowledge under it. The class alone: the sources and their dates are the platform's material,
   * which `knowledge.get` has. Null: it names no evidence.
   */
  evidence_class: z.string().nullable(),
  surface: knowledgeSurfaceSchema,
  state: planItemStateSchema,
  confidence: z.enum(['low', 'medium', 'high']),
  ...waitingFields,
  campaign: z.strictObject({ id: idSchema, name: z.string(), state: campaignStateSchema }).nullable(),
  audience: z.strictObject({ id: idSchema, name: z.string(), state: audienceStateSchema }).nullable(),
  venue: placeRefSchema.nullable(),
  route: postingRouteSchema.nullable(),
  text_tier: textTierSchema.nullable(),
  runs: itemRunsSchema,
  gate_state: planGateStateSchema,
  /** The day on which the last dated gate opens. */
  blocked_until: dateSchema.nullable(),
  blocked_on: z.string().nullable(),
  gates: z.array(shownGateSchema),
  lead_time_days: count.nullable(),
  /** Minutes of a person's time: each week for a weekly item, and otherwise once. */
  effort_minutes: count,
  is_weekly: z.boolean(),
  cost_cents: count.nullable(),
  is_within_budget: z.boolean(),
  needs_new_connection: z.boolean(),
  /** Titles of items that have to be done first. `item_id`: the item of this plan with that title. */
  after: z.array(z.strictObject({ title: z.string(), item_id: idSchema.nullable() })),
  facts_needed: z.array(factNeededSchema),
  knowledge_item_ids: z.array(idSchema),
  /** Playbook row key and version cited by this plan item, when derived from a playbook row. */
  playbook_key: z.string().nullable(),
  playbook_row_version: z.int().positive().nullable(),
  lesson_ids: z.array(idSchema),
  tasks: z.strictObject({ total: count, open: count, done: count }),
  proposed: proposedSchema,
  accepted: doneSchema.nullable(),
  /** The reason a person gave, while the item is disputed and also after it was changed. */
  dispute_reason: z.string().nullable(),
  disputed: doneSchema.nullable(),
  /** The chat thread that the dispute opened. */
  thread_id: idSchema.nullable(),
  withdrawn_reason: z.string().nullable(),
  withdrawn: doneSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});
export type PlanItem = z.infer<typeof planItemSchema>;

/** The records that evidence may point at: the names of their tables in the singular. */
export const evidenceRecordKindSchema = z.enum([
  'account',
  'approval',
  'asset',
  'audience',
  'audit',
  'audit_finding',
  'browser_profile',
  'browser_session',
  'budget',
  'campaign',
  'capture_script',
  'connection',
  'draft',
  'fact',
  'handoff',
  'insight',
  'install_path',
  'lead',
  'lead_person',
  'link',
  'mail_thread',
  'mailbox',
  'metric_source',
  'opportunity',
  'org_lesson',
  'page_set',
  'placement',
  'plan',
  'plan_item',
  'product',
  'product_source',
  'prompt_set',
  'reading',
  'revision',
  'run',
  'sample_round',
  'sequence',
  'site_page',
  'standing_approval',
  'store_experiment',
  'store_listing',
  'store_review',
  'task',
  'tracked_query',
  'venue',
  'venue_listing',
]);
export type EvidenceRecordKind = z.infer<typeof evidenceRecordKindSchema>;

/** Dated evidence in the words of whoever proposed the item. */
export const itemEvidenceSchema = z.strictObject({
  what: z.string().trim().min(1).max(1000),
  /** How it is known, such as `measured` or `found by the audit`. */
  class: z.string().trim().min(1).max(100),
  date: dateSchema.nullable().default(null),
  url: z
    .url({ protocol: /^https?$/ })
    .nullable()
    .default(null),
  record: z.strictObject({ kind: evidenceRecordKindSchema, id: idSchema }).nullable().default(null),
});

/** Knowledge that a plan rests on. Its title shows at every level, because a plan of the organization uses it (16 §13.2).
 * Its evidence and its dates are the platform's own material, and `knowledge.get` has them at the level of the caller
 * (20 §1 names the groups that hold such material, and a plan is none of them). */
export const planKnowledgeSchema = z.strictObject({
  id: idSchema,
  title: z.string(),
  surface: knowledgeSurfaceSchema,
  /** It no longer holds. The item is withdrawn or proposed again without it (21 §3). */
  is_retired: z.boolean(),
  /** The organization said that it does not use it, after the item was proposed. */
  is_vetoed: z.boolean(),
  /** True when the knowledge item is overdue for verification. */
  is_stale: z.boolean(),
  /** Items of this plan that rest on it, without those that were disputed or withdrawn. */
  items: count,
});

const alternativeSchema = z.strictObject({ what: z.string(), why: z.string() });

/** The whole decision record. Chapter 08 section 2, chapter 18a section 9.3. */
export const planItemFullSchema = planItemSchema.extend({
  reasoning: z.string(),
  evidence: z.array(itemEvidenceSchema.required()),
  rejected_alternatives: z.array(alternativeSchema),
  expected_effect: z.string().nullable(),
  risk: z.string().nullable(),
  /** What it causes first, before any number moves. */
  mechanism: z.string(),
  how_we_will_know: z.string(),
  knowledge: z.array(planKnowledgeSchema),
  lessons: z.array(z.strictObject({ id: idSchema, statement: z.string(), state: lessonStateSchema })),
  /** The newest first, 100 at the most. `task.list` has them all. */
  task_list: z.array(taskListedSchema),
  done_at: timestampSchema.nullable(),
  /** What the proof showed. */
  proof: z.string().nullable(),
});
export type PlanItemFull = z.infer<typeof planItemFullSchema>;

/* ------------------------------------------------------------------------------------------------------ */
/* A plan and its versions                                                                                */
/* ------------------------------------------------------------------------------------------------------ */

export const planChangeSchema = z.strictObject({
  item_id: idSchema,
  title: z.string(),
  change: z.enum(['proposed', 'revised', 'withdrawn']),
});
export type PlanChange = z.infer<typeof planChangeSchema>;

export const planVersionSchema = z.strictObject({
  version: z.int().positive(),
  /** Who made it, and when it was begun. */
  made: doneSchema.extend({ run_id: idSchema.nullable() }),
  /** "3 items proposed, 1 revised". */
  change_summary: z.string().nullable(),
  /** In the order they were done. */
  changes: z.array(planChangeSchema),
});

/** A tactic that was considered and not proposed. Proposing an item with this title takes it off the list. */
export const leftOutTacticSchema = z.strictObject({
  what: z.string().trim().min(1).max(300),
  why: z.string().trim().min(1).max(1000),
});

/* ------------------------------------------------------------------------------------------------------ */
/* What a proposal takes                                                                                  */
/* ------------------------------------------------------------------------------------------------------ */

const long = z.string().trim().max(4000);

const itemInput = {
  title: z.string().trim().min(1).max(300),
  /** What is done, in one paragraph. */
  detail: long.min(1),
  surface: knowledgeSurfaceSchema,
  reasoning: long.min(1),
  confidence: z.enum(['low', 'medium', 'high']),
};

const optionalItemInput = {
  campaign_id: idSchema.nullable().optional(),
  /** Left out: that of the campaign. */
  audience_id: idSchema.nullable().optional(),
  venue_id: idSchema.nullable().optional(),
  route: postingRouteSchema.nullable().optional(),
  text_tier: textTierSchema.nullable().optional(),
  evidence: z.array(itemEvidenceSchema).max(50).optional(),
  rejected_alternatives: z
    .array(z.strictObject({ what: z.string().trim().min(1).max(500), why: z.string().trim().max(1000) }))
    .max(20)
    .optional(),
  expected_effect: long.nullable().optional(),
  risk: long.nullable().optional(),
  facts_needed: z
    .array(
      z.strictObject({
        question: z.string().trim().min(1).max(500),
        /** The fact that would answer it, where it is on the sheet already. */
        fact_id: idSchema.optional(),
      }),
    )
    .max(20)
    .optional(),
  mechanism: long.optional(),
  how_we_will_know: long.optional(),
  effort_minutes: z.int().min(0).max(10_080).optional(),
  /** Left out for a new item: whether the playbook's row that it rests on is a weekly one. */
  is_weekly: z.boolean().optional(),
  lead_time_days: z.int().min(0).max(730).nullable().optional(),
  /**
   * `by_hand`: a person does it, and may leave it. `yes_each`: no standing approval lets it out. Null: by what is
   * approved.
   */
  runs_how: z.enum(['yes_each', 'by_hand']).nullable().optional(),
  /**
   * Left out: read from the route, the surface, the tier and the place, where they leave one kind alone. Say it for a post
   * or a reply by the API, and for a change of a listing or an answer to a review: nothing else tells them apart.
   */
  standing_kind: standingKindSchema.nullable().optional(),
  cost_cents: count.nullable().optional(),
  needs_new_connection: z.boolean().optional(),
  /**
   * A gate that a task will check, or one in words with what opens it: a day (2027-02-01) or something else.
   */
  gates: z
    .array(
      z.union([
        gateInputSchema,
        z.strictObject({
          gate: z.string().trim().min(1).max(500),
          opens: z.string().trim().max(500).default(''),
        }),
      ]),
    )
    .max(20)
    .optional(),
  knowledge_item_ids: z.array(idSchema).max(50).optional(),
  lesson_ids: z.array(idSchema).max(50).optional(),
  /** Titles of items that have to be done first. */
  after: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  /** The Planner's run whose result this is. Only the platform's agents name one. */
  run_id: idSchema.nullable().optional(),
  /** Every tactic that this version of the plan considered and did not propose. Left out: the list stays. */
  left_out: z.array(leftOutTacticSchema).max(100).optional(),
};

export default mainContracts('plan', {
  'plan.get': operation({
    input: z.strictObject({
      product_id: idSchema,
      states: z.array(planItemStateSchema).min(1).optional(),
      surface: knowledgeSurfaceSchema.optional(),
    }),
    output: z.strictObject({
      product_id: idSchema,
      product_state: productStateSchema,
      /** Null: no plan was made yet, and `no_plan` says why. */
      plan: planVersionSchema.extend({ id: idSchema }).nullable(),
      /**
       *   planning        the Planner's run is at work, or the audits before it are
       *   not_learned     the sources of the product were not read yet
       *   profile_waits   the profile waits for the person
       *   not_started     nothing stands in its way, and no run was started
       *   archived        the product is archived
       */
      no_plan: z.enum(['planning', 'not_learned', 'profile_waits', 'not_started', 'archived']).nullable(),
      /** The product or the organization's agents are paused, so nothing is planned and no default is taken. */
      is_paused: z.boolean(),
      /** The newest run of the Planner for this product. */
      planner_run: z
        .strictObject({
          id: idSchema,
          state: runStateSchema,
          /** Why it failed or stopped. */
          state_reason: z.string().nullable(),
          created_at: timestampSchema,
          ended_at: timestampSchema.nullable(),
        })
        .nullable(),
      /** Active and recent runs from the current planning round (auditors, researcher, planner). */
      planning_runs: z
        .array(
          z.strictObject({
            id: idSchema,
            agent_type: z.string(),
            agent_name: z.string(),
            target_label: z.string().nullable().optional(),
            result_summary: z.string().nullable().optional(),
            highlights: z.array(z.string()).optional(),
            state: runStateSchema,
            state_reason: z.string().nullable(),
            steps_used: count,
            max_steps: count,
            cost_micros: microsSchema,
            budget_micros: microsSchema,
            active_ms: count,
            created_at: timestampSchema,
            started_at: timestampSchema.nullable(),
            ended_at: timestampSchema.nullable(),
            steps: z.array(
              z.strictObject({
                seq: z.int(),
                kind: z.enum(['model_call', 'tool_call', 'handoff', 'wait']),
                state: runStepStateSchema,
                name: z.string(),
                operation: z.string().nullable(),
                task: z.string().nullable(),
                summary: z.string().nullable(),
                duration_ms: z.int().nullable(),
                cost_micros: microsSchema,
                is_error: z.boolean().optional(),
              }),
            ),
          }),
        )
        .optional(),
      /** Every item that is not withdrawn, by surface in the order of the engines and then the oldest first. */
      items: z.array(planItemSchema),
      /** Withdrawn items, the newest first, 50 at the most. */
      earlier_items: z.array(planItemSchema),
      /** Over the whole plan, whatever the filters. The states are those of an item. */
      counts: z.strictObject({
        by_state: z.record(planItemStateSchema, count),
        by_surface: z.array(z.strictObject({ surface: knowledgeSurfaceSchema, total: count, done: count })),
      }),
      /** What the open items take together: those that are proposed, accepted or running. */
      totals: z.strictObject({
        weekly_minutes: count,
        once_minutes: count,
        /** Of both, what a person does by their own hand, which is optional. */
        by_hand_minutes: count,
        cost_cents: count,
      }),
      left_out: z.array(leftOutTacticSchema),
      /** The knowledge behind the plan, that behind the most items first. */
      rests_on: z.array(planKnowledgeSchema),
    }),
  }),

  'plan.version_list': operation({
    /** The newest first, from the one before the current. */
    input: z.strictObject({ ...pageFields, product_id: idSchema }),
    output: pageOf(planVersionSchema),
  }),

  'plan.item_get': operation({
    input: z.strictObject({ item_id: idSchema }),
    output: planItemFullSchema,
  }),

  /**
   * An item that is in the plan already, word for word, for the same place, audience, campaign and route, and still open,
   * is answered as it is. One that a person disputed is refused, also after the item was changed.
   */
  'plan.item_propose': operation({
    input: z.strictObject({ product_id: idSchema, ...itemInput, ...optionalItemInput }),
    output: planItemFullSchema,
  }),

  /** What is left out stays as it is. */
  'plan.item_revise': operation({
    input: z.strictObject({
      item_id: idSchema,
      ...z.strictObject(itemInput).partial().shape,
      ...optionalItemInput,
    }),
    output: planItemFullSchema,
  }),

  /** One that is proposed, or that was disputed and is taken after all. Its tasks that the dispute held go on. */
  'plan.item_accept': operation({
    input: z
      .strictObject({
        item_id: idSchema.optional(),
        /** The same id under the name that a decision by default gives it (21 section 26). */
        id: idSchema.optional(),
      })
      .refine((input) => (input.item_id === undefined) !== (input.id === undefined), {
        path: ['item_id'],
        error: 'Give item_id',
      }),
    output: planItemFullSchema,
  }),

  /** Its open tasks are held and its requests withdrawn. `thread_id` is the chat with the supervisor about it. */
  'plan.item_dispute': operation({
    input: z.strictObject({ item_id: idSchema, reason: z.string().trim().min(1, 'Say why').max(4000) }),
    output: planItemFullSchema,
  }),

  'plan.item_withdraw': operation({
    input: z.strictObject({ item_id: idSchema, reason: z.string().trim().min(1, 'Say why').max(4000) }),
    output: planItemFullSchema,
  }),

  'plan.item_close': operation({
    input: z.strictObject({
      item_id: idSchema,
      /** What the proof showed: what was read, and what it said. */
      proof: z.string().trim().min(1, 'Say what the proof showed').max(4000),
    }),
    output: planItemFullSchema,
  }),

  'plan.replan': operation({
    input: z.strictObject({
      product_id: idSchema,
      /** One item that is proposed or disputed. Left out: the whole plan. */
      item_id: idSchema.optional(),
    }),
    output: z.strictObject({
      product_id: idSchema,
      item_id: idSchema.nullable(),
      /** The run of the Planner. Its proposals wait for an answer like the first ones. */
      run_id: idSchema,
      state: runStateSchema,
      budget_micros: microsSchema,
      /** The Planner was at work on this already, and no second run was started. */
      was_running: z.boolean(),
    }),
  }),
});
