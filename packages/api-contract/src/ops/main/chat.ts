/** `chat` of the main registry: Threads with the orchestrator and the supervisors */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('chat', {
  'chat.thread_list': unbuiltContract,
  'chat.thread_get': unbuiltContract,
  'chat.thread_open': unbuiltContract,
  'chat.send': unbuiltContract,
  'chat.thread_share': unbuiltContract,
  'chat.thread_unshare': unbuiltContract,
  'chat.thread_archive': unbuiltContract,
  'chat.thread_delete': unbuiltContract,
});
