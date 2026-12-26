import contracts from '@superseo/api-contract/ops/admin/provider';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'provider.list': unbuilt,
  'provider.get': unbuilt,
  'provider.add': unbuilt,
  'provider.key_set': unbuilt,
  'provider.check': unbuilt,
  'provider.budget_set': unbuilt,
  'provider.disable': unbuilt,
  'provider.enable': unbuilt,
});
