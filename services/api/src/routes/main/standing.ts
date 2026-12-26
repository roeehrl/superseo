import contracts from '@superseo/api-contract/ops/main/standing';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'standing.list': unbuilt,
  'standing.get': unbuilt,
  'standing.preview': unbuilt,
  'standing.propose': unbuilt,
  'standing.give': unbuilt,
  'standing.decline': unbuilt,
  'standing.renew': unbuilt,
  'standing.tighten': unbuilt,
  'standing.pause': unbuilt,
  'standing.resume': unbuilt,
  'standing.end': unbuilt,
  'standing.release_list': unbuilt,
});
