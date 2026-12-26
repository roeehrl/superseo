/** `venue` of the admin registry: New group (chapter 16). The rulebook */
import { adminContracts, unbuiltContract } from '../contract.ts';

export default adminContracts('venue', {
  'venue.list': unbuiltContract,
  'venue.get': unbuiltContract,
  'venue.due': unbuiltContract,
  'venue.request_list': unbuiltContract,
  'venue.propose': unbuiltContract,
  'venue.verify': unbuiltContract,
  'venue.change_approve': unbuiltContract,
  'venue.change_reject': unbuiltContract,
});
