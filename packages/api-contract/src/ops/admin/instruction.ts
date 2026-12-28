/**
 * `instruction` of the admin registry: The platform's instruction layers, the locked safety layers and the base of
 * each role. The playbooks are the group `playbook`. Chapter 16 sections 3 and 8, chapter 18b section 5.11, chapter
 * 22 section 1.3.
 */
import { z } from 'zod';
import { agentTypeKeys, agentTypeSchema } from '../../manifest/agents.ts';
import { instructionVersionStateSchema } from '../../manifest/machines/instruction_version.ts';
import { modelTaskSchema } from '../../manifest/model-tasks.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { typedReasonSchema } from '../fields.ts';
import { comparisonGateSchema, comparisonRefSchema } from './evaluation.ts';

const count = z.int().nonnegative();

/**
 * `safety.all` is read by every agent, `safety.drafter` by one type, and `base.drafter` is how that type works. The
 * ids of the rules begin with it.
 */
export const platformLayerKeys = [
  'safety.all',
  ...agentTypeKeys.map((type) => `safety.${type}` as const),
  ...agentTypeKeys.map((type) => `base.${type}` as const),
] as const;
export const platformLayerKeySchema = z.enum(platformLayerKeys);
export type PlatformLayerKey = z.infer<typeof platformLayerKeySchema>;

export const platformItemSchema = z.strictObject({
  id: z.string(),
  /** The version of the rule, which goes up when it is rewritten. */
  version: z.int().positive(),
  text: z.string(),
  source: z.string().nullable(),
});

/**
 * Whether a version may go live: the suite of every task that reads the layer passed, one of them was won, and a base
 * ran beside the live version on real requests (16 section 11, 26 section 7.4). `comparison` is the last run of all.
 */
export const platformGateSchema = comparisonGateSchema.extend({
  /** One for each task that reads the layer, with the newest run about this exact version. */
  suites: z.array(
    z.strictObject({
      task: modelTaskSchema,
      is_met: z.boolean(),
      why: z.string().nullable(),
      can_be_overridden: z.boolean(),
      holds_until: timestampSchema.nullable(),
      /** Null: it was never run. */
      eval_run_id: idSchema.nullable(),
      /** It brought a case of this suite, and won. */
      is_won: z.boolean(),
    }),
  ),
  /** A shadow run is asked of it and none carries it. The owner's reason can stand in for that. */
  lacks_shadow_run: z.boolean(),
});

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
/** The texts whose run had the version in its prompt, beside those of the version that served before it. */
export const platformWatchSchema = z.strictObject({
  before: watchedSchema,
  since: watchedSchema,
  /** What went up by more than chance explains. */
  risen: z.array(z.enum(['sent_back', 'rewritten', 'checks_flagged'])),
  has_worsened: z.boolean(),
});

export const platformVersionSchema = z.strictObject({
  id: idSchema,
  layer: platformLayerKeySchema,
  version: z.int().positive(),
  state: instructionVersionStateSchema,
  /** What it changes and why. */
  note: z.string(),
  /** What an organization reads of it that may see summaries and no more. Of the safety layer: the closing rules. */
  summary: z.string(),
  items: count,
  tokens: count,
  /** What `changes` counts against: the version that served before it, or the live one for one that never served. */
  compared_with: z.int().positive().nullable(),
  changes: z.strictObject({ added: count, rewritten: count, retired: count, same: count }),
  /** Null: it came with the platform. */
  saved_by: z.string().nullable(),
  created_at: timestampSchema,
  /** The last time it went live. Null: never, and it is not what a rollback returns to. */
  live_at: timestampSchema.nullable(),
  /** The live version is watched for 28 days. Null for any other, after that, and where its agent writes no drafts. */
  watched_until: timestampSchema.nullable(),
  proposal_id: idSchema.nullable(),
  /** Whether it opens the gate of `instruction.promote`. */
  gate: platformGateSchema,
  override_reason: z.string().nullable(),
});
export type PlatformVersion = z.infer<typeof platformVersionSchema>;

const platformLayerSchema = z.strictObject({
  layer: platformLayerKeySchema,
  /** Its number in the order that the agent reads. The safety layers are also read at the end, in short. */
  number: z.int(),
  name: z.string(),
  holds: z.string(),
  locked: z.boolean(),
  /** The type that reads it. Null: every type. */
  agent_type: agentTypeSchema.nullable(),
  /** The role that may save a draft of it and make it live. */
  changed_by_role: z.enum(['admin', 'owner']),
  /** Null: nobody has written it. */
  live_version: z.int().positive().nullable(),
  /** The newest first. */
  versions: z.array(platformVersionSchema),
});

const platformChangeSchema = z.discriminatedUnion('do', [
  z.strictObject({
    do: z.literal('add'),
    text: z.string().trim().min(3).max(4000),
    source: z.string().trim().min(1).max(500),
    /** The id of the rule it stands after. Left out: at the end. */
    after: z.string().min(1).optional(),
  }),
  z.strictObject({
    do: z.literal('rewrite'),
    id: z.string().min(1),
    text: z.string().trim().min(3).max(4000),
    /** Why it says something else now. Left out: the source it had. */
    source: z.string().trim().min(1).max(500).optional(),
  }),
  z.strictObject({ do: z.literal('retire'), id: z.string().min(1) }),
]);

const showsVersion = {
  result: {
    screen: 'AdminInstructions',
    params: { layer: 'input.layer', version: 'data.version' },
  },
} as const;

/** What serves after a version went live or was taken back. */
const servingSchema = z.strictObject({
  version: platformVersionSchema,
  /** The version that served until now. */
  replaced: z.int().positive().nullable(),
  /** Shadow runs that were held against it, and are over with it. */
  ended_shadow_run_ids: z.array(idSchema),
  /** Approved proposals of the learning ledger that went with the version that was taken back. */
  rolled_back_proposal_ids: z.array(idSchema),
  /** Waiting proposals of the learning ledger that are carried out with the version that went live. */
  approved_proposal_ids: z.array(idSchema),
});
const showsServing = {
  result: {
    screen: 'AdminInstructions',
    params: { layer: 'input.layer', version: 'data.version.version' },
  },
} as const;

export default adminContracts('instruction', {
  'instruction.list': operation({
    input: z.strictObject({
      locked: z.boolean().optional(),
      /** What an agent of this type reads. Left out: every layer. */
      agent_type: agentTypeSchema.optional(),
    }),
    output: z.strictObject({
      /** The eleven layers in the order that an agent reads them, whoever writes them. */
      order: z.array(
        z.strictObject({
          number: z.int(),
          name: z.string(),
          holds: z.string(),
          written_by: z.string(),
          locked: z.boolean(),
          is_platform: z.boolean(),
        }),
      ),
      layers: z.array(platformLayerSchema),
    }),
    show: { result: { screen: 'AdminInstructions' } },
  }),

  'instruction.get': operation({
    input: z.strictObject({
      layer: platformLayerKeySchema,
      /** Left out: the live one, or the newest where none is live. */
      version: z.int().positive().optional(),
      /** The version to read it against. Left out: as `compared_with` says. */
      compare: z.int().positive().optional(),
    }),
    output: platformVersionSchema.extend({
      /** The version that the rules below are read against. Null: there is none. */
      read_against: z.int().positive().nullable(),
      rules: z.array(
        platformItemSchema.extend({
          change: z.enum(['same', 'added', 'rewritten']),
          /** What it said before it was rewritten. */
          before: z.string().nullable(),
        }),
      ),
      retired: z.array(platformItemSchema),
      /** Every comparison about this version, the newest first. */
      comparisons: z.array(comparisonRefSchema),
      /** The 28 days before it went live, and the time since. Null: it never did, nothing served before it, or its
       *  agent writes no drafts. */
      watch: platformWatchSchema.nullable(),
    }),
    show: showsVersion,
  }),

  'instruction.draft_save': operation({
    input: z.strictObject({
      layer: platformLayerKeySchema,
      /** A draft to change further. Left out: a new version, which begins as the live one is. */
      version: z.int().positive().optional(),
      /** One rule at a time: what is not named here stays word for word. */
      items: z.array(platformChangeSchema).max(50).default([]),
      summary: z.string().trim().min(3).max(4000).optional(),
      /** What it changes and why. The list of versions shows it. */
      note: typedReasonSchema,
      /** The proposal of the learning ledger that the change comes from. */
      proposal_id: idSchema.optional(),
    }),
    output: platformVersionSchema,
    show: showsVersion,
  }),

  'instruction.promote': operation({
    input: z.strictObject({
      layer: platformLayerKeySchema,
      version: z.int().positive(),
      /** The comparison that was read: the last of the version on one of the tasks that read the layer. */
      eval_run_id: idSchema.optional(),
      /** Only the owner, and only where the gate says that a reason can stand in for what is missing. */
      override_reason: typedReasonSchema.optional(),
    }),
    output: servingSchema,
    show: showsServing,
  }),

  'instruction.rollback': operation({
    input: z.strictObject({ layer: platformLayerKeySchema, reason: typedReasonSchema }),
    output: servingSchema,
    show: showsServing,
  }),
});
