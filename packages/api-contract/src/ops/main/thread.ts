/** `thread` of the main registry: Mail threads */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('thread', {
  'thread.list': unbuiltContract,
  'thread.get': unbuiltContract,
  'thread.kind_set': unbuiltContract,
  'thread.reply_draft': unbuiltContract,
  'thread.reply_send': unbuiltContract,
  'thread.close': unbuiltContract,
});
