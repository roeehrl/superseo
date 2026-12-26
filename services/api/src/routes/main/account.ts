import contracts from '@superseo/api-contract/ops/main/account';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'account.list': unbuilt,
  'account.get': unbuilt,
  'account.add': unbuilt,
  'account.update': unbuilt,
  'account.standing_check': unbuilt,
  'account.standing_report': unbuilt,
  'account.pause': unbuilt,
  'account.resume': unbuilt,
  'account.remove': unbuilt,
  'account.code_source_set': unbuilt,
});
