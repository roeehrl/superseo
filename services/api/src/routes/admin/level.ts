import contracts from '@superseo/api-contract/ops/admin/level';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'level.get': unbuilt,
  'level.set': unbuilt,
  'level.override_set': unbuilt,
  'level.default_set': unbuilt,
});
