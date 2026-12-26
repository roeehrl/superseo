/** `knowledge` of the main registry: The knowledge browser */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('knowledge', {
  'knowledge.list': unbuiltContract,
  'knowledge.get': unbuiltContract,
  'knowledge.search': unbuiltContract,
  'knowledge.used_by': unbuiltContract,
  'knowledge.pin': unbuiltContract,
  'knowledge.veto': unbuiltContract,
  'knowledge.clear': unbuiltContract,
});
