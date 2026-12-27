/** `staff` of the admin registry: New group. The platform's own team and its admin roles */
import { z } from 'zod';
import { adminRoleSchema } from '../../manifest/access.ts';
import { platformStaffStateSchema } from '../../manifest/machines/platform_staff.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf } from '../fields.ts';
import { emailAddressSchema } from '../main/member.ts';

/** One person of the platform's own team. Chapter 24 section 12, chapter 27 section 18. */
export const staffMemberSchema = z.strictObject({
  id: idSchema,
  /** Null until they signed in on this row. Somebody who was removed and is invited again has a new one. */
  identity_id: idSchema.nullable(),
  /** Empty until then. */
  name: z.string(),
  email: z.string(),
  role: adminRoleSchema,
  /** Null: every organization. A scoped admin has the ones that were chosen. */
  scope: z
    .strictObject({
      /** All of them, also those that the caller may not see and that are therefore not named. */
      count: z.int().min(0),
      organizations: z.array(z.strictObject({ id: idSchema, name: z.string() })),
    })
    .nullable(),
  state: platformStaffStateSchema,
  is_you: z.boolean(),
  last_sign_in_at: timestampSchema.nullable(),
  invited_by: z.string().nullable(),
  invited_at: timestampSchema,
  joined_at: timestampSchema.nullable(),
  removed_at: timestampSchema.nullable(),
});

const roleFields = {
  role: adminRoleSchema,
  /** The organizations a scoped admin sees. Needed for that role, and refused for the others. */
  scope_org_ids: z.array(idSchema).min(1).max(200).optional(),
};

export default adminContracts('staff', {
  'staff.list': operation({
    input: z.strictObject({ ...pageFields, include_removed: z.boolean().default(false) }),
    output: pageOf(staffMemberSchema).extend({
      /** Each role in its order, with how many hold it and how many were invited to it. */
      roles: z.array(
        z.strictObject({
          role: adminRoleSchema,
          /** What it lets a person do. */
          may: z.string(),
          active: z.int().min(0),
          invited: z.int().min(0),
        }),
      ),
    }),
  }),
  'staff.invite': operation({
    input: z.strictObject({
      email: emailAddressSchema,
      ...roleFields,
    }),
    output: staffMemberSchema,
  }),
  'staff.role_set': operation({
    input: z.strictObject({ staff_id: idSchema, ...roleFields }),
    output: staffMemberSchema,
  }),
  'staff.remove': operation({
    input: z.strictObject({ staff_id: idSchema }),
    output: staffMemberSchema.extend({
      /** Their agent logins and tokens of the admin server that ended. Their admin sessions ended too. */
      logins_ended: z.int().min(0),
      tokens_ended: z.int().min(0),
    }),
  }),
});
