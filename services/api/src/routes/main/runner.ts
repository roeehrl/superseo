import contracts from '@superseo/api-contract/ops/main/runner';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'runner.list': unbuilt,
  'runner.get': unbuilt,
  'runner.enroll_start': unbuilt,
  'runner.update': unbuilt,
  'runner.revoke': unbuilt,
});
