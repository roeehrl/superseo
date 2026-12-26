/** `placement` of the main registry: What went out, and where */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('placement', {
  'placement.list': unbuiltContract,
  'placement.get': unbuiltContract,
  'placement.record': unbuiltContract,
  'placement.verify': unbuiltContract,
  'placement.check': unbuiltContract,
  'placement.removal_record': unbuiltContract,
  'placement.send_retry': unbuiltContract,
  'placement.reply_list': unbuiltContract,
  'placement.export': unbuiltContract,
});
