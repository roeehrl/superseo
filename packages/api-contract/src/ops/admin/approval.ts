/** `approval` of the admin registry: New group. The platform owner's approval of a `person` line of this registry */
import { z } from 'zod';
import { platformApprovalStateSchema } from '../../manifest/machines/platform_approval.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf, typedReasonSchema } from '../fields.ts';

/** Counts of what a request is about: rows of a kind, and the size of their files where they have any. */
const requestCountSchema = z.strictObject({
  kind: z.string(),
  row_count: z.int().min(0),
  size_bytes: z.int().min(0).nullable(),
});

/** One request. Chapter 24 section 7. */
export const platformRequestSchema = z.strictObject({
  id: idSchema,
  operation: z.string(),
  /** The sentence of the operation in the registry. */
  does: z.string(),
  /** The name stays when the organization was deleted, and the id does not. */
  organization: z.strictObject({ id: idSchema.nullable(), name: z.string() }).nullable(),
  asked_by: z.strictObject({
    identity_id: idSchema,
    name: z.string(),
    /** The coding agent that asked for the person. */
    via: z.string().nullable(),
  }),
  asked_at: timestampSchema,
  reason: z.string(),
  /** `expired` from the moment its time is over. */
  state: platformApprovalStateSchema,
  expires_at: timestampSchema,
  /** Stands for exactly what would run. `approval.approve` takes it back. */
  fingerprint: z.string(),
  decided: z
    .strictObject({ by: z.string().nullable(), at: timestampSchema, reason: z.string().nullable() })
    .nullable(),
  used_at: timestampSchema.nullable(),
});

export const platformRequestDetailSchema = platformRequestSchema.extend({
  /** Counts as of the moment it was asked, never content. */
  counts: z.array(requestCountSchema),
  /** What happens when it is approved, one sentence each, in that order. */
  what_happens: z.array(z.string()),
});

const showRequest = {
  result: { screen: 'AdminCustomers', params: { org: 'data.organization.id' } },
} as const;

export default adminContracts('approval', {
  'approval.list': operation({
    input: z.strictObject({
      ...pageFields,
      /** Left out: every state. */
      states: z.array(platformApprovalStateSchema).min(1).optional(),
      org_id: idSchema.optional(),
    }),
    output: pageOf(platformRequestSchema),
    show: { result: { screen: 'AdminRecords', params: { part: 'requests', org: 'input.org_id' } } },
  }),
  'approval.get': operation({
    input: z.strictObject({
      approval_id: idSchema,
      /** The organization it is about, where the caller knows it. It has to be the one of the request. */
      org_id: idSchema.optional(),
    }),
    output: platformRequestDetailSchema,
    show: showRequest,
  }),
  'approval.approve': operation({
    input: z.strictObject({
      approval_id: idSchema,
      /** The one that the page showed: a yes is for exactly what the owner read. */
      fingerprint: z.string().min(1).max(100),
    }),
    /** The request as it is after its operation ran. */
    output: platformRequestDetailSchema,
    show: showRequest,
  }),
  'approval.reject': operation({
    input: z.strictObject({ approval_id: idSchema, reason: typedReasonSchema }),
    output: platformRequestDetailSchema,
    show: showRequest,
  }),
});
