/** `audience` of the main registry: The groups of people a product is for */
import { z } from 'zod';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields, pageOf, typedReasonSchema } from '../fields.ts';

/**
 * `removed`: only a campaign that ended shows it so. Its results stay readable, with whom they were for (21
 * section 5). The operations of this group do not find it.
 */
export const audienceStateSchema = z.enum(['proposed', 'confirmed', 'removed']);
export type AudienceState = z.infer<typeof audienceStateSchema>;

/** Where words were read. An empty list: they are somebody's own. */
export const writtenFromSchema = z
  .array(
    z.strictObject({
      /** A source of the product. */
      source_id: idSchema.nullable(),
      /** The address, or the file and line. */
      place: z.string().nullable(),
    }),
  )
  .max(20);

/** The same as a call gives it. An entry names a source, a place or both. */
export const givenWrittenFromSchema = z
  .array(
    z
      .strictObject({
        source_id: idSchema.nullable().default(null),
        place: z.string().trim().min(1).max(2000).nullable().default(null),
      })
      .refine(({ source_id, place }) => source_id !== null || place !== null, 'Give source_id or place.'),
  )
  .max(20);

/** One defined group of people. Chapter 27 section 3, chapter 14 section 4. */
export const audienceSchema = z.strictObject({
  id: idSchema,
  product_id: idSchema,
  name: z.string(),
  description: z.string(),
  /** Each entry is written so that a public fact can check it. */
  traits: z.array(z.string()),
  /** The people to talk to. */
  roles: z.array(z.string()),
  disqualifiers: z.array(z.string()),
  /** What says that now is the time. */
  signals: z.array(z.string()),
  /** What its name and its description were written from. */
  written_from: writtenFromSchema,
  state: audienceStateSchema,
  /** When a proposed one is decided without a person, or keeps waiting. Null once it is confirmed. */
  answer_by: timestampSchema.nullable(),
  default_action: z.enum(['accept', 'wait']).nullable(),
  /** It was confirmed because nobody answered. */
  defaulted_at: timestampSchema.nullable(),
  /** Who proposed it as it stands, and when. A change proposes it again. */
  proposed: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
  confirmed: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }).nullable(),
  /** The campaigns that are for it. While one of them is proposed, active or paused it cannot be removed. */
  campaigns: z.array(z.strictObject({ id: idSchema, name: z.string(), state: z.string() })),
  leads: z.int(),
  updated_at: timestampSchema,
});
export type Audience = z.infer<typeof audienceSchema>;

const entriesSchema = z.array(z.string().trim().min(1).max(500)).max(30);

export default mainContracts('audience', {
  'audience.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: the audiences of every product. */
      product_id: idSchema.optional(),
      states: z
        .array(audienceStateSchema.exclude(['removed']))
        .min(1)
        .optional(),
    }),
    output: pageOf(audienceSchema),
  }),

  'audience.get': operation({
    input: z.strictObject({ audience_id: idSchema }),
    output: audienceSchema,
  }),

  'audience.save': operation({
    /**
     * A new audience: `product_id` and `name`. Or a change of the one that `audience_id` names, where a field that
     * is left out stays as it is. A confirmed one that is changed is proposed again. One that waits for a person
     * whatever happens goes on waiting for one, and so does one that an agent changes after a person confirmed it.
     * A standing approval that names the rule it had ends.
     */
    input: z
      .strictObject({
        audience_id: idSchema.optional(),
        product_id: idSchema.optional(),
        name: z.string().trim().min(1).max(200).optional(),
        description: z.string().trim().max(2000).optional(),
        traits: entriesSchema.optional(),
        roles: entriesSchema.optional(),
        disqualifiers: entriesSchema.optional(),
        signals: entriesSchema.optional(),
        /** Left out with a new name or description: they are the caller's own words. */
        written_from: givenWrittenFromSchema.optional(),
      })
      .refine((input) => input.audience_id !== undefined || input.name !== undefined, {
        path: ['name'],
        error: 'A new audience needs a name',
      }),
    output: audienceSchema,
  }),

  'audience.confirm': operation({
    input: z.strictObject({ audience_id: idSchema }),
    output: audienceSchema,
  }),

  'audience.remove': operation({
    input: z.strictObject({ audience_id: idSchema, reason: typedReasonSchema.optional() }),
    output: z.strictObject({
      audience_id: idSchema,
      product_id: idSchema,
      name: z.string(),
      /** The leads that were found for it. They stay, without an audience. */
      leads_kept: z.int(),
    }),
  }),
});
