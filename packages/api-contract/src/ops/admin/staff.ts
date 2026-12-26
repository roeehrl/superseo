/** `staff` of the admin registry: New group. The platform's own team and its admin roles */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('staff', {
  'staff.list': unbuiltContract,
  'staff.invite': unbuiltContract,
  'staff.role_set': unbuiltContract,
  'staff.remove': unbuiltContract,
});
