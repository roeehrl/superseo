/** `suppression` of the main registry: The do-not-contact list. Chapter 14 section 7. */
import { z } from 'zod';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation } from '../contract.ts';
import { actorSchema, pageFields } from '../fields.ts';

const count = z.int().min(0);

/** An address holds for one person, a domain for everyone at it and at what lies under it. */
export const suppressionKindSchema = z.enum(['address', 'domain']);

/** What put it on the list. `suppression.source`. */
export const suppressionSourceSchema = z.enum([
  'opt_out_link',
  'reply',
  'hard_bounce',
  'complaint',
  'address_changed',
  'person',
]);

export const suppressionEntrySchema = z.strictObject({
  id: idSchema,
  kind: suppressionKindSchema,
  value: z.string(),
  /** In the words of who added it. Empty when a rule did and the source says it all. */
  reason: z.string(),
  source: suppressionSourceSchema,
  /** The opt-out link was opened within a minute of delivery, as a mail scanner would. It still holds. */
  maybe_automatic: z.boolean(),
  /** Nobody: the recipient did it, or a rule. */
  added: z.strictObject({ by: actorSchema.nullable(), at: timestampSchema }),
});

const namedSchema = z.strictObject({ id: idSchema, name: z.string() });

/** `suppression.add`. The groups that call it with `ctx.call` give it this. */
export const suppressionAddInputSchema = z.strictObject({
  kind: suppressionKindSchema,
  /** `ann@studio.example`, or `studio.example`. */
  value: z.string().trim().min(3).max(320),
  /** Needed when a person adds it. */
  reason: z.string().trim().max(1000).default(''),
  /** Left out: a person's own wish. A platform agent has to say what it read. */
  source: suppressionSourceSchema.optional(),
});

export default mainContracts('suppression', {
  'suppression.list': operation({
    input: z.strictObject({
      ...pageFields,
      kind: suppressionKindSchema.optional(),
      source: suppressionSourceSchema.optional(),
      /** A part of an address or of a domain. */
      search: z.string().trim().min(1).max(320).optional(),
    }),
    output: z.strictObject({
      items: z.array(
        suppressionEntrySchema.extend({
          /** The sequence that the person was in when they were put on the list, and its last step sent. */
          from_sequence: namedSchema.extend({ step: count }).nullable(),
        }),
      ),
      next_cursor: z.string().nullable(),
      /** The whole list, whatever the filters. */
      counts: z.strictObject({
        all: count,
        addresses: count,
        domains: count,
        by_source: z.strictObject(
          Object.fromEntries(suppressionSourceSchema.options.map((key) => [key, count])) as Record<
            z.infer<typeof suppressionSourceSchema>,
            typeof count
          >,
        ),
        /** How many of the entries hold for somebody to whom an email was sent before. */
        written_to: count,
      }),
    }),
    show: { result: { screen: 'Mailboxes', params: { list: 'all' } } },
  }),

  'suppression.check': operation({
    input: z.strictObject({
      /** An address, or a domain alone. */
      address: z.string().trim().min(3).max(320),
    }),
    output: z.strictObject({
      address: z.string(),
      is_suppressed: z.boolean(),
      /** Every entry that holds for it: its own, and those of its domain. */
      entries: z.array(suppressionEntrySchema),
    }),
    show: { result: { screen: 'Mailboxes', params: { list: 'all' } } },
  }),

  'suppression.add': operation({
    input: suppressionAddInputSchema,
    output: z.strictObject({
      entry: suppressionEntrySchema,
      /** It was on the list before the call. */
      was_there: z.boolean(),
      /** What it stopped: the people in sequences whom it holds for, and their emails that had not left. */
      stopped: z.strictObject({ people: count, messages: count, sequences: z.array(namedSchema) }),
      /** The leads that it holds for. */
      leads: z.array(namedSchema),
    }),
    show: { result: { screen: 'Mailboxes', params: { list: 'all' } } },
  }),

  'suppression.import': operation({
    input: z.strictObject({
      entries: z
        .array(
          z.strictObject({
            /** Left out: an address when it has an `@`, else a domain. */
            kind: suppressionKindSchema.optional(),
            value: z.string().trim().min(1).max(320),
            /** Left out: the reason of the whole import. */
            reason: z.string().trim().max(1000).optional(),
          }),
        )
        .min(1)
        .max(1000),
      reason: suppressionAddInputSchema.shape.reason,
      source: suppressionAddInputSchema.shape.source,
    }),
    output: z.strictObject({
      added: count,
      were_there: count,
      /** The rows that are no address and no domain, by their place in the list from 1. */
      left_out: z.array(z.strictObject({ row: z.int().min(1), value: z.string(), why: z.string() })),
      stopped: z.strictObject({ people: count, messages: count }),
    }),
    show: { result: { screen: 'Mailboxes', params: { list: 'all' } } },
  }),

  'suppression.remove': operation({
    input: z.strictObject({
      suppression_id: idSchema,
      /** Typed by the admin who lifts it. */
      reason: z.string().trim().min(3).max(1000),
    }),
    output: z.strictObject({
      entry: suppressionEntrySchema,
      lifted_at: timestampSchema,
      /** The leads that may be written to again. */
      leads: z.array(namedSchema),
      /** Other entries that still hold for it, such as one for its domain. */
      still_held_by: z.array(suppressionEntrySchema),
    }),
    show: { result: { screen: 'Mailboxes', params: { list: 'all' } } },
  }),
});
