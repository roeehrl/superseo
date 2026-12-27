/** `fact` of the main registry: The fact sheet and the never-say list. */
import { z } from 'zod';
import { factStateSchema } from '../../manifest/machines/fact.ts';
import { dateSchema, idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { trademarkSchema } from '../org-settings.ts';

const actSchema = z.strictObject({ by: actorSchema.nullable(), at: timestampSchema });

export const factSchema = z.strictObject({
  id: idSchema,
  /** Null: a fact of the organization, which holds for every product. */
  product_id: idSchema.nullable(),
  statement: z.string(),
  state: factStateSchema,
  /** False: true, and not to be said. The never-say check stops it. */
  is_public: z.boolean(),
  /** Past this day no draft may rest on it. */
  valid_until: dateSchema.nullable(),
  source: z.strictObject({
    source_id: idSchema.nullable(),
    url: z.string().nullable(),
    /** The place in it, such as a file and line. */
    place: z.string().nullable(),
    /** The proposal rests on text from outside. */
    from_outside: z.boolean(),
    /** When the source changed after the fact was read from it. */
    changed_at: timestampSchema.nullable(),
  }),
  /** The fact this one would replace, when it is a proposed change. */
  replaces_fact_id: idSchema.nullable(),
  proposed: actSchema,
  confirmed: actSchema.nullable(),
  rejected: actSchema.extend({ reason: z.string() }).nullable(),
  retired: actSchema.nullable(),
});

const neverSayKindSchema = z.enum(['phrase', 'pattern', 'topic', 'name', 'claim']);
const neverSayStateSchema = z.enum(['proposed', 'confirmed', 'rejected']);

export const neverSaySchema = z.strictObject({
  id: idSchema,
  /** Null: an entry of the organization, which holds for every product. */
  product_id: idSchema.nullable(),
  kind: neverSayKindSchema,
  value: z.string(),
  reason: z.string(),
  state: neverSayStateSchema,
  from_outside: z.boolean(),
  proposed: actSchema,
  /** Who added it, or confirmed the proposal. */
  confirmed: actSchema.nullable(),
});

const nameSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema.nullable(),
  spelling: z.string(),
  set_by: actorSchema.nullable(),
  set_at: timestampSchema,
});

const namesSchema = z.strictObject({
  /** How the product's own names are written. */
  own_names: z.array(nameSchema),
  /** Other products that a draft may name. */
  other_products: z.array(nameSchema),
});

const neverSayFields = {
  product_id: idSchema.nullable(),
  kind: neverSayKindSchema,
  value: z.string().trim().min(1).max(500),
  reason: z.string().trim().max(1000).default(''),
};

/** How many waiting drafts are checked again because of the change. */
const checkedAgain = { drafts_checked_again: z.int() };

const spellingsSchema = z.array(z.string().trim().min(1).max(200)).max(50);

export default mainContracts('fact', {
  'fact.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** The facts of this product and those of the organization. Left out: every fact. */
      product_id: idSchema.optional(),
      states: z.array(factStateSchema).min(1).optional(),
      /** Only facts whose source changed after they were read from it. */
      source_changed: z.boolean().optional(),
    }),
    output: pageOf(
      factSchema.extend({
        /**
         * The standing approvals whose drafts rest on it, the active and the paused ones. An active one pauses itself when
         * the fact is retired (28 section 2.4).
         */
        standing_approvals: z.array(
          z.strictObject({
            id: idSchema,
            /** Its scope in one sentence. */
            sentence: z.string(),
            state: z.enum(['active', 'paused']),
          }),
        ),
      }),
    ).extend({
      /** Drafts of the last 28 days that the fact sheet stopped, of the product or of the whole organization. */
      stopped_28_days: z.int().min(0),
    }),
  }),

  'fact.propose': operation({
    input: z.strictObject({
      product_id: idSchema.nullable(),
      statement: z.string().trim().min(1).max(1000),
      source: z.strictObject({
        source_id: idSchema.optional(),
        url: z.url().optional(),
        place: z.string().trim().min(1).max(500).optional(),
        /** Say so when it rests on text from outside. */
        from_outside: z.boolean().default(false),
      }),
      is_public: z.boolean().default(true),
      valid_until: dateSchema.nullable().default(null),
      /** A change to this fact. It stays in force until the change is confirmed. */
      replaces_fact_id: idSchema.optional(),
    }),
    output: factSchema,
  }),

  'fact.confirm': operation({
    input: z.strictObject({ fact_id: idSchema }),
    output: z.strictObject({ fact: factSchema, ...checkedAgain }),
  }),

  'fact.reject': operation({
    input: z.strictObject({ fact_id: idSchema, reason: typedReasonSchema }),
    output: factSchema,
  }),

  'fact.retire': operation({
    input: z.strictObject({ fact_id: idSchema }),
    output: z.strictObject({
      fact: factSchema,
      ...checkedAgain,
      /** Standing approvals that paused themselves because their drafts rest on it. */
      standing_approvals_paused: z.array(idSchema),
    }),
  }),

  'fact.never_say_list': operation({
    input: z.strictObject({
      ...pageFields,
      product_id: idSchema.optional(),
      states: z.array(neverSayStateSchema).min(1).optional(),
    }),
    output: pageOf(
      neverSaySchema.extend({
        /**
         * Drafts of the last 28 days that this entry stopped. Null: a topic, a claim or a form in words, which the Reviewer
         * reads for. What it stops counts for the whole list and names no entry.
         */
        stopped_28_days: z.int().min(0).nullable(),
      }),
    ).extend({
      /** Drafts of the last 28 days that the list stopped, of the product or of the whole organization. */
      stopped_28_days: z.int().min(0),
      names: namesSchema,
      /** The platform's list of marks. Only the platform's team changes it. */
      trademarks: z.array(trademarkSchema),
    }),
  }),

  'fact.never_say_propose': operation({
    input: z.strictObject({ ...neverSayFields, from_outside: z.boolean().default(false) }),
    output: neverSaySchema,
  }),

  'fact.never_say_add': operation({
    /** Either the entry to confirm, or a new entry: its kind and its value. */
    input: z
      .strictObject({
        entry_id: idSchema.optional(),
        product_id: neverSayFields.product_id.default(null),
        kind: neverSayFields.kind.optional(),
        value: neverSayFields.value.optional(),
        reason: neverSayFields.reason,
      })
      .refine((input) => (input.entry_id === undefined) === (input.value !== undefined), {
        path: ['value'],
        error: 'Give either entry_id, or the kind and the value of a new entry',
      }),
    output: z.strictObject({ entry: neverSaySchema, ...checkedAgain }),
  }),

  'fact.never_say_remove': operation({
    input: z.strictObject({ entry_id: idSchema, reason: typedReasonSchema }),
    output: z.strictObject({ entry: neverSaySchema, ...checkedAgain }),
  }),

  'fact.names_get': operation({
    input: z.strictObject({
      /** The names of this product and those of the organization. */
      product_id: idSchema.optional(),
    }),
    output: namesSchema,
  }),

  'fact.names_set': operation({
    input: z.strictObject({
      /** Null: the names that hold for every product. */
      product_id: idSchema.nullable(),
      /** The whole list. What is not in it is taken away. Left out: it stays as it is. */
      own_names: spellingsSchema.optional(),
      other_products: spellingsSchema.optional(),
    }),
    output: namesSchema.extend(checkedAgain),
  }),
});
