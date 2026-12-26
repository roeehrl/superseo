/** `plan` of the main registry: Plans and plan items with their decision records */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('plan', {
  'plan.get': unbuiltContract,
  'plan.version_list': unbuiltContract,
  'plan.item_get': unbuiltContract,
  'plan.item_propose': unbuiltContract,
  'plan.item_revise': unbuiltContract,
  'plan.item_accept': unbuiltContract,
  'plan.item_dispute': unbuiltContract,
  'plan.item_withdraw': unbuiltContract,
  'plan.item_close': unbuiltContract,
  'plan.replan': unbuiltContract,
});
