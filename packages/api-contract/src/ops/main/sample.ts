/** `sample` of the main registry: Samples of AI answers and of search results */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('sample', {
  'sample.set_get': unbuiltContract,
  'sample.prompt_list': unbuiltContract,
  'sample.prompt_get': unbuiltContract,
  'sample.prompt_add': unbuiltContract,
  'sample.prompt_retire': unbuiltContract,
  'sample.set_release': unbuiltContract,
  'sample.schedule_get': unbuiltContract,
  'sample.schedule_set': unbuiltContract,
  'sample.estimate': unbuiltContract,
  'sample.run': unbuiltContract,
  'sample.round_list': unbuiltContract,
  'sample.round_get': unbuiltContract,
  'sample.list': unbuiltContract,
  'sample.get': unbuiltContract,
  'sample.share': unbuiltContract,
  'sample.source_list': unbuiltContract,
  'sample.source_get': unbuiltContract,
  'sample.source_check': unbuiltContract,
  'sample.source_export': unbuiltContract,
  'sample.named_list': unbuiltContract,
  'sample.named_update': unbuiltContract,
  'sample.tracked_query_list': unbuiltContract,
  'sample.tracked_query_add': unbuiltContract,
  'sample.tracked_query_remove': unbuiltContract,
});
