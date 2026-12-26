import contracts from '@superseo/api-contract/ops/admin/connector';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'connector.list': unbuilt,
  'connector.get': unbuilt,
  'connector.key_set': unbuilt,
  'connector.check': unbuilt,
  'connector.quota_set': unbuilt,
  'connector.disable': unbuilt,
  'connector.enable': unbuilt,
});
