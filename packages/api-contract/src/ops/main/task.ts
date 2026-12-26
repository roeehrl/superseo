/** `task` of the main registry: Single pieces of work */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('task', {
  'task.list': unbuiltContract,
  'task.get': unbuiltContract,
  'task.create': unbuiltContract,
  'task.update': unbuiltContract,
  'task.gate_check': unbuiltContract,
  'task.skip': unbuiltContract,
  'task.snooze': unbuiltContract,
  'task.complete': unbuiltContract,
  'task.reopen': unbuiltContract,
  'task.cancel': unbuiltContract,
});
