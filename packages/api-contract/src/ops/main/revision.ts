/** `revision` of the main registry: Proposed changes to a campaign */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('revision', {
  'revision.list': unbuiltContract,
  'revision.get': unbuiltContract,
  'revision.propose': unbuiltContract,
  'revision.accept': unbuiltContract,
  'revision.reject': unbuiltContract,
  'revision.discuss': unbuiltContract,
});
