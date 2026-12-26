import contracts from '@superseo/api-contract/ops/main/sample';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'sample.set_get': unbuilt,
  'sample.prompt_list': unbuilt,
  'sample.prompt_get': unbuilt,
  'sample.prompt_add': unbuilt,
  'sample.prompt_retire': unbuilt,
  'sample.set_release': unbuilt,
  'sample.schedule_get': unbuilt,
  'sample.schedule_set': unbuilt,
  'sample.estimate': unbuilt,
  'sample.run': unbuilt,
  'sample.round_list': unbuilt,
  'sample.round_get': unbuilt,
  'sample.list': unbuilt,
  'sample.get': unbuilt,
  'sample.share': unbuilt,
  'sample.source_list': unbuilt,
  'sample.source_get': unbuilt,
  'sample.source_check': unbuilt,
  'sample.source_export': unbuilt,
  'sample.named_list': unbuilt,
  'sample.named_update': unbuilt,
  'sample.tracked_query_list': unbuilt,
  'sample.tracked_query_add': unbuilt,
  'sample.tracked_query_remove': unbuilt,
});
