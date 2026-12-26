import contracts from '@superseo/api-contract/ops/main/run';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'run.list': unbuilt,
  'run.get': unbuilt,
  'run.step_get': unbuilt,
  'run.activity': unbuilt,
  'run.start': unbuilt,
  'run.stop': unbuilt,
  'run.retry': unbuilt,
  'run.replay': unbuilt,
  'run.fork': unbuilt,
  'run.trace_export': unbuilt,
  'run.trace_destination_get': unbuilt,
  'run.trace_destination_set': unbuilt,
});
