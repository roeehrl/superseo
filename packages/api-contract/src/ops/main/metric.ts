/** `metric` of the main registry: Collected numbers with their lineage */
import { mainContracts, unbuiltContract } from '../contract.ts';

export default mainContracts('metric', {
  'metric.list': unbuiltContract,
  'metric.get': unbuiltContract,
  'metric.query': unbuiltContract,
  'metric.lineage': unbuiltContract,
  'metric.source_list': unbuiltContract,
  'metric.source_set': unbuiltContract,
  'metric.runs': unbuiltContract,
  'metric.collect': unbuiltContract,
  'metric.collect_paid': unbuiltContract,
  'metric.annotation_list': unbuiltContract,
  'metric.annotation_add': unbuiltContract,
  'metric.value_record': unbuiltContract,
  'metric.answer_record': unbuiltContract,
  'metric.check_list': unbuiltContract,
  'metric.export': unbuiltContract,
  'metric.search_report': unbuiltContract,
  'metric.query_group_list': unbuiltContract,
  'metric.query_group_update': unbuiltContract,
  'metric.earned_link_list': unbuiltContract,
  'metric.earned_link_update': unbuiltContract,
});
