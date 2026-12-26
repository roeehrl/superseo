import contracts from '@superseo/api-contract/ops/main/revision';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'revision.list': unbuilt,
  'revision.get': unbuilt,
  'revision.propose': unbuilt,
  'revision.accept': unbuilt,
  'revision.reject': unbuilt,
  'revision.discuss': unbuilt,
});
