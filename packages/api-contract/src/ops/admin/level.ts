/** `level` of the admin registry: The observability ceiling */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('level', {
  'level.get': unbuiltContract,
  'level.set': unbuiltContract,
  'level.override_set': unbuiltContract,
  'level.default_set': unbuiltContract,
});
