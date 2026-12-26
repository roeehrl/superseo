import contracts from '@superseo/api-contract/ops/main/insight';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'insight.list': unbuilt,
  'insight.get': unbuilt,
  'insight.save': unbuilt,
  'insight.dispute': unbuilt,
  'insight.dismiss': unbuilt,
});
