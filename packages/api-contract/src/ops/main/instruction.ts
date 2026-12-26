/** `instruction` of the main registry: Instruction layers */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('instruction', {
  'instruction.list': unbuiltContract,
  'instruction.get': unbuiltContract,
  'instruction.version_list': unbuiltContract,
  'instruction.save': unbuiltContract,
  'instruction.test': unbuiltContract,
  'instruction.activate': unbuiltContract,
  'instruction.rollback': unbuiltContract,
  'instruction.case_list': unbuiltContract,
  'instruction.case_save': unbuiltContract,
  'instruction.case_remove': unbuiltContract,
});
