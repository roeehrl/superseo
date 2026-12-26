/** `audience` of the main registry: The groups of people a product is for */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('audience', {
  'audience.list': unbuiltContract,
  'audience.get': unbuiltContract,
  'audience.save': unbuiltContract,
  'audience.confirm': unbuiltContract,
  'audience.remove': unbuiltContract,
});
