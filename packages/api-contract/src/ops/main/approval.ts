/** `approval` of the main registry: Releases: a person's yes for one item, and the row of every item that left under a standing approval */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('approval', {
  'approval.list': unbuiltContract,
  'approval.get': unbuiltContract,
  'approval.request': unbuiltContract,
  'approval.cancel': unbuiltContract,
  'approval.give': unbuiltContract,
  'approval.send_back': unbuiltContract,
});
