/** `asset` of the main registry: New group (chapter 11). Images, videos and captures */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('asset', {
  'asset.list': unbuiltContract,
  'asset.get': unbuiltContract,
  'asset.save': unbuiltContract,
  'asset.capture_plan_get': unbuiltContract,
  'asset.capture_plan_save': unbuiltContract,
  'asset.capture_start': unbuiltContract,
  'asset.remove': unbuiltContract,
});
