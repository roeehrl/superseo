import contracts from '@superseo/api-contract/ops/admin/release';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'release.list': unbuilt,
  'release.get': unbuilt,
  'release.record': unbuilt,
  'release.runner_publish': unbuilt,
  'release.runner_withdraw': unbuilt,
});
