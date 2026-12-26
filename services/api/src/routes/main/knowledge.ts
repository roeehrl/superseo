import contracts from '@superseo/api-contract/ops/main/knowledge';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'knowledge.list': unbuilt,
  'knowledge.get': unbuilt,
  'knowledge.search': unbuilt,
  'knowledge.used_by': unbuilt,
  'knowledge.pin': unbuilt,
  'knowledge.veto': unbuilt,
  'knowledge.clear': unbuilt,
});
