/** `queue` of the main registry: The daily queue */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('queue', {
  'queue.get': unbuiltContract,
  'queue.calendar': unbuiltContract,
  'queue.refresh': unbuiltContract,
  'queue.runway_get': unbuiltContract,
});
