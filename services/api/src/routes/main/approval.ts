import contracts from '@superseo/api-contract/ops/main/approval';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'approval.list': unbuilt,
  'approval.get': unbuilt,
  'approval.request': unbuilt,
  'approval.cancel': unbuilt,
  'approval.give': unbuilt,
  'approval.send_back': unbuilt,
});
