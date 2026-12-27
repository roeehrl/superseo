/** `mcp` of the admin registry: New group. Agent logins on the admin server, and the admin registry itself */
import { z } from 'zod';
import { adminRoleSchema, loginLevelSchema, mainRoleSchema } from '../../manifest/access.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation } from '../contract.ts';
import { pageFields, pageOf } from '../fields.ts';
import {
  agentLoginSchema,
  callerParts,
  callShape,
  listedLoginStateSchema,
  registryFilter,
  registryLineOf,
  registryPageOf,
} from '../main/mcp.ts';

const byLogin = z.strictObject({ login_id: idSchema });
const organizationSchema = z.strictObject({ id: idSchema, name: z.string() });

export const adminLineSchema = registryLineOf(adminRoleSchema);

export default adminContracts('mcp', {
  'mcp.whoami': operation({
    input: z.strictObject({}),
    output: z.strictObject({
      kind: z.enum(['person', 'person_agent', 'support', 'job']),
      ...callerParts,
      role: adminRoleSchema.nullable(),
      /** The organizations of a scoped admin. Null: all of them. */
      scope: z.array(organizationSchema).nullable(),
      /** The "View as" session that the call is made in. */
      view_as: z
        .strictObject({
          session_id: idSchema,
          organization: organizationSchema,
          reads_as_role: mainRoleSchema,
          may_write: z.boolean(),
          ends_at: timestampSchema,
        })
        .nullable(),
    }),
  }),
  'mcp.operation_list': operation({
    input: z.strictObject(registryFilter),
    output: registryPageOf(adminLineSchema),
  }),
  'mcp.operation_get': operation({
    input: z.strictObject({
      name: z.string().max(100),
      /** For a `by_state` operation, the input it would be called with, to report `release_now`. */
      input: z.record(z.string(), z.unknown()).optional(),
    }),
    output: z.strictObject({
      ...adminLineSchema.shape,
      ...callShape,
      /** For a `by_state` operation called with a valid `input`: whether it needs `person` or `confirm` now. */
      release_now: z.enum(['confirm', 'person']).nullable().optional(),
    }),
  }),
  'mcp.login_list': operation({
    input: z.strictObject({ ...pageFields, state: listedLoginStateSchema.optional() }),
    output: pageOf(agentLoginSchema),
    show: { result: { screen: 'AdminRecords', params: { part: 'logins', server: 'admin' } } },
  }),
  'mcp.login_approve': operation({
    input: z.strictObject({ login_id: idSchema, level: loginLevelSchema }),
    output: z.strictObject({ login_id: idSchema, level: loginLevelSchema, expires_at: timestampSchema }),
  }),
  'mcp.login_refuse': operation({ input: byLogin, output: byLogin }),
  'mcp.login_end': operation({
    input: byLogin,
    output: z.strictObject({ login_id: idSchema, ended_at: timestampSchema }),
  }),
});
