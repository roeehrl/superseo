/** `customer` of the admin registry: The organizations, as the platform sees them: no content */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('customer', {
  'customer.list': unbuiltContract,
  'customer.get': unbuiltContract,
  'customer.note_add': unbuiltContract,
  'customer.invite': unbuiltContract,
  'customer.delete': unbuiltContract,
});
