/** `lesson` of the main registry: The learning ledger */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('lesson', {
  'lesson.list': unbuiltContract,
  'lesson.get': unbuiltContract,
  'lesson.shared_get': unbuiltContract,
  'lesson.propose': unbuiltContract,
  'lesson.accept': unbuiltContract,
  'lesson.reject': unbuiltContract,
  'lesson.rollback': unbuiltContract,
});
