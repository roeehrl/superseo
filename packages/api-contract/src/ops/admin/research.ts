/** `research` of the admin registry: New group. Research runs started by hand */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('research', {
  'research.run_start': unbuiltContract,
});
