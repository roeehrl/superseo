/**
 * `decision` of the main registry: What waits for a person's decision, and what was decided when nobody
 * answered. Chapter 28 section 4 and chapter 21 section 26.
 */
import { z } from 'zod';
import { decisionStateSchema, defaultActionSchema } from '../../manifest/machines/decision.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';

const count = z.int().min(0);

/** The records that wait for a person and may be decided by default. */
export const decisionRecordKindSchema = z.enum([
  'plan_item',
  'campaign',
  'audience',
  'revision',
  'org_lesson',
  'prompt_set',
  'product_profile',
]);

/** Its record, and for an open question of a product its question. `decision.undo` takes it as it came. */
export const decisionIdSchema = z.string().min(1).max(400);

export const decisionSchema = z.strictObject({
  id: decisionIdSchema,
  state: decisionStateSchema.extract(['waiting', 'decided_by_default']),
  record_kind: decisionRecordKindSchema,
  record_id: idSchema,
  /** The open question of a product. Null for every other record. */
  question_id: z.string().nullable(),
  /** The name of the record, or the question. */
  title: z.string(),
  product_id: idSchema.nullable(),
  /** Null: it is about no one product. */
  product: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  /** The state of the record itself. */
  record_state: z.string(),
  /** When it was proposed or asked. Null: the record does not say. */
  asked_at: timestampSchema.nullable(),
  answer_by: timestampSchema.nullable(),
  /** What the platform does then. Null: it was decided. `wait`: it is never decided by default. */
  default_action: defaultActionSchema.nullable(),
  /** One sentence: what will happen, or what happened. When is in `answer_by` and `defaulted_at`. */
  says: z.string(),
  /** The operation by which a person decides. Null: it was decided. */
  decided_by: z.string().nullable(),
  defaulted_at: timestampSchema.nullable(),
  can_undo: z.boolean(),
  /** What can still be done about it: `decision.undo`, or what is left once that is closed. */
  operation: z.string().nullable(),
});

export default mainContracts('decision', {
  'decision.list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      /** Left out: both, what waits first. */
      state: decisionStateSchema.extract(['waiting', 'decided_by_default']).optional(),
      /** Only what was decided without a person at this moment or after it. */
      defaulted_since: timestampSchema.optional(),
    }),
    /** What is decided first comes first, then what waits for ever, then what was decided, the newest first. */
    output: pageOf(decisionSchema).extend({
      waiting: count,
      decided_by_default: count,
      /** How long a decision waits for a person. An admin sets it. */
      default_wait_hours: count,
    }),
  }),
  'decision.undo': operation({
    /** The id that `decision.list` answers, or the record that the decision was about. One of the two. */
    input: z.strictObject({
      decision_id: decisionIdSchema.optional(),
      record_kind: decisionRecordKindSchema.optional(),
      record_id: idSchema.optional(),
      /** Why. It is kept as the person's decision against the record. */
      reason: typedReasonSchema.optional(),
    }),
    output: z.strictObject({
      id: decisionIdSchema,
      record_kind: decisionRecordKindSchema,
      record_id: idSchema,
      title: z.string(),
      product_id: idSchema.nullable(),
      /** The state it waits in again. It is never decided by default a second time. */
      record_state: z.string(),
      /** The operation by which a person decides now. */
      decided_by: z.string(),
      /** The work that came from it and had not gone out. */
      cancelled_tasks: z.array(z.strictObject({ id: idSchema, title: z.string() })),
      /** For a lesson: the last runs that used the instructions with it. Their drafts are not withdrawn. */
      used_by: z.strictObject({
        count,
        runs: z.array(z.strictObject({ id: idSchema, agent_type: z.string(), created_at: timestampSchema })),
      }),
    }),
  }),
});
