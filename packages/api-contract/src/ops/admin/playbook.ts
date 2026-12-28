/**
 * `playbook` of the admin registry: The six product-type playbooks. Chapter 16 section 11.3, chapter 08 section 1,
 * chapter 18b section 5.11, the states of chapter 21 section 25.
 */
import { z } from 'zod';
import { playbookVersionStateSchema } from '../../manifest/machines/playbook_version.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { typedReasonSchema } from '../fields.ts';
import {
  comparisonGateSchema,
  comparisonRefSchema,
  playbookTypeSchema,
  playbookVersionRefSchema,
} from './evaluation.ts';
import { shadowRunSchema } from './model.ts';

const count = z.int().nonnegative();

/** One rule of the instruction layer, as its version left it. */
export const playbookItemSchema = z.strictObject({
  id: z.string(),
  /** The version of the item, which goes up when it is rewritten. */
  version: z.int().positive(),
  text: z.string(),
  /** Where it came from. */
  source: z.string().nullable(),
});

/** One row of the catalog: a tactic of the shared knowledge, with the version it had. */
export const playbookRowSchema = z.strictObject({
  knowledge_item_id: idSchema,
  /** The stable name of the row, such as `store.test`. */
  key: z.string().nullable(),
  title: z.string(),
  version: z.int().positive(),
  /** The version that the shared knowledge has now. A later one came after this playbook version was saved. */
  current_version: z.int().positive(),
  phase: z.enum(['before_launch', 'launch', 'weekly']).nullable(),
  route: z.enum(['api', 'browser', 'by_hand', 'pull_request']).nullable(),
  text_tier: z.enum(['brief_only', 'assisted_draft', 'draft_ok']).nullable(),
  state: z.enum(['live', 'due', 'retired']),
  /** The proposal of the learning ledger that made this version of the row. */
  proposal_id: idSchema.nullable(),
});

const changeCountsSchema = z.strictObject({ added: count, rewritten: count, retired: count, same: count });

export const playbookVersionSchema = z.strictObject({
  id: idSchema,
  product_type: playbookTypeSchema,
  version: z.int().positive(),
  state: playbookVersionStateSchema,
  /** What it changes and why. */
  note: z.string(),
  /** What an organization reads of it that may see summaries and no more. */
  summary: z.string(),
  items: count,
  rows: count,
  /** What `changes` counts against: the version that served before it, or the live one for one that never served. */
  compared_with: z.int().positive().nullable(),
  changes: z.strictObject({ items: changeCountsSchema, rows: changeCountsSchema }),
  saved_by: z.string().nullable(),
  created_at: timestampSchema,
  promoted_at: timestampSchema.nullable(),
  promoted_by: z.string().nullable(),
  retired_at: timestampSchema.nullable(),
  /** The comparison it stands on, and whether it opens the gate. */
  gate: comparisonGateSchema,
  /** The owner's reason for a version that went live without a won comparison. */
  override: z
    .strictObject({
      reason: z.string(),
      /** True until a run about this version passes: it is shown as "not evaluated". */
      is_not_evaluated: z.boolean(),
    })
    .nullable(),
  /** The shadow run it is in. */
  shadow_run_id: idSchema.nullable(),
  shadow_ends_at: timestampSchema.nullable(),
  /** The live version is watched for 28 days. Null for any other, and after that. */
  watched_until: timestampSchema.nullable(),
  /** The version that `playbook.rollback` returns to. Null for one that is not live. */
  rolls_back_to: z.int().positive().nullable(),
});

const changeWordSchema = z.enum(['same', 'added', 'rewritten']);

/** `count` of `of`: small numbers, which say little on their own (15 section 11). */
const watchCountSchema = z.strictObject({ count, of: count });
const watchedSchema = z.strictObject({
  from: dateSchema,
  until: dateSchema,
  /** Texts that the Reviewer sent back, of those written. */
  sent_back: watchCountSchema,
  /** Texts that a person wrote again, of those written. */
  rewritten: watchCountSchema,
  /** Checks that flagged something, over the texts written: it can be more than one for a text. */
  checks_flagged: watchCountSchema,
});

const itemChangeSchema = z.discriminatedUnion('do', [
  z.strictObject({
    do: z.literal('add'),
    text: z.string().trim().min(3).max(2000),
    source: z.string().trim().min(1).max(500),
    /** The id of the item it stands after. Left out: at the end. */
    after: z.string().min(1).optional(),
  }),
  z.strictObject({
    do: z.literal('rewrite'),
    id: z.string().min(1),
    text: z.string().trim().min(3).max(2000),
    /** Why it says something else now. Left out: the source it had. */
    source: z.string().trim().min(1).max(500).optional(),
  }),
  z.strictObject({ do: z.literal('retire'), id: z.string().min(1) }),
]);

const rowChangeSchema = z.discriminatedUnion('do', [
  z.strictObject({
    /** Adds the row, or takes another version of it. */
    do: z.literal('set'),
    knowledge_item_id: idSchema,
    /** Left out: the version that the shared knowledge has now. */
    version: z.int().positive().optional(),
  }),
  z.strictObject({ do: z.literal('retire'), knowledge_item_id: idSchema }),
]);

const showsVersion = {
  result: {
    screen: 'AdminInstructions',
    params: { playbook: 'input.product_type', version: 'data.version' },
  },
} as const;
const showsPlaybook = {
  result: { screen: 'AdminInstructions', params: { playbook: 'input.product_type' } },
} as const;
const showsShadow = {
  result: { screen: 'AdminEvaluations', params: { task: 'data.task', shadow: 'data.id' } },
} as const;

const movedSchema = z.strictObject({
  version: playbookVersionSchema,
  /** The version whose place it took. */
  replaced: playbookVersionRefSchema.nullable(),
  /** The shadow runs that ended, because the version they were held against serves no more. */
  ended_shadow_run_ids: z.array(idSchema),
  /** The proposals of the learning ledger that were rolled back with the version. */
  rolled_back_proposal_ids: z.array(idSchema),
});

export default adminContracts('playbook', {
  'playbook.list': operation({
    input: z.strictObject({ product_type: playbookTypeSchema.optional() }),
    output: z.strictObject({
      playbooks: z.array(
        z.strictObject({
          product_type: playbookTypeSchema,
          /** How many products of all organizations read it. */
          products: count,
          /** True for browser_extension, desktop_plugin, or appliance until a product of that type is registered. */
          is_untried: z.boolean(),
          live_version: z.int().positive().nullable(),
          /** Versions with a won comparison that wait for a person to promote them. */
          waiting: z.array(z.int().positive()),
          /** The newest first. */
          versions: z.array(playbookVersionSchema),
        }),
      ),
    }),
    show: { result: { screen: 'AdminInstructions', params: { playbook: 'input.product_type' } } },
  }),

  'playbook.get': operation({
    input: z.strictObject({
      product_type: playbookTypeSchema,
      /** Left out: the live one, or the newest where none is live. */
      version: z.int().positive().optional(),
      /** The version to read it against. Left out: as `compared_with` says. */
      compare: z.int().positive().optional(),
    }),
    output: playbookVersionSchema.extend({
      layer: z.array(
        playbookItemSchema.extend({
          change: changeWordSchema,
          /** What it said before it was rewritten. */
          before: z.string().nullable(),
        }),
      ),
      layer_retired: z.array(playbookItemSchema),
      catalog: z.array(
        playbookRowSchema.extend({
          change: changeWordSchema,
          before_version: z.int().positive().nullable(),
        }),
      ),
      catalog_retired: z.array(playbookRowSchema),
      /** Every comparison about this version, the newest first. */
      comparisons: z.array(comparisonRefSchema),
      /** The 28 days before the promotion, and the time since. Null for a version that was never live. */
      watch: z
        .strictObject({ before: watchedSchema, since: watchedSchema, has_worsened: z.boolean() })
        .nullable(),
    }),
    show: showsVersion,
  }),

  'playbook.draft_save': operation({
    input: z.strictObject({
      product_type: playbookTypeSchema,
      /**
       * A draft to change further, or a version that lost its comparison. Left out: a new version, which begins as
       * the live one is.
       */
      version: z.int().positive().optional(),
      /** One item at a time: what is not named here stays word for word. */
      items: z.array(itemChangeSchema).max(50).default([]),
      rows: z.array(rowChangeSchema).max(200).default([]),
      /** What an organization reads that may see summaries and no more. */
      summary: z.string().trim().min(3).max(2000).optional(),
      /** What it changes and why. The list of versions shows it. */
      note: typedReasonSchema,
      /** The proposal of the learning ledger that a change of the instruction layer comes from. */
      proposal_id: idSchema.optional(),
    }),
    output: playbookVersionSchema,
    show: showsVersion,
  }),

  'playbook.shadow_start': operation({
    input: z.strictObject({
      ...playbookVersionRefSchema.shape,
      /** The part of the live calls to take. */
      live_share: z.number().min(0.001).max(1).default(0.2),
      /** It ends when it has spent this much of the platform's own budget. */
      cost_ceiling_micros: z.int().positive(),
      /** It ends after so many days. */
      days: z.int().min(1).max(7).default(7),
    }),
    output: shadowRunSchema,
    show: showsShadow,
  }),

  'playbook.shadow_stop': operation({
    input: playbookVersionRefSchema,
    output: shadowRunSchema,
    show: showsShadow,
  }),

  'playbook.promote': operation({
    input: z.strictObject({
      ...playbookVersionRefSchema.shape,
      /** The won comparison it stands on. Left out: the last one of the version. */
      eval_run_id: idSchema.optional(),
      /** Only the owner: why it goes live without a won comparison. A case that must pass has no override. */
      override_reason: typedReasonSchema.optional(),
    }),
    output: movedSchema,
    show: showsPlaybook,
  }),

  'playbook.rollback': operation({
    input: z.strictObject({ product_type: playbookTypeSchema, reason: typedReasonSchema }),
    output: movedSchema,
    show: showsPlaybook,
  }),
});
