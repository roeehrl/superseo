/**
 * `lesson` of the main registry: The learning ledger. Chapter 16 sections 7 to 9, chapter 18a section 12.6, the
 * states of chapter 21 section 20.
 */
import { z } from 'zod';
import { agentTypeSchema } from '../../manifest/agents.ts';
import { lessonStateSchema } from '../../manifest/machines/lesson.ts';
import { confidenceSchema } from '../../manifest/metrics.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { material } from '../tags.ts';
import { insightSchema } from './insight.ts';
import { instructionTestSchema, ownLayerSchema } from './instruction.ts';
import { productTypeSchema } from './product.ts';
import { runRowSchema } from './run.ts';

const count = z.int().nonnegative();

/** `platform`: its record was offered to the platform, or left for it. */
export const lessonScopeSchema = z.enum(['product', 'organization', 'platform']);

/**
 * What a lesson may name as its evidence (16 section 7.2). Mail, repository code and chat are walled and have no
 * word here. The last three hold text from outside.
 */
export const lessonEvidenceKindSchema = z.enum([
  'insight',
  'check',
  'reading',
  'revision',
  'plan_item',
  'draft',
  /** One reading of the Reviewer that sent a text back: a row of `guardrail_checks`. */
  'send_back',
  'veto',
  'placement',
  'opportunity',
  'store_review',
]);
export type LessonEvidenceKind = z.infer<typeof lessonEvidenceKindSchema>;

/** `org_lessons.evidence` is a list of these. */
export const lessonEvidenceRefSchema = z.strictObject({ kind: lessonEvidenceKindSchema, id: idSchema });
export type LessonEvidenceRef = z.infer<typeof lessonEvidenceRefSchema>;

const evidenceSchema = lessonEvidenceRefSchema.extend({
  /** What it says, in one line. What the world wrote of it stands in `outside`. Null: it is gone, or of a product that the
   *  caller does not work for. */
  text: z.string().nullable(),
  confidence: confidenceSchema.nullable(),
  is_from_outside: z.boolean(),
  at: timestampSchema.nullable(),
});

/** `org_lessons.change`: the one rule that the lesson adds, rewrites or retires, in one layer (16 section 8). */
export const lessonChangeSchema = z.strictObject({
  layer: ownLayerSchema,
  product_id: idSchema.nullable(),
  campaign_id: idSchema.nullable(),
  /** For a role layer. */
  agent_type: agentTypeSchema.nullable(),
  do: z.enum(['add', 'rewrite', 'retire']),
  /** The rule that is rewritten or retired. Null for a new one. */
  item_id: z.string().nullable(),
  /** What the rule says after it. Null when it is retired. */
  text: z.string().nullable(),
  /** What the rule said before. Null for a new one. */
  before: z.string().nullable(),
});
export type LessonChange = z.infer<typeof lessonChangeSchema>;

/** `org_lessons.prediction_reading`: the reading that checks what the lesson expects. */
export const predictionReadingSchema = z.strictObject({
  /** Null where the reading has no row yet: it is the first one due on `due_on` or later. */
  reading_id: idSchema.nullable(),
  due_on: dateSchema,
});

const actSchema = z.strictObject({ by: actorSchema.nullable(), at: timestampSchema });
const actWithReasonSchema = actSchema.extend({ reason: z.string() });

export const lessonSchema = z.strictObject({
  id: idSchema,
  statement: z.string(),
  scope: lessonScopeSchema,
  /** Null: it holds for the whole organization. */
  product: z.strictObject({ id: idSchema, name: z.string() }).nullable(),
  state: lessonStateSchema,
  evidence: z.array(evidenceSchema),
  /** Decided by code from the evidence, and true where code cannot tell. Such a lesson waits for a person. */
  rests_on_outside_text: z.boolean(),
  /** Whose words those are. */
  outside_source: z.string().nullable(),
  change: lessonChangeSchema.nullable(),
  /** The version of the layer that it made. */
  instruction_version: z
    .strictObject({
      id: idSchema,
      instruction_id: idSchema,
      version: z.int().positive(),
      from_version: z.int().positive().nullable(),
    })
    .nullable(),
  /** How the changed layer did on the saved cases, beside the one in force. Null: fewer than three are saved. */
  test: instructionTestSchema.nullable(),
  prediction: z.strictObject({
    text: z.string(),
    reading: predictionReadingSchema.nullable(),
    /** Null until a reading has checked it. */
    held: z.boolean().nullable(),
    checked_at: timestampSchema.nullable(),
    failures: count,
    /** It failed twice, and a person is asked whether to roll it back. */
    is_up_for_rollback: z.boolean(),
  }),
  /** What the grader said of the evidence. Null until it has read it. */
  grade: z.strictObject({ supports: z.boolean(), reason: z.string(), at: timestampSchema }).nullable(),
  proposed: actSchema,
  /** While it is proposed: when it is decided without a person, or `wait`. */
  answer_by: timestampSchema.nullable(),
  default_action: z.enum(['apply', 'wait']).nullable(),
  /** While it is proposed and waits: when it is dropped. */
  expires_at: timestampSchema.nullable(),
  /** "Decided without you". `decision.undo` takes it back. */
  defaulted_at: timestampSchema.nullable(),
  applied: actSchema.nullable(),
  rejected: actWithReasonSchema.nullable(),
  rolled_back: actWithReasonSchema.nullable(),
  expired_at: timestampSchema.nullable(),
  /** When its record left the organization. `lesson.shared_get` has the record. */
  shared_at: timestampSchema.nullable(),
});
export type Lesson = z.infer<typeof lessonSchema>;

/** What the platform learned from the results of organizations, as counts and titles. */
const platformLearningSchema = z.strictObject({
  items: z.array(
    z.strictObject({
      knowledge_item_id: idSchema,
      title: z.string(),
      support: z.enum(['several_organizations', 'early_results']),
    }),
  ),
});

/**
 * The record that a lesson leaves the organization as: `org_lessons.shared_payload`, and nothing else. Chapter 16
 * section 9.2. Before it is built, a field that is only written then is null.
 */
export const sharedLessonSchema = z.strictObject({
  /** One sentence in general terms, written for this purpose. */
  claim: z.string().nullable(),
  surface: z.string().nullable(),
  product_type: productTypeSchema.nullable(),
  /** The network, never the community. */
  place: z.string().nullable(),
  /** The check that shows it. */
  mechanism: z.string().nullable(),
  direction: z.enum(['helped', 'hurt', 'no_effect']).nullable(),
  evidence_class: z.enum(['fact', 'measured', 'likely']).nullable(),
  /** A band, never a number. */
  size: z.enum(['under_10', '10_to_99', '100_to_999', '1000_or_more']).nullable(),
  /** Readings. */
  held_for: z.enum(['one', 'two', 'three_or_more']).nullable(),
  relates_to: z
    .strictObject({ knowledge_item_id: idSchema, says: z.enum(['supports', 'contradicts']).nullable() })
    .nullable(),
});
export type SharedLesson = z.infer<typeof sharedLessonSchema>;

const thisLesson = {
  result: { screen: 'Lessons', params: { lesson: 'data.id' } },
} as const;

export default mainContracts('lesson', {
  'lesson.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** What holds for this product: its own lessons and those of the whole organization. */
      product_id: idSchema.nullable().optional(),
      scope: lessonScopeSchema.optional(),
      state: lessonStateSchema.optional(),
    }),
    output: pageOf(lessonSchema).extend({
      /** Of the same product and scope, in every state. */
      counts: z.strictObject({
        proposed: count,
        applied: count,
        waiting_review: count,
        rejected: count,
        rolled_back: count,
        expired: count,
      }),
      platform: material({ subject: 'platform_learning', level: 'full' }, platformLearningSchema),
    }),
    subjects: ['platform_learning'],
    show: { result: { screen: 'Lessons' } },
  }),

  'lesson.get': operation({
    input: z.strictObject({ lesson_id: idSchema }),
    output: lessonSchema.extend({
      /** The insights among its evidence, with their numbers as they are now. */
      insights: z.array(insightSchema),
      /** The runs that read its rule since it was applied, the newest ten. */
      runs: z.strictObject({ count, items: z.array(runRowSchema) }),
      /** What came since it was applied, of the product or of all products. That is no proof that it was the cause. */
      since: z.strictObject({
        readings: z.array(
          z.strictObject({
            id: idSchema,
            product_id: idSchema,
            block_start: dateSchema,
            block_end: dateSchema,
            read_at: timestampSchema.nullable(),
          }),
        ),
        insights: z.array(insightSchema),
        /** Texts that those runs wrote. */
        drafts: z.strictObject({ written: count, rewritten: count, sent_back: count }),
      }),
      /** The task that asks a person about it, while one is open. */
      task_id: idSchema.nullable(),
    }),
    show: thisLesson,
  }),

  'lesson.shared_get': operation({
    input: z.strictObject({ lesson_id: idSchema }),
    output: z.strictObject({
      lesson_id: idSchema,
      /** `left`: this went to the platform. `would_leave`: it goes when it held once more. `stays`: it does not. */
      status: z.enum(['left', 'would_leave', 'stays']),
      /** Why, in one sentence. */
      why: z.string(),
      /** The admin's setting for the organization. */
      is_sharing_on: z.boolean(),
      record: sharedLessonSchema,
      /** True: this is the record word for word. False: its sentence is written when it leaves. */
      is_exact: z.boolean(),
      /** The random reference it left under. Nothing on the platform's side leads from it to this organization. */
      reference: idSchema.nullable(),
      left_at: timestampSchema.nullable(),
      /** What the platform did with it. */
      platform_decision: z.enum(['applied', 'rejected', 'rolled_back']).nullable(),
      /** Why it was refused or taken back, in the words of the platform's team. */
      platform_reason: z.string().nullable(),
    }),
    show: { result: { screen: 'Lessons', params: { lesson: 'data.lesson_id' } } },
  }),

  'lesson.propose': operation({
    input: z.strictObject({
      /** Left out: the lesson is about the whole organization. */
      product_id: idSchema.nullable().optional(),
      /** The run that found it. */
      run_id: idSchema.nullable().optional(),
      statement: z.string().trim().min(10).max(600),
      insight_ids: z.array(idSchema).max(50).default([]),
      /** Other evidence, or insights by their kind. */
      evidence: z.array(lessonEvidenceRefSchema).max(50).default([]),
      /** The tactic of the knowledge base that it is about. Left out: the one behind the plan items, where all rest on
       *  one. */
      knowledge_item_id: idSchema.nullable().optional(),
      /** A new rule in words, for the layer of the product or of the organization. Or one change to one layer. */
      change: z.union([
        z.string().trim().min(3).max(2000),
        z.strictObject({
          layer: ownLayerSchema,
          campaign_id: idSchema.optional(),
          agent_type: agentTypeSchema.optional(),
          do: z.enum(['add', 'rewrite', 'retire']).default('add'),
          item_id: z.string().min(1).optional(),
          text: z.string().trim().min(3).max(2000).optional(),
        }),
      ]),
      /** What should be seen if it is right. Left out: that the next reading shows the same again. */
      prediction: z.string().trim().min(3).max(600).optional(),
    }),
    output: lessonSchema,
    show: thisLesson,
  }),

  // The three that decide name the lesson by `id`: so the job that takes a default calls what decides a record.
  'lesson.accept': operation({
    input: z.strictObject({ id: idSchema }),
    output: lessonSchema,
    show: thisLesson,
  }),

  'lesson.reject': operation({
    input: z.strictObject({ id: idSchema, reason: typedReasonSchema }),
    output: lessonSchema,
    show: thisLesson,
  }),

  'lesson.rollback': operation({
    input: z.strictObject({ id: idSchema, reason: typedReasonSchema }),
    output: lessonSchema.extend({
      /** The version of the layer without its rule. Null: nothing of it was in force any more. */
      made_version: z.strictObject({ id: idSchema, version: z.int().positive() }).nullable(),
    }),
    show: thisLesson,
  }),
});
