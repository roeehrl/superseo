import contracts from '@superseo/api-contract/ops/main/plan';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'plan.get': unbuilt,
  'plan.version_list': unbuilt,
  'plan.item_get': unbuilt,
  'plan.item_propose': unbuilt,
  'plan.item_revise': unbuilt,
  'plan.item_accept': unbuilt,
  'plan.item_dispute': unbuilt,
  'plan.item_withdraw': unbuilt,
  'plan.item_close': unbuilt,
  'plan.replan': unbuilt,
});
