/** `provider` of the admin registry: Model providers */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('provider', {
  'provider.list': unbuiltContract,
  'provider.get': unbuiltContract,
  'provider.add': unbuiltContract,
  'provider.key_set': unbuiltContract,
  'provider.check': unbuiltContract,
  'provider.budget_set': unbuiltContract,
  'provider.disable': unbuiltContract,
  'provider.enable': unbuiltContract,
});
