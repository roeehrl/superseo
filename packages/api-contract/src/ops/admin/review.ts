/**
 * `review` of the admin registry: The knowledge review queue. Chapter 16 section 10, chapter 18b section 5.12, the
 * states of chapter 21 section 21. The first part is what a row of `learning_proposals` holds, for whatever writes
 * one: a research run, a lesson that is shared, and `knowledge.propose`.
 */
import { z } from 'zod';
import { learningProposalStateSchema } from '../../manifest/machines/learning_proposal.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import {
  knowledgeContentSchema,
  knowledgeFieldChangeSchema,
  knowledgeRetiredReasonSchema,
  knowledgeSourceSchema,
  knowledgeSurfaceSchema,
  shownSourceSchema,
} from '../main/knowledge.ts';
import { productTypeSchema } from '../main/product.ts';
import { comparisonGateSchema } from './evaluation.ts';

const count = z.int().nonnegative();

/* ------------------------------------------------------------------------------------------------------ */
/* What a proposal holds                                                                                  */
/* ------------------------------------------------------------------------------------------------------ */

/**
 * One item that a proposal changes. A merge is an `edit` of the item that stays and a `retire` of each other one.
 * "Retire and replace" is a `retire` and the `add` of what takes its place.
 */
export const itemChangeInProposalSchema = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('add'),
    values: knowledgeContentSchema,
    /** Left out: the sources of the proposal's evidence that have an address. */
    sources: z.array(knowledgeSourceSchema).optional(),
  }),
  z.strictObject({
    action: z.literal('edit'),
    knowledge_item_id: idSchema,
    /** The version that the change was written against. */
    based_on_version: z.int().positive(),
    /** Only the fields that change. */
    values: knowledgeContentSchema.partial(),
    /** All the sources it has afterwards. Left out: they stay as they are. */
    sources: z.array(knowledgeSourceSchema).optional(),
  }),
  z.strictObject({
    action: z.literal('retire'),
    knowledge_item_id: idSchema,
    based_on_version: z.int().positive(),
    reason: knowledgeRetiredReasonSchema,
    /** What replaces it: an item, or `added` for the one that this proposal adds. */
    replaced_by: z.union([idSchema, z.literal('added')]).nullable(),
  }),
]);
export type ItemChangeInProposal = z.infer<typeof itemChangeInProposalSchema>;

/** All that leaves an organization of a lesson: a fixed record that names nobody. 16 §9.2. */
export const sharedLessonRecordSchema = z.strictObject({
  claim: z.string().min(3).max(500),
  surface: knowledgeSurfaceSchema,
  product_type: productTypeSchema,
  /** The network only, never the community. */
  place: z.string().nullable(),
  /** A key of the closed list of mechanism checks. */
  mechanism: z.string(),
  direction: z.enum(['helped', 'hurt', 'no_effect']),
  evidence_class: z.enum(['fact', 'measured', 'likely']),
  size: z.enum(['under_10', '10_to_99', '100_to_999', '1000_or_more']),
  held_for: z.enum(['one_reading', 'two_readings', 'three_or_more_readings']),
  /** The item it supports or contradicts, if any. */
  relates_to: idSchema.nullable(),
});

/** `learning_proposals.diff` of a proposal about knowledge. */
export const proposalDiffSchema = z.strictObject({
  changes: z.array(itemChangeInProposalSchema).default([]),
  /** Why, in a few sentences. */
  note: z.string().max(2000).default(''),
  /** What speaks against it, and what was not tested. */
  weakened_by: z.string().max(2000).default(''),
  record: sharedLessonRecordSchema.nullable().default(null),
});
export type ProposalDiff = z.infer<typeof proposalDiffSchema>;

/** One entry of `learning_proposals.evidence`: a page that was read, or what results showed, which has no address. */
export const proposalEvidenceSchema = knowledgeSourceSchema.extend({ url: z.url().nullable() });
export type ProposalEvidence = z.infer<typeof proposalEvidenceSchema>;

/* ------------------------------------------------------------------------------------------------------ */
/* What the queue shows                                                                                   */
/* ------------------------------------------------------------------------------------------------------ */

export const proposalKindSchema = z.enum(['add', 'edit', 'merge', 'retire', 'dated_change', 'lesson_record']);
export const proposalOriginSchema = z.enum(['scan', 'verify', 'watch', 'triggered', 'lesson', 'admin']);
/** Where it came from, as the queue is filtered: research, results, a dated change, or an admin's own edit. */
export const proposalSourceSchema = z.enum(['research', 'results', 'dated', 'admin']);
export type ProposalSource = z.infer<typeof proposalSourceSchema>;

const itemRefSchema = z.strictObject({ id: idSchema, title: z.string(), version: z.int().positive() });

/** A proposal in short. A version of an item names the one behind it. */
export const proposalRefSchema = z.strictObject({
  id: idSchema,
  kind: proposalKindSchema,
  /** `knowledge`, or a layer of the instructions, which is decided on AdminInstructions. */
  target: z.enum(['knowledge', 'instruction', 'playbook']),
  origin: proposalOriginSchema,
  source: proposalSourceSchema,
  state: learningProposalStateSchema,
  /** What it is about, in the words of the item it adds or changes. */
  title: z.string(),
  proposed_at: timestampSchema,
  decided_at: timestampSchema.nullable(),
  decided_by: z.string().nullable(),
  decision_reason: z.string().nullable(),
  rolled_back_at: timestampSchema.nullable(),
  rolled_back_by: z.string().nullable(),
  /** Why it was taken back. */
  rollback_reason: z.string().nullable(),
});
export type ProposalRef = z.infer<typeof proposalRefSchema>;

export const proposalRowSchema = proposalRefSchema.extend({
  /** The item it changes. Null for one that only adds. */
  item: itemRefSchema.nullable(),
  surface: knowledgeSurfaceSchema.nullable(),
  product_types: z.array(productTypeSchema),
  /** From the day it was proposed until now, or until it was decided. */
  waited_hours: count,
  /** The day it expires, while nobody decides it. */
  expires_at: timestampSchema.nullable(),
  evidence: z.strictObject({ sources: count, newest_on: dateSchema.nullable() }),
  /** Whether it changes what agents do, and not only a date or a source: it then has to win a comparison. */
  needs_comparison: z.boolean(),
  comparison_won: z.boolean().nullable(),
  /** What a reviewer asked for, which a Verify run answers. */
  question: z.string().nullable(),
  asked_at: timestampSchema.nullable(),
  /** The version of the item that it made. */
  made_version: z.int().positive().nullable(),
});
export type ProposalRow = z.infer<typeof proposalRowSchema>;

/** The copy of a page as a run read it, for 15 minutes. Null where none was kept, as of a source that a person named. */
export const captureUrlSchema = z.url().nullable();

/** How much rests on the items it changes. Counts, and never an organization's name. */
export const knowledgeTouchesSchema = z.strictObject({
  plan_items: count,
  organizations: count,
  /** Campaigns that run now with such a plan item. */
  campaigns: count,
  lessons: count,
  playbooks: count,
});

export const proposalSchema = proposalRowSchema.extend({
  note: z.string(),
  weakened_by: z.string(),
  /** The difference, one item at a time. */
  changes: z.array(
    z.strictObject({
      action: z.enum(['add', 'edit', 'retire']),
      /** The item as it is now. Null for one that is added. */
      item: itemRefSchema.nullable(),
      /** True: the item got another version after this was written, so the difference is not what it was. */
      is_outdated: z.boolean(),
      fields: z.array(knowledgeFieldChangeSchema),
      /** The sources it has afterwards. Null: they stay as they are. */
      sources: z.array(shownSourceSchema).nullable(),
      retired_reason: knowledgeRetiredReasonSchema.nullable(),
      replaced_by: z.strictObject({ id: idSchema.nullable(), title: z.string() }).nullable(),
    }),
  ),
  record: sharedLessonRecordSchema.nullable(),
  /** What each one says stands in the answer's `outside`, under the name in `quoted_as`. */
  read_sources: z.array(
    shownSourceSchema.extend({ url: z.string().nullable(), capture_url: captureUrlSchema }),
  ),
  touches: knowledgeTouchesSchema,
  proposed_by: z.strictObject({
    by: z.enum(['research_run', 'lesson', 'staff']),
    /** The person of the platform's team. Null for a run and for a lesson, which names nobody. */
    name: z.string().nullable(),
    run_id: idSchema.nullable(),
  }),
  /** How the comparison was graded: by code, by the end state, or by the judge, which is another agent. */
  graded_by: z.array(z.enum(['code', 'end_state', 'judge', 'person'])),
  /** The comparison and whether it opens the gate. Null where none is needed and none was made. */
  gate: comparisonGateSchema.nullable(),
});
export type Proposal = z.infer<typeof proposalSchema>;

/** A draft of a playbook that takes up what was decided: opened for it, or open already. */
export const openedDraftSchema = z.strictObject({
  product_type: productTypeSchema,
  version: z.int().positive(),
});
const carriedOutSchema = proposalRowSchema.extend({
  /** Each of them has a comparison of its own to win before the playbook changes. */
  playbook_drafts: z.array(openedDraftSchema),
});

/** The next run of the Researcher that the platform's clock starts. 16 §5.4. */
const nextResearchSchema = z
  .strictObject({
    kind: z.enum(['scan', 'verify', 'watch']),
    at: timestampSchema,
    /** The item that a Verify or a Watch reads about. Null for a Scan. */
    item: itemRefSchema.nullable(),
    /** What a Scan reads that day. Empty for the others. */
    scans: z.array(z.strictObject({ product_type: productTypeSchema, surface: knowledgeSurfaceSchema })),
  })
  .nullable();
export type NextResearch = z.infer<typeof nextResearchSchema>;

const bySource = z.strictObject({ research: count, results: count, dated: count, admin: count });
const showsProposal = {
  result: { screen: 'AdminKnowledge', params: { proposal: 'input.proposal_id' } },
} as const;

export default adminContracts('review', {
  'review.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** `waiting`: the queue, the longest waiting first. `decided`: what was decided or expired, the newest first. */
      view: z.enum(['waiting', 'decided']).default('waiting'),
      source: proposalSourceSchema.optional(),
      knowledge_item_id: idSchema.optional(),
    }),
    output: pageOf(proposalRowSchema).extend({
      /** What waits, whatever the filters. */
      waiting: bySource.extend({ all: count }),
      /** The last 28 days. */
      decided: z.strictObject({ approved: count, rejected: count, rolled_back: count }),
      /** When the next scheduled run of the research is due. */
      next_research: nextResearchSchema,
    }),
    show: { result: { screen: 'AdminKnowledge', params: {} } },
  }),

  'review.get': operation({
    input: z.strictObject({ proposal_id: idSchema }),
    output: proposalSchema,
    show: showsProposal,
  }),

  'review.ask': operation({
    input: z.strictObject({
      proposal_id: idSchema,
      /** What the Verify run is to find out. */
      question: typedReasonSchema,
    }),
    output: proposalRowSchema,
    show: showsProposal,
  }),

  'review.approve': operation({
    input: z.strictObject({
      proposal_id: idSchema,
      /** The won comparison it stands on. Left out: the last one of the proposal. */
      eval_run_id: idSchema.optional(),
      reason: typedReasonSchema.optional(),
      /** Only the owner: why it goes live without a won comparison. A case that must pass has no override. */
      override_reason: typedReasonSchema.optional(),
    }),
    output: carriedOutSchema,
    show: showsProposal,
  }),

  /** Also for a proposal about a layer of the instructions, which no other operation closes. */
  'review.reject': operation({
    input: z.strictObject({ proposal_id: idSchema, reason: typedReasonSchema }),
    output: proposalRowSchema,
    show: showsProposal,
  }),

  /** What was decided about the items since then stays. */
  'review.rollback': operation({
    input: z.strictObject({ proposal_id: idSchema, reason: typedReasonSchema }),
    output: carriedOutSchema,
    show: showsProposal,
  }),
});
