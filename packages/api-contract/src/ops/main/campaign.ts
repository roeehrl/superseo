/** `campaign` of the main registry: Campaigns: one product, one audience */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('campaign', {
  'campaign.list': unbuiltContract,
  'campaign.get': unbuiltContract,
  'campaign.save': unbuiltContract,
  'campaign.confirm': unbuiltContract,
  'campaign.pause': unbuiltContract,
  'campaign.resume': unbuiltContract,
  'campaign.finish': unbuiltContract,
  'campaign.discard': unbuiltContract,
});
