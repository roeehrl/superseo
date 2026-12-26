import contracts from '@superseo/api-contract/ops/main/metric';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'metric.list': unbuilt,
  'metric.get': unbuilt,
  'metric.query': unbuilt,
  'metric.lineage': unbuilt,
  'metric.source_list': unbuilt,
  'metric.source_set': unbuilt,
  'metric.runs': unbuilt,
  'metric.collect': unbuilt,
  'metric.collect_paid': unbuilt,
  'metric.annotation_list': unbuilt,
  'metric.annotation_add': unbuilt,
  'metric.value_record': unbuilt,
  'metric.answer_record': unbuilt,
  'metric.check_list': unbuilt,
  'metric.export': unbuilt,
  'metric.search_report': unbuilt,
  'metric.query_group_list': unbuilt,
  'metric.query_group_update': unbuilt,
  'metric.earned_link_list': unbuilt,
  'metric.earned_link_update': unbuilt,
});
