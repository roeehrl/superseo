/** `switch` of the admin registry: Feature switches. */
import { z } from 'zod';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';
import { featureSwitchSchema } from '../switches.ts';

export const switchStateSchema = z.strictObject({
  key: featureSwitchSchema,
  name: z.string(),
  does: z.string(),
  /** Whether on stops something or lets it happen. */
  on_means: z.enum(['stopped', 'allowed']),
  /** Null: for everyone. */
  org_id: idSchema.nullable(),
  org_name: z.string().nullable(),
  mailbox_id: idSchema.nullable(),
  is_on: z.boolean(),
  /** Off in the settings of the server, whatever this switch says. */
  hard_off: z.boolean(),
  reason: z.string(),
  set_by: z.string().nullable(),
  /** Null: it was never set, and has its first value. */
  set_at: timestampSchema.nullable(),
});

export const switchChangeSchema = z.strictObject({
  id: idSchema,
  at: timestampSchema,
  key: featureSwitchSchema,
  org_id: idSchema.nullable(),
  org_name: z.string().nullable(),
  before: z.boolean(),
  after: z.boolean(),
  reason: z.string(),
  by: z.string(),
  via: z.string().nullable(),
});

export default adminContracts('switch', {
  'switch.list': operation({
    input: z.strictObject({
      /** The switches of the platform and those of this organization. Left out: those of all of them. */
      org_id: idSchema.optional(),
    }),
    output: z.strictObject({ switches: z.array(switchStateSchema) }),
    show: { result: { screen: 'AdminCustomers', params: { org: 'input.org_id' } } },
  }),

  'switch.history': operation({
    input: z.strictObject({
      ...pageFields,
      org_id: idSchema.optional(),
      key: featureSwitchSchema.optional(),
    }),
    output: pageOf(switchChangeSchema),
    show: { result: { screen: 'AdminRecords', params: { part: 'audit', group: 'switch' } } },
  }),

  'switch.set': operation({
    input: z.strictObject({
      key: featureSwitchSchema,
      /** Needed for a switch of one organization, and refused for one that is for everyone. */
      org_id: idSchema.optional(),
      is_on: z.boolean(),
      reason: typedReasonSchema,
    }),
    output: switchStateSchema,
    show: { result: { screen: 'AdminCustomers', params: { org: 'input.org_id' } } },
  }),
});
