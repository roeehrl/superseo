/** `knowledge` of the admin registry: Shared knowledge */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('knowledge', {
  'knowledge.list': unbuiltContract,
  'knowledge.get': unbuiltContract,
  'knowledge.history': unbuiltContract,
  'knowledge.propose': unbuiltContract,
  'knowledge.retire_now': unbuiltContract,
});
