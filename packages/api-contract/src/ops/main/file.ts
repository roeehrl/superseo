/** `file` of the main registry: Downloads and uploads */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('file', {
  'file.list': unbuiltContract,
  'file.get': unbuiltContract,
  'file.upload_start': unbuiltContract,
  'file.delete': unbuiltContract,
});
