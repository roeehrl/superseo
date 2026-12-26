import contracts from '@superseo/api-contract/ops/main/task';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'task.list': unbuilt,
  'task.get': unbuilt,
  'task.create': unbuilt,
  'task.update': unbuilt,
  'task.gate_check': unbuilt,
  'task.skip': unbuilt,
  'task.snooze': unbuilt,
  'task.complete': unbuilt,
  'task.reopen': unbuilt,
  'task.cancel': unbuilt,
});
