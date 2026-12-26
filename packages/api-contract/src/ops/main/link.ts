/** `link` of the main registry: Tagged links */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('link', {
  'link.mint': unbuiltContract,
  'link.list': unbuiltContract,
  'link.get': unbuiltContract,
  'link.stats': unbuiltContract,
  'link.retire': unbuiltContract,
});
