import contracts from '@superseo/api-contract/ops/admin/audit';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'audit.list': unbuilt,
  'audit.login_list': unbuilt,
  'audit.call_list': unbuilt,
  'audit.security_list': unbuilt,
  'audit.export': unbuilt,
});
