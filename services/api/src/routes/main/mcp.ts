import contracts from '@superseo/api-contract/ops/main/mcp';
import { mainRoutes, unbuilt } from '../../declare.ts';
import {
  approveLogin,
  createScriptToken,
  endLogin,
  refuseLogin,
  revokeScriptToken,
} from '../../oauth/index.ts';

export default mainRoutes(contracts, {
  'mcp.whoami': unbuilt,
  'mcp.operation_list': unbuilt,
  'mcp.operation_get': unbuilt,
  'mcp.client_list': unbuilt,
  'mcp.login_list': unbuilt,
  'mcp.login_approve': { run: approveLogin },
  'mcp.login_refuse': { run: refuseLogin },
  'mcp.login_end': { run: endLogin },
  'mcp.call_list': unbuilt,
  'mcp.token_list': unbuilt,
  'mcp.token_create': { run: createScriptToken },
  'mcp.token_revoke': { run: revokeScriptToken },
});
