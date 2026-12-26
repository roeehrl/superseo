import contracts from '@superseo/api-contract/ops/admin/knowledge';
import { adminRoutes, unbuilt } from '../../declare.ts';

export default adminRoutes(contracts, {
  'knowledge.list': unbuilt,
  'knowledge.get': unbuilt,
  'knowledge.history': unbuilt,
  'knowledge.propose': unbuilt,
  'knowledge.retire_now': unbuilt,
});
