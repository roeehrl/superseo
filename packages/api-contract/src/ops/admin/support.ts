/** `support` of the admin registry: "View as" */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('support', {
  'support.view_as_list': unbuiltContract,
  'support.view_as_start': unbuiltContract,
  'support.view_as_write_enable': unbuiltContract,
  'support.view_as_end': unbuiltContract,
});
