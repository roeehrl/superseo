/** `suppression` of the main registry: The do-not-contact list */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('suppression', {
  'suppression.list': unbuiltContract,
  'suppression.check': unbuiltContract,
  'suppression.add': unbuiltContract,
  'suppression.import': unbuiltContract,
  'suppression.remove': unbuiltContract,
});
