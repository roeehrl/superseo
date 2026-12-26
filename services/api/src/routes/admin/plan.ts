import contracts from '@superseo/api-contract/ops/admin/plan';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'plan.list': unbuilt,
  'plan.save': unbuilt,
  'plan.assign': unbuilt,
  'plan.limit_set': unbuilt,
});
