import contracts from '@superseo/api-contract/ops/admin/runner';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'runner.list': unbuilt,
  'runner.get': unbuilt,
  'runner.policy_get': unbuilt,
  'runner.policy_set': unbuilt,
  'runner.channel_set': unbuilt,
  'runner.refuse': unbuilt,
});
