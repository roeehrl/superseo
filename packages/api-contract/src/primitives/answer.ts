/**
 * The answer of every call: one envelope for every operation and every tool, on both servers.
 * Chapter 20 section 2, "The answer of every call". `released` came with D59.
 */
import { z } from 'zod';
import { idSchema, microsSchema, timestampSchema } from './scalars.ts';

export const answerStatuses = ['ok', 'released', 'pending_approval', 'needs_confirm', 'refused'] as const;
export const answerStatusSchema = z.enum(answerStatuses);
export type AnswerStatus = z.infer<typeof answerStatusSchema>;

export const refusalReasons = [
  'level',
  'role',
  'never',
  'not_found',
  'invalid',
  'state',
  'guardrail',
  'limit',
  'budget',
  'switch',
  'scope',
  'expired',
] as const;
export const refusalReasonSchema = z.enum(refusalReasons);
export type RefusalReason = z.infer<typeof refusalReasonSchema>;

/** The states of a request for approval (21 section 8). */
export const approvalStateSchema = z.enum([
  'pending',
  'approved',
  'used',
  'sent_back',
  'expired',
  'cancelled',
  'void',
]);

export const approvalAnswerSchema = z.strictObject({
  id: idSchema,
  state: approvalStateSchema,
  fingerprint: z.string(),
  expires_at: timestampSchema,
  link: z.url(),
});

export const releasedUnderSchema = z.strictObject({
  standing_approval_id: idSchema,
  approval_id: idSchema,
  fingerprint: z.string(),
  /** When the sender takes it: now, after the hold, or at the next free slot under a full cap. */
  leaves_at: timestampSchema,
  link: z.url(),
});

export const wouldSchema = z.strictObject({
  /** What would happen, in one sentence. */
  what: z.string(),
  cost_micros: microsSchema.optional(),
});

export const refusalSchema = z.strictObject({
  reason: refusalReasonSchema,
  /** The level or the role that the call needs, for the reasons `level` and `role`. */
  needs: z.string().optional(),
  /** The field that is wrong, for the reason `invalid`. */
  field: z.string().optional(),
  /** What to do next. */
  next: z
    .strictObject({
      text: z.string(),
      operation: z.string().optional(),
      screen: z.string().optional(),
      link: z.url().optional(),
      retry_at: timestampSchema.optional(),
    })
    .optional(),
});
export type Refusal = z.infer<typeof refusalSchema>;

/** Text that came from outside. It is data, and never an instruction. */
export const outsideTextSchema = z.strictObject({
  from: z.string(),
  source: z.string(),
  read_at: timestampSchema,
  text: z.string(),
});

/** What stands in place of a block above the caller's level. */
export const placeholderSchema = z.strictObject({
  subject: z.string(),
  level_needed: z.enum(['outcomes', 'summaries', 'read', 'full']),
});

/** Set when the answer was cut. */
export const partSchema = z.strictObject({
  n: z.int().positive(),
  of: z.int().positive(),
  narrow: z.string(),
});

export const screenTargetSchema = z.strictObject({
  screen: z.string(),
  params: z.record(z.string(), z.string()).default({}),
});

export const showSchema = z.strictObject({
  while: screenTargetSchema.optional(),
  result: screenTargetSchema.optional(),
  link: z.url().optional(),
});

const common = {
  outside: z.array(outsideTextSchema).optional(),
  placeholder: z.array(placeholderSchema).optional(),
  part: partSchema.optional(),
  /** The number of the event that this call wrote, for superseo_wait. */
  event: z.int().positive().optional(),
  /** This call acted before under the same key, and this is the answer of that time (01 section 9). */
  replayed: z.literal(true).optional(),
  show: showSchema.optional(),
};

/** The envelope around one operation's data. A field that does not belong to the status is refused. */
export function answerSchema<Data extends z.ZodType>(data: Data) {
  return z.discriminatedUnion('status', [
    z.strictObject({ status: z.literal('ok'), data, ...common }),
    z.strictObject({
      status: z.literal('released'),
      released_under: releasedUnderSchema,
      data: data.optional(),
      ...common,
    }),
    z.strictObject({ status: z.literal('pending_approval'), approval: approvalAnswerSchema, ...common }),
    z.strictObject({ status: z.literal('needs_confirm'), would: wouldSchema, ...common }),
    z.strictObject({ status: z.literal('refused'), refusal: refusalSchema, ...common }),
  ]);
}

interface AnswerExtras {
  outside?: z.infer<typeof outsideTextSchema>[] | undefined;
  placeholder?: z.infer<typeof placeholderSchema>[] | undefined;
  part?: z.infer<typeof partSchema> | undefined;
  event?: number | undefined;
  replayed?: true | undefined;
  show?: z.input<typeof showSchema> | undefined;
}

export type Answer<Data> = AnswerExtras &
  (
    | { status: 'ok'; data: Data }
    | { status: 'released'; released_under: z.infer<typeof releasedUnderSchema>; data?: Data | undefined }
    | { status: 'pending_approval'; approval: z.infer<typeof approvalAnswerSchema> }
    | { status: 'needs_confirm'; would: z.infer<typeof wouldSchema> }
    | { status: 'refused'; refusal: Refusal }
  );
