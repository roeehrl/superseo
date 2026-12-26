/** `instruction` of the admin registry: The platform's instruction layers */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('instruction', {
  'instruction.list': unbuiltContract,
  'instruction.get': unbuiltContract,
  'instruction.draft_save': unbuiltContract,
  'instruction.promote': unbuiltContract,
  'instruction.rollback': unbuiltContract,
});
