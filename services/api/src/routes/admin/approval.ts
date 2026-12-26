import contracts from '@superseo/api-contract/ops/admin/approval';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'approval.list': unbuilt,
  'approval.get': unbuilt,
  'approval.approve': unbuilt,
  'approval.reject': unbuilt,
});
