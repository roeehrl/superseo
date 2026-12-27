/**
 * `knowledge` of the admin registry: Shared knowledge. Chapter 16 sections 4 to 6 and 10, chapter 18b section 5.12.
 * What organizations have on an item shows as counts, and no answer names one.
 */
import { z } from 'zod';
import { knowledgeItemStateSchema } from '../../manifest/machines/knowledge_item.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import {
  knowledgeChangeSchema,
  knowledgeContentSchema,
  knowledgeFieldChangeSchema,
  knowledgeKindSchema,
  knowledgeRetiredReasonSchema,
  knowledgeSurfaceSchema,
  shownSourceSchema,
} from '../main/knowledge.ts';
import { productTypeSchema } from '../main/product.ts';
import {
  captureUrlSchema,
  itemChangeInProposalSchema,
  knowledgeTouchesSchema,
  openedDraftSchema,
  proposalEvidenceSchema,
  proposalRefSchema,
  proposalRowSchema,
} from './review.ts';

const count = z.int().nonnegative();

const { key, kind, title, summary, surface, product_types } = knowledgeContentSchema.shape;
const { evidence_strength, confidence, verify_every_days, effective_on } = knowledgeContentSchema.shape;

export const adminKnowledgeRowSchema = z.strictObject({
  id: idSchema,
  key,
  version: z.int().positive(),
  state: knowledgeItemStateSchema,
  kind,
  title,
  summary,
  surface,
  product_types,
  evidence_strength,
  confidence,
  effective_on,
  last_verified_at: timestampSchema.nullable(),
  verify_every_days,
  verify_due_at: timestampSchema.nullable(),
  stale: z.boolean(),
  change: knowledgeChangeSchema,
  sources: z.array(shownSourceSchema),
  /** How many versions are kept. */
  versions: count,
  /** Organizations whose results speak for it and against it, each counted once. */
  support: z.strictObject({ supports: count, contradicts: count }),
  /** Organizations that pinned it or vetoed it, for a product or for all. */
  say: z.strictObject({ pinned: count, vetoed: count }),
  touches: knowledgeTouchesSchema,
  /** Proposals about it that nobody has decided. */
  waiting_proposal_ids: z.array(idSchema),
});
export type AdminKnowledgeRow = z.infer<typeof adminKnowledgeRowSchema>;

/** The item whole. What each source says stands in the answer's `outside`. */
export const adminKnowledgeItemSchema = adminKnowledgeRowSchema.extend({
  ...knowledgeContentSchema.shape,
  sources: z.array(shownSourceSchema.extend({ capture_url: captureUrlSchema })),
  created_at: timestampSchema,
  retired: z
    .strictObject({
      at: timestampSchema,
      reason: knowledgeRetiredReasonSchema.nullable(),
      note: z.string().nullable(),
      replaced_by: z.strictObject({ id: idSchema, title: z.string() }).nullable(),
    })
    .nullable(),
  /** The playbooks that serve now and hold it, each with the version of the item that it holds. */
  playbooks: z.array(
    z.strictObject({
      product_type: productTypeSchema,
      version: z.int().positive(),
      item_version: z.int().positive(),
    }),
  ),
});
export type AdminKnowledgeItem = z.infer<typeof adminKnowledgeItemSchema>;

export const knowledgeVersionSchema = z.strictObject({
  id: idSchema,
  version: z.int().positive(),
  at: timestampSchema,
  is_current: z.boolean(),
  changes: z.array(knowledgeFieldChangeSchema),
  /** The item as this version left it, which is what a rollback restores. */
  content: knowledgeContentSchema.partial(),
  sources: z.array(shownSourceSchema),
  /** Null for the seed. */
  proposal: proposalRefSchema.nullable(),
});

const showsItem = {
  result: { screen: 'AdminKnowledge', params: { item: 'input.knowledge_item_id' } },
} as const;

export default adminContracts('knowledge', {
  /** The newest change first. */
  'knowledge.list': operation({
    input: z.strictObject({
      ...pageFields,
      surface: knowledgeSurfaceSchema.optional(),
      product_type: productTypeSchema.optional(),
      kind: knowledgeKindSchema.optional(),
      /** Left out: the ones in use. */
      states: z.array(knowledgeItemStateSchema).min(1).optional(),
      changed_since: timestampSchema.optional(),
      /** True: only what is past the day it had to be verified again. */
      stale: z.boolean().default(false),
      /** Words in the title, the summary, the statement or the key. */
      q: z.string().trim().min(1).max(200).optional(),
    }),
    output: pageOf(adminKnowledgeRowSchema).extend({
      /** Over all items in use, whatever the filters. An item for several types counts in each. */
      numbers: z.strictObject({
        total: count,
        stale: count,
        by_surface: z.record(knowledgeSurfaceSchema, count),
        by_product_type: z.record(productTypeSchema, count),
      }),
    }),
    show: { result: { screen: 'AdminKnowledge', params: {} } },
  }),

  'knowledge.get': operation({
    input: z.strictObject({ knowledge_item_id: idSchema }),
    output: adminKnowledgeItemSchema,
    show: showsItem,
  }),

  /** The newest version first. */
  'knowledge.history': operation({
    input: z.strictObject({ ...pageFields, knowledge_item_id: idSchema }),
    output: pageOf(knowledgeVersionSchema),
    show: showsItem,
  }),

  /**
   * One change at a time: one item to add, one to edit, or one to retire. A merge is the edit of the item that stays
   * with the others retired into it, and an item that is added may take the place of the ones retired with it.
   */
  'knowledge.propose': operation({
    input: z.strictObject({
      changes: z.array(itemChangeInProposalSchema).min(1).max(10),
      /** Why, for whoever reviews it. */
      note: z.string().trim().min(3).max(2000),
      /** What speaks against it, and what was not tested. */
      weakened_by: z.string().trim().max(2000).default(''),
      /** The pages that were read for it. */
      evidence: z.array(proposalEvidenceSchema).max(20).default([]),
    }),
    output: proposalRowSchema,
    show: { result: { screen: 'AdminKnowledge', params: { proposal: 'data.id' } } },
  }),

  'knowledge.retire_now': operation({
    input: z.strictObject({
      knowledge_item_id: idSchema,
      /** What happened: a rule or an API changed, or the day of a change that was announced came. */
      because: knowledgeRetiredReasonSchema
        .extract(['rule_changed', 'dated_change_arrived'])
        .default('rule_changed'),
      /** Shown with the item from then on, also to organizations. */
      reason: typedReasonSchema,
      /** The item to use in its place. */
      replaced_by: idSchema.optional(),
    }),
    output: adminKnowledgeItemSchema.extend({
      /** Drafts of the playbooks that hold it, without it. */
      playbook_drafts: z.array(openedDraftSchema),
    }),
    show: showsItem,
  }),
});
