import contracts from '@superseo/api-contract/ops/main/suppression';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'suppression.list': unbuilt,
  'suppression.check': unbuilt,
  'suppression.add': unbuilt,
  'suppression.import': unbuilt,
  'suppression.remove': unbuilt,
});
