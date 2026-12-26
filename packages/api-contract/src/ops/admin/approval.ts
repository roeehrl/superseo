/** `approval` of the admin registry: New group. The platform owner's approval of a `person` line of this registry */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('approval', {
  'approval.list': unbuiltContract,
  'approval.get': unbuiltContract,
  'approval.approve': unbuiltContract,
  'approval.reject': unbuiltContract,
});
