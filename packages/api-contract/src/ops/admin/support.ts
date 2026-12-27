/** `support` of the admin registry: "View as" */
import { z } from 'zod';
import { mainRoleSchema } from '../../manifest/access.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';

/** One session, open or past. Chapter 24 section 12. */
export const viewAsSessionSchema = z.strictObject({
  id: idSchema,
  /** The platform owner who looks. */
  by: z.strictObject({ identity_id: idSchema, name: z.string() }),
  /** The name stays when the organization was deleted, and the id does not. */
  organization: z.strictObject({ id: idSchema.nullable(), name: z.string() }),
  reads_as: z.strictObject({
    role: mainRoleSchema,
    /** The member whose view was chosen, where one was. */
    member: z.strictObject({ membership_id: idSchema, name: z.string() }).nullable(),
  }),
  /** The customer reads it, word for word. */
  reason: z.string(),
  is_open: z.boolean(),
  started_at: timestampSchema,
  /** When it ended, or the latest it can. It is never extended. */
  ends_at: timestampSchema,
  how_ended: z.enum(['by_hand', 'ran_out']).nullable(),
  duration_seconds: z.int(),
  /** Null: it can only read. */
  writing: z.strictObject({ enabled_at: timestampSchema, reason: z.string() }).nullable(),
  /** The changes that were made in it, and those that were refused. */
  writes: z.strictObject({ made: z.int(), refused: z.int() }),
  /** Each time a screen was opened, in that order. Each is a row of the customer's own access log too. */
  screens: z.array(z.strictObject({ screen: z.string(), at: timestampSchema })),
  /** The row that the start of the session left in the customer's own access log, as they read it. */
  customer_sees: z
    .strictObject({ id: idSchema, at: timestampSchema, name: z.string(), reason: z.string() })
    .nullable(),
});

export default adminContracts('support', {
  'support.view_as_list': operation({
    input: z.strictObject({
      ...pageFields,
      filter: z.enum(['all', 'read_only', 'with_writes']).default('all'),
      /** One session, such as the one that the address of the screen names. */
      session_id: idSchema.optional(),
    }),
    output: z.strictObject({
      ...pageOf(viewAsSessionSchema).shape,
      /** With the first page, whatever the filter: the sessions that are open now. */
      open: z.array(viewAsSessionSchema),
      /** With the first page: all sessions on record. */
      counts: z.strictObject({ all: z.int(), read_only: z.int(), with_writes: z.int() }).nullable(),
    }),
    show: {
      result: { screen: 'AdminSupport', params: { session: 'input.session_id', filter: 'input.filter' } },
    },
  }),

  'support.view_as_start': operation({
    input: z.strictObject({
      org_id: idSchema,
      reason: typedReasonSchema,
      /** The role it reads as. Left out with no member either: a viewer, who sees the least. */
      role: mainRoleSchema.optional(),
      /** Or one member, whose role today it takes. */
      membership_id: idSchema.optional(),
    }),
    output: viewAsSessionSchema,
    show: { result: { screen: 'AdminSupport', params: { session: 'data.id' } } },
  }),

  'support.view_as_write_enable': operation({
    /** Its own reason, beside that of the session. The customer reads it too. */
    input: z.strictObject({ org_id: idSchema, session_id: idSchema, reason: typedReasonSchema }),
    output: viewAsSessionSchema,
    show: { result: { screen: 'AdminSupport', params: { session: 'input.session_id' } } },
  }),
  'support.view_as_end': operation({
    input: z.strictObject({ org_id: idSchema, session_id: idSchema }),
    output: viewAsSessionSchema,
    show: { result: { screen: 'AdminSupport', params: { session: 'input.session_id' } } },
  }),
});
