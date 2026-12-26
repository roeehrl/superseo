import contracts from '@superseo/api-contract/ops/main/weekly';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'weekly.get': unbuilt,
  'weekly.close': unbuilt,
});
