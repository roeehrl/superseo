import contracts from '@superseo/api-contract/ops/main/draft';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'draft.list': unbuilt,
  'draft.get': unbuilt,
  'draft.summary': unbuilt,
  'draft.check': unbuilt,
  'draft.save': unbuilt,
  'draft.recheck': unbuilt,
  'draft.check_override': unbuilt,
  'draft.discard': unbuilt,
});
