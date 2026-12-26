/** `budget` of the main registry: Budgets and costs */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('budget', {
  'budget.get': unbuiltContract,
  'budget.ledger': unbuiltContract,
  'budget.quota_get': unbuiltContract,
  'budget.set': unbuiltContract,
});
