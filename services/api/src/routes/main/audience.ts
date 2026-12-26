import contracts from '@superseo/api-contract/ops/main/audience';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'audience.list': unbuilt,
  'audience.get': unbuilt,
  'audience.save': unbuilt,
  'audience.confirm': unbuilt,
  'audience.remove': unbuilt,
});
