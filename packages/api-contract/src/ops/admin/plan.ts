/** `plan` of the admin registry: Plans and their limits */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('plan', {
  'plan.list': unbuiltContract,
  'plan.save': unbuiltContract,
  'plan.assign': unbuiltContract,
  'plan.limit_set': unbuiltContract,
});
