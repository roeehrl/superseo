/** `mcp` of the main registry: Agent logins, API tokens and the registry itself */
import { z } from 'zod';
import { loginLevelSchema } from '../../manifest/access.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { mainContracts, operation, unbuiltContract } from '../contract.ts';
import { shownOnce } from '../tags.ts';

const byLogin = z.strictObject({ login_id: idSchema });

export default mainContracts('mcp', {
  'mcp.whoami': unbuiltContract,
  'mcp.operation_list': unbuiltContract,
  'mcp.operation_get': unbuiltContract,
  'mcp.client_list': unbuiltContract,
  'mcp.login_list': unbuiltContract,
  'mcp.login_approve': operation({
    input: z.strictObject({ login_id: idSchema, level: loginLevelSchema }),
    output: z.strictObject({ login_id: idSchema, level: loginLevelSchema, expires_at: timestampSchema }),
  }),
  'mcp.login_refuse': operation({ input: byLogin, output: byLogin }),
  'mcp.login_end': operation({
    input: byLogin,
    output: z.strictObject({ login_id: idSchema, ended_at: timestampSchema }),
  }),
  'mcp.call_list': unbuiltContract,
  'mcp.token_list': unbuiltContract,
  'mcp.token_create': operation({
    input: z.strictObject({
      label: z.string(),
      level: loginLevelSchema,
      /** 1 to 90. A script that lives longer gets a new one. */
      expires_in_days: z.int(),
    }),
    output: z.strictObject({
      id: idSchema,
      label: z.string(),
      level: loginLevelSchema,
      expires_at: timestampSchema,
      token: shownOnce(z.string()),
    }),
  }),
  'mcp.token_revoke': operation({
    input: z.strictObject({ token_id: idSchema }),
    output: z.strictObject({ id: idSchema, revoked_at: timestampSchema }),
  }),
});
