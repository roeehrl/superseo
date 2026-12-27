/** `provider` of the admin registry: Model providers. Chapter 22 sections 16.1 and 16.6, 18b section 5.8. */
import { z } from 'zod';
import { modelTaskSchema, modelTierSchema } from '../../manifest/model-tasks.ts';
import { idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { typedReasonSchema } from '../fields.ts';
import { secret } from '../tags.ts';
import { aiProviderKeySchema, modelEntrySchema } from './model.ts';

/**
 * `marked_down`: for a minute after repeated failures. `check_failed`: the last live check did, and no call was
 * answered since. `not_checked`: a key was set and the check of it has not come back.
 */
export const aiProviderStateSchema = z.enum([
  'answering',
  'marked_down',
  'check_failed',
  'not_checked',
  'no_key',
  'off',
]);

/** The busiest minute of today (UTC) against what the provider allows in one. */
const perMinuteSchema = z.strictObject({
  /** Null: nobody wrote it down. */
  allowed: z.int().positive().nullable(),
  peak: z.int().nonnegative(),
  peak_at: timestampSchema.nullable(),
});

const periodBudgetSchema = z.strictObject({
  /** The platform's own ceiling at this provider. Null: none is set. */
  budget_micros: microsSchema.nullable(),
  spent_micros: microsSchema,
  left_micros: microsSchema.nullable(),
});

/** Everything about a key but the key. */
export const aiProviderKeyFactsSchema = z.strictObject({
  set_at: timestampSchema,
  set_by: z.string().nullable(),
  last_used_at: timestampSchema.nullable(),
  /** A key is changed every 90 days (24 section 8). */
  replace_by: timestampSchema,
  is_due: z.boolean(),
});

/** What a provider said when the check failed is text from outside, in the answer's `outside`. */
export const liveCheckSchema = z.strictObject({
  at: timestampSchema,
  ok: z.boolean(),
  ms: z.int().nonnegative().nullable(),
});

export const aiProviderSchema = z.strictObject({
  id: idSchema,
  /** The id of its adapter. */
  provider: z.string(),
  name: z.string(),
  state: aiProviderStateSchema,
  is_enabled: z.boolean(),
  switched_off: z
    .strictObject({ at: timestampSchema, by: z.string().nullable(), reason: z.string() })
    .nullable(),
  key: aiProviderKeyFactsSchema.nullable(),
  check: liveCheckSchema.nullable(),
  /** Both hold at once. What is spent is of every organization and of the platform itself, in UTC. */
  budget: z.strictObject({
    day: periodBudgetSchema,
    month: periodBudgetSchema,
    /** The part of the budget that is paid for already or free. */
    allowance_micros: microsSchema.nullable(),
    /** The smaller of the two that are left. Null: neither is set. */
    left_micros: microsSchema.nullable(),
  }),
  today: z.strictObject({
    calls: z.int().nonnegative(),
    requests: perMinuteSchema,
    input_tokens: perMinuteSchema,
    output_tokens: perMinuteSchema,
  }),
  /** The tiers of its models. */
  tiers: z.array(modelTierSchema),
  /** On how many active routes of the platform a pair of it stands first, later, and with no other provider. */
  routes: z.strictObject({
    first: z.int().nonnegative(),
    later: z.int().nonnegative(),
    alone: z.int().nonnegative(),
    /** Of the routes that organizations were given of their own: those with a pair of it, and with no other's. */
    own: z.int().nonnegative(),
    own_alone: z.int().nonnegative(),
  }),
  added_at: timestampSchema,
});

const providerInput = { provider: aiProviderKeySchema };
const showsProvider = { result: { screen: 'AdminAI', params: { provider: 'data.id' } } } as const;

export default adminContracts('provider', {
  'provider.list': operation({
    input: z.strictObject({}),
    output: z.strictObject({
      providers: z.array(aiProviderSchema),
      /**
       * Whether any text can be read by a model of another provider than its writer's. False: nothing leaves
       * under a standing approval, in any organization (22 section 16.6, 28 section 2.3).
       */
      second_reader_can_run: z.boolean(),
    }),
  }),

  'provider.get': operation({
    input: z.strictObject(providerInput),
    output: aiProviderSchema.extend({
      models: z.array(modelEntrySchema),
      /** The active routes of the platform with a pair of it, by the place of the first of them. */
      tasks: z.array(
        z.strictObject({
          task: modelTaskSchema,
          place: z.int().nonnegative(),
          /** The route names no other provider, so nothing takes over. */
          is_alone: z.boolean(),
        }),
      ),
      /** The models that are marked down by themselves. */
      models_down: z.array(z.string()),
    }),
    show: showsProvider,
  }),

  'provider.add': operation({
    input: z.strictObject({
      ...providerInput,
      /** Left out: the name that the platform has for it. */
      name: z.string().trim().min(1).max(100).optional(),
    }),
    output: aiProviderSchema,
    show: showsProvider,
  }),

  'provider.key_set': operation({
    input: z.strictObject({
      ...providerInput,
      key: secret(
        z
          .string()
          .trim()
          .min(8)
          .max(1000)
          .regex(/^[\x21-\x7e]+$/, 'A key has no spaces and no line breaks'),
      ),
    }),
    /** The state is `not_checked` until the live check that this call queued comes back. */
    output: aiProviderSchema,
    show: showsProvider,
  }),

  'provider.check': operation({
    input: z.strictObject(providerInput),
    /** As it stands now. The check runs at once, and `check.at` changes when it has come back. */
    output: aiProviderSchema,
    show: showsProvider,
  }),

  'provider.budget_set': operation({
    input: z.strictObject({
      ...providerInput,
      /** What is left out stays as it is. Null takes it away. */
      day_budget_micros: z.int().nonnegative().nullable().optional(),
      month_budget_micros: z.int().nonnegative().nullable().optional(),
      /** The part of the budget that is paid for already or free. */
      allowance_micros: z.int().nonnegative().nullable().optional(),
      /** What the provider allows in a minute. The screen holds the busiest minute of the day against it. */
      requests_per_minute: z.int().positive().max(2_147_483_647).nullable().optional(),
      input_tokens_per_minute: z.int().positive().nullable().optional(),
      output_tokens_per_minute: z.int().positive().nullable().optional(),
    }),
    output: aiProviderSchema,
    show: showsProvider,
  }),

  'provider.disable': operation({
    input: z.strictObject({ ...providerInput, reason: typedReasonSchema }),
    output: aiProviderSchema,
    show: showsProvider,
  }),

  'provider.enable': operation({
    input: z.strictObject({ ...providerInput, reason: typedReasonSchema.optional() }),
    output: aiProviderSchema,
    show: showsProvider,
  }),
});
