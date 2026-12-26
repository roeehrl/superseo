/** `worker` of the admin registry: New group. The worker processes */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('worker', {
  'worker.list': unbuiltContract,
});
