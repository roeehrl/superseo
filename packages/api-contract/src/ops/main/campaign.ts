/** `campaign` of the main registry: Campaigns: one product, one audience */
import { z } from 'zod';
import { postingRouteSchema, textTierSchema } from '../../manifest/guardrails.ts';
import { campaignStateSchema } from '../../manifest/machines/campaign.ts';
import { planItemStateSchema } from '../../manifest/machines/plan_item.ts';
import { revisionStateSchema } from '../../manifest/machines/revision.ts';
import { taskStateSchema } from '../../manifest/machines/task.ts';
import { standingKindSchema } from '../../manifest/standing-kinds.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { pageFields, pageOf } from '../fields.ts';
import { audienceSchema } from './audience.ts';
import { budgetSchema } from './budget.ts';
import { doneSchema, proposedSchema, waitingFields } from './plan.ts';
import { languageSchema, placeRefSchema, taskRouteSchema } from './task.ts';
import { venuePacingSchema } from './venue.ts';

const count = z.int().nonnegative();

export const campaignKindSchema = z.enum(['ongoing', 'launch']);

/** What a campaign brought so far. A number that cannot be known is null with its reason, and never a zero. */
export const campaignResultsSchema = z.strictObject({
  placements: count,
  placements_live: count,
  clicks: z.strictObject({
    /** Over the placements whose clicks are counted. */
    value: count.nullable(),
    /** Null: some are counted. */
    why_none: z.enum(['no_placement', 'no_link', 'not_connected']).nullable(),
    /** Placements that are not in the number, because nothing counts their clicks. */
    not_counted: count,
  }),
  /** People who answered a placement. */
  conversations: count,
  /** The day of the first task that is still to do. For a campaign with no placement yet. */
  first_due_on: dateSchema.nullable(),
});

export const campaignSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  name: z.string(),
  /** The word that its tagged links carry. */
  short_name: z.string().nullable(),
  kind: campaignKindSchema,
  state: campaignStateSchema,
  ...waitingFields,
  audience: audienceSchema.pick({ id: true, name: true, state: true }),
  /** The places it uses. */
  venues: z.array(placeRefSchema),
  /** The email sequence of this campaign when it has exactly one. Null: none, or more than one. */
  sequence_id: idSchema.nullable(),
  tasks: z.strictObject({
    total: count,
    open: count,
    done: count,
    /** Of the open ones, those that wait for a person. */
    needs_person: count,
  }),
  /** The next dated task. */
  next_step: z
    .strictObject({
      task_id: idSchema,
      title: z.string(),
      due_date: dateSchema,
      state: taskStateSchema,
      route: taskRouteSchema.nullable(),
    })
    .nullable(),
  results: campaignResultsSchema,
  /** Revisions that wait for an answer. */
  revisions_open: count,
  proposed: proposedSchema,
  confirmed: doneSchema.nullable(),
  paused: doneSchema.nullable(),
  finished_at: timestampSchema.nullable(),
  discarded: doneSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});
export type Campaign = z.infer<typeof campaignSchema>;

/** A place as the campaign uses it. Chapter 18a section 9.4. */
export const campaignVenueSchema = z.strictObject({
  venue: placeRefSchema,
  /** Null: no account is used there, such as in a place where a person posts by hand. */
  account: z
    .strictObject({
      id: idSchema,
      handle: z.string(),
      label: z.string(),
      is_paused: z.boolean(),
      is_removed: z.boolean(),
    })
    .nullable(),
  /** As they hold for the organization. */
  route: postingRouteSchema,
  text_tier: textTierSchema,
  pacing: venuePacingSchema,
  /** The organization paused the place. */
  is_paused: z.boolean(),
  /** What the campaign needs to post there is connected. */
  is_connected: z.boolean(),
  /** The last change of the place's rules since the campaign began. */
  rules_changed_at: timestampSchema.nullable(),
  /** Of this campaign. */
  placements: count,
  /** Those in force for this place and this campaign, the first to end first. */
  standing_approvals: z.array(
    z.strictObject({ id: idSchema, kind: standingKindSchema, ends_at: timestampSchema }),
  ),
});

export const campaignFullSchema = campaignSchema.omit({ venues: true, audience: true }).extend({
  /** What it is about, for every agent that works for it. */
  brief: z.string(),
  /** The language of its texts. Null: that of the product. */
  language: z.string().nullable(),
  /** The outcome that makes a lead of it won. */
  goal: z.string().nullable(),
  audience: audienceSchema,
  venues: z.array(campaignVenueSchema),
  /** Its tasks by their state. A state without one is left out. */
  tasks_by_state: z.partialRecord(taskStateSchema, count),
  plan_items: z.array(z.strictObject({ id: idSchema, title: z.string(), state: planItemStateSchema })),
  /** The newest first, 20 at the most. `revision.list` has them all. */
  revisions: z.array(z.strictObject({ id: idSchema, subject: z.string(), state: revisionStateSchema })),
  budget: z.strictObject({
    /** The budgets of the campaign itself. Empty: those of the product and the organization hold alone. */
    budgets: z.array(budgetSchema),
    /** What its model calls cost since it began. */
    spent_micros: microsSchema,
    /** The runs that worked for it. */
    runs: count,
  }),
});
export type CampaignFull = z.infer<typeof campaignFullSchema>;

export default mainContracts('campaign', {
  'campaign.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: the campaigns of every product. */
      product_id: idSchema.optional(),
      audience_id: idSchema.optional(),
      states: z.array(campaignStateSchema).min(1).optional(),
    }),
    /** The newest first. */
    output: pageOf(campaignSchema),
  }),

  'campaign.get': operation({
    input: z.strictObject({ campaign_id: idSchema }),
    output: campaignFullSchema,
  }),

  /**
   * A new campaign: `product_id` and `name`. Or a change of the one that `campaign_id` names, where a field that is
   * left out stays as it is.
   */
  'campaign.save': operation({
    input: z
      .strictObject({
        campaign_id: idSchema.optional(),
        product_id: idSchema.optional(),
        /** Left out for a new one: the audience of the product that has no open campaign, where there is one such. */
        audience_id: idSchema.optional(),
        name: z.string().trim().min(1).max(200).optional(),
        /** The word that its tagged links carry. Left out for a new one: made of the name. */
        short_name: z
          .string()
          .trim()
          .max(60)
          .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Small letters, digits and single hyphens')
          .optional(),
        kind: campaignKindSchema.optional(),
        brief: z.string().trim().max(20_000).optional(),
        language: languageSchema.nullable().optional(),
        goal: z.string().trim().min(1).max(1000).nullable().optional(),
        /** All of its places, each with the account that is used there. */
        venues: z
          .array(z.strictObject({ venue_id: idSchema, account_id: idSchema.nullable().default(null) }))
          .max(50)
          .optional(),
        /** Items of the plan that become part of it. An agent adds those that were agreed to one that has begun. */
        plan_item_ids: z.array(idSchema).max(50).optional(),
        /**
         * The accepted revision that this change applies. The tasks that the revision adds and drops are changed
         * before, because the revision is `applied` with this call. Or one that a person undid: named alone, the
         * campaign says again what it said before the revision was applied.
         */
        revision_id: idSchema.optional(),
        /**
         * Why the accepted revision could not be applied. Nothing changes: it stays accepted with this reason, and a task
         * asks a person.
         */
        not_applied_reason: z.string().trim().min(1).max(2000).optional(),
        /** The run that proposes it. Only the platform's agents name one. */
        run_id: idSchema.nullable().optional(),
      })
      .refine((input) => input.campaign_id !== undefined || input.product_id !== undefined, {
        path: ['product_id'],
        error: 'A new campaign needs its product',
      })
      .refine((input) => input.campaign_id !== undefined || input.name !== undefined, {
        path: ['name'],
        error: 'A new campaign needs a name',
      })
      .refine((input) => input.not_applied_reason === undefined || input.revision_id !== undefined, {
        path: ['revision_id'],
        error: 'Name the revision that could not be applied',
      }),
    output: campaignFullSchema,
  }),

  'campaign.confirm': operation({
    input: z
      .strictObject({
        campaign_id: idSchema.optional(),
        /** The same id under the name that a decision by default gives it (21 section 26). */
        id: idSchema.optional(),
      })
      .refine((input) => (input.campaign_id === undefined) !== (input.id === undefined), {
        path: ['campaign_id'],
        error: 'Give campaign_id',
      }),
    output: campaignFullSchema,
  }),

  'campaign.pause': operation({
    input: z.strictObject({ campaign_id: idSchema }),
    output: campaignFullSchema.extend({
      /** What waits now because of it. Zero for a campaign that was paused before. */
      held: z.strictObject({ tasks: count, sequences: count }),
    }),
  }),

  'campaign.resume': operation({
    input: z.strictObject({ campaign_id: idSchema }),
    output: campaignFullSchema.extend({
      /** What the pause held and goes on. What waits for something else goes on waiting. */
      released: z.strictObject({
        tasks: count,
        sequences: count,
        /** Those that cannot go on as they were approved, each with the reason. */
        still_paused: z.array(z.strictObject({ id: idSchema, name: z.string(), why: z.string() })),
      }),
    }),
  }),

  /** What is still open is cancelled. */
  'campaign.finish': operation({
    input: z.strictObject({ campaign_id: idSchema }),
    output: campaignFullSchema,
  }),

  'campaign.discard': operation({
    input: z.strictObject({
      campaign_id: idSchema,
      /** The open revision that proposes the discard. It is accepted with it. */
      revision_id: idSchema.optional(),
    }),
    output: campaignFullSchema,
  }),
});
