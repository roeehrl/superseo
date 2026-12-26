import contracts from '@superseo/api-contract/ops/main/queue';
import { mainRoutes, unbuilt } from '../../declare.ts';

export default mainRoutes(contracts, {
  'queue.get': unbuilt,
  'queue.calendar': unbuilt,
  'queue.refresh': unbuilt,
  'queue.runway_get': unbuilt,
});
