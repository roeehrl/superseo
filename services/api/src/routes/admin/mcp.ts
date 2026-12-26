import contracts from '@superseo/api-contract/ops/admin/mcp';
import { adminRoutes, unbuilt } from '../../declare.ts';
import { approveLogin, endLogin, refuseLogin } from '../../oauth/index.ts';

export default adminRoutes(contracts, {
  'mcp.whoami': unbuilt,
  'mcp.operation_list': unbuilt,
  'mcp.operation_get': unbuilt,
  'mcp.login_list': unbuilt,
  'mcp.login_approve': { run: approveLogin },
  'mcp.login_refuse': { run: refuseLogin },
  'mcp.login_end': { run: endLogin },
});
