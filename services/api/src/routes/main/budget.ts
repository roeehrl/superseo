import contracts from '@superseo/api-contract/ops/main/budget';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'budget.get': unbuilt,
  'budget.ledger': unbuilt,
  'budget.quota_get': unbuilt,
  'budget.set': unbuilt,
});
