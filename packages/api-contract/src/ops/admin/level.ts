/** `level` of the admin registry: The observability ceiling */
import { z } from 'zod';
import {
  type ObservabilitySubject,
  observabilityLevelSchema,
  observabilitySubjectSchema,
  observabilitySubjects,
} from '../../manifest/guardrails.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { typedReasonSchema } from '../fields.ts';
import { planKeySchema } from '../main/billing.ts';

/** Who set it last, when and why. */
export const levelChangeSchema = z.strictObject({
  by: z.string(),
  at: timestampSchema,
  reason: z.string(),
});

export const subjectCeilingSchema = z.strictObject({
  key: observabilitySubjectSchema,
  covers: z.string(),
  /** The ceiling for this subject. */
  level: observabilityLevelSchema,
  /** `fixed`: it is shown in full at every level, and there is no level to choose. */
  comes_from: z.enum(['fixed', 'ceiling', 'override']),
  /** What that level shows of it, in words. */
  shows: z.string(),
  /** What the organization sees now: its own level, cut to the ceiling. */
  in_force: observabilityLevelSchema,
  /** Of an override. Null for the rest. */
  set: levelChangeSchema.nullable(),
});

/** The ceiling of one organization, with its overrides. */
export const ceilingSchema = z.strictObject({
  org_id: idSchema,
  org_name: z.string(),
  plan: planKeySchema,
  level: observabilityLevelSchema,
  /** Null: it has the level it started with. */
  set: levelChangeSchema.nullable(),
  /** What a new organization on this plan starts with. */
  starting_level: observabilityLevelSchema,
  /** The organization's own level inside the ceiling. Null: it follows the ceiling. */
  own_level: observabilityLevelSchema.nullable(),
  subjects: z.array(subjectCeilingSchema),
});

/** The subjects that have a level to choose: the locked layers are in full at every level (16 section 13.2). */
export const overridableSubjectSchema = z.enum(
  observabilitySubjects
    .map(({ key }) => key)
    .filter((key): key is Exclude<ObservabilitySubject, 'safety_layers'> => key !== 'safety_layers'),
);

/** What a new organization starts with, by its plan. */
export const startingLevelsSchema = z.strictObject({
  /** For every plan that has none of its own. */
  level: observabilityLevelSchema,
  plans: z.array(
    z.strictObject({
      key: planKeySchema,
      name: z.string(),
      level: observabilityLevelSchema,
      comes_from: z.enum(['plan', 'default']),
    }),
  ),
  changed_by: z.string().nullable(),
  changed_at: timestampSchema.nullable(),
});

export default adminContracts('level', {
  'level.get': operation({
    input: z.strictObject({ org_id: idSchema }),
    output: ceilingSchema,
    show: { result: { screen: 'AdminCustomers', params: { org: 'input.org_id' } } },
  }),
  'level.set': operation({
    input: z.strictObject({
      org_id: idSchema,
      level: observabilityLevelSchema,
      reason: typedReasonSchema,
    }),
    output: ceilingSchema,
    show: { result: { screen: 'AdminCustomers', params: { org: 'input.org_id' } } },
  }),
  'level.override_set': operation({
    input: z.strictObject({
      org_id: idSchema,
      subject: overridableSubjectSchema,
      /** Null clears it, and the subject follows the ceiling again. */
      level: observabilityLevelSchema.nullable(),
      reason: typedReasonSchema,
    }),
    output: ceilingSchema,
    show: { result: { screen: 'AdminCustomers', params: { org: 'input.org_id' } } },
  }),
  'level.default_set': operation({
    input: z.strictObject({
      /** Left out or null: the level of every plan that has none of its own. */
      plan: planKeySchema.nullable().default(null),
      /** Null takes the level of one plan away, and it follows the one for all. */
      level: observabilityLevelSchema.nullable(),
      reason: typedReasonSchema,
    }),
    output: startingLevelsSchema,
    show: { result: { screen: 'AdminCustomers' } },
  }),
});
