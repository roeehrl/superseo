import contracts from '@superseo/api-contract/ops/admin/staff';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'staff.list': unbuilt,
  'staff.invite': unbuilt,
  'staff.role_set': unbuilt,
  'staff.remove': unbuilt,
});
