import contracts from '@superseo/api-contract/ops/main/link';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'link.mint': unbuilt,
  'link.list': unbuilt,
  'link.get': unbuilt,
  'link.stats': unbuilt,
  'link.retire': unbuilt,
});
