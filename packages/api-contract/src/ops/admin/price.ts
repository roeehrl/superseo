/** `price` of the admin registry: Prices and cost. Chapter 22 section 16.7, 18b section 5.8. */
import { z } from 'zod';
import { modelTaskSchema, modelTierSchema } from '../../manifest/model-tasks.ts';
import { dateSchema, idSchema, microsSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf } from '../fields.ts';
import { aiProviderKeySchema, tokenKindSchema, tokenPriceSchema } from './model.ts';

export const priceSchema = tokenPriceSchema.extend({
  id: idSchema,
  provider: z.string(),
  model: z.string(),
  tier: modelTierSchema,
  /** `replaced`: it was entered wrongly, and another row has its date. */
  state: z.enum(['current', 'coming', 'past', 'replaced']),
  /** The last day it holds. Null: until another is set. */
  ends_on: dateSchema.nullable(),
  /** Null: it came with the platform. */
  set_by: z.string().nullable(),
  set_at: timestampSchema,
  replaced_at: timestampSchema.nullable(),
});

const useFields = { calls: z.int().nonnegative(), cost_micros: microsSchema };
/** The tier at the time of the call. Null for a call that was stored without one. */
const usedTierSchema = modelTierSchema.nullable();

export default adminContracts('price', {
  'price.list': operation({
    input: z.strictObject({
      ...pageFields,
      provider: aiProviderKeySchema.optional(),
      model: z.string().min(1).optional(),
      token_kind: tokenKindSchema.optional(),
      /** Left out: every price but the replaced ones. */
      state: priceSchema.shape.state.optional(),
    }),
    /** By provider, model and kind of token. Of each the newest date first. */
    output: pageOf(priceSchema),
  }),

  'price.set': operation({
    input: z.strictObject({
      provider: aiProviderKeySchema,
      model: z.string().min(1),
      token_kind: tokenKindSchema,
      is_batch: z.boolean().default(false),
      from_input_tokens: z.int().nonnegative().default(0),
      /** For a million tokens, in millionths of a dollar: 3000000 is three dollars. */
      price_per_million_micros: z.int().nonnegative(),
      /** From this day on, in UTC. A day that has a price already gets this one in its place. */
      starts_on: dateSchema,
    }),
    output: z.strictObject({
      price: priceSchema,
      /** The row whose place it takes. */
      replaced_id: idSchema.nullable(),
      /** The stored calls since that day, whose cost a job computes again. Null: the day is still to come. */
      recomputes: z.strictObject({ from: dateSchema, calls: z.int().nonnegative() }).nullable(),
    }),
  }),

  'price.usage': operation({
    input: z.strictObject({
      /** Left out: 28 days before `until`. At most 400 days are read at once. */
      from: timestampSchema.optional(),
      /** Left out: now. It is not in the time itself. */
      until: timestampSchema.optional(),
      org_id: idSchema.optional(),
      /** The name in the ledger, also of a provider that is gone. */
      provider: z.string().min(1).optional(),
      task: modelTaskSchema.optional(),
      tier: modelTierSchema.optional(),
    }),
    /** Every try counts as a call, also one that failed, a shadow call and one in a batch. */
    output: z.strictObject({
      from: timestampSchema,
      until: timestampSchema,
      total: z.strictObject({
        ...useFields,
        /** Of these, the calls of shadow runs, and those that went as a batch. */
        shadow: z.strictObject(useFields),
        batch: z.strictObject(useFields),
      }),
      /** Of two days and less by the hour, of more by the day, in UTC. An hour or a day without a call is left out. */
      step: z.enum(['hour', 'day']),
      over_time: z.array(z.strictObject({ at: timestampSchema, provider: z.string(), ...useFields })),
      /** The dearest first, in each of the lists below. */
      by_organization: z.array(
        z.strictObject({
          /** Null: the platform's own work, such as evaluations and shadow runs. */
          org_id: idSchema.nullable(),
          org_name: z.string().nullable(),
          ...useFields,
        }),
      ),
      by_task: z.array(
        z.strictObject({
          task: z.string(),
          ...useFields,
          providers: z.array(z.strictObject({ provider: z.string(), ...useFields })),
        }),
      ),
      by_provider: z.array(
        z.strictObject({
          provider: z.string(),
          name: z.string(),
          ...useFields,
          tiers: z.array(z.strictObject({ tier: usedTierSchema, ...useFields })),
        }),
      ),
      /** How the choices of the decision model spread: the first try of each call whose route has the kind `decision`. */
      choices: z.array(
        z.strictObject({
          task: z.string(),
          at: timestampSchema,
          provider: z.string(),
          model: z.string(),
          tier: usedTierSchema,
          chosen: z.int().positive(),
        }),
      ),
    }),
  }),
});
