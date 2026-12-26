/** `mcp` of the admin registry: New group. Agent logins on the admin server, and the admin registry itself */
import { z } from 'zod';
import { loginLevelSchema } from '../../manifest/access.ts';
import { idSchema, timestampSchema } from '../../primitives/scalars.ts';
import { adminContracts, operation, unbuiltContract } from '../contract.ts';

const byLogin = z.strictObject({ login_id: idSchema });

export default adminContracts('mcp', {
  'mcp.whoami': unbuiltContract,
  'mcp.operation_list': unbuiltContract,
  'mcp.operation_get': unbuiltContract,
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
});
