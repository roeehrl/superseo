/** `venue` of the main registry: The rulebook as the organization sees it, opportunities and listings */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('venue', {
  'venue.list': unbuiltContract,
  'venue.get': unbuiltContract,
  'venue.search': unbuiltContract,
  'venue.listen_set': unbuiltContract,
  'venue.listen_get': unbuiltContract,
  'venue.product_set': unbuiltContract,
  'venue.report': unbuiltContract,
  'venue.request_add': unbuiltContract,
  'venue.override_set': unbuiltContract,
  'venue.autopost_set': unbuiltContract,
  'venue.opportunity_list': unbuiltContract,
  'venue.opportunity_get': unbuiltContract,
  'venue.opportunity_add': unbuiltContract,
  'venue.opportunity_queue': unbuiltContract,
  'venue.opportunity_dismiss': unbuiltContract,
  'venue.listing_list': unbuiltContract,
  'venue.listing_check': unbuiltContract,
});
