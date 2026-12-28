/** `insight` of the main registry: What the numbers show. Chapter 15 section 12 */
import { z } from 'zod';
import { insightStateSchema } from '../../manifest/machines/insight.ts';
import { confidenceSchema } from '../../manifest/metrics.ts';
import { engineKeySchema } from '../../manifest/task-kinds.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { lineageReferenceSchema, mechanismCheckSchema, metricValueSchema } from './metric.ts';

/** What an insight says: the Analyst's words (22 section 13), and those of the answers engine (10 section 5). */
export const insightKindSchema = z.enum([
  'change',
  'no_change',
  'mechanism',
  'test',
  'missing_number',
  'answer_gap',
  'answer_moved',
  'described_wrong',
  'source_lost',
  'engine_changed',
]);
export type InsightKind = z.infer<typeof insightKindSchema>;

/** Which number of a value stands in a slot. */
export const slotValueSchema = z.enum(['now', 'before', 'difference']);
export type SlotValue = z.infer<typeof slotValueSchema>;

/** `{now}` in a text of the insight is filled from the slot `now`. */
const slotNameSchema = z.string().regex(/^[a-z_]+$/);

/**
 * What an insight rests on: the lineage reference of a value, `check:<id>` for a mechanism check, or
 * `experiment:<id>` for a listing test.
 */
export const evidenceReferenceSchema = lineageReferenceSchema;

/** One number of its texts, read again each time the insight is read. 15 section 6. */
export const filledSlotSchema = z.strictObject({
  slot: slotNameSchema,
  lineage: lineageReferenceSchema,
  value: slotValueSchema,
  /** As it is now. Null: the number is not there any more. */
  number: z.number().nullable(),
  /** As it stands in the sentence. */
  text: z.string(),
  /** The source revised it since the insight was saved. */
  was_revised: z.boolean(),
});

/** One insight in a list, and behind a revision. */
export const insightSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  campaign_id: idSchema.nullable(),
  reading_id: idSchema.nullable(),
  surface: z.string(),
  kind: z.string(),
  /** With its numbers filled in, so that they are those of the Numbers screen. */
  sentence: z.string(),
  slots: z.array(filledSlotSchema),
  evidence: z.array(evidenceReferenceSchema),
  confidence: confidenceSchema,
  confidence_reason: z.string(),
  /** The step of the ladder that the screens draw. Null for a fact, which is not on it. */
  rung: z.enum(['Counted', 'Direction', 'Holds']).nullable(),
  mechanism: z.string(),
  state: insightStateSchema,
  /** The revision that rests on it. */
  revision_id: idSchema.nullable(),
  /** The insight that took its place. */
  superseded_by: idSchema.nullable(),
  objection: z.string().nullable(),
  saved_by: actorSchema.nullable(),
  created_at: timestampSchema,
  updated_at: timestampSchema,
});
export type Insight = z.infer<typeof insightSchema>;

const actSchema = z.strictObject({ by: actorSchema.nullable(), at: timestampSchema });

/** One piece of evidence, opened. A record that is gone leaves its reference with nothing beside it. */
const evidenceSchema = z.strictObject({
  reference: evidenceReferenceSchema,
  kind: z.enum(['value', 'check', 'experiment']),
  value: metricValueSchema.nullable(),
  check: mechanismCheckSchema.nullable(),
  experiment: z
    .strictObject({
      id: idSchema,
      store: z.string(),
      locale: z.string(),
      element: z.string(),
      state: z.string(),
      read_after: dateSchema.nullable(),
      /** The words of the store stand in `outside`, and only from `read_after` on. */
      has_result: z.boolean(),
    })
    .nullable(),
});

export const insightDetailSchema = insightSchema.extend({
  other_explanations: z.array(z.string()),
  evidence_opened: z.array(evidenceSchema),
  /** The block of 28 days that was read. */
  reading: z
    .strictObject({
      id: idSchema,
      block_start: dateSchema,
      block_end: dateSchema,
      state: z.enum(['due', 'read', 'read_again']),
      /** The metrics of a source that was late. */
      missing_metrics: z.array(z.string()),
    })
    .nullable(),
  run_id: idSchema.nullable(),
  disputed: actSchema.nullable(),
  dismissed: actSchema.nullable(),
  superseded_at: timestampSchema.nullable(),
});
export type InsightDetail = z.infer<typeof insightDetailSchema>;

const words = (most: number) => z.string().trim().min(1).max(most);

export default mainContracts('insight', {
  'insight.list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      campaign_id: idSchema.optional(),
      reading_id: idSchema.optional(),
      surface: engineKeySchema.optional(),
      kinds: z.array(insightKindSchema).min(1).optional(),
      states: z.array(insightStateSchema).min(1).optional(),
      confidence: z.array(confidenceSchema).min(1).optional(),
      /** The insights that rest on this metric. */
      metric: z.string().optional(),
    }),
    output: pageOf(insightSchema),
  }),
  'insight.get': operation({
    input: z.strictObject({ insight_id: idSchema }),
    output: insightDetailSchema,
    show: { result: { screen: 'Insights', params: { insight: 'input.insight_id' } } },
  }),
  'insight.save': operation({
    input: z.strictObject({
      product_id: idSchema.nullable().optional(),
      campaign_id: idSchema.nullable().optional(),
      /** The reading of a block. Its first insight marks it as read. */
      reading_id: idSchema.nullable().optional(),
      /** The Analyst's run, named by the agent that started it. A person leaves it out and is named. */
      run_id: idSchema.nullable().optional(),
      /** The engine that it is about. */
      surface: engineKeySchema,
      kind: insightKindSchema,
      /**
       * A number stands in it as a slot, such as `{now}`. It holds no digit of its own, and nor do
       * `confidence_reason`, `mechanism` and `other_explanations`, which may hold slots too.
       */
      sentence: words(1_000),
      slots: z
        .array(
          z.strictObject({ slot: slotNameSchema, lineage: lineageReferenceSchema, value: slotValueSchema }),
        )
        .max(20),
      evidence: z.array(evidenceReferenceSchema).min(1).max(50),
      /** Refused when it is above what the evidence allows. */
      confidence: confidenceSchema,
      confidence_reason: words(1_000),
      mechanism: z.string().trim().max(1_000).default(''),
      other_explanations: z.array(words(1_000)).max(20).default([]),
      /** The insight that this one takes the place of. */
      replaces_id: idSchema.nullable().optional(),
      /** A disputed insight that is kept: it is written again, and answers the objection. */
      answers_id: idSchema.nullable().optional(),
      /**
       * The insight is the check of what a lesson predicted, at the reading of `reading_id`: whether it held. A
       * lesson that fails twice is put up for rollback. Only an agent of the platform says it.
       */
      checks_lesson: z.strictObject({ lesson_id: idSchema, held: z.boolean() }).nullable().optional(),
    }),
    output: insightSchema,
    show: { result: { screen: 'Insights', params: { insight: 'data.id' } } },
  }),
  'insight.dispute': operation({
    input: z.strictObject({
      insight_id: idSchema,
      /** What is wrong with it. The Analyst has to answer it. */
      objection: typedReasonSchema,
    }),
    output: insightSchema,
    show: { result: { screen: 'Insights', params: { insight: 'input.insight_id' } } },
  }),
  'insight.dismiss': operation({
    input: z.strictObject({ insight_id: idSchema }),
    output: insightSchema,
    show: { result: { screen: 'Insights', params: { insight: 'input.insight_id' } } },
  }),
});
